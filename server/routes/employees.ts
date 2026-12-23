import crypto from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import type { FirebaseAdminServices } from "../firebase/admin.js";
import { logAudit } from "../firebase/audit.js";
import { COLLECTIONS, getDocsByIds, nextEmployeeCode, serverTimestamp, toIsoOrNull, toIsoString } from "../firebase/firestore.js";
import { sendBusinessEmail } from "../firebase/mail.js";
import { createNotification } from "../firebase/notifications.js";
import {
  buildAvatarStoragePath,
  deleteObjectQuietly,
  MAX_AVATAR_BYTES,
  uploadBufferToStorage,
} from "../firebase/storage.js";
import { requireAuth, requirePermission, type RoleSlug } from "../middleware/firebaseAuth.js";

const createEmployeeSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).optional(),
  roleSlug: z.enum(["admin", "manager", "employee"]).default("employee"),
  employeeCode: z.string().min(2).max(20).optional(),
  fullName: z.string().min(2).max(120),
  designation: z.string().min(2).max(120),
  departmentId: z.string().min(1).nullable().optional(),
  reportingManagerId: z.string().min(1).nullable().optional(),
  joiningDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  phone: z.string().max(40).optional().default(""),
  personalEmail: z.string().max(120).optional().default(""),
  emergencyContact: z.string().max(160).optional().default(""),
  address: z.string().max(240).optional().default(""),
  dateOfBirth: z.string().max(20).optional().default(""),
  skills: z.array(z.string().min(1).max(40)).optional().default([]),
  bio: z.string().max(600).optional().default(""),
  employmentStatus: z.enum(["active", "on_leave", "inactive"]).optional().default("active"),
  hrNotes: z.string().max(1000).optional().default(""),
});

const approveEmployeeSchema = z.object({
  roleSlug: z.enum(["admin", "manager", "employee"]).default("employee"),
  departmentId: z.string().min(1).nullable().optional(),
  designation: z.string().min(2).max(120).optional(),
  employeeCode: z.string().min(2).max(20).optional(),
  managerId: z.string().min(1).nullable().optional(),
  joiningDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

const invitationSchema = z.object({
  email: z.string().email(),
  fullName: z.string().min(2).max(120),
  designation: z.string().min(2).max(120),
  departmentId: z.string().min(1).nullable().optional(),
  roleSlug: z.enum(["admin", "manager", "employee"]).default("employee"),
  employeeCode: z.string().min(2).max(20).optional(),
  joiningDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

const adminUpdateSchema = z.object({
  fullName: z.string().min(2).max(120).optional(),
  designation: z.string().min(2).max(120).optional(),
  departmentId: z.string().min(1).nullable().optional(),
  roleSlug: z.enum(["admin", "manager", "employee"]).optional(),
  reportingManagerId: z.string().min(1).nullable().optional(),
  joiningDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  phone: z.string().max(40).optional(),
  personalEmail: z.string().max(120).optional(),
  emergencyContact: z.string().max(160).optional(),
  address: z.string().max(240).optional(),
  dateOfBirth: z.string().max(20).optional(),
  skills: z.array(z.string().min(1).max(40)).optional(),
  bio: z.string().max(600).optional(),
  avatarUrl: z.string().max(500).optional(),
  employmentStatus: z.enum(["active", "on_leave", "inactive"]).optional(),
  hrNotes: z.string().max(1000).optional(),
});

const selfUpdateSchema = z.object({
  phone: z.string().max(40).optional(),
  personalEmail: z.string().max(120).optional(),
  emergencyContact: z.string().max(160).optional(),
  address: z.string().max(240).optional(),
  dateOfBirth: z.string().max(20).optional(),
  skills: z.array(z.string().min(1).max(40)).optional(),
  bio: z.string().max(600).optional(),
});

const avatarUploadSchema = z.object({
  fileName: z.string().min(1).max(120),
  mimeType: z.enum(["image/jpeg", "image/png", "image/webp", "image/gif"]),
  base64Data: z.string().min(4),
});

async function countOtherActiveAdmins(services: FirebaseAdminServices, excludeUid: string): Promise<number> {
  const snap = await services.db
    .collection(COLLECTIONS.users)
    .where("roleSlug", "==", "admin")
    .where("accountStatus", "==", "approved")
    .get();
  return snap.docs.filter((d) => d.id !== excludeUid).length;
}

export function createEmployeesRouter(services: FirebaseAdminServices): Router {
  const router = Router();
  const { db, auth, storage, storageBucket } = services;

  // Pending / Rejected access requests (Admin only)
  router.get("/pending", requirePermission("employees.manage"), async (_req, res) => {
    const snap = await db
      .collection(COLLECTIONS.users)
      .where("accountStatus", "in", ["pending", "rejected"])
      .get();
    const uids = snap.docs.map((d) => d.id);
    const profiles = await getDocsByIds(db, COLLECTIONS.employeeProfiles, uids);

    const requests = snap.docs
      .map((doc) => {
        const u = doc.data() || {};
        const p = profiles.get(doc.id) || {};
        return {
          id: doc.id,
          email: String(u.email || ""),
          fullName: String(p.fullName || u.displayName || ""),
          photoURL: String(u.photoURL || p.avatarUrl || ""),
          emailVerified: Boolean(u.emailVerified),
          accountStatus: String(u.accountStatus || "pending"),
          authProviders: Array.isArray(u.authProviders) ? u.authProviders.map(String) : [],
          createdAt: toIsoString(u.createdAt),
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    res.json({ requests });
  });

  // Invitations management (Admin only)
  router.get("/invitations", requirePermission("employees.manage"), async (_req, res) => {
    const snap = await db.collection(COLLECTIONS.invitations).orderBy("createdAt", "desc").limit(100).get();
    const deptsSnap = await db.collection(COLLECTIONS.departments).get();
    const deptNames = new Map(deptsSnap.docs.map((d) => [d.id, String(d.data()?.name || "")]));

    const invitations = snap.docs.map((d) => {
      const inv = d.data() || {};
      const deptId = inv.departmentId ? String(inv.departmentId) : null;
      return {
        id: d.id,
        email: String(inv.email || ""),
        fullName: String(inv.fullName || ""),
        designation: String(inv.designation || ""),
        departmentId: deptId,
        departmentName: deptId ? deptNames.get(deptId) || "Unassigned" : "Unassigned",
        roleSlug: String(inv.roleSlug || "employee"),
        employeeCode: String(inv.employeeCode || ""),
        status: String(inv.status || "pending"),
        createdAt: toIsoString(inv.createdAt),
        expiresAt: toIsoOrNull(inv.expiresAt),
      };
    });

    res.json({ invitations });
  });

  router.post("/invitations", requirePermission("employees.manage"), async (req, res) => {
    const parsed = invitationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid invitation details." });
      return;
    }

    const d = parsed.data;
    const email = d.email.trim().toLowerCase();

    const [existingUser, existingInvite] = await Promise.all([
      db.collection(COLLECTIONS.users).where("email", "==", email).limit(1).get(),
      db.collection(COLLECTIONS.invitations).where("email", "==", email).where("status", "==", "pending").limit(1).get(),
    ]);

    if (!existingUser.empty) {
      res.status(409).json({ error: "A user with this email already has a portal profile." });
      return;
    }
    if (!existingInvite.empty) {
      res.status(409).json({ error: "A pending invitation already exists for this email." });
      return;
    }

    const employeeCode = d.employeeCode?.trim().toUpperCase() || (await nextEmployeeCode(db));
    const expiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);

    const ref = await db.collection(COLLECTIONS.invitations).add({
      email,
      fullName: d.fullName.trim(),
      designation: d.designation.trim(),
      departmentId: d.departmentId ?? null,
      roleSlug: d.roleSlug,
      employeeCode,
      joiningDate: d.joiningDate || new Date().toISOString().slice(0, 10),
      status: "pending",
      invitedBy: req.user!.uid,
      expiresAt,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const mailRes = await sendBusinessEmail(db, {
      to: email,
      subject: "Invitation to Grow Socialee Office Portal",
      text:
        `Hi ${d.fullName.trim()},\n\n` +
        `You have been invited to join the Grow Socialee Office Management Portal as ${d.designation.trim()}.\n` +
        `Register using this email address (${email}) or Continue with Google at ${process.env.APP_URL || "http://localhost:5173"}/login.\n` +
        `Once your email is verified, your profile will be activated automatically.`,
      eventType: "invitation",
      idempotencyKey: `invite:${ref.id}`,
    });

    await logAudit(db, req.user!.uid, "invitation.created", "invitation", ref.id, {
      email,
      roleSlug: d.roleSlug,
      employeeCode,
      emailStatus: mailRes.status,
    });

    res.status(201).json({
      id: ref.id,
      employeeCode,
      emailStatus: mailRes.status,
      emailMessage:
        mailRes.status === "sent"
          ? "Invitation email delivered via SMTP."
          : mailRes.reason || "Invitation saved. Configure SMTP to send automatic emails.",
    });
  });

  router.delete("/invitations/:id", requirePermission("employees.manage"), async (req, res) => {
    const id = String(req.params.id);
    const ref = db.collection(COLLECTIONS.invitations).doc(id);
    const snap = await ref.get();
    if (!snap.exists) {
      res.status(404).json({ error: "Invitation not found." });
      return;
    }
    await ref.update({ status: "revoked", updatedAt: serverTimestamp() });
    await logAudit(db, req.user!.uid, "invitation.revoked", "invitation", id);
    res.json({ ok: true });
  });

  // Directory listing
  router.get("/", requirePermission("employees.view_directory"), async (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q.trim().toLowerCase() : "";
    const departmentId = typeof req.query.departmentId === "string" ? req.query.departmentId.trim() : "";
    const status = typeof req.query.status === "string" ? req.query.status.trim() : "";

    const canSeeConfidential = req.user!.permissions.has("employees.view_confidential");
    const canManage = req.user!.permissions.has("employees.manage");

    const [usersSnap, deptsSnap, rolesSnap] = await Promise.all([
      canManage
        ? db.collection(COLLECTIONS.users).where("accountStatus", "in", ["approved", "disabled"]).get()
        : db.collection(COLLECTIONS.users).where("accountStatus", "==", "approved").get(),
      db.collection(COLLECTIONS.departments).get(),
      db.collection(COLLECTIONS.roles).get(),
    ]);

    const deptNames = new Map(deptsSnap.docs.map((d) => [d.id, String(d.data()?.name || "Unassigned")]));
    const roleNames = new Map(rolesSnap.docs.map((r) => [r.id, String(r.data()?.name || r.id)]));

    const uids = usersSnap.docs.map((d) => d.id);
    const profiles = await getDocsByIds(db, COLLECTIONS.employeeProfiles, uids);

    const managerIds = Array.from(profiles.values())
      .map((p) => (p.managerId ? String(p.managerId) : ""))
      .filter(Boolean);
    const managerProfiles = await getDocsByIds(db, COLLECTIONS.employeeProfiles, managerIds);

    const employees = usersSnap.docs
      .map((uDoc) => {
        const u = uDoc.data() || {};
        const p = profiles.get(uDoc.id) || {};
        const deptId = p.departmentId ? String(p.departmentId) : null;
        const roleSlug = String(u.roleSlug || "employee") as RoleSlug;
        const mgrId = p.managerId ? String(p.managerId) : "";
        const mgr = mgrId ? managerProfiles.get(mgrId) : undefined;
        const isSelf = uDoc.id === req.user!.uid;
        const skills = Array.isArray(p.skills) ? p.skills.map(String) : [];

        return {
          id: uDoc.id,
          employeeCode: String(p.employeeCode || ""),
          fullName: String(p.fullName || u.displayName || u.email || ""),
          designation: String(p.designation || ""),
          departmentId: deptId,
          departmentName: deptId ? deptNames.get(deptId) || "Unassigned" : "Unassigned",
          roleSlug,
          roleName: roleNames.get(roleSlug) || roleSlug,
          joiningDate: String(p.joiningDate || ""),
          workEmail: String(p.workEmail || u.email || ""),
          phone: canSeeConfidential || isSelf ? String(p.phone || "") : "",
          phoneRestricted: !canSeeConfidential && !isSelf,
          skills,
          avatarUrl: String(p.avatarUrl || u.photoURL || ""),
          employmentStatus: String(p.employmentStatus || "active"),
          accountStatus: String(u.accountStatus || "approved"),
          isActive: u.accountStatus === "approved",
          reportingManagerName: mgr ? String(mgr.fullName || "") : null,
        };
      })
      .filter((emp) => {
        if (!canManage && !emp.isActive) return false;
        if (departmentId && emp.departmentId !== departmentId) return false;
        if (status && status !== "all" && emp.employmentStatus !== status) return false;
        if (q) {
          const hay = `${emp.fullName} ${emp.designation} ${emp.departmentName} ${emp.employeeCode} ${emp.workEmail} ${emp.skills.join(" ")}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => a.employeeCode.localeCompare(b.employeeCode) || a.fullName.localeCompare(b.fullName));

    res.json({ employees });
  });

  // Protected avatar binary proxy route (works in both emulator and production without exposing public buckets)
  router.get("/:id/avatar", requireAuth, async (req, res) => {
    const targetId = String(req.params.id);
    const profileSnap = await db.collection(COLLECTIONS.employeeProfiles).doc(targetId).get();
    const storagePath = String(profileSnap.data()?.avatarStoragePath || "");
    if (!storagePath) {
      res.status(404).json({ error: "Avatar not found" });
      return;
    }
    try {
      const bucket = storage.bucket(storageBucket);
      const file = bucket.file(storagePath);
      const [exists] = await file.exists();
      if (!exists) {
        res.status(404).json({ error: "Avatar missing from storage" });
        return;
      }
      const [meta] = await file.getMetadata();
      const [buf] = await file.download();
      res.setHeader("Content-Type", String(meta.contentType || "image/jpeg"));
      res.setHeader("Cache-Control", "private, max-age=300");
      res.send(buf);
    } catch {
      res.status(404).json({ error: "Avatar unavailable" });
    }
  });

  // Upload profile avatar to Firebase Storage
  router.post("/:id/avatar", requireAuth, async (req, res) => {
    const targetId = String(req.params.id);
    const isSelf = req.user!.uid === targetId;
    const canManage = req.user!.permissions.has("employees.manage");
    if (!isSelf && !canManage) {
      res.status(403).json({ error: "Permission denied." });
      return;
    }

    const parsed = avatarUploadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Please upload a valid JPEG, PNG, WebP, or GIF image." });
      return;
    }

    const cleanBase64 = parsed.data.base64Data.includes(",")
      ? parsed.data.base64Data.split(",")[1]!
      : parsed.data.base64Data;
    const buffer = Buffer.from(cleanBase64, "base64");
    if (buffer.length === 0 || buffer.length > MAX_AVATAR_BYTES) {
      res.status(400).json({ error: "Avatar image must be between 1 byte and 5 MB." });
      return;
    }

    const fileId = crypto.randomUUID();
    const storagePath = buildAvatarStoragePath(targetId, fileId, parsed.data.fileName);

    const prevSnap = await db.collection(COLLECTIONS.employeeProfiles).doc(targetId).get();
    if (!prevSnap.exists) {
      res.status(404).json({ error: "Employee profile not found." });
      return;
    }
    const prevStoragePath = String(prevSnap.data()?.avatarStoragePath || "");

    await uploadBufferToStorage(storage, storageBucket, storagePath, buffer, parsed.data.mimeType, {
      ownerUid: targetId,
      uploadedBy: req.user!.uid,
    });

    const avatarUrl = `/api/employees/${targetId}/avatar?v=${Date.now()}`;
    try {
      const batch = db.batch();
      batch.set(db.collection(COLLECTIONS.uploads).doc(fileId), {
        ownerUserId: targetId,
        purpose: "avatar",
        fileName: parsed.data.fileName,
        storagePath,
        contentType: parsed.data.mimeType,
        size: buffer.length,
        uploadedBy: req.user!.uid,
        uploadedAt: serverTimestamp(),
      });
      batch.update(db.collection(COLLECTIONS.employeeProfiles).doc(targetId), {
        avatarUrl,
        avatarStoragePath: storagePath,
        updatedAt: serverTimestamp(),
      });
      batch.update(db.collection(COLLECTIONS.users).doc(targetId), {
        photoURL: avatarUrl,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (err) {
      await deleteObjectQuietly(storage, storageBucket, storagePath);
      throw err;
    }

    if (prevStoragePath && prevStoragePath !== storagePath) {
      await deleteObjectQuietly(storage, storageBucket, prevStoragePath);
    }

    await logAudit(db, req.user!.uid, "employee.avatar_updated", "user", targetId);
    res.json({ ok: true, avatarUrl });
  });

  // Single Employee Profile
  router.get("/:id", requirePermission("employees.view_directory"), async (req, res) => {
    const targetId = String(req.params.id);
    const [userSnap, profileSnap] = await Promise.all([
      db.collection(COLLECTIONS.users).doc(targetId).get(),
      db.collection(COLLECTIONS.employeeProfiles).doc(targetId).get(),
    ]);

    if (!userSnap.exists || !profileSnap.exists) {
      res.status(404).json({ error: "Employee not found" });
      return;
    }

    const u = userSnap.data() || {};
    const p = profileSnap.data() || {};
    const isSelf = req.user!.uid === targetId;
    const canSeeConfidential = req.user!.permissions.has("employees.view_confidential");
    const canSeeAttendance = isSelf || req.user!.permissions.has("attendance.view_all");
    const canManage = req.user!.permissions.has("employees.manage");
    const canSeeTasks = isSelf || req.user!.permissions.has("tasks.manage_all");
    const canManageProjects = req.user!.permissions.has("projects.manage");

    if (!canManage && u.accountStatus !== "approved" && !isSelf) {
      res.status(404).json({ error: "Employee not found" });
      return;
    }

    const roleSlug = String(u.roleSlug || "employee") as RoleSlug;
    const deptId = p.departmentId ? String(p.departmentId) : null;
    const mgrId = p.managerId ? String(p.managerId) : null;

    const [roleSnap, deptSnap, mgrSnap] = await Promise.all([
      db.collection(COLLECTIONS.roles).doc(roleSlug).get(),
      deptId ? db.collection(COLLECTIONS.departments).doc(deptId).get() : Promise.resolve(null),
      mgrId ? db.collection(COLLECTIONS.employeeProfiles).doc(mgrId).get() : Promise.resolve(null),
    ]);

    const attendance = canSeeAttendance
      ? (
          await db
            .collection(COLLECTIONS.attendanceRecords)
            .where("userId", "==", targetId)
            .get()
        ).docs
          .map((d) => {
            const a = d.data() || {};
            return {
              id: d.id,
              work_date: String(a.workDate || ""),
              check_in_at: toIsoOrNull(a.checkInAt),
              check_out_at: toIsoOrNull(a.checkOutAt),
              status: String(a.status || ""),
              late_minutes: Number(a.lateMinutes || 0),
              total_minutes: Number(a.totalMinutes || 0),
              note: String(a.note || ""),
            };
          })
          .sort((a, b) => b.work_date.localeCompare(a.work_date))
          .slice(0, 14)
      : null;

    let tasks: Array<Record<string, unknown>> = [];
    if (canSeeTasks) {
      const tSnap = await db.collection(COLLECTIONS.tasks).where("assigneeId", "==", targetId).get();
      const projIds = tSnap.docs.map((d) => String(d.data()?.projectId || "")).filter(Boolean);
      const pMap = await getDocsByIds(db, COLLECTIONS.projects, projIds);
      tasks = tSnap.docs
        .map((d) => {
          const t = d.data() || {};
          const pid = t.projectId ? String(t.projectId) : "";
          return {
            id: d.id,
            title: String(t.title || ""),
            priority: String(t.priority || "medium"),
            status: String(t.status || "todo"),
            due_date: t.dueDate ? String(t.dueDate) : null,
            project_name: pid && pMap.has(pid) ? String(pMap.get(pid)?.name || "") : null,
          };
        })
        .sort((a, b) => {
          const ac = a.status === "completed" ? 1 : 0;
          const bc = b.status === "completed" ? 1 : 0;
          if (ac !== bc) return ac - bc;
          return String(a.due_date || "9999").localeCompare(String(b.due_date || "9999"));
        });
    }

    const memberSnap = await db.collection(COLLECTIONS.projectMembers).where("userId", "==", targetId).get();
    const memberRoleByProject = new Map(
      memberSnap.docs.map((d) => [String(d.data()?.projectId || ""), String(d.data()?.roleInProject || "contributor")])
    );
    const targetProjectIds = Array.from(memberRoleByProject.keys()).filter(Boolean);
    let visibleProjectIds = targetProjectIds;
    if (!isSelf && !canManageProjects) {
      const viewerMemSnap = await db
        .collection(COLLECTIONS.projectMembers)
        .where("userId", "==", req.user!.uid)
        .get();
      const viewerMgrSnap = await db
        .collection(COLLECTIONS.projects)
        .where("managerId", "==", req.user!.uid)
        .get();
      const viewerSet = new Set([
        ...viewerMemSnap.docs.map((d) => String(d.data()?.projectId || "")),
        ...viewerMgrSnap.docs.map((d) => d.id),
      ]);
      visibleProjectIds = targetProjectIds.filter((pid) => viewerSet.has(pid));
    }

    const projDocsMap = await getDocsByIds(db, COLLECTIONS.projects, visibleProjectIds);
    const projects = await Promise.all(
      visibleProjectIds.map(async (pid) => {
        const proj = projDocsMap.get(pid);
        if (!proj) return null;
        const pTasksSnap = await db
          .collection(COLLECTIONS.tasks)
          .where("projectId", "==", pid)
          .select("status")
          .get();
        const total = pTasksSnap.size;
        const completed = pTasksSnap.docs.filter((d) => d.data()?.status === "completed").length;
        return {
          id: pid,
          name: String(proj.name || ""),
          client_name: String(proj.clientName || ""),
          status: String(proj.status || "active"),
          deadline: String(proj.deadline || ""),
          role_in_project: memberRoleByProject.get(pid) || "contributor",
          total_tasks: total,
          completed_tasks: completed,
          progressPercent: total > 0 ? Math.round((completed / total) * 100) : 0,
        };
      })
    );

    const docsSnap = await db.collection(COLLECTIONS.hrDocuments).orderBy("createdAt", "desc").get();
    const documents = docsSnap.docs
      .filter((d) => {
        const data = d.data() || {};
        if (data.accessLevel === "all") return true;
        if (canSeeConfidential && data.accessLevel === "manager_only") return true;
        if (data.accessLevel === "owner_only" && data.ownerUserId === targetId) return true;
        return false;
      })
      .map((d) => {
        const data = d.data() || {};
        return {
          id: d.id,
          title: String(data.title || ""),
          category: String(data.category || ""),
          description: String(data.description || ""),
          access_level: String(data.accessLevel || "all"),
          version: String(data.version || "1.0"),
          created_at: toIsoString(data.createdAt),
        };
      });

    res.json({
      employee: {
        id: targetId,
        employeeCode: String(p.employeeCode || ""),
        fullName: String(p.fullName || u.displayName || u.email || ""),
        designation: String(p.designation || ""),
        departmentId: deptId,
        departmentName: deptSnap?.exists ? String(deptSnap.data()?.name || "Unassigned") : "Unassigned",
        roleSlug,
        roleName: roleSnap.exists ? String(roleSnap.data()?.name || roleSlug) : roleSlug,
        reportingManagerId: mgrId,
        reportingManagerName: mgrSnap?.exists ? String(mgrSnap.data()?.fullName || "") : null,
        joiningDate: String(p.joiningDate || ""),
        workEmail: String(p.workEmail || u.email || ""),
        phone: canSeeConfidential || isSelf ? String(p.phone || "") : "",
        skills: Array.isArray(p.skills) ? p.skills.map(String) : [],
        avatarUrl: String(p.avatarUrl || u.photoURL || ""),
        bio: String(p.bio || ""),
        employmentStatus: String(p.employmentStatus || "active"),
        accountStatus: String(u.accountStatus || "approved"),
        isActive: u.accountStatus === "approved",
        confidential:
          canSeeConfidential || isSelf
            ? {
                personalEmail: String(p.personalEmail || ""),
                emergencyContact: String(p.emergencyContact || ""),
                address: String(p.address || ""),
                dateOfBirth: String(p.dateOfBirth || ""),
                hrNotes: canSeeConfidential ? String(p.hrNotes || "") : null,
              }
            : null,
      },
      tabs: {
        attendanceRestricted: !canSeeAttendance,
        attendance,
        tasksRestricted: !canSeeTasks,
        tasks,
        projects: projects.filter(Boolean),
        documents,
      },
    });
  });

  // Admin approves a pending registration
  router.post("/:id/approve", requirePermission("employees.manage"), async (req, res) => {
    const targetId = String(req.params.id);
    const parsed = approveEmployeeSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid approval details." });
      return;
    }

    const userRef = db.collection(COLLECTIONS.users).doc(targetId);
    const profileRef = db.collection(COLLECTIONS.employeeProfiles).doc(targetId);
    const [userSnap, profileSnap] = await Promise.all([userRef.get(), profileRef.get()]);

    if (!userSnap.exists) {
      res.status(404).json({ error: "Registration record not found." });
      return;
    }

    const d = parsed.data;
    const existingCode = String(profileSnap.data()?.employeeCode || "").trim();
    const employeeCode =
      d.employeeCode?.trim().toUpperCase() || existingCode || (await nextEmployeeCode(db));

    // Check employee code uniqueness
    const dupCodeSnap = await db
      .collection(COLLECTIONS.employeeProfiles)
      .where("employeeCode", "==", employeeCode)
      .limit(2)
      .get();
    if (dupCodeSnap.docs.some((doc) => doc.id !== targetId)) {
      res.status(409).json({ error: `Employee ID ${employeeCode} is already in use.` });
      return;
    }

    const batch = db.batch();
    batch.update(userRef, {
      roleSlug: d.roleSlug,
      accountStatus: "approved",
      approvedBy: req.user!.uid,
      approvedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(
      profileRef,
      {
        employeeCode,
        ...(d.designation ? { designation: d.designation.trim() } : {}),
        ...(d.departmentId !== undefined ? { departmentId: d.departmentId } : {}),
        managerId: d.managerId ?? req.user!.uid,
        ...(d.joiningDate ? { joiningDate: d.joiningDate } : {}),
        employmentStatus: "active",
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    await batch.commit();

    await auth.updateUser(targetId, { disabled: false });
    await auth.setCustomUserClaims(targetId, { roleSlug: d.roleSlug, accountStatus: "approved" });

    await logAudit(db, req.user!.uid, "employee.approved", "user", targetId, {
      roleSlug: d.roleSlug,
      employeeCode,
      departmentId: d.departmentId ?? null,
    });

    await createNotification(db, {
      userId: targetId,
      type: "account_approved",
      title: "Portal access approved",
      body: `Your Grow Socialee account (${employeeCode}) has been approved with the ${d.roleSlug} role.`,
      link: "/",
      emailEventType: "account_approved",
      emailIdempotencyKey: `approved:${targetId}`,
    });

    res.json({ ok: true, employeeCode });
  });

  // Admin rejects a pending registration
  router.post("/:id/reject", requirePermission("employees.manage"), async (req, res) => {
    const targetId = String(req.params.id);
    const userRef = db.collection(COLLECTIONS.users).doc(targetId);
    const snap = await userRef.get();
    if (!snap.exists) {
      res.status(404).json({ error: "User not found." });
      return;
    }
    if (snap.data()?.accountStatus === "approved") {
      res.status(400).json({ error: "Use deactivate for already approved employees." });
      return;
    }
    await userRef.update({
      accountStatus: "rejected",
      updatedAt: serverTimestamp(),
    });
    await auth.setCustomUserClaims(targetId, { roleSlug: "employee", accountStatus: "rejected" });
    await auth.revokeRefreshTokens(targetId);
    await logAudit(db, req.user!.uid, "employee.rejected", "user", targetId);
    res.json({ ok: true });
  });

  // Create employee directly (Admin only; uses Firebase Auth + Firestore)
  router.post("/", requirePermission("employees.manage"), async (req, res) => {
    const parsed = createEmployeeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid employee payload." });
      return;
    }

    const d = parsed.data;
    const email = d.email.trim().toLowerCase();

    const dupEmail = await db.collection(COLLECTIONS.users).where("email", "==", email).limit(1).get();
    if (!dupEmail.empty) {
      res.status(409).json({ error: "An account with this work email already exists." });
      return;
    }

    const employeeCode = d.employeeCode?.trim().toUpperCase() || (await nextEmployeeCode(db));
    const dupCode = await db
      .collection(COLLECTIONS.employeeProfiles)
      .where("employeeCode", "==", employeeCode)
      .limit(1)
      .get();
    if (!dupCode.empty) {
      res.status(409).json({ error: `Employee ID ${employeeCode} is already in use.` });
      return;
    }

    // Create Firebase Auth user (never store passwords in Firestore!)
    let fbUser;
    try {
      fbUser = await auth.createUser({
        email,
        displayName: d.fullName.trim(),
        emailVerified: false,
        ...(d.password ? { password: d.password } : {}),
        disabled: d.employmentStatus === "inactive",
      });
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === "auth/email-already-exists") {
        res.status(409).json({ error: "This email is already registered in Firebase Authentication." });
        return;
      }
      throw err;
    }

    const newUid = fbUser.uid;
    const batch = db.batch();
    batch.set(db.collection(COLLECTIONS.users).doc(newUid), {
      uid: newUid,
      email,
      displayName: d.fullName.trim(),
      photoURL: "",
      roleSlug: d.roleSlug,
      accountStatus: "approved",
      emailVerified: false,
      authProviders: d.password ? ["password"] : [],
      approvedBy: req.user!.uid,
      approvedAt: serverTimestamp(),
      lastLoginAt: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(db.collection(COLLECTIONS.employeeProfiles).doc(newUid), {
      userId: newUid,
      employeeCode,
      fullName: d.fullName.trim(),
      designation: d.designation.trim(),
      departmentId: d.departmentId ?? null,
      managerId: d.reportingManagerId ?? req.user!.uid,
      joiningDate: d.joiningDate,
      workEmail: email,
      phone: d.phone,
      personalEmail: d.personalEmail,
      emergencyContact: d.emergencyContact,
      address: d.address,
      dateOfBirth: d.dateOfBirth,
      skills: d.skills,
      avatarUrl: "",
      bio: d.bio,
      employmentStatus: d.employmentStatus,
      hrNotes: d.hrNotes,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(db.collection(COLLECTIONS.userPreferences).doc(newUid), {
      userId: newUid,
      email_notifications: true,
      task_alerts: true,
      leave_alerts: true,
      announcement_alerts: true,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    await auth.setCustomUserClaims(newUid, { roleSlug: d.roleSlug, accountStatus: "approved" });

    await createNotification(db, {
      userId: newUid,
      type: "welcome",
      title: "Welcome to Grow Socialee",
      body: "Your portal profile has been set up. Please verify your email address to sign in.",
      link: "/profile",
      emailEventType: "welcome",
      emailIdempotencyKey: `welcome:${newUid}`,
    });

    await logAudit(db, req.user!.uid, "employee.created", "user", newUid, {
      employeeCode,
      fullName: d.fullName,
      roleSlug: d.roleSlug,
    });

    res.status(201).json({ id: newUid, employeeCode });
  });

  // Update employee (Admin full update; Employee safe self-update)
  router.patch("/:id", requireAuth, async (req, res) => {
    const targetId = String(req.params.id);
    const canManage = req.user!.permissions.has("employees.manage");
    const isSelf = req.user!.uid === targetId;

    if (!canManage && !isSelf) {
      res.status(403).json({ error: "You do not have permission to edit another employee's profile." });
      return;
    }

    const userRef = db.collection(COLLECTIONS.users).doc(targetId);
    const profileRef = db.collection(COLLECTIONS.employeeProfiles).doc(targetId);
    const [userSnap, profileSnap] = await Promise.all([userRef.get(), profileRef.get()]);
    if (!userSnap.exists || !profileSnap.exists) {
      res.status(404).json({ error: "Employee not found." });
      return;
    }

    if (!canManage) {
      const restrictedKeys = [
        "fullName",
        "designation",
        "departmentId",
        "roleSlug",
        "reportingManagerId",
        "joiningDate",
        "employmentStatus",
        "hrNotes",
        "accountStatus",
      ];
      if (restrictedKeys.some((k) => k in (req.body || {}))) {
        res.status(403).json({
          error: "Employees cannot change role, department, employment status, or HR records.",
        });
        return;
      }

      const parsed = selfUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid profile update." });
        return;
      }

      const d = parsed.data;
      const updates: Record<string, unknown> = { updatedAt: serverTimestamp() };
      if (d.phone !== undefined) updates.phone = d.phone;
      if (d.personalEmail !== undefined) updates.personalEmail = d.personalEmail;
      if (d.emergencyContact !== undefined) updates.emergencyContact = d.emergencyContact;
      if (d.address !== undefined) updates.address = d.address;
      if (d.dateOfBirth !== undefined) updates.dateOfBirth = d.dateOfBirth;
      if (d.skills !== undefined) updates.skills = d.skills;
      if (d.bio !== undefined) updates.bio = d.bio;

      await profileRef.update(updates);
      await logAudit(db, req.user!.uid, "employee.self_updated", "user", targetId, {
        fields: Object.keys(d),
      });
      res.json({ ok: true });
      return;
    }

    const parsed = adminUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid update payload." });
      return;
    }

    const d = parsed.data;
    const currentUser = userSnap.data() || {};
    if (d.roleSlug && d.roleSlug !== currentUser.roleSlug) {
      if (targetId === req.user!.uid && d.roleSlug !== "admin") {
        res.status(400).json({ error: "You cannot downgrade your own admin role." });
        return;
      }
      if (currentUser.roleSlug === "admin" && d.roleSlug !== "admin") {
        const remaining = await countOtherActiveAdmins(services, targetId);
        if (remaining === 0) {
          res.status(400).json({ error: "Cannot demote the last active administrator." });
          return;
        }
      }
      await userRef.update({ roleSlug: d.roleSlug, updatedAt: serverTimestamp() });
      await auth.setCustomUserClaims(targetId, {
        roleSlug: d.roleSlug,
        accountStatus: currentUser.accountStatus || "approved",
      });
    }

    const profileUpdates: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (d.fullName !== undefined) {
      profileUpdates.fullName = d.fullName.trim();
      await userRef.update({ displayName: d.fullName.trim(), updatedAt: serverTimestamp() });
    }
    if (d.designation !== undefined) profileUpdates.designation = d.designation.trim();
    if (d.departmentId !== undefined) profileUpdates.departmentId = d.departmentId;
    if (d.reportingManagerId !== undefined) profileUpdates.managerId = d.reportingManagerId;
    if (d.joiningDate !== undefined) profileUpdates.joiningDate = d.joiningDate;
    if (d.phone !== undefined) profileUpdates.phone = d.phone;
    if (d.personalEmail !== undefined) profileUpdates.personalEmail = d.personalEmail;
    if (d.emergencyContact !== undefined) profileUpdates.emergencyContact = d.emergencyContact;
    if (d.address !== undefined) profileUpdates.address = d.address;
    if (d.dateOfBirth !== undefined) profileUpdates.dateOfBirth = d.dateOfBirth;
    if (d.skills !== undefined) profileUpdates.skills = d.skills;
    if (d.bio !== undefined) profileUpdates.bio = d.bio;
    if (d.avatarUrl !== undefined) profileUpdates.avatarUrl = d.avatarUrl;
    if (d.employmentStatus !== undefined) profileUpdates.employmentStatus = d.employmentStatus;
    if (d.hrNotes !== undefined) profileUpdates.hrNotes = d.hrNotes;

    await profileRef.update(profileUpdates);
    await logAudit(db, req.user!.uid, "employee.admin_updated", "user", targetId, {
      fields: Object.keys(d),
    });

    res.json({ ok: true });
  });

  // Deactivate employee (Admin only; prevents self-deactivation and last-admin removal)
  router.post("/:id/deactivate", requirePermission("employees.manage"), async (req, res) => {
    const targetId = String(req.params.id);
    if (targetId === req.user!.uid) {
      res.status(400).json({ error: "You cannot deactivate your own account." });
      return;
    }

    const userRef = db.collection(COLLECTIONS.users).doc(targetId);
    const snap = await userRef.get();
    if (!snap.exists) {
      res.status(404).json({ error: "Employee not found." });
      return;
    }

    if (snap.data()?.roleSlug === "admin") {
      const remaining = await countOtherActiveAdmins(services, targetId);
      if (remaining === 0) {
        res.status(400).json({ error: "Cannot deactivate the last active administrator." });
        return;
      }
    }

    const batch = db.batch();
    batch.update(userRef, { accountStatus: "disabled", updatedAt: serverTimestamp() });
    batch.update(db.collection(COLLECTIONS.employeeProfiles).doc(targetId), {
      employmentStatus: "inactive",
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    await auth.updateUser(targetId, { disabled: true });
    await auth.setCustomUserClaims(targetId, {
      roleSlug: snap.data()?.roleSlug || "employee",
      accountStatus: "disabled",
    });
    await auth.revokeRefreshTokens(targetId);

    await logAudit(db, req.user!.uid, "employee.deactivated", "user", targetId);
    res.json({ ok: true });
  });

  // Reactivate employee (Admin only)
  router.post("/:id/reactivate", requirePermission("employees.manage"), async (req, res) => {
    const targetId = String(req.params.id);
    const userRef = db.collection(COLLECTIONS.users).doc(targetId);
    const snap = await userRef.get();
    if (!snap.exists) {
      res.status(404).json({ error: "Employee not found." });
      return;
    }

    const roleSlug = String(snap.data()?.roleSlug || "employee");
    const batch = db.batch();
    batch.update(userRef, { accountStatus: "approved", updatedAt: serverTimestamp() });
    batch.update(db.collection(COLLECTIONS.employeeProfiles).doc(targetId), {
      employmentStatus: "active",
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    await auth.updateUser(targetId, { disabled: false });
    await auth.setCustomUserClaims(targetId, { roleSlug, accountStatus: "approved" });

    await logAudit(db, req.user!.uid, "employee.reactivated", "user", targetId);
    res.json({ ok: true });
  });

  return router;
}
