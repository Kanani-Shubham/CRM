import crypto from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import type { FirebaseAdminServices } from "../firebase/admin.js";
import { logAudit } from "../firebase/audit.js";
import {
  COLLECTIONS,
  diffDaysInclusive,
  getBusinessDate,
  getDocsByIds,
  serverTimestamp,
  toIsoOrNull,
  toIsoString,
} from "../firebase/firestore.js";
import { createNotification } from "../firebase/notifications.js";
import {
  buildHrDocStoragePath,
  deleteObjectQuietly,
  downloadBufferFromStorage,
  isAllowedMimeType,
  MAX_UPLOAD_BYTES,
  uploadBufferToStorage,
} from "../firebase/storage.js";
import { requireAuth, requirePermission } from "../middleware/firebaseAuth.js";

const leaveRequestSchema = z.object({
  leaveType: z.string().min(2).max(60),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reason: z.string().min(3).max(500),
});

const holidaySchema = z.object({
  title: z.string().min(2).max(120),
  holidayDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  type: z.enum(["public", "company"]).default("company"),
  description: z.string().max(300).optional().default(""),
});

const eventSchema = z.object({
  title: z.string().min(2).max(120),
  eventDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  eventTime: z.string().max(20).optional().default(""),
  category: z.enum(["meeting", "client", "team_event"]).default("meeting"),
  description: z.string().max(400).optional().default(""),
});

const hrDocSchema = z.object({
  title: z.string().min(2).max(160),
  category: z.string().min(2).max(60),
  description: z.string().max(600).optional().default(""),
  accessLevel: z.enum(["all", "manager_only", "owner_only"]).default("all"),
  ownerUserId: z.string().min(1).nullable().optional(),
  fileUrl: z.string().max(400).optional().default(""),
  fileName: z.string().max(160).optional(),
  mimeType: z.string().max(120).optional(),
  base64Data: z.string().optional(),
  version: z.string().max(20).optional().default("1.0"),
});

export function createHrRouter(services: FirebaseAdminServices): Router {
  const router = Router();
  const { db, storage, storageBucket } = services;

  // Monthly attendance history
  router.get("/attendance/history", requirePermission("attendance.self"), async (req, res) => {
    const monthParam =
      typeof req.query.month === "string" && /^\d{4}-\d{2}$/.test(req.query.month)
        ? req.query.month
        : getBusinessDate().slice(0, 7);

    const canViewAll = req.user!.permissions.has("attendance.view_all");
    const requestedUserId =
      typeof req.query.userId === "string" && req.query.userId.trim()
        ? req.query.userId.trim()
        : req.user!.uid;

    if (!canViewAll && requestedUserId !== req.user!.uid) {
      res.status(403).json({ error: "Employees can view only their own attendance history." });
      return;
    }

    const startDate = `${monthParam}-01`;
    const endDate = `${monthParam}-31`;

    const recordsSnap = await db
      .collection(COLLECTIONS.attendanceRecords)
      .where("userId", "==", requestedUserId)
      .get();

    const records = recordsSnap.docs
      .filter((d) => {
        const wd = String(d.data()?.workDate || "");
        return wd >= startDate && wd <= endDate;
      })
      .map((d) => {
        const a = d.data() || {};
        return {
          id: d.id,
          work_date: String(a.workDate || ""),
          check_in_at: toIsoOrNull(a.checkInAt),
          check_out_at: toIsoOrNull(a.checkOutAt),
          status: String(a.status || "present"),
          late_minutes: Number(a.lateMinutes || 0),
          total_minutes: Number(a.totalMinutes || 0),
          note: String(a.note || ""),
        };
      })
      .sort((a, b) => a.work_date.localeCompare(b.work_date));

    const summary = {
      present: records.filter((r) => r.status === "present").length,
      late: records.filter((r) => r.status === "late").length,
      halfDay: records.filter((r) => r.status === "half_day").length,
      absent: records.filter((r) => r.status === "absent").length,
      onLeave: records.filter((r) => r.status === "on_leave").length,
      totalMinutes: records.reduce((acc, r) => acc + r.total_minutes, 0),
    };

    let employees: Array<{ id: string; full_name: string; employee_code: string; designation: string }> = [];
    if (canViewAll) {
      const uSnap = await db.collection(COLLECTIONS.users).where("accountStatus", "==", "approved").get();
      const profiles = await getDocsByIds(
        db,
        COLLECTIONS.employeeProfiles,
        uSnap.docs.map((d) => d.id)
      );
      employees = uSnap.docs
        .map((d) => {
          const p = profiles.get(d.id) || {};
          return {
            id: d.id,
            full_name: String(p.fullName || d.data()?.displayName || ""),
            employee_code: String(p.employeeCode || ""),
            designation: String(p.designation || ""),
          };
        })
        .sort((a, b) => a.employee_code.localeCompare(b.employee_code));
    }

    res.json({
      month: monthParam,
      targetUserId: requestedUserId,
      records,
      summary,
      employees,
      canViewAll,
    });
  });

  // Leave Management
  router.get("/leaves", requirePermission("leaves.self"), async (req, res) => {
    const canApprove = req.user!.permissions.has("leaves.approve");

    const mySnap = await db
      .collection(COLLECTIONS.leaveRequests)
      .where("userId", "==", req.user!.uid)
      .get();

    const teamSnap = canApprove
      ? await db.collection(COLLECTIONS.leaveRequests).orderBy("createdAt", "desc").get()
      : null;

    const allProfileIds = Array.from(
      new Set([
        ...mySnap.docs.map((d) => String(d.data()?.reviewedBy || "")),
        ...(teamSnap ? teamSnap.docs.flatMap((d) => [String(d.data()?.userId || ""), String(d.data()?.reviewedBy || "")]) : []),
      ])
    ).filter(Boolean);

    const [profiles, deptsSnap] = await Promise.all([
      getDocsByIds(db, COLLECTIONS.employeeProfiles, allProfileIds),
      db.collection(COLLECTIONS.departments).get(),
    ]);
    const deptNames = new Map(deptsSnap.docs.map((d) => [d.id, String(d.data()?.name || "Unassigned")]));

    const myRequests = mySnap.docs
      .map((d) => {
        const l = d.data() || {};
        const revId = l.reviewedBy ? String(l.reviewedBy) : "";
        return {
          id: d.id,
          user_id: String(l.userId || ""),
          leave_type: String(l.leaveType || ""),
          start_date: String(l.startDate || ""),
          end_date: String(l.endDate || ""),
          days_count: Number(l.daysCount || 1),
          reason: String(l.reason || ""),
          status: String(l.status || "pending"),
          reviewer_remarks: String(l.reviewerRemarks || ""),
          reviewer_name: revId ? String(profiles.get(revId)?.fullName || "") : null,
          created_at: toIsoString(l.createdAt),
        };
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at));

    const teamRequests = teamSnap
      ? teamSnap.docs
          .map((d) => {
            const l = d.data() || {};
            const uid = String(l.userId || "");
            const revId = l.reviewedBy ? String(l.reviewedBy) : "";
            const p = profiles.get(uid) || {};
            const deptId = p.departmentId ? String(p.departmentId) : "";
            return {
              id: d.id,
              user_id: uid,
              leave_type: String(l.leaveType || ""),
              start_date: String(l.startDate || ""),
              end_date: String(l.endDate || ""),
              days_count: Number(l.daysCount || 1),
              reason: String(l.reason || ""),
              status: String(l.status || "pending"),
              reviewer_remarks: String(l.reviewerRemarks || ""),
              reviewer_name: revId ? String(profiles.get(revId)?.fullName || "") : null,
              full_name: String(p.fullName || ""),
              designation: String(p.designation || ""),
              employee_code: String(p.employeeCode || ""),
              department_name: deptId ? deptNames.get(deptId) || "Unassigned" : "Unassigned",
              created_at: toIsoString(l.createdAt),
            };
          })
          .sort((a, b) => {
            const ap = a.status === "pending" ? 0 : 1;
            const bp = b.status === "pending" ? 0 : 1;
            if (ap !== bp) return ap - bp;
            return b.created_at.localeCompare(a.created_at);
          })
      : null;

    res.json({ myRequests, teamRequests, canApprove });
  });

  router.post("/leaves", requirePermission("leaves.self"), async (req, res) => {
    const parsed = leaveRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid leave request." });
      return;
    }

    const d = parsed.data;
    const daysCount = diffDaysInclusive(d.startDate, d.endDate);
    if (daysCount <= 0) {
      res.status(400).json({ error: "End date must be on or after start date." });
      return;
    }

    // Prevent overlapping pending/approved leave requests for the same employee
    const existingSnap = await db
      .collection(COLLECTIONS.leaveRequests)
      .where("userId", "==", req.user!.uid)
      .get();
    const overlaps = existingSnap.docs.some((doc) => {
      const l = doc.data() || {};
      if (l.status !== "pending" && l.status !== "approved") return false;
      const s = String(l.startDate || "");
      const e = String(l.endDate || "");
      return d.startDate <= e && d.endDate >= s;
    });
    if (overlaps) {
      res.status(409).json({ error: "You already have a pending or approved leave overlapping those dates." });
      return;
    }

    const ref = await db.collection(COLLECTIONS.leaveRequests).add({
      userId: req.user!.uid,
      leaveType: d.leaveType.trim(),
      startDate: d.startDate,
      endDate: d.endDate,
      daysCount,
      reason: d.reason.trim(),
      status: "pending",
      reviewedBy: null,
      reviewerRemarks: "",
      reviewedAt: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const adminsSnap = await db
      .collection(COLLECTIONS.users)
      .where("roleSlug", "==", "admin")
      .where("accountStatus", "==", "approved")
      .get();
    await Promise.all(
      adminsSnap.docs
        .filter((a) => a.id !== req.user!.uid)
        .map((a) =>
          createNotification(db, {
            userId: a.id,
            type: "leave_request",
            title: "New leave request",
            body: `${req.user!.profile.fullName} requested ${daysCount} day(s) of ${d.leaveType}.`,
            link: "/leaves",
          })
        )
    );

    await logAudit(db, req.user!.uid, "leave.submitted", "leave_request", ref.id, {
      leaveType: d.leaveType,
      daysCount,
    });
    res.status(201).json({ id: ref.id, daysCount });
  });

  // Calendar
  router.get("/calendar", requireAuth, async (req, res) => {
    const monthParam =
      typeof req.query.month === "string" && /^\d{4}-\d{2}$/.test(req.query.month)
        ? req.query.month
        : getBusinessDate().slice(0, 7);

    const [holSnap, leavesSnap, projectsSnap, eventsSnap] = await Promise.all([
      db.collection(COLLECTIONS.holidays).orderBy("holidayDate", "asc").get(),
      db.collection(COLLECTIONS.leaveRequests).where("status", "==", "approved").get(),
      db.collection(COLLECTIONS.projects).get(),
      db.collection(COLLECTIONS.teamEvents).orderBy("eventDate", "asc").get(),
    ]);

    const profileIds = Array.from(
      new Set([
        ...leavesSnap.docs.map((d) => String(d.data()?.userId || "")),
        ...eventsSnap.docs.map((d) => String(d.data()?.createdBy || "")),
      ])
    ).filter(Boolean);
    const profiles = await getDocsByIds(db, COLLECTIONS.employeeProfiles, profileIds);

    const canSeeLeaveDetails = req.user!.permissions.has("leaves.approve");
    const approvedLeaves = leavesSnap.docs
      .map((d) => {
        const l = d.data() || {};
        const uid = String(l.userId || "");
        const p = profiles.get(uid) || {};
        return {
          id: d.id,
          start_date: String(l.startDate || ""),
          end_date: String(l.endDate || ""),
          leave_type: canSeeLeaveDetails || uid === req.user!.uid ? String(l.leaveType || "") : "On Leave",
          full_name: String(p.fullName || "Team Member"),
          designation: String(p.designation || ""),
        };
      })
      .sort((a, b) => a.start_date.localeCompare(b.start_date));

    const projectDeadlines = projectsSnap.docs
      .filter((d) => d.data()?.status !== "completed")
      .map((d) => {
        const p = d.data() || {};
        return {
          id: d.id,
          name: String(p.name || ""),
          client_name: String(p.clientName || ""),
          deadline: String(p.deadline || ""),
          status: String(p.status || "active"),
        };
      })
      .sort((a, b) => a.deadline.localeCompare(b.deadline));

    res.json({
      month: monthParam,
      holidays: holSnap.docs.map((d) => {
        const h = d.data() || {};
        return {
          id: d.id,
          title: String(h.title || ""),
          holiday_date: String(h.holidayDate || ""),
          type: String(h.type || "company"),
          description: String(h.description || ""),
        };
      }),
      approvedLeaves,
      projectDeadlines,
      events: eventsSnap.docs.map((d) => {
        const ev = d.data() || {};
        const cid = ev.createdBy ? String(ev.createdBy) : "";
        return {
          id: d.id,
          title: String(ev.title || ""),
          event_date: String(ev.eventDate || ""),
          event_time: String(ev.eventTime || ""),
          category: String(ev.category || "meeting"),
          description: String(ev.description || ""),
          created_by_name: cid ? String(profiles.get(cid)?.fullName || "") : null,
        };
      }),
      canManage: req.user!.permissions.has("settings.manage") || req.user!.permissions.has("projects.manage"),
    });
  });

  router.post("/holidays", requirePermission("settings.manage"), async (req, res) => {
    const parsed = holidaySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid holiday." });
      return;
    }
    const d = parsed.data;
    const ref = await db.collection(COLLECTIONS.holidays).add({
      title: d.title.trim(),
      holidayDate: d.holidayDate,
      type: d.type,
      description: d.description,
      createdAt: serverTimestamp(),
    });
    await logAudit(db, req.user!.uid, "holiday.created", "holiday", ref.id, d);
    res.status(201).json({ id: ref.id });
  });

  router.post("/events", requireAuth, async (req, res) => {
    if (!req.user!.permissions.has("projects.manage") && !req.user!.permissions.has("settings.manage")) {
      res.status(403).json({ error: "Permission denied." });
      return;
    }
    const parsed = eventSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid event." });
      return;
    }
    const d = parsed.data;
    const ref = await db.collection(COLLECTIONS.teamEvents).add({
      title: d.title.trim(),
      eventDate: d.eventDate,
      eventTime: d.eventTime,
      category: d.category,
      description: d.description,
      createdBy: req.user!.uid,
      createdAt: serverTimestamp(),
    });
    res.status(201).json({ id: ref.id });
  });

  // HR Documents & Policies
  router.get("/hr-documents", requireAuth, async (req, res) => {
    const canManage = req.user!.permissions.has("employees.manage");
    const [docsSnap, acksSnap] = await Promise.all([
      db.collection(COLLECTIONS.hrDocuments).orderBy("createdAt", "desc").get(),
      db.collection(COLLECTIONS.hrDocumentAcknowledgements).get(),
    ]);

    const ackCounts = new Map<string, number>();
    const myAcks = new Set<string>();
    for (const a of acksSnap.docs) {
      const docId = String(a.data()?.documentId || "");
      const uid = String(a.data()?.userId || "");
      if (docId) ackCounts.set(docId, (ackCounts.get(docId) || 0) + 1);
      if (uid === req.user!.uid && docId) myAcks.add(docId);
    }

    const visibleDocs = docsSnap.docs.filter((d) => {
      const data = d.data() || {};
      if (data.accessLevel === "all") return true;
      if (canManage && data.accessLevel === "manager_only") return true;
      if (data.accessLevel === "owner_only" && data.ownerUserId === req.user!.uid) return true;
      return false;
    });

    const uploaderProfiles = await getDocsByIds(
      db,
      COLLECTIONS.employeeProfiles,
      visibleDocs.map((d) => String(d.data()?.uploadedBy || "")).filter(Boolean)
    );

    res.json({
      documents: visibleDocs.map((d) => {
        const data = d.data() || {};
        const uid = String(data.uploadedBy || "");
        return {
          id: d.id,
          title: String(data.title || ""),
          category: String(data.category || ""),
          description: String(data.description || ""),
          access_level: String(data.accessLevel || "all"),
          file_url: String(data.fileUrl || ""),
          version: String(data.version || "1.0"),
          created_at: toIsoString(data.createdAt),
          uploaded_by_name: uid ? String(uploaderProfiles.get(uid)?.fullName || "") : null,
          isAcknowledged: myAcks.has(d.id),
          ack_count: ackCounts.get(d.id) || 0,
        };
      }),
      canManage,
    });
  });

  router.post("/hr-documents", requirePermission("employees.manage"), async (req, res) => {
    const parsed = hrDocSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid document." });
      return;
    }
    const d = parsed.data;
    const docRef = db.collection(COLLECTIONS.hrDocuments).doc();
    let fileUrl = d.fileUrl.trim();
    let storagePath = "";

    if (d.base64Data && d.fileName && d.mimeType) {
      if (!isAllowedMimeType(d.mimeType)) {
        res.status(400).json({ error: "Unsupported or unsafe file type." });
        return;
      }
      const cleanBase64 = d.base64Data.includes(",") ? d.base64Data.split(",")[1]! : d.base64Data;
      const buffer = Buffer.from(cleanBase64, "base64");
      if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) {
        res.status(400).json({ error: "File size must be between 1 byte and 20 MB." });
        return;
      }
      const fileId = crypto.randomUUID();
      storagePath = buildHrDocStoragePath(docRef.id, fileId, d.fileName);
      await uploadBufferToStorage(storage, storageBucket, storagePath, buffer, d.mimeType, {
        documentId: docRef.id,
        uploadedBy: req.user!.uid,
      });
      fileUrl = `/api/hr-documents/${docRef.id}/download`;
    } else if (!fileUrl) {
      res.status(400).json({ error: "Provide either a document link or upload a file." });
      return;
    }

    try {
      await docRef.set({
        title: d.title.trim(),
        category: d.category.trim(),
        description: d.description,
        accessLevel: d.accessLevel,
        ownerUserId: d.ownerUserId ?? null,
        fileUrl,
        storagePath: storagePath || null,
        fileName: d.fileName || d.title.trim(),
        version: d.version,
        uploadedBy: req.user!.uid,
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      if (storagePath) await deleteObjectQuietly(storage, storageBucket, storagePath);
      throw err;
    }

    await logAudit(db, req.user!.uid, "hr_document.created", "hr_document", docRef.id, {
      title: d.title,
    });
    res.status(201).json({ id: docRef.id, fileUrl });
  });

  router.get("/hr-documents/:id/download", requireAuth, async (req, res) => {
    const docId = String(req.params.id);
    const snap = await db.collection(COLLECTIONS.hrDocuments).doc(docId).get();
    if (!snap.exists) {
      res.status(404).json({ error: "Document not found." });
      return;
    }
    const d = snap.data() || {};
    const canManage = req.user!.permissions.has("employees.manage");
    const allowed =
      d.accessLevel === "all" ||
      (canManage && d.accessLevel === "manager_only") ||
      (d.accessLevel === "owner_only" && d.ownerUserId === req.user!.uid);
    if (!allowed) {
      res.status(403).json({ error: "Permission denied." });
      return;
    }
    const storagePath = String(d.storagePath || "");
    if (!storagePath) {
      res.status(404).json({ error: "No uploaded binary associated with this document." });
      return;
    }
    try {
      const { buffer, contentType } = await downloadBufferFromStorage(storage, storageBucket, storagePath);
      const safeName = String(d.fileName || d.title || "document").replace(/["\r\n]/g, "");
      res.setHeader("Content-Type", contentType);
      res.setHeader("Content-Disposition", `attachment; filename="${safeName}"`);
      res.send(buffer);
    } catch {
      res.status(404).json({ error: "Document missing from storage." });
    }
  });

  router.post("/hr-documents/:id/acknowledge", requireAuth, async (req, res) => {
    const docId = String(req.params.id);
    const docSnap = await db.collection(COLLECTIONS.hrDocuments).doc(docId).get();
    if (!docSnap.exists) {
      res.status(404).json({ error: "Document not found." });
      return;
    }
    const ackId = `${docId}__${req.user!.uid}`;
    await db
      .collection(COLLECTIONS.hrDocumentAcknowledgements)
      .doc(ackId)
      .set(
        {
          documentId: docId,
          userId: req.user!.uid,
          acknowledgedAt: serverTimestamp(),
        },
        { merge: true }
      );
    await logAudit(db, req.user!.uid, "hr_document.acknowledged", "hr_document", docId);
    res.json({ ok: true });
  });

  return router;
}
