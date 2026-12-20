import type { DatabaseSync } from "node:sqlite";
import { Router } from "express";
import { z } from "zod";
import { requireAuth, requirePermission } from "../auth.js";
import { logAudit } from "../db.js";

const taskStatusSchema = z.object({
  status: z.enum(["todo", "in_progress", "under_review", "revision_required", "completed"]),
});

const leaveDecisionSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  remarks: z.string().max(400).optional().default(""),
});

export function createMiscRouter(db: DatabaseSync): Router {
  const router = Router();

  // Notifications
  router.get("/notifications", requireAuth, (req, res) => {
    const items = db
      .prepare(
        `SELECT id, type, title, body, link, is_read, created_at
         FROM notifications
         WHERE user_id = ?
         ORDER BY created_at DESC, id DESC
         LIMIT 50`
      )
      .all(req.user!.id) as Array<{
      id: number;
      type: string;
      title: string;
      body: string;
      link: string;
      is_read: number;
      created_at: string;
    }>;

    res.json({
      notifications: items.map((n) => ({ ...n, isRead: n.is_read === 1 })),
      unreadCount: items.filter((n) => n.is_read === 0).length,
    });
  });

  router.patch("/notifications/:id/read", requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const result = db
      .prepare(`UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?`)
      .run(id, req.user!.id);
    if (result.changes === 0) {
      res.status(404).json({ error: "Notification not found" });
      return;
    }
    res.json({ ok: true });
  });

  router.post("/notifications/read-all", requireAuth, (req, res) => {
    db.prepare(`UPDATE notifications SET is_read = 1 WHERE user_id = ?`).run(req.user!.id);
    res.json({ ok: true });
  });

  // Global search (permission-scoped)
  router.get("/search", requireAuth, (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (!q) {
      res.json({ employees: [], tasks: [], projects: [] });
      return;
    }
    const like = `%${q}%`;
    const canManageEmployees = req.user!.permissions.has("employees.manage");
    const canManageTasks = req.user!.permissions.has("tasks.manage_all");
    const canManageProjects = req.user!.permissions.has("projects.manage");

    const employees = db
      .prepare(
        `SELECT u.id, ep.full_name, ep.designation, ep.employee_code, COALESCE(d.name, 'Unassigned') as department_name
         FROM users u
         JOIN employee_profiles ep ON ep.user_id = u.id
         LEFT JOIN departments d ON d.id = ep.department_id
         WHERE (u.is_active = 1 OR ? = 1)
           AND (ep.full_name LIKE ? OR ep.designation LIKE ? OR ep.employee_code LIKE ?)
         LIMIT 6`
      )
      .all(canManageEmployees ? 1 : 0, like, like, like);

    const tasks = db
      .prepare(
        `SELECT t.id, t.title, t.status, p.name as project_name
         FROM tasks t
         LEFT JOIN projects p ON p.id = t.project_id
         WHERE (? = 1 OR t.assignee_id = ?)
           AND t.title LIKE ?
         LIMIT 6`
      )
      .all(canManageTasks ? 1 : 0, req.user!.id, like);

    const projects = db
      .prepare(
        `SELECT DISTINCT p.id, p.name, p.client_name, p.status
         FROM projects p
         LEFT JOIN project_members pm ON pm.project_id = p.id
         WHERE (? = 1 OR pm.user_id = ?)
           AND (p.name LIKE ? OR p.client_name LIKE ?)
         LIMIT 6`
      )
      .all(canManageProjects ? 1 : 0, req.user!.id, like, like);

    res.json({ employees, tasks, projects });
  });

  // Settings & Reference Metadata (departments + RBAC matrix for Admin)
  router.get("/settings/meta", requireAuth, (req, res) => {
    const departments = db
      .prepare(`SELECT id, name, description FROM departments ORDER BY name ASC`)
      .all();

    const roles = db
      .prepare(`SELECT id, slug, name, description FROM roles ORDER BY id ASC`)
      .all() as Array<{ id: number; slug: string; name: string; description: string }>;

    const canManageSettings = req.user!.permissions.has("settings.manage");
    const canViewAudit = req.user!.permissions.has("audit.view");

    const permissionsMatrix = canManageSettings
      ? roles.map((r) => ({
          ...r,
          permissions: db
            .prepare(
              `SELECT p.key, p.category, p.description
               FROM role_permissions rp
               JOIN permissions p ON p.id = rp.permission_id
               WHERE rp.role_id = ?
               ORDER BY p.category, p.key`
            )
            .all(r.id),
        }))
      : null;

    const auditLogs = canViewAudit
      ? db
          .prepare(
            `SELECT al.id, al.action, al.target_type, al.target_id, al.details_json, al.created_at,
                    ep.full_name as actor_name
             FROM audit_logs al
             LEFT JOIN employee_profiles ep ON ep.user_id = al.actor_user_id
             ORDER BY al.id DESC
             LIMIT 30`
          )
          .all()
      : null;

    const settingsRows = db.prepare(`SELECT key, value FROM company_settings`).all() as Array<{
      key: string;
      value: string;
    }>;
    const companySettings = Object.fromEntries(settingsRows.map((s) => [s.key, s.value]));

    const allPermissions = canManageSettings
      ? db.prepare(`SELECT key, category, description FROM permissions ORDER BY category, key`).all()
      : null;

    res.json({
      departments,
      roles,
      companySettings,
      permissionsMatrix,
      allPermissions,
      auditLogs,
    });
  });

  // Update task status (strictly own tasks OR tasks.manage_all)
  router.patch("/tasks/:id/status", requireAuth, (req, res) => {
    const taskId = Number(req.params.id);
    const parsed = taskStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid task status" });
      return;
    }

    const task = db
      .prepare(`SELECT id, assignee_id, title, status FROM tasks WHERE id = ?`)
      .get(taskId) as
      | { id: number; assignee_id: number | null; title: string; status: string }
      | undefined;

    if (!task) {
      res.status(404).json({ error: "Task not found" });
      return;
    }

    const canManageAll = req.user!.permissions.has("tasks.manage_all");
    if (!canManageAll && task.assignee_id !== req.user!.id) {
      res.status(403).json({ error: "Employees cannot change another employee's tasks." });
      return;
    }

    const nextStatus = parsed.data.status;
    const completedAt = nextStatus === "completed" ? new Date().toISOString() : null;
    db.prepare(
      `UPDATE tasks SET status = ?, completed_at = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(nextStatus, completedAt, taskId);

    logAudit(db, req.user!.id, "task.status_updated", "task", taskId, {
      from: task.status,
      to: nextStatus,
    });

    res.json({ ok: true, status: nextStatus });
  });

  // Leave approval / rejection from Manager Dashboard
  router.post("/leaves/:id/decision", requirePermission("leaves.approve"), (req, res) => {
    const leaveId = Number(req.params.id);
    const parsed = leaveDecisionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid leave decision payload" });
      return;
    }

    const leave = db
      .prepare(`SELECT id, user_id, status, leave_type, start_date, end_date FROM leave_requests WHERE id = ?`)
      .get(leaveId) as
      | {
          id: number;
          user_id: number;
          status: string;
          leave_type: string;
          start_date: string;
          end_date: string;
        }
      | undefined;

    if (!leave) {
      res.status(404).json({ error: "Leave request not found" });
      return;
    }

    if (leave.status !== "pending") {
      res.status(409).json({ error: "Leave request has already been reviewed." });
      return;
    }

    db.prepare(
      `UPDATE leave_requests
       SET status = ?, reviewed_by = ?, reviewer_remarks = ?, reviewed_at = datetime('now')
       WHERE id = ?`
    ).run(parsed.data.decision, req.user!.id, parsed.data.remarks, leaveId);

    db.prepare(
      `INSERT INTO notifications (user_id, type, title, body, link, is_read, is_demo)
       VALUES (?, 'leave_decision', ?, ?, '/', 0, 0)`
    ).run(
      leave.user_id,
      `Leave request ${parsed.data.decision}`,
      `Your ${leave.leave_type} (${leave.start_date} to ${leave.end_date}) was ${parsed.data.decision}.${
        parsed.data.remarks ? ` Remarks: ${parsed.data.remarks}` : ""
      }`
    );

    logAudit(db, req.user!.id, `leave.${parsed.data.decision}`, "leave_request", leaveId, {
      remarks: parsed.data.remarks,
    });

    res.json({ ok: true, status: parsed.data.decision });
  });

  return router;
}
