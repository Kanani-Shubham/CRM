import type { DatabaseSync } from "node:sqlite";
import { Router } from "express";
import { z } from "zod";
import { requireAuth, requirePermission } from "../auth.js";
import { logAudit } from "../db.js";

const createProjectSchema = z.object({
  name: z.string().min(2).max(140),
  clientName: z.string().max(120).optional().default(""),
  isInternal: z.boolean().optional().default(false),
  managerId: z.number().int().positive().nullable().optional(),
  status: z.enum(["planning", "active", "on_hold", "completed"]).optional().default("active"),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  description: z.string().max(1500).optional().default(""),
  memberIds: z.array(z.number().int().positive()).optional().default([]),
});

const updateProjectSchema = z.object({
  status: z.enum(["planning", "active", "on_hold", "completed"]).optional(),
  deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  description: z.string().max(1500).optional(),
  memberIds: z.array(z.number().int().positive()).optional(),
});

const commentSchema = z.object({
  body: z.string().min(1).max(1000),
});

export function createProjectsRouter(db: DatabaseSync): Router {
  const router = Router();

  // List projects (computed progress from actual task states!)
  router.get("/", requirePermission("projects.view"), (req, res) => {
    const canManage = req.user!.permissions.has("projects.manage");

    const rows = db
      .prepare(
        `SELECT p.id, p.name, p.client_name, p.is_internal, p.manager_id, p.status,
                p.start_date, p.deadline, p.description, p.created_at,
                mgr.full_name as manager_name,
                COUNT(t.id) as total_tasks,
                SUM(CASE WHEN t.status = 'completed' THEN 1 ELSE 0 END) as completed_tasks
         FROM projects p
         LEFT JOIN employee_profiles mgr ON mgr.user_id = p.manager_id
         LEFT JOIN tasks t ON t.project_id = p.id
         GROUP BY p.id
         ORDER BY p.deadline ASC`
      )
      .all() as Array<{
      id: number;
      name: string;
      client_name: string;
      is_internal: number;
      manager_id: number | null;
      status: string;
      start_date: string;
      deadline: string;
      description: string;
      created_at: string;
      manager_name: string | null;
      total_tasks: number;
      completed_tasks: number;
    }>;

    const myProjectIds = new Set(
      (
        db
          .prepare(`SELECT project_id FROM project_members WHERE user_id = ?`)
          .all(req.user!.id) as Array<{ project_id: number }>
      ).map((r) => r.project_id)
    );

    const visible = canManage
      ? rows
      : rows.filter((p) => myProjectIds.has(p.id) || p.manager_id === req.user!.id);

    const projects = visible.map((p) => {
      const members = db
        .prepare(
          `SELECT pm.user_id, pm.role_in_project, ep.full_name, ep.designation
           FROM project_members pm
           JOIN employee_profiles ep ON ep.user_id = pm.user_id
           WHERE pm.project_id = ?`
        )
        .all(p.id);
      return {
        ...p,
        isInternal: p.is_internal === 1,
        progressPercent:
          p.total_tasks > 0 ? Math.round((p.completed_tasks / p.total_tasks) * 100) : 0,
        members,
      };
    });

    const staff = canManage
      ? db
          .prepare(
            `SELECT u.id, ep.full_name, ep.designation
             FROM users u
             JOIN employee_profiles ep ON ep.user_id = u.id
             WHERE u.is_active = 1
             ORDER BY ep.full_name ASC`
          )
          .all()
      : [];

    res.json({ projects, staff, canManage });
  });

  // Project Details workspace
  router.get("/:id", requirePermission("projects.view"), (req, res) => {
    const projectId = Number(req.params.id);
    const project = db
      .prepare(
        `SELECT p.*, mgr.full_name as manager_name, mgr.designation as manager_designation
         FROM projects p
         LEFT JOIN employee_profiles mgr ON mgr.user_id = p.manager_id
         WHERE p.id = ?`
      )
      .get(projectId) as (Record<string, unknown> & { manager_id: number | null }) | undefined;

    if (!project) {
      res.status(404).json({ error: "Project not found" });
      return;
    }

    const canManage = req.user!.permissions.has("projects.manage");
    const isMember = Boolean(
      db
        .prepare(`SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?`)
        .get(projectId, req.user!.id)
    );

    if (!canManage && !isMember && project.manager_id !== req.user!.id) {
      res.status(403).json({ error: "You are not assigned to this project." });
      return;
    }

    const members = db
      .prepare(
        `SELECT pm.user_id, pm.role_in_project, ep.full_name, ep.designation, ep.employee_code,
                COALESCE(d.name, 'Unassigned') as department_name
         FROM project_members pm
         JOIN employee_profiles ep ON ep.user_id = pm.user_id
         LEFT JOIN departments d ON d.id = ep.department_id
         WHERE pm.project_id = ?`
      )
      .all(projectId);

    const allProjectTasks = db
      .prepare(
        `SELECT t.id, t.title, t.priority, t.status, t.start_date, t.due_date, t.aspect_ratio, t.export_format,
                ep.full_name as assignee_name, t.assignee_id
         FROM tasks t
         LEFT JOIN employee_profiles ep ON ep.user_id = t.assignee_id
         WHERE t.project_id = ?
         ORDER BY CASE WHEN t.due_date IS NULL THEN 1 ELSE 0 END, t.due_date ASC`
      )
      .all(projectId) as Array<{ status: string; assignee_id: number | null } & Record<string, unknown>>;

    const canManageTasks = req.user!.permissions.has("tasks.manage_all");
    const tasks = canManageTasks
      ? allProjectTasks
      : allProjectTasks.filter((t) => t.assignee_id === req.user!.id);

    const totalTasks = allProjectTasks.length;
    const completedTasks = allProjectTasks.filter((t) => t.status === "completed").length;
    const progressPercent = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

    const files = db
      .prepare(
        `SELECT mf.id, mf.folder, mf.name, mf.file_type, mf.storage_url, mf.size_label, mf.created_at,
                ep.full_name as uploaded_by_name
         FROM managed_files mf
         LEFT JOIN employee_profiles ep ON ep.user_id = mf.uploaded_by
         WHERE mf.project_id = ?
           AND (mf.access_level = 'all' OR ? = 1)
         ORDER BY mf.created_at DESC`
      )
      .all(projectId, canManage ? 1 : 0);

    const comments = db
      .prepare(
        `SELECT pc.id, pc.body, pc.created_at, ep.full_name as author_name, ep.designation as author_designation
         FROM project_comments pc
         JOIN employee_profiles ep ON ep.user_id = pc.user_id
         WHERE pc.project_id = ?
         ORDER BY pc.created_at ASC`
      )
      .all(projectId);

    const activity = db
      .prepare(
        `SELECT al.id, al.action, al.target_type, al.target_id, al.created_at, ep.full_name as actor_name
         FROM audit_logs al
         LEFT JOIN employee_profiles ep ON ep.user_id = al.actor_user_id
         WHERE (al.target_type = 'project' AND al.target_id = ?)
            OR (al.target_type = 'task' AND al.target_id IN (SELECT CAST(id AS TEXT) FROM tasks WHERE project_id = ?))
         ORDER BY al.id DESC
         LIMIT 20`
      )
      .all(String(projectId), projectId);

    res.json({
      project: {
        ...project,
        totalTasks,
        completedTasks,
        progressPercent,
      },
      members,
      tasks,
      files,
      comments,
      activity,
      canManage,
    });
  });

  // Create project (projects.manage)
  router.post("/", requirePermission("projects.manage"), (req, res) => {
    const parsed = createProjectSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid project payload" });
      return;
    }

    const d = parsed.data;
    const managerId = d.managerId ?? req.user!.id;
    const insert = db
      .prepare(
        `INSERT INTO projects (name, client_name, is_internal, manager_id, status, start_date, deadline, description, is_demo)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`
      )
      .run(
        d.name.trim(),
        d.isInternal ? "Internal" : d.clientName.trim() || "Client",
        d.isInternal ? 1 : 0,
        managerId,
        d.status,
        d.startDate,
        d.deadline,
        d.description
      );

    const projectId = Number(insert.lastInsertRowid);
    const uniqueMembers = Array.from(new Set([managerId, ...d.memberIds]));
    const insertMember = db.prepare(
      `INSERT OR IGNORE INTO project_members (project_id, user_id, role_in_project) VALUES (?, ?, ?)`
    );
    for (const uid of uniqueMembers) {
      insertMember.run(projectId, uid, uid === managerId ? "manager" : "contributor");
    }

    logAudit(db, req.user!.id, "project.created", "project", projectId, { name: d.name });
    res.status(201).json({ id: projectId });
  });

  // Update project status / members
  router.patch("/:id", requirePermission("projects.manage"), (req, res) => {
    const projectId = Number(req.params.id);
    const parsed = updateProjectSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid project update" });
      return;
    }

    const existing = db.prepare(`SELECT id, manager_id FROM projects WHERE id = ?`).get(projectId) as
      | { id: number; manager_id: number | null }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: "Project not found" });
      return;
    }

    const d = parsed.data;
    db.prepare(
      `UPDATE projects
       SET status = COALESCE(?, status),
           deadline = COALESCE(?, deadline),
           description = COALESCE(?, description)
       WHERE id = ?`
    ).run(d.status ?? null, d.deadline ?? null, d.description ?? null, projectId);

    if (d.memberIds) {
      db.prepare(`DELETE FROM project_members WHERE project_id = ?`).run(projectId);
      const insertMember = db.prepare(
        `INSERT OR IGNORE INTO project_members (project_id, user_id, role_in_project) VALUES (?, ?, ?)`
      );
      for (const uid of d.memberIds) {
        insertMember.run(
          projectId,
          uid,
          uid === existing.manager_id ? "manager" : "contributor"
        );
      }
    }

    logAudit(db, req.user!.id, "project.updated", "project", projectId, d);
    res.json({ ok: true });
  });

  // Comment on project
  router.post("/:id/comments", requireAuth, (req, res) => {
    const projectId = Number(req.params.id);
    const parsed = commentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Comment cannot be empty" });
      return;
    }

    const canManage = req.user!.permissions.has("projects.manage");
    const isMember = Boolean(
      db
        .prepare(`SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?`)
        .get(projectId, req.user!.id)
    );
    if (!canManage && !isMember) {
      res.status(403).json({ error: "Permission denied" });
      return;
    }

    db.prepare(`INSERT INTO project_comments (project_id, user_id, body) VALUES (?, ?, ?)`).run(
      projectId,
      req.user!.id,
      parsed.data.body.trim()
    );
    res.status(201).json({ ok: true });
  });

  return router;
}
