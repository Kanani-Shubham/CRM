import type { DatabaseSync } from "node:sqlite";
import { Router } from "express";
import { z } from "zod";
import { requirePermission } from "../auth.js";
import { logAudit } from "../db.js";

function getSettingInt(db: DatabaseSync, key: string, fallback: number): number {
  const row = db.prepare(`SELECT value FROM company_settings WHERE key = ?`).get(key) as
    | { value: string }
    | undefined;
  const parsed = row ? Number(row.value) : NaN;
  return Number.isFinite(parsed) ? parsed : fallback;
}

const editAttendanceSchema = z.object({
  status: z.enum(["present", "late", "half_day", "absent", "on_leave"]).optional(),
  checkInAt: z.string().nullable().optional(),
  checkOutAt: z.string().nullable().optional(),
  note: z.string().max(400).optional(),
});

export function createAttendanceRouter(db: DatabaseSync): Router {
  const router = Router();

  // Current day attendance state + recent history + breaks (and team overview if attendance.view_all)
  router.get("/overview", requirePermission("attendance.self"), (req, res) => {
    const now = new Date();
    const today = now.toISOString().slice(0, 10);

    const todayRecord = db
      .prepare(
        `SELECT id, work_date, check_in_at, check_out_at, status, late_minutes, total_minutes, note
         FROM attendance_records
         WHERE user_id = ? AND work_date = ?`
      )
      .get(req.user!.id, today) as
      | {
          id: number;
          work_date: string;
          check_in_at: string | null;
          check_out_at: string | null;
          status: string;
          late_minutes: number;
          total_minutes: number;
          note: string;
        }
      | undefined;

    const breaks = todayRecord
      ? (db
          .prepare(
            `SELECT id, start_at, end_at, duration_minutes
             FROM attendance_breaks
             WHERE attendance_id = ?
             ORDER BY id ASC`
          )
          .all(todayRecord.id) as Array<{
          id: number;
          start_at: string;
          end_at: string | null;
          duration_minutes: number;
        }>)
      : [];

    const activeBreak = breaks.find((b) => !b.end_at) ?? null;
    const completedBreakMinutes = breaks.reduce((acc, b) => acc + b.duration_minutes, 0);
    const activeBreakMinutes = activeBreak
      ? Math.max(0, Math.floor((now.getTime() - new Date(activeBreak.start_at).getTime()) / 60000))
      : 0;
    const totalBreakMinutes = completedBreakMinutes + activeBreakMinutes;

    let liveWorkedMinutes = todayRecord?.total_minutes ?? 0;
    if (todayRecord?.check_in_at && !todayRecord.check_out_at) {
      const elapsed = Math.max(
        0,
        Math.floor((now.getTime() - new Date(todayRecord.check_in_at).getTime()) / 60000)
      );
      liveWorkedMinutes = Math.max(0, elapsed - totalBreakMinutes);
    }

    const history = db
      .prepare(
        `SELECT ar.id, ar.work_date, ar.check_in_at, ar.check_out_at, ar.status,
                ar.late_minutes, ar.total_minutes, ar.note,
                COALESCE((SELECT SUM(ab.duration_minutes) FROM attendance_breaks ab WHERE ab.attendance_id = ar.id), 0) as break_minutes
         FROM attendance_records ar
         WHERE ar.user_id = ?
         ORDER BY ar.work_date DESC
         LIMIT 15`
      )
      .all(req.user!.id);

    const canViewAll = req.user!.permissions.has("attendance.view_all");
    const teamToday = canViewAll
      ? db
          .prepare(
            `SELECT u.id as user_id, ep.full_name, ep.designation, ep.employee_code,
                    COALESCE(d.name, 'Unassigned') as department_name,
                    ar.id as record_id, ar.status, ar.check_in_at, ar.check_out_at, ar.late_minutes, ar.total_minutes
             FROM users u
             JOIN employee_profiles ep ON ep.user_id = u.id
             LEFT JOIN departments d ON d.id = ep.department_id
             LEFT JOIN attendance_records ar ON ar.user_id = u.id AND ar.work_date = ?
             WHERE u.is_active = 1
             ORDER BY ep.employee_code ASC`
          )
          .all(today)
      : null;

    res.json({
      serverNow: now.toISOString(),
      today,
      shiftConfig: {
        startHour: getSettingInt(db, "work_start_hour", 10),
        startMinute: getSettingInt(db, "work_start_minute", 0),
        graceMinutes: getSettingInt(db, "late_grace_minutes", 15),
      },
      todayRecord: todayRecord
        ? {
            ...todayRecord,
            liveWorkedMinutes,
            totalBreakMinutes,
            activeBreak,
            breaks,
          }
        : null,
      history,
      teamToday,
      canEditAny: req.user!.permissions.has("attendance.edit_any"),
    });
  });

  router.post("/check-in", requirePermission("attendance.self"), (req, res) => {
    const now = new Date();
    const today = now.toISOString().slice(0, 10);

    const existing = db
      .prepare(`SELECT id, check_in_at, check_out_at FROM attendance_records WHERE user_id = ? AND work_date = ?`)
      .get(req.user!.id, today) as
      | { id: number; check_in_at: string | null; check_out_at: string | null }
      | undefined;

    if (existing?.check_in_at) {
      res.status(409).json({ error: "You have already checked in today." });
      return;
    }

    const startHour = getSettingInt(db, "work_start_hour", 10);
    const startMinute = getSettingInt(db, "work_start_minute", 0);
    const graceMinutes = getSettingInt(db, "late_grace_minutes", 15);

    const shiftStart = new Date(now);
    shiftStart.setHours(startHour, startMinute, 0, 0);
    const diffMinutes = Math.floor((now.getTime() - shiftStart.getTime()) / 60000);
    const isLate = diffMinutes > graceMinutes;
    const lateMinutes = isLate ? diffMinutes : 0;
    const status = isLate ? "late" : "present";

    if (existing) {
      db.prepare(
        `UPDATE attendance_records
         SET check_in_at = ?, status = ?, late_minutes = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(now.toISOString(), status, lateMinutes, existing.id);
    } else {
      db.prepare(
        `INSERT INTO attendance_records (user_id, work_date, check_in_at, status, late_minutes, total_minutes, is_demo)
         VALUES (?, ?, ?, ?, ?, 0, 0)`
      ).run(req.user!.id, today, now.toISOString(), status, lateMinutes);
    }

    logAudit(db, req.user!.id, "attendance.check_in", "attendance", today, {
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

  // Start break (server timestamp)
  router.post("/break/start", requirePermission("attendance.self"), (req, res) => {
    const now = new Date();
    const today = now.toISOString().slice(0, 10);

    const existing = db
      .prepare(`SELECT id, check_in_at, check_out_at FROM attendance_records WHERE user_id = ? AND work_date = ?`)
      .get(req.user!.id, today) as
      | { id: number; check_in_at: string | null; check_out_at: string | null }
      | undefined;

    if (!existing?.check_in_at || existing.check_out_at) {
      res.status(400).json({ error: "You must be actively checked in to start a break." });
      return;
    }

    const openBreak = db
      .prepare(`SELECT id FROM attendance_breaks WHERE attendance_id = ? AND end_at IS NULL`)
      .get(existing.id);
    if (openBreak) {
      res.status(409).json({ error: "A break is already in progress." });
      return;
    }

    const insert = db
      .prepare(`INSERT INTO attendance_breaks (attendance_id, start_at) VALUES (?, ?)`)
      .run(existing.id, now.toISOString());

    res.json({ ok: true, id: Number(insert.lastInsertRowid), startAt: now.toISOString() });
  });

  // End break (server timestamp)
  router.post("/break/end", requirePermission("attendance.self"), (req, res) => {
    const now = new Date();
    const today = now.toISOString().slice(0, 10);

    const existing = db
      .prepare(`SELECT id FROM attendance_records WHERE user_id = ? AND work_date = ?`)
      .get(req.user!.id, today) as { id: number } | undefined;

    if (!existing) {
      res.status(400).json({ error: "No attendance session found for today." });
      return;
    }

    const openBreak = db
      .prepare(`SELECT id, start_at FROM attendance_breaks WHERE attendance_id = ? AND end_at IS NULL`)
      .get(existing.id) as { id: number; start_at: string } | undefined;

    if (!openBreak) {
      res.status(400).json({ error: "No active break found." });
      return;
    }

    const durationMinutes = Math.max(
      1,
      Math.floor((now.getTime() - new Date(openBreak.start_at).getTime()) / 60000)
    );

    db.prepare(`UPDATE attendance_breaks SET end_at = ?, duration_minutes = ? WHERE id = ?`).run(
      now.toISOString(),
      durationMinutes,
      openBreak.id
    );

    res.json({ ok: true, endAt: now.toISOString(), durationMinutes });
  });

  router.post("/check-out", requirePermission("attendance.self"), (req, res) => {
    const now = new Date();
    const today = now.toISOString().slice(0, 10);

    const existing = db
      .prepare(`SELECT id, check_in_at, check_out_at FROM attendance_records WHERE user_id = ? AND work_date = ?`)
      .get(req.user!.id, today) as
      | { id: number; check_in_at: string | null; check_out_at: string | null }
      | undefined;

    if (!existing || !existing.check_in_at) {
      res.status(400).json({ error: "No active check-in found for today." });
      return;
    }

    if (existing.check_out_at) {
      res.status(409).json({ error: "You have already checked out for today." });
      return;
    }

    // Automatically close any open break on check-out
    const openBreak = db
      .prepare(`SELECT id, start_at FROM attendance_breaks WHERE attendance_id = ? AND end_at IS NULL`)
      .get(existing.id) as { id: number; start_at: string } | undefined;
    if (openBreak) {
      const breakDur = Math.max(
        1,
        Math.floor((now.getTime() - new Date(openBreak.start_at).getTime()) / 60000)
      );
      db.prepare(`UPDATE attendance_breaks SET end_at = ?, duration_minutes = ? WHERE id = ?`).run(
        now.toISOString(),
        breakDur,
        openBreak.id
      );
    }

    const breakSumRow = db
      .prepare(
        `SELECT COALESCE(SUM(duration_minutes), 0) as total_break FROM attendance_breaks WHERE attendance_id = ?`
      )
      .get(existing.id) as { total_break: number };

    const grossMinutes = Math.max(
      0,
      Math.floor((now.getTime() - new Date(existing.check_in_at).getTime()) / 60000)
    );
    const totalMinutes = Math.max(0, grossMinutes - breakSumRow.total_break);

    db.prepare(
      `UPDATE attendance_records
       SET check_out_at = ?, total_minutes = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(now.toISOString(), totalMinutes, existing.id);

    logAudit(db, req.user!.id, "attendance.check_out", "attendance", existing.id, {
      totalMinutes,
    });

    res.json({
      ok: true,
      workDate: today,
      checkOutAt: now.toISOString(),
      totalMinutes,
    });
  });

  // Strict server-side RBAC: only Admin with attendance.edit_any can correct attendance records
  router.patch("/:id", requirePermission("attendance.edit_any"), (req, res) => {
    const id = Number(req.params.id);
    const parsed = editAttendanceSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid attendance correction payload" });
      return;
    }

    const row = db
      .prepare(`SELECT id, check_in_at, check_out_at FROM attendance_records WHERE id = ?`)
      .get(id) as
      | { id: number; check_in_at: string | null; check_out_at: string | null }
      | undefined;
    if (!row) {
      res.status(404).json({ error: "Attendance record not found" });
      return;
    }

    const d = parsed.data;
    const nextIn = d.checkInAt !== undefined ? d.checkInAt : row.check_in_at;
    const nextOut = d.checkOutAt !== undefined ? d.checkOutAt : row.check_out_at;
    let totalMinutes = 0;
    if (nextIn && nextOut) {
      totalMinutes = Math.max(
        0,
        Math.floor((new Date(nextOut).getTime() - new Date(nextIn).getTime()) / 60000)
      );
    }

    db.prepare(
      `UPDATE attendance_records
       SET status = COALESCE(?, status),
           check_in_at = ?,
           check_out_at = ?,
           total_minutes = ?,
           note = COALESCE(?, note),
           corrected_by = ?,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(d.status ?? null, nextIn, nextOut, totalMinutes, d.note ?? null, req.user!.id, id);

    logAudit(db, req.user!.id, "attendance.corrected", "attendance", id, d);
    res.json({ ok: true });
  });

  return router;
}
