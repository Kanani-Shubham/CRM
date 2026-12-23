import { Router } from "express";
import { z } from "zod";
import type { FirebaseAdminServices } from "../firebase/admin.js";
import { logAudit } from "../firebase/audit.js";
import {
  COLLECTIONS,
  computeLateMinutes,
  getBusinessDate,
  getDocsByIds,
  getSettingInt,
  serverTimestamp,
  toIsoOrNull,
} from "../firebase/firestore.js";
import { requirePermission } from "../middleware/firebaseAuth.js";

const editAttendanceSchema = z.object({
  status: z.enum(["present", "late", "half_day", "absent", "on_leave"]).optional(),
  checkInAt: z.string().nullable().optional(),
  checkOutAt: z.string().nullable().optional(),
  note: z.string().max(400).optional(),
});

export function createAttendanceRouter(services: FirebaseAdminServices): Router {
  const router = Router();
  const { db } = services;

  router.get("/overview", requirePermission("attendance.self"), async (req, res) => {
    const now = new Date();
    const today = getBusinessDate(now);
    const attDocId = `${req.user!.uid}_${today}`;

    const [startHour, startMinute, graceMinutes, todaySnap, historySnap] = await Promise.all([
      getSettingInt(db, "work_start_hour", 10),
      getSettingInt(db, "work_start_minute", 0),
      getSettingInt(db, "late_grace_minutes", 15),
      db.collection(COLLECTIONS.attendanceRecords).doc(attDocId).get(),
      db
        .collection(COLLECTIONS.attendanceRecords)
        .where("userId", "==", req.user!.uid)
        .get(),
    ]);

    let todayRecord: Record<string, unknown> | null = null;
    if (todaySnap.exists) {
      const a = todaySnap.data() || {};
      const breaksSnap = await db
        .collection(COLLECTIONS.attendanceBreaks)
        .where("attendanceId", "==", todaySnap.id)
        .get();

      const breaks = breaksSnap.docs
        .map((d) => {
          const b = d.data() || {};
          return {
            id: d.id,
            start_at: toIsoOrNull(b.startAt) || now.toISOString(),
            end_at: toIsoOrNull(b.endAt),
            duration_minutes: Number(b.durationMinutes || 0),
          };
        })
        .sort((a, b) => a.start_at.localeCompare(b.start_at));

      const activeBreak = breaks.find((b) => !b.end_at) ?? null;
      const completedBreakMinutes = breaks.reduce((acc, b) => acc + b.duration_minutes, 0);
      const activeBreakMinutes = activeBreak
        ? Math.max(0, Math.floor((now.getTime() - new Date(activeBreak.start_at).getTime()) / 60000))
        : 0;
      const totalBreakMinutes = completedBreakMinutes + activeBreakMinutes;

      const checkInAt = toIsoOrNull(a.checkInAt);
      const checkOutAt = toIsoOrNull(a.checkOutAt);
      let liveWorkedMinutes = Number(a.totalMinutes || 0);
      if (checkInAt && !checkOutAt) {
        const elapsed = Math.max(0, Math.floor((now.getTime() - new Date(checkInAt).getTime()) / 60000));
        liveWorkedMinutes = Math.max(0, elapsed - totalBreakMinutes);
      }

      todayRecord = {
        id: todaySnap.id,
        work_date: String(a.workDate || today),
        check_in_at: checkInAt,
        check_out_at: checkOutAt,
        status: String(a.status || "present"),
        late_minutes: Number(a.lateMinutes || 0),
        total_minutes: Number(a.totalMinutes || 0),
        note: String(a.note || ""),
        liveWorkedMinutes,
        totalBreakMinutes,
        activeBreak,
        breaks,
      };
    }

    // Fetch break minutes for history rows
    const sortedHistoryDocs = [...historySnap.docs]
      .sort((a, b) => String(b.data()?.workDate || "").localeCompare(String(a.data()?.workDate || "")))
      .slice(0, 15);
    const history = await Promise.all(
      sortedHistoryDocs.map(async (d) => {
        const a = d.data() || {};
        const bSnap = await db
          .collection(COLLECTIONS.attendanceBreaks)
          .where("attendanceId", "==", d.id)
          .get();
        const breakMinutes = bSnap.docs.reduce((acc, bd) => acc + Number(bd.data()?.durationMinutes || 0), 0);
        return {
          id: d.id,
          work_date: String(a.workDate || ""),
          check_in_at: toIsoOrNull(a.checkInAt),
          check_out_at: toIsoOrNull(a.checkOutAt),
          status: String(a.status || "present"),
          late_minutes: Number(a.lateMinutes || 0),
          total_minutes: Number(a.totalMinutes || 0),
          break_minutes: breakMinutes,
          note: String(a.note || ""),
        };
      })
    );

    const canViewAll = req.user!.permissions.has("attendance.view_all");
    let teamToday: Array<Record<string, unknown>> | null = null;
    if (canViewAll) {
      const [usersSnap, deptsSnap, attAllSnap] = await Promise.all([
        db.collection(COLLECTIONS.users).where("accountStatus", "==", "approved").get(),
        db.collection(COLLECTIONS.departments).get(),
        db.collection(COLLECTIONS.attendanceRecords).where("workDate", "==", today).get(),
      ]);
      const deptNames = new Map(deptsSnap.docs.map((d) => [d.id, String(d.data()?.name || "Unassigned")]));
      const profiles = await getDocsByIds(
        db,
        COLLECTIONS.employeeProfiles,
        usersSnap.docs.map((d) => d.id)
      );
      const attByUid = new Map(attAllSnap.docs.map((d) => [String(d.data()?.userId || ""), { id: d.id, ...(d.data() || {}) }]));

      teamToday = usersSnap.docs
        .map((uDoc) => {
          const p = profiles.get(uDoc.id) || {};
          const att = attByUid.get(uDoc.id) as Record<string, unknown> | undefined;
          const deptId = p.departmentId ? String(p.departmentId) : "";
          return {
            user_id: uDoc.id,
            full_name: String(p.fullName || uDoc.data()?.displayName || ""),
            designation: String(p.designation || ""),
            employee_code: String(p.employeeCode || ""),
            department_name: deptId ? deptNames.get(deptId) || "Unassigned" : "Unassigned",
            record_id: att ? String(att.id) : null,
            status: att ? String(att.status || "present") : null,
            check_in_at: att ? toIsoOrNull(att.checkInAt) : null,
            check_out_at: att ? toIsoOrNull(att.checkOutAt) : null,
            late_minutes: att ? Number(att.lateMinutes || 0) : null,
            total_minutes: att ? Number(att.totalMinutes || 0) : null,
          };
        })
        .sort((a, b) => String(a.employee_code).localeCompare(String(b.employee_code)));
    }

    res.json({
      serverNow: now.toISOString(),
      today,
      shiftConfig: { startHour, startMinute, graceMinutes },
      todayRecord,
      history,
      teamToday,
      canEditAny: req.user!.permissions.has("attendance.edit_any"),
    });
  });

  // Check in (transactional — prevents concurrent duplicate check-ins)
  router.post("/check-in", requirePermission("attendance.self"), async (req, res) => {
    const now = new Date();
    const today = getBusinessDate(now);
    const attRef = db.collection(COLLECTIONS.attendanceRecords).doc(`${req.user!.uid}_${today}`);

    const [startHour, startMinute, graceMinutes] = await Promise.all([
      getSettingInt(db, "work_start_hour", 10),
      getSettingInt(db, "work_start_minute", 0),
      getSettingInt(db, "late_grace_minutes", 15),
    ]);
    const { lateMinutes, status } = computeLateMinutes(now, startHour, startMinute, graceMinutes);

    try {
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(attRef);
        if (snap.exists && snap.data()?.checkInAt) {
          throw new Error("ALREADY_CHECKED_IN");
        }
        if (snap.exists) {
          tx.update(attRef, {
            checkInAt: now,
            status,
            lateMinutes,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(attRef, {
            userId: req.user!.uid,
            workDate: today,
            checkInAt: now,
            checkOutAt: null,
            status,
            lateMinutes,
            totalMinutes: 0,
            note: "",
            correctedBy: null,
            activeBreakId: null,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      });
    } catch (err) {
      if (err instanceof Error && err.message === "ALREADY_CHECKED_IN") {
        res.status(409).json({ error: "You have already checked in today." });
        return;
      }
      throw err;
    }

    await logAudit(db, req.user!.uid, "attendance.check_in", "attendance", attRef.id, {
      status,
      lateMinutes,
    });

    res.json({
      ok: true,
      workDate: today,
      checkInAt: now.toISOString(),
      status,
      lateMinutes,
    });
  });

  // Start break (transactional — prevents overlapping breaks)
  router.post("/break/start", requirePermission("attendance.self"), async (req, res) => {
    const now = new Date();
    const today = getBusinessDate(now);
    const attRef = db.collection(COLLECTIONS.attendanceRecords).doc(`${req.user!.uid}_${today}`);
    const breakRef = db.collection(COLLECTIONS.attendanceBreaks).doc();

    try {
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(attRef);
        if (!snap.exists || !snap.data()?.checkInAt || snap.data()?.checkOutAt) {
          throw new Error("NOT_CHECKED_IN");
        }
        if (snap.data()?.activeBreakId) {
          throw new Error("BREAK_ALREADY_OPEN");
        }
        tx.set(breakRef, {
          attendanceId: attRef.id,
          userId: req.user!.uid,
          startAt: now,
          endAt: null,
          durationMinutes: 0,
        });
        tx.update(attRef, {
          activeBreakId: breakRef.id,
          updatedAt: serverTimestamp(),
        });
      });
    } catch (err) {
      if (err instanceof Error && err.message === "NOT_CHECKED_IN") {
        res.status(400).json({ error: "You must be actively checked in to start a break." });
        return;
      }
      if (err instanceof Error && err.message === "BREAK_ALREADY_OPEN") {
        res.status(409).json({ error: "A break is already in progress." });
        return;
      }
      throw err;
    }

    res.json({ ok: true, id: breakRef.id, startAt: now.toISOString() });
  });

  // End break (transactional)
  router.post("/break/end", requirePermission("attendance.self"), async (req, res) => {
    const now = new Date();
    const today = getBusinessDate(now);
    const attRef = db.collection(COLLECTIONS.attendanceRecords).doc(`${req.user!.uid}_${today}`);

    let durationMinutes = 0;
    try {
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(attRef);
        if (!snap.exists) throw new Error("NO_SESSION");
        const activeBreakId = snap.data()?.activeBreakId;
        if (!activeBreakId || typeof activeBreakId !== "string") {
          throw new Error("NO_OPEN_BREAK");
        }
        const breakRef = db.collection(COLLECTIONS.attendanceBreaks).doc(activeBreakId);
        const breakSnap = await tx.get(breakRef);
        if (!breakSnap.exists || breakSnap.data()?.endAt) {
          tx.update(attRef, { activeBreakId: null, updatedAt: serverTimestamp() });
          throw new Error("NO_OPEN_BREAK");
        }
        const startIso = toIsoOrNull(breakSnap.data()?.startAt) || now.toISOString();
        durationMinutes = Math.max(1, Math.floor((now.getTime() - new Date(startIso).getTime()) / 60000));
        tx.update(breakRef, {
          endAt: now,
          durationMinutes,
        });
        tx.update(attRef, {
          activeBreakId: null,
          updatedAt: serverTimestamp(),
        });
      });
    } catch (err) {
      if (err instanceof Error && err.message === "NO_SESSION") {
        res.status(400).json({ error: "No attendance session found for today." });
        return;
      }
      if (err instanceof Error && err.message === "NO_OPEN_BREAK") {
        res.status(400).json({ error: "No active break found." });
        return;
      }
      throw err;
    }

    res.json({ ok: true, endAt: now.toISOString(), durationMinutes });
  });

  // Check out (transactional — closes open break and calculates net worked minutes)
  router.post("/check-out", requirePermission("attendance.self"), async (req, res) => {
    const now = new Date();
    const today = getBusinessDate(now);
    const attRef = db.collection(COLLECTIONS.attendanceRecords).doc(`${req.user!.uid}_${today}`);

    let totalMinutes = 0;
    try {
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(attRef);
        if (!snap.exists || !snap.data()?.checkInAt) {
          throw new Error("NO_CHECK_IN");
        }
        if (snap.data()?.checkOutAt) {
          throw new Error("ALREADY_CHECKED_OUT");
        }

        const breaksSnap = await tx.get(
          db.collection(COLLECTIONS.attendanceBreaks).where("attendanceId", "==", attRef.id)
        );
        let totalBreakMinutes = 0;
        for (const bDoc of breaksSnap.docs) {
          const b = bDoc.data() || {};
          if (!b.endAt) {
            const startIso = toIsoOrNull(b.startAt) || now.toISOString();
            const dur = Math.max(1, Math.floor((now.getTime() - new Date(startIso).getTime()) / 60000));
            tx.update(bDoc.ref, { endAt: now, durationMinutes: dur });
            totalBreakMinutes += dur;
          } else {
            totalBreakMinutes += Number(b.durationMinutes || 0);
          }
        }

        const checkInIso = toIsoOrNull(snap.data()?.checkInAt) || now.toISOString();
        const grossMinutes = Math.max(0, Math.floor((now.getTime() - new Date(checkInIso).getTime()) / 60000));
        totalMinutes = Math.max(0, grossMinutes - totalBreakMinutes);

        tx.update(attRef, {
          checkOutAt: now,
          totalMinutes,
          activeBreakId: null,
          updatedAt: serverTimestamp(),
        });
      });
    } catch (err) {
      if (err instanceof Error && err.message === "NO_CHECK_IN") {
        res.status(400).json({ error: "No active check-in found for today." });
        return;
      }
      if (err instanceof Error && err.message === "ALREADY_CHECKED_OUT") {
        res.status(409).json({ error: "You have already checked out for today." });
        return;
      }
      throw err;
    }

    await logAudit(db, req.user!.uid, "attendance.check_out", "attendance", attRef.id, {
      totalMinutes,
    });

    res.json({
      ok: true,
      workDate: today,
      checkOutAt: now.toISOString(),
      totalMinutes,
    });
  });

  // Admin correction (attendance.edit_any)
  router.patch("/:id", requirePermission("attendance.edit_any"), async (req, res) => {
    const id = String(req.params.id);
    const parsed = editAttendanceSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid attendance correction payload." });
      return;
    }

    const attRef = db.collection(COLLECTIONS.attendanceRecords).doc(id);
    const snap = await attRef.get();
    if (!snap.exists) {
      res.status(404).json({ error: "Attendance record not found." });
      return;
    }

    const curr = snap.data() || {};
    const d = parsed.data;
    const nextInIso = d.checkInAt !== undefined ? d.checkInAt : toIsoOrNull(curr.checkInAt);
    const nextOutIso = d.checkOutAt !== undefined ? d.checkOutAt : toIsoOrNull(curr.checkOutAt);

    let totalMinutes = Number(curr.totalMinutes || 0);
    if (nextInIso && nextOutIso) {
      totalMinutes = Math.max(
        0,
        Math.floor((new Date(nextOutIso).getTime() - new Date(nextInIso).getTime()) / 60000)
      );
    }

    const updates: Record<string, unknown> = {
      totalMinutes,
      correctedBy: req.user!.uid,
      updatedAt: serverTimestamp(),
    };
    if (d.status !== undefined) updates.status = d.status;
    if (d.checkInAt !== undefined) updates.checkInAt = d.checkInAt ? new Date(d.checkInAt) : null;
    if (d.checkOutAt !== undefined) updates.checkOutAt = d.checkOutAt ? new Date(d.checkOutAt) : null;
    if (d.note !== undefined) updates.note = d.note;

    await attRef.update(updates);
    await logAudit(db, req.user!.uid, "attendance.corrected", "attendance", id, d);
    res.json({ ok: true });
  });

  return router;
}
