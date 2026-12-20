import type { DatabaseSync } from "node:sqlite";
import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../auth.js";
import { logAudit } from "../db.js";

const createTaskSchema = z.object({
  title: z.string().min(2).max(160),
  description: z.string().max(1500).optional().default(""),
  projectId: z.number().int().positive().nullable().optional(),
  assigneeId: z.number().int().positive().nullable().optional(),
  priority: z.enum(["low", "medium", "high", "urgent"]).optional().default("medium"),
  status: z
    .enum(["todo", "in_progress", "under_review", "revision_required", "completed"])
    .optional()
    .default("todo"),
  startDate: z.string().nullable().optional(),
  dueDate: z.string().nullable().optional(),
  rawFootageLink: z.string().max(400).optional().default(""),
  referenceVideoLink: z.string().max(400).optional().default(""),
  scriptLink: z.string().max(400).optional().default(""),
  aspectRatio: z.string().max(40).optional().default(""),
  exportFormat: z.string().max(80).optional().default(""),
  clientFeedback: z.string().max(1000).optional().default(""),
  finalDeliveryLink: z.string().max(400).optional().default(""),
});

const commentSchema = z.object({
  body: z.string().min(1).max(1000),
});

const updateTaskDetailsSchema = z.object({
  rawFootageLink: z.string().max(400).optional(),
  referenceVideoLink: z.string().max(400).optional(),
  scriptLink: z.string().max(400).optional(),
  aspectRatio: z.string().max(40).optional(),
  exportFormat: z.string().max(80).optional(),
  clientFeedback: z.string().max(1000).optional(),
  finalDeliveryLink: z.string().max(400).optional(),
  description: z.string().max(1500).optional(),
  priority: z.enum(["low", "medium", "high", "urgent"]).optional(),
  dueDate: z.string().nullable().optional(),
});

const checklistCreateSchema = z.object({
  label: z.string().min(1).max(200),
});

export function createTasksRouter(db: DatabaseSync): Router {
  const router = Router();

  // List tasks (Admin/Manager see all; Employees see ONLY their own assigned tasks)
  router.get("/", requireAuth, (req, res) => {
    const canManageAll = req.user!.permissions.has("tasks.manage_all");
    const canManageProjects = req.user!.permissions.has("projects.manage");
    const projectId = req.query.projectId ? Number(req.query.projectId) : null;
    const assigneeId = req.query.assigneeId ? Number(req.query.assigneeId) : null;

    const rows = db
      .prepare(
        `SELECT t.id, t.project_id, t.title, t.description, t.assignee_id, t.created_by,
                t.priority, t.status, t.start_date, t.due_date, t.completed_at,
                t.raw_footage_link, t.reference_video_link, t.script_link,
                t.aspect_ratio, t.export_format, t.client_feedback, t.final_delivery_link,
                t.created_at, t.updated_at,
                p.name as project_name, p.client_name,
                ep.full_name as assignee_name, ep.designation as assignee_designation,
                COALESCE(d.name, 'Unassigned') as assignee_department
         FROM tasks t
         LEFT JOIN projects p ON p.id = t.project_id
         LEFT JOIN employee_profiles ep ON ep.user_id = t.assignee_id
         LEFT JOIN departments d ON d.id = ep.department_id
         ORDER BY
           CASE t.priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 3 ELSE 4 END,
           CASE WHEN t.due_date IS NULL THEN 1 ELSE 0 END,
           t.due_date ASC,
           t.id DESC`
      )
      .all() as Array<{
      id: number;
      project_id: number | null;
      title: string;
      description: string;
      assignee_id: number | null;
      created_by: number | null;
      priority: string;
      status: string;
      start_date: string | null;
      due_date: string | null;
      completed_at: string | null;
      raw_footage_link: string;
      reference_video_link: string;
      script_link: string;
      aspect_ratio: string;
      export_format: string;
      client_feedback: string;
      final_delivery_link: string;
      created_at: string;
      updated_at: string;
      project_name: string | null;
      client_name: string | null;
      assignee_name: string | null;
      assignee_designation: string | null;
      assignee_department: string;
    }>;

    const visible = rows.filter((t) => {
      if (projectId && t.project_id !== projectId) return false;
      if (assigneeId && t.assignee_id !== assigneeId) return false;
      if (canManageAll) return true;
      return t.assignee_id === req.user!.id;
    });

    const tasks = visible.map((t) => ({
      ...t,
      canEditStatus: canManageAll || t.assignee_id === req.user!.id,
    }));

    const projects = canManageProjects
      ? db.prepare(`SELECT id, name, client_name FROM projects ORDER BY name ASC`).all()
      : db
          .prepare(
            `SELECT DISTINCT p.id, p.name, p.client_name
             FROM projects p
             LEFT JOIN project_members pm ON pm.project_id = p.id
             WHERE pm.user_id = ? OR p.manager_id = ?
             ORDER BY p.name ASC`
          )
          .all(req.user!.id, req.user!.id);

    const assignees = canManageAll
      ? db
          .prepare(
            `SELECT u.id, ep.full_name, ep.designation, COALESCE(d.name, 'Unassigned') as department_name
             FROM users u
             JOIN employee_profiles ep ON ep.user_id = u.id
             LEFT JOIN departments d ON d.id = ep.department_id
             WHERE u.is_active = 1
             ORDER BY ep.full_name ASC`
          )
          .all()
      : [];

    res.json({ tasks, projects, assignees, canManageAll });
  });

  // Get single task + comments
  router.get("/:id", requireAuth, (req, res) => {
    const taskId = Number(req.params.id);
    const task = db
      .prepare(
        `SELECT t.*, p.name as project_name, ep.full_name as assignee_name, ep.designation as assignee_designation
         FROM tasks t
         LEFT JOIN projects p ON p.id = t.project_id
         LEFT JOIN employee_profiles ep ON ep.user_id = t.assignee_id
         WHERE t.id = ?`
      )
      .get(taskId) as
      | (Record<string, unknown> & { assignee_id: number | null; project_id: number | null })
      | undefined;

    if (!task) {
      res.status(404).json({ error: "Task not found" });
      return;
    }

    const canManageAll = req.user!.permissions.has("tasks.manage_all");

    if (!canManageAll && task.assignee_id !== req.user!.id) {
      res.status(403).json({ error: "Access restricted to your assigned tasks." });
      return;
    }

    const comments = db
      .prepare(
        `SELECT tc.id, tc.body, tc.created_at, ep.full_name as author_name, ep.designation as author_designation
         FROM task_comments tc
         JOIN employee_profiles ep ON ep.user_id = tc.user_id
         WHERE tc.task_id = ?
         ORDER BY tc.created_at ASC`
      )
      .all(taskId);

    const checklists = db
      .prepare(`SELECT id, label, is_done FROM task_checklists WHERE task_id = ? ORDER BY id ASC`)
      .all(taskId);

    const activity = db
      .prepare(
        `SELECT al.id, al.action, al.details_json, al.created_at, ep.full_name as actor_name
         FROM audit_logs al
         LEFT JOIN employee_profiles ep ON ep.user_id = al.actor_user_id
         WHERE al.target_type = 'task' AND al.target_id = ?
         ORDER BY al.id DESC
         LIMIT 20`
      )
      .all(String(taskId));

    res.json({
      task: {
        ...task,
        canEditStatus: canManageAll || task.assignee_id === req.user!.id,
      },
      comments,
      checklists,
      activity,
    });
  });

  // Create task (tasks.manage_all only)
  router.post("/", requireAuth, (req, res) => {
    if (!req.user!.permissions.has("tasks.manage_all")) {
      res.status(403).json({ error: "Only Admins or Managers can create and assign tasks." });
      return;
    }

    const parsed = createTaskSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid task payload" });
      return;
    }

    const d = parsed.data;
    const insert = db
      .prepare(
        `INSERT INTO tasks (
          project_id, title, description, assignee_id, created_by, priority, status,
          start_date, due_date, raw_footage_link, reference_video_link, script_link,
          aspect_ratio, export_format, client_feedback, final_delivery_link, is_demo
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
      )
      .run(
        d.projectId ?? null,
        d.title.trim(),
        d.description,
        d.assigneeId ?? null,
        req.user!.id,
        d.priority,
        d.status,
        d.startDate ?? null,
        d.dueDate ?? null,
        d.rawFootageLink,
        d.referenceVideoLink,
        d.scriptLink,
        d.aspectRatio,
        d.exportFormat,
        d.clientFeedback,
        d.finalDeliveryLink
      );

    const taskId = Number(insert.lastInsertRowid);
    if (d.assigneeId && d.assigneeId !== req.user!.id) {
      db.prepare(
        `INSERT INTO notifications (user_id, type, title, body, link, is_read, is_demo)
         VALUES (?, 'task_assigned', 'New task assigned', ?, '/tasks', 0, 0)`
      ).run(d.assigneeId, `You were assigned "${d.title.trim()}".`);
    }

    logAudit(db, req.user!.id, "task.created", "task", taskId, {
      title: d.title,
      assigneeId: d.assigneeId,
    });

    res.status(201).json({ id: taskId });
  });

  // Add comment to task
  router.post("/:id/comments", requireAuth, (req, res) => {
    const taskId = Number(req.params.id);
    const parsed = commentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Comment cannot be empty." });
      return;
    }

    const task = db
      .prepare(`SELECT id, assignee_id, project_id FROM tasks WHERE id = ?`)
      .get(taskId) as { id: number; assignee_id: number | null; project_id: number | null } | undefined;

    if (!task) {
      res.status(404).json({ error: "Task not found" });
      return;
    }

    const canManageAll = req.user!.permissions.has("tasks.manage_all");

    if (!canManageAll && task.assignee_id !== req.user!.id) {
      res.status(403).json({ error: "Permission denied" });
      return;
    }

    db.prepare(`INSERT INTO task_comments (task_id, user_id, body) VALUES (?, ?, ?)`).run(
      taskId,
      req.user!.id,
      parsed.data.body.trim()
    );

    res.status(201).json({ ok: true });
  });

  // Update task production links & specs (assignee or tasks.manage_all)
  router.patch("/:id", requireAuth, (req, res) => {
    const taskId = Number(req.params.id);
    const parsed = updateTaskDetailsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid task update payload" });
      return;
    }

    const task = db
      .prepare(`SELECT id, assignee_id FROM tasks WHERE id = ?`)
      .get(taskId) as { id: number; assignee_id: number | null } | undefined;
    if (!task) {
      res.status(404).json({ error: "Task not found" });
      return;
    }

    const canManageAll = req.user!.permissions.has("tasks.manage_all");
    if (!canManageAll && task.assignee_id !== req.user!.id) {
      res.status(403).json({ error: "Permission denied" });
      return;
    }

    const d = parsed.data;
    db.prepare(
      `UPDATE tasks SET
         raw_footage_link = COALESCE(?, raw_footage_link),
         reference_video_link = COALESCE(?, reference_video_link),
         script_link = COALESCE(?, script_link),
         aspect_ratio = COALESCE(?, aspect_ratio),
         export_format = COALESCE(?, export_format),
         client_feedback = COALESCE(?, client_feedback),
         final_delivery_link = COALESCE(?, final_delivery_link),
         description = COALESCE(?, description),
         priority = COALESCE(?, priority),
         due_date = COALESCE(?, due_date),
         updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      d.rawFootageLink ?? null,
      d.referenceVideoLink ?? null,
      d.scriptLink ?? null,
      d.aspectRatio ?? null,
      d.exportFormat ?? null,
      d.clientFeedback ?? null,
      d.finalDeliveryLink ?? null,
      d.description ?? null,
      d.priority ?? null,
      d.dueDate ?? null,
      taskId
    );

    logAudit(db, req.user!.id, "task.updated", "task", taskId, { fields: Object.keys(d) });
    res.json({ ok: true });
  });

  // Checklists
  router.post("/:id/checklists", requireAuth, (req, res) => {
    const taskId = Number(req.params.id);
    const parsed = checklistCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Checklist item label required" });
      return;
    }
    const task = db.prepare(`SELECT id, assignee_id FROM tasks WHERE id = ?`).get(taskId) as
      | { id: number; assignee_id: number | null }
      | undefined;
    if (!task) {
      res.status(404).json({ error: "Task not found" });
      return;
    }
    const canManageAll = req.user!.permissions.has("tasks.manage_all");
    if (!canManageAll && task.assignee_id !== req.user!.id) {
      res.status(403).json({ error: "Permission denied" });
      return;
    }
    const insert = db
      .prepare(`INSERT INTO task_checklists (task_id, label, is_done) VALUES (?, ?, 0)`)
      .run(taskId, parsed.data.label.trim());
    res.status(201).json({ id: Number(insert.lastInsertRowid) });
  });

  router.patch("/:id/checklists/:cid", requireAuth, (req, res) => {
    const taskId = Number(req.params.id);
    const cid = Number(req.params.cid);
    const task = db.prepare(`SELECT id, assignee_id FROM tasks WHERE id = ?`).get(taskId) as
      | { id: number; assignee_id: number | null }
      | undefined;
    if (!task) {
      res.status(404).json({ error: "Task not found" });
      return;
    }
    const canManageAll = req.user!.permissions.has("tasks.manage_all");
    if (!canManageAll && task.assignee_id !== req.user!.id) {
      res.status(403).json({ error: "Permission denied" });
      return;
    }
    const item = db
      .prepare(`SELECT is_done FROM task_checklists WHERE id = ? AND task_id = ?`)
      .get(cid, taskId) as { is_done: number } | undefined;
    if (!item) {
      res.status(404).json({ error: "Checklist item not found" });
      return;
    }
    const nextDone = item.is_done === 1 ? 0 : 1;
    db.prepare(`UPDATE task_checklists SET is_done = ? WHERE id = ?`).run(nextDone, cid);
    res.json({ ok: true, is_done: nextDone });
  });

  return router;
}
