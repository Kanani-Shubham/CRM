import type { DatabaseSync } from "node:sqlite";
import { Router } from "express";
import { z } from "zod";
import { requireAuth, requirePermission } from "../auth.js";
import { logAudit } from "../db.js";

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
  fileUrl: z.string().min(4).max(400),
  version: z.string().max(20).optional().default("1.0"),
});

export function createHrRouter(db: DatabaseSync): Router {
  const router = Router();

  // Page 09: Monthly Attendance History
  router.get("/attendance/history", requirePermission("attendance.self"), (req, res) => {
    const monthParam =
      typeof req.query.month === "string" && /^\d{4}-\d{2}$/.test(req.query.month)
        ? req.query.month
        : new Date().toISOString().slice(0, 7);

    const canViewAll = req.user!.permissions.has("attendance.view_all");
    const requestedUserId = req.query.userId ? Number(req.query.userId) : req.user!.id;

    if (!canViewAll && requestedUserId !== req.user!.id) {
      res.status(403).json({ error: "Employees can view only their own attendance history." });
      return;
    }

    const records = db
      .prepare(
        `SELECT ar.id, ar.work_date, ar.check_in_at, ar.check_out_at, ar.status,
                ar.late_minutes, ar.total_minutes, ar.note
         FROM attendance_records ar
         WHERE ar.user_id = ? AND substr(ar.work_date, 1, 7) = ?
         ORDER BY ar.work_date ASC`
      )
      .all(requestedUserId, monthParam) as Array<{
      id: number;
      work_date: string;
      check_in_at: string | null;
      check_out_at: string | null;
      status: string;
      late_minutes: number;
      total_minutes: number;
      note: string;
    }>;

    const summary = {
      present: records.filter((r) => r.status === "present").length,
      late: records.filter((r) => r.status === "late").length,
      halfDay: records.filter((r) => r.status === "half_day").length,
      absent: records.filter((r) => r.status === "absent").length,
      onLeave: records.filter((r) => r.status === "on_leave").length,
      totalMinutes: records.reduce((acc, r) => acc + r.total_minutes, 0),
    };

    const employees = canViewAll
      ? db
          .prepare(
            `SELECT u.id, ep.full_name, ep.employee_code, ep.designation
             FROM users u
             JOIN employee_profiles ep ON ep.user_id = u.id
             WHERE u.is_active = 1
             ORDER BY ep.employee_code ASC`
          )
          .all()
      : [];

    res.json({
      month: monthParam,
      targetUserId: requestedUserId,
      records,
      summary,
      employees,
      canViewAll,
    });
  });

  // Page 10: Leave Management
  router.get("/leaves", requirePermission("leaves.self"), (req, res) => {
    const canApprove = req.user!.permissions.has("leaves.approve");

    const myRequests = db
      .prepare(
        `SELECT lr.*, rev.full_name as reviewer_name
         FROM leave_requests lr
         LEFT JOIN employee_profiles rev ON rev.user_id = lr.reviewed_by
         WHERE lr.user_id = ?
         ORDER BY lr.created_at DESC`
      )
      .all(req.user!.id);

    const teamRequests = canApprove
      ? db
          .prepare(
            `SELECT lr.*, ep.full_name, ep.designation, ep.employee_code,
                    COALESCE(d.name, 'Unassigned') as department_name,
                    rev.full_name as reviewer_name
             FROM leave_requests lr
             JOIN employee_profiles ep ON ep.user_id = lr.user_id
             LEFT JOIN departments d ON d.id = ep.department_id
             LEFT JOIN employee_profiles rev ON rev.user_id = lr.reviewed_by
             ORDER BY CASE lr.status WHEN 'pending' THEN 0 ELSE 1 END, lr.created_at DESC`
          )
          .all()
      : null;

    res.json({ myRequests, teamRequests, canApprove });
  });

  router.post("/leaves", requirePermission("leaves.self"), (req, res) => {
    const parsed = leaveRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid leave request" });
      return;
    }

    const d = parsed.data;
    const start = new Date(`${d.startDate}T00:00:00`);
    const end = new Date(`${d.endDate}T00:00:00`);
    if (end.getTime() < start.getTime()) {
      res.status(400).json({ error: "End date must be on or after start date." });
      return;
    }
    const daysCount = Math.floor((end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000)) + 1;

    const insert = db
      .prepare(
        `INSERT INTO leave_requests (user_id, leave_type, start_date, end_date, days_count, reason, status, is_demo)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', 0)`
      )
      .run(req.user!.id, d.leaveType.trim(), d.startDate, d.endDate, daysCount, d.reason.trim());

    const leaveId = Number(insert.lastInsertRowid);

    // Notify Admins
    const admins = db
      .prepare(
        `SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id WHERE r.slug = 'admin' AND u.is_active = 1`
      )
      .all() as Array<{ id: number }>;
    for (const adm of admins) {
      if (adm.id !== req.user!.id) {
        db.prepare(
          `INSERT INTO notifications (user_id, type, title, body, link, is_read, is_demo)
           VALUES (?, 'leave_request', 'New leave request', ?, '/leaves', 0, 0)`
        ).run(
          adm.id,
          `${req.user!.profile.fullName} requested ${daysCount} day(s) of ${d.leaveType}.`
        );
      }
    }

    logAudit(db, req.user!.id, "leave.submitted", "leave_request", leaveId, {
      leaveType: d.leaveType,
      daysCount,
    });

    res.status(201).json({ id: leaveId, daysCount });
  });

  // Page 11: Unified Holidays & Calendar
  router.get("/calendar", requireAuth, (req, res) => {
    const monthParam =
      typeof req.query.month === "string" && /^\d{4}-\d{2}$/.test(req.query.month)
        ? req.query.month
        : new Date().toISOString().slice(0, 7);

    const holidays = db
      .prepare(`SELECT id, title, holiday_date, type, description FROM holidays ORDER BY holiday_date ASC`)
      .all();

    const canSeeLeaveDetails = req.user!.permissions.has("leaves.approve");
    const approvedLeavesRaw = db
      .prepare(
        `SELECT lr.id, lr.user_id, lr.start_date, lr.end_date, lr.leave_type, ep.full_name, ep.designation
         FROM leave_requests lr
         JOIN employee_profiles ep ON ep.user_id = lr.user_id
         WHERE lr.status = 'approved'
         ORDER BY lr.start_date ASC`
      )
      .all() as Array<{
      id: number;
      user_id: number;
      start_date: string;
      end_date: string;
      leave_type: string;
      full_name: string;
      designation: string;
    }>;

    const approvedLeaves = approvedLeavesRaw.map((l) => ({
      id: l.id,
      start_date: l.start_date,
      end_date: l.end_date,
      leave_type: canSeeLeaveDetails || l.user_id === req.user!.id ? l.leave_type : "On Leave",
      full_name: l.full_name,
      designation: l.designation,
    }));

    const projectDeadlines = db
      .prepare(
        `SELECT id, name, client_name, deadline, status
         FROM projects
         WHERE status != 'completed'
         ORDER BY deadline ASC`
      )
      .all();

    const events = db
      .prepare(
        `SELECT te.id, te.title, te.event_date, te.event_time, te.category, te.description,
                ep.full_name as created_by_name
         FROM team_events te
         LEFT JOIN employee_profiles ep ON ep.user_id = te.created_by
         ORDER BY te.event_date ASC`
      )
      .all();

    res.json({
      month: monthParam,
      holidays,
      approvedLeaves,
      projectDeadlines,
      events,
      canManage: req.user!.permissions.has("settings.manage") || req.user!.permissions.has("projects.manage"),
    });
  });

  router.post("/holidays", requirePermission("settings.manage"), (req, res) => {
    const parsed = holidaySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid holiday" });
      return;
    }
    const d = parsed.data;
    const insert = db
      .prepare(
        `INSERT INTO holidays (title, holiday_date, type, description, is_demo) VALUES (?, ?, ?, ?, 0)`
      )
      .run(d.title.trim(), d.holidayDate, d.type, d.description);
    logAudit(db, req.user!.id, "holiday.created", "holiday", Number(insert.lastInsertRowid), d);
    res.status(201).json({ id: Number(insert.lastInsertRowid) });
  });

  router.post("/events", requireAuth, (req, res) => {
    if (!req.user!.permissions.has("projects.manage") && !req.user!.permissions.has("settings.manage")) {
      res.status(403).json({ error: "Permission denied" });
      return;
    }
    const parsed = eventSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid event" });
      return;
    }
    const d = parsed.data;
    const insert = db
      .prepare(
        `INSERT INTO team_events (title, event_date, event_time, category, description, created_by, is_demo)
         VALUES (?, ?, ?, ?, ?, ?, 0)`
      )
      .run(d.title.trim(), d.eventDate, d.eventTime, d.category, d.description, req.user!.id);
    res.status(201).json({ id: Number(insert.lastInsertRowid) });
  });

  // Page 12: HR Documents & Policies + Acknowledgements
  router.get("/hr-documents", requireAuth, (req, res) => {
    const canManage = req.user!.permissions.has("employees.manage");
    const docs = db
      .prepare(
        `SELECT hd.id, hd.title, hd.category, hd.description, hd.access_level, hd.file_url,
                hd.version, hd.created_at, ep.full_name as uploaded_by_name,
                EXISTS(
                  SELECT 1 FROM hr_document_acknowledgements ack
                  WHERE ack.document_id = hd.id AND ack.user_id = ?
                ) as is_acknowledged,
                (SELECT COUNT(*) FROM hr_document_acknowledgements ack WHERE ack.document_id = hd.id) as ack_count
         FROM hr_documents hd
         LEFT JOIN employee_profiles ep ON ep.user_id = hd.uploaded_by
         WHERE hd.access_level = 'all'
            OR (? = 1 AND hd.access_level = 'manager_only')
            OR (hd.access_level = 'owner_only' AND hd.owner_user_id = ?)
         ORDER BY hd.created_at DESC`
      )
      .all(req.user!.id, canManage ? 1 : 0, req.user!.id) as Array<Record<string, unknown>>;

    res.json({
      documents: docs.map((d) => ({
        ...d,
        isAcknowledged: d.is_acknowledged === 1,
      })),
      canManage,
    });
  });

  router.post("/hr-documents", requirePermission("employees.manage"), (req, res) => {
    const parsed = hrDocSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid document" });
      return;
    }
    const d = parsed.data;
    const insert = db
      .prepare(
        `INSERT INTO hr_documents (title, category, description, access_level, file_url, version, uploaded_by, is_demo)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0)`
      )
      .run(
        d.title.trim(),
        d.category.trim(),
        d.description,
        d.accessLevel,
        d.fileUrl.trim(),
        d.version,
        req.user!.id
      );
    logAudit(db, req.user!.id, "hr_document.created", "hr_document", Number(insert.lastInsertRowid), {
      title: d.title,
    });
    res.status(201).json({ id: Number(insert.lastInsertRowid) });
  });

  router.post("/hr-documents/:id/acknowledge", requireAuth, (req, res) => {
    const docId = Number(req.params.id);
    const doc = db.prepare(`SELECT id FROM hr_documents WHERE id = ?`).get(docId);
    if (!doc) {
      res.status(404).json({ error: "Document not found" });
      return;
    }
    db.prepare(
      `INSERT OR IGNORE INTO hr_document_acknowledgements (document_id, user_id) VALUES (?, ?)`
    ).run(docId, req.user!.id);
    logAudit(db, req.user!.id, "hr_document.acknowledged", "hr_document", docId);
    res.json({ ok: true });
  });

  return router;
}
