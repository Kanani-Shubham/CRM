import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { Router } from "express";
import { z } from "zod";
import { requireAuth, requirePermission } from "../auth.js";
import { logAudit } from "../db.js";

const announcementSchema = z.object({
  title: z.string().min(2).max(140),
  body: z.string().min(3).max(2000),
  category: z.enum(["company", "operations", "hr", "event", "general"]).default("company"),
  isPinned: z.boolean().optional().default(false),
});

const channelSchema = z.object({
  name: z.string().min(2).max(50),
  description: z.string().max(240).optional().default(""),
});

const messageSchema = z.object({
  body: z.string().min(1).max(2000),
  attachmentLabel: z.string().max(120).optional().default(""),
  attachmentUrl: z.string().max(400).optional().default(""),
});

const createFileSchema = z.object({
  folder: z.string().min(2).max(80),
  name: z.string().min(2).max(160),
  fileType: z.enum(["video", "design", "document", "link"]).default("link"),
  storageUrl: z.string().min(4).max(500),
  projectId: z.number().int().positive().nullable().optional(),
  accessLevel: z.enum(["all", "manager_only"]).default("all"),
  sizeLabel: z.string().max(40).optional().default(""),
  notes: z.string().max(300).optional().default(""),
});

const fileVersionSchema = z.object({
  versionLabel: z.string().min(1).max(24),
  storageUrl: z.string().min(4).max(500),
  notes: z.string().max(300).optional().default(""),
});

const uploadFileSchema = z.object({
  folder: z.string().min(2).max(80),
  name: z.string().min(1).max(160),
  fileType: z.enum(["video", "design", "document", "link"]).default("document"),
  mimeType: z.string().min(3).max(120),
  base64Data: z.string().min(4),
  projectId: z.number().int().positive().nullable().optional(),
  accessLevel: z.enum(["all", "manager_only"]).default("all"),
  notes: z.string().max(300).optional().default(""),
});

const companySettingsSchema = z.object({
  company_name: z.string().min(2).max(120).optional(),
  tagline: z.string().max(200).optional(),
  timezone: z.string().min(2).max(80).optional(),
  work_start_hour: z.number().int().min(0).max(23).optional(),
  work_start_minute: z.number().int().min(0).max(59).optional(),
  late_grace_minutes: z.number().int().min(0).max(120).optional(),
});

const departmentSchema = z.object({
  name: z.string().min(2).max(80),
  description: z.string().max(240).optional().default(""),
});

const prefsSchema = z.object({
  email_notifications: z.boolean(),
  task_alerts: z.boolean(),
  leave_alerts: z.boolean(),
  announcement_alerts: z.boolean(),
});

const toggleRolePermSchema = z.object({
  roleId: z.number().int().positive(),
  permissionKey: z.string().min(2),
  enabled: z.boolean(),
});

export function createWorkspaceRouter(db: DatabaseSync): Router {
  const router = Router();

  // Page 13: Announcements
  router.get("/announcements", requireAuth, (req, res) => {
    const rows = db
      .prepare(
        `SELECT a.*, ep.full_name as author_name, ep.designation as author_designation
         FROM announcements a
         LEFT JOIN employee_profiles ep ON ep.user_id = a.author_id
         ORDER BY a.is_pinned DESC, a.created_at DESC`
      )
      .all();

    res.json({
      announcements: rows,
      canManage: req.user!.permissions.has("announcements.manage"),
    });
  });

  router.post("/announcements", requirePermission("announcements.manage"), (req, res) => {
    const parsed = announcementSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid announcement" });
      return;
    }

    const d = parsed.data;
    const insert = db
      .prepare(
        `INSERT INTO announcements (title, body, category, author_id, is_pinned, is_demo)
         VALUES (?, ?, ?, ?, ?, 0)`
      )
      .run(d.title.trim(), d.body.trim(), d.category, req.user!.id, d.isPinned ? 1 : 0);

    const annId = Number(insert.lastInsertRowid);
    // Notify active employees
    const activeUsers = db
      .prepare(`SELECT id FROM users WHERE is_active = 1 AND id != ?`)
      .all(req.user!.id) as Array<{ id: number }>;
    const insNotif = db.prepare(
      `INSERT INTO notifications (user_id, type, title, body, link, is_read, is_demo)
       VALUES (?, 'announcement', ?, ?, '/announcements', 0, 0)`
    );
    for (const u of activeUsers) {
      insNotif.run(u.id, `Announcement: ${d.title.trim()}`, d.body.trim().slice(0, 140));
    }

    logAudit(db, req.user!.id, "announcement.created", "announcement", annId, { title: d.title });
    res.status(201).json({ id: annId });
  });

  router.patch("/announcements/:id/pin", requirePermission("announcements.manage"), (req, res) => {
    const id = Number(req.params.id);
    const row = db.prepare(`SELECT is_pinned FROM announcements WHERE id = ?`).get(id) as
      | { is_pinned: number }
      | undefined;
    if (!row) {
      res.status(404).json({ error: "Announcement not found" });
      return;
    }
    const nextPinned = row.is_pinned === 1 ? 0 : 1;
    db.prepare(`UPDATE announcements SET is_pinned = ? WHERE id = ?`).run(nextPinned, id);
    res.json({ ok: true, isPinned: nextPinned === 1 });
  });

  // Page 14: Team Communication Channels
  router.get("/channels", requireAuth, (req, res) => {
    const canManageProjects = req.user!.permissions.has("projects.manage");
    const channels = db
      .prepare(
        `SELECT c.*, p.name as project_name,
                (SELECT COUNT(*) FROM channel_messages cm WHERE cm.channel_id = c.id) as message_count
         FROM channels c
         LEFT JOIN projects p ON p.id = c.project_id
         WHERE c.project_id IS NULL
            OR ? = 1
            OR EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id = c.project_id AND pm.user_id = ?)
         ORDER BY c.id ASC`
      )
      .all(canManageProjects ? 1 : 0, req.user!.id);

    const staff = db
      .prepare(
        `SELECT u.id, ep.full_name, ep.designation
         FROM users u
         JOIN employee_profiles ep ON ep.user_id = u.id
         WHERE u.is_active = 1
         ORDER BY ep.full_name ASC`
      )
      .all();

    res.json({
      channels,
      staff,
      canCreateChannel: req.user!.permissions.has("projects.manage"),
    });
  });

  router.post("/channels", requireAuth, (req, res) => {
    if (!req.user!.permissions.has("projects.manage")) {
      res.status(403).json({ error: "Only Admins or Managers can create channels." });
      return;
    }
    const parsed = channelSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid channel details" });
      return;
    }
    const rawName = parsed.data.name.trim().replace(/^#/, "");
    const slug = rawName.toLowerCase().replace(/[^a-z0-9-]+/g, "-");
    const displayName = `#${rawName}`;

    const existing = db.prepare(`SELECT id FROM channels WHERE slug = ?`).get(slug);
    if (existing) {
      res.status(409).json({ error: "Channel already exists." });
      return;
    }

    const insert = db
      .prepare(`INSERT INTO channels (slug, name, description, is_demo) VALUES (?, ?, ?, 0)`)
      .run(slug, displayName, parsed.data.description);
    res.status(201).json({ id: Number(insert.lastInsertRowid) });
  });

  router.get("/channels/:id/messages", requireAuth, (req, res) => {
    const channelId = Number(req.params.id);
    const ch = db.prepare(`SELECT id, project_id FROM channels WHERE id = ?`).get(channelId) as
      | { id: number; project_id: number | null }
      | undefined;
    if (!ch) {
      res.status(404).json({ error: "Channel not found" });
      return;
    }
    if (ch.project_id !== null && !req.user!.permissions.has("projects.manage")) {
      const isMember = db
        .prepare(`SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?`)
        .get(ch.project_id, req.user!.id);
      if (!isMember) {
        res.status(403).json({ error: "You do not have access to this project channel." });
        return;
      }
    }
    const messages = db
      .prepare(
        `SELECT cm.*, ep.full_name as author_name, ep.designation as author_designation
         FROM channel_messages cm
         JOIN employee_profiles ep ON ep.user_id = cm.user_id
         WHERE cm.channel_id = ?
         ORDER BY cm.created_at ASC, cm.id ASC`
      )
      .all(channelId);
    res.json({ messages });
  });

  router.post("/channels/:id/messages", requireAuth, (req, res) => {
    const channelId = Number(req.params.id);
    const parsed = messageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Message cannot be empty" });
      return;
    }
    const ch = db.prepare(`SELECT id, name, project_id FROM channels WHERE id = ?`).get(channelId) as
      | { id: number; name: string; project_id: number | null }
      | undefined;
    if (!ch) {
      res.status(404).json({ error: "Channel not found" });
      return;
    }
    if (ch.project_id !== null && !req.user!.permissions.has("projects.manage")) {
      const isMember = db
        .prepare(`SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?`)
        .get(ch.project_id, req.user!.id);
      if (!isMember) {
        res.status(403).json({ error: "You do not have access to this project channel." });
        return;
      }
    }

    const d = parsed.data;
    const insert = db
      .prepare(
        `INSERT INTO channel_messages (channel_id, user_id, body, attachment_label, attachment_url, is_demo)
         VALUES (?, ?, ?, ?, ?, 0)`
      )
      .run(channelId, req.user!.id, d.body.trim(), d.attachmentLabel, d.attachmentUrl);

    // Detect @FirstName mentions and send notifications
    const mentionMatches = d.body.match(/@([A-Za-z]+)/g) || [];
    if (mentionMatches.length > 0) {
      const users = db
        .prepare(
          `SELECT u.id, ep.full_name FROM users u JOIN employee_profiles ep ON ep.user_id = u.id WHERE u.is_active = 1`
        )
        .all() as Array<{ id: number; full_name: string }>;
      for (const m of mentionMatches) {
        const token = m.slice(1).toLowerCase();
        const target = users.find((u) => u.full_name.toLowerCase().startsWith(token));
        if (target && target.id !== req.user!.id) {
          db.prepare(
            `INSERT INTO notifications (user_id, type, title, body, link, is_read, is_demo)
             VALUES (?, 'mention', ?, ?, '/communication', 0, 0)`
          ).run(
            target.id,
            `Mentioned in ${ch.name}`,
            `${req.user!.profile.fullName}: ${d.body.trim().slice(0, 120)}`
          );
        }
      }
    }

    res.status(201).json({ id: Number(insert.lastInsertRowid) });
  });

  // Page 15: File Management (Cloud links & version history)
  router.get("/files", requireAuth, (req, res) => {
    const canSeeRestricted = req.user!.permissions.has("employees.manage");
    const canManageProjects = req.user!.permissions.has("projects.manage");
    const folder = typeof req.query.folder === "string" ? req.query.folder : "";
    const q = typeof req.query.q === "string" ? req.query.q.trim().toLowerCase() : "";

    const myProjectIds = new Set(
      (
        db
          .prepare(
            `SELECT project_id FROM project_members WHERE user_id = ?
             UNION SELECT id as project_id FROM projects WHERE manager_id = ?`
          )
          .all(req.user!.id, req.user!.id) as Array<{ project_id: number }>
      ).map((r) => r.project_id)
    );

    const rows = db
      .prepare(
        `SELECT mf.*, p.name as project_name, ep.full_name as uploaded_by_name
         FROM managed_files mf
         LEFT JOIN projects p ON p.id = mf.project_id
         LEFT JOIN employee_profiles ep ON ep.user_id = mf.uploaded_by
         WHERE (mf.access_level = 'all' OR ? = 1)
         ORDER BY mf.created_at DESC, mf.id DESC`
      )
      .all(canSeeRestricted ? 1 : 0) as Array<
      {
        id: number;
        folder: string;
        name: string;
        file_type: string;
        storage_url: string;
        project_id: number | null;
        project_name: string | null;
        access_level: string;
        size_label: string;
        uploaded_by_name: string | null;
        created_at: string;
      }
    >;

    const filtered = rows.filter((f) => {
      if (!canManageProjects && !canSeeRestricted && f.project_id !== null && !myProjectIds.has(f.project_id)) {
        return false;
      }
      if (folder && folder !== "all" && f.folder !== folder) return false;
      if (q && !`${f.name} ${f.folder} ${f.project_name || ""}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });

    const files = filtered.map((f) => ({
      ...f,
      versions: db
        .prepare(
          `SELECT fv.*, ep.full_name as uploaded_by_name
           FROM file_versions fv
           LEFT JOIN employee_profiles ep ON ep.user_id = fv.uploaded_by
           WHERE fv.file_id = ?
           ORDER BY fv.id DESC`
        )
        .all(f.id),
    }));

    const projects = canManageProjects
      ? db.prepare(`SELECT id, name FROM projects ORDER BY name ASC`).all()
      : db
          .prepare(
            `SELECT DISTINCT p.id, p.name
             FROM projects p
             LEFT JOIN project_members pm ON pm.project_id = p.id
             WHERE pm.user_id = ? OR p.manager_id = ?
             ORDER BY p.name ASC`
          )
          .all(req.user!.id, req.user!.id);
    res.json({ files, projects, canManageRestricted: canSeeRestricted });
  });

  router.post("/files", requireAuth, (req, res) => {
    const parsed = createFileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid file metadata" });
      return;
    }

    const d = parsed.data;
    if (d.accessLevel === "manager_only" && !req.user!.permissions.has("employees.manage")) {
      res.status(403).json({ error: "Only Admins can create manager-only restricted files." });
      return;
    }
    if (d.projectId && !req.user!.permissions.has("projects.manage")) {
      const hasAccess = db
        .prepare(
          `SELECT 1 FROM projects p
           LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = ?
           WHERE p.id = ? AND (p.manager_id = ? OR pm.user_id IS NOT NULL)`
        )
        .get(req.user!.id, d.projectId, req.user!.id);
      if (!hasAccess) {
        res.status(403).json({ error: "You can only link files to projects you are assigned to." });
        return;
      }
    }

    const insert = db
      .prepare(
        `INSERT INTO managed_files (folder, name, file_type, storage_url, project_id, access_level, uploaded_by, size_label, is_demo)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`
      )
      .run(
        d.folder,
        d.name.trim(),
        d.fileType,
        d.storageUrl.trim(),
        d.projectId ?? null,
        d.accessLevel,
        req.user!.id,
        d.sizeLabel
      );

    const fileId = Number(insert.lastInsertRowid);
    db.prepare(
      `INSERT INTO file_versions (file_id, version_label, storage_url, notes, uploaded_by)
       VALUES (?, 'v1.0', ?, ?, ?)`
    ).run(fileId, d.storageUrl.trim(), d.notes || "Initial cloud link registered", req.user!.id);

    logAudit(db, req.user!.id, "file.registered", "file", fileId, { name: d.name, folder: d.folder });
    res.status(201).json({ id: fileId });
  });

  // Upload real binary file to local protected storage (<= 20 MB)
  router.post("/files/upload", requireAuth, (req, res) => {
    const parsed = uploadFileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid file upload" });
      return;
    }

    const d = parsed.data;
    if (d.accessLevel === "manager_only" && !req.user!.permissions.has("employees.manage")) {
      res.status(403).json({ error: "Only Admins can upload manager-only restricted files." });
      return;
    }
    if (d.projectId && !req.user!.permissions.has("projects.manage")) {
      const hasAccess = db
        .prepare(
          `SELECT 1 FROM projects p
           LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = ?
           WHERE p.id = ? AND (p.manager_id = ? OR pm.user_id IS NOT NULL)`
        )
        .get(req.user!.id, d.projectId, req.user!.id);
      if (!hasAccess) {
        res.status(403).json({ error: "You can only upload files to projects you are assigned to." });
        return;
      }
    }

    const cleanBase64 = d.base64Data.includes(",") ? d.base64Data.split(",")[1] : d.base64Data;
    const buffer = Buffer.from(cleanBase64, "base64");
    const maxBytes = 20 * 1024 * 1024;
    if (buffer.length === 0 || buffer.length > maxBytes) {
      res.status(400).json({ error: "File size must be between 1 byte and 20 MB." });
      return;
    }

    const uploadsDir = path.resolve(process.cwd(), "data", "uploads");
    fs.mkdirSync(uploadsDir, { recursive: true });

    const safeExt = path.extname(d.name).replace(/[^a-zA-Z0-9.]/g, "").slice(0, 12);
    const storedName = `${crypto.randomUUID()}${safeExt}`;
    fs.writeFileSync(path.join(uploadsDir, storedName), buffer);

    const sizeLabel =
      buffer.length >= 1024 * 1024
        ? `${(buffer.length / (1024 * 1024)).toFixed(1)} MB`
        : `${Math.max(1, Math.round(buffer.length / 1024))} KB`;

    const insert = db
      .prepare(
        `INSERT INTO managed_files (folder, name, file_type, storage_url, project_id, access_level, uploaded_by, size_label, is_demo)
         VALUES (?, ?, ?, '', ?, ?, ?, ?, 0)`
      )
      .run(
        d.folder,
        d.name.trim(),
        d.fileType,
        d.projectId ?? null,
        d.accessLevel,
        req.user!.id,
        sizeLabel
      );

    const fileId = Number(insert.lastInsertRowid);
    const downloadUrl = `/api/files/${fileId}/download`;

    db.prepare(`UPDATE managed_files SET storage_url = ? WHERE id = ?`).run(downloadUrl, fileId);
    db.prepare(
      `INSERT INTO local_uploads (file_id, stored_name, mime_type, original_name, byte_size)
       VALUES (?, ?, ?, ?, ?)`
    ).run(fileId, storedName, d.mimeType, d.name.trim(), buffer.length);

    db.prepare(
      `INSERT INTO file_versions (file_id, version_label, storage_url, notes, uploaded_by)
       VALUES (?, 'v1.0', ?, ?, ?)`
    ).run(fileId, downloadUrl, d.notes || "Uploaded via portal", req.user!.id);

    logAudit(db, req.user!.id, "file.uploaded", "file", fileId, {
      name: d.name,
      folder: d.folder,
      bytes: buffer.length,
    });

    res.status(201).json({ id: fileId, storageUrl: downloadUrl, sizeLabel });
  });

  // Protected download / inline preview for uploaded files
  router.get("/files/:id/download", requireAuth, (req, res) => {
    const fileId = Number(req.params.id);
    const row = db
      .prepare(
        `SELECT mf.access_level, mf.project_id, lu.stored_name, lu.mime_type, lu.original_name
         FROM managed_files mf
         JOIN local_uploads lu ON lu.file_id = mf.id
         WHERE mf.id = ?`
      )
      .get(fileId) as
      | {
          access_level: string;
          project_id: number | null;
          stored_name: string;
          mime_type: string;
          original_name: string;
        }
      | undefined;

    if (!row) {
      res.status(404).json({ error: "Uploaded file not found" });
      return;
    }

    if (row.access_level === "manager_only" && !req.user!.permissions.has("employees.manage")) {
      res.status(403).json({ error: "You do not have permission to access this file." });
      return;
    }

    if (
      row.project_id !== null &&
      !req.user!.permissions.has("projects.manage") &&
      !req.user!.permissions.has("employees.manage")
    ) {
      const hasAccess = db
        .prepare(
          `SELECT 1 FROM projects p
           LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = ?
           WHERE p.id = ? AND (p.manager_id = ? OR pm.user_id IS NOT NULL)`
        )
        .get(req.user!.id, row.project_id, req.user!.id);
      if (!hasAccess) {
        res.status(403).json({ error: "You are not assigned to this project's files." });
        return;
      }
    }

    const uploadsDir = path.resolve(process.cwd(), "data", "uploads");
    const targetPath = path.resolve(uploadsDir, path.basename(row.stored_name));
    if (!targetPath.startsWith(uploadsDir) || !fs.existsSync(targetPath)) {
      res.status(404).json({ error: "File missing from storage" });
      return;
    }

    const inline = req.query.inline === "1";
    const safeDownloadName = row.original_name.replace(/["\r\n]/g, "");
    res.setHeader("Content-Type", row.mime_type || "application/octet-stream");
    res.setHeader(
      "Content-Disposition",
      `${inline ? "inline" : "attachment"}; filename="${safeDownloadName}"`
    );
    res.sendFile(targetPath);
  });

  router.post("/files/:id/version", requireAuth, (req, res) => {
    const fileId = Number(req.params.id);
    const parsed = fileVersionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid version details" });
      return;
    }
    const file = db
      .prepare(`SELECT id, access_level, project_id FROM managed_files WHERE id = ?`)
      .get(fileId) as { id: number; access_level: string; project_id: number | null } | undefined;
    if (!file) {
      res.status(404).json({ error: "File not found" });
      return;
    }
    if (file.access_level === "manager_only" && !req.user!.permissions.has("employees.manage")) {
      res.status(403).json({ error: "You do not have permission to update this restricted file." });
      return;
    }
    if (
      file.project_id !== null &&
      !req.user!.permissions.has("projects.manage") &&
      !req.user!.permissions.has("employees.manage")
    ) {
      const hasAccess = db
        .prepare(
          `SELECT 1 FROM projects p
           LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = ?
           WHERE p.id = ? AND (p.manager_id = ? OR pm.user_id IS NOT NULL)`
        )
        .get(req.user!.id, file.project_id, req.user!.id);
      if (!hasAccess) {
        res.status(403).json({ error: "You are not assigned to this project's files." });
        return;
      }
    }

    const d = parsed.data;
    db.prepare(
      `INSERT INTO file_versions (file_id, version_label, storage_url, notes, uploaded_by)
       VALUES (?, ?, ?, ?, ?)`
    ).run(fileId, d.versionLabel.trim(), d.storageUrl.trim(), d.notes, req.user!.id);
    db.prepare(`UPDATE managed_files SET storage_url = ? WHERE id = ?`).run(
      d.storageUrl.trim(),
      fileId
    );
    res.status(201).json({ ok: true });
  });

  // Page 16: Performance (Transparent metrics; editing speed ≠ editing quality)
  router.get("/performance", requireAuth, (req, res) => {
    const userId = req.user!.id;
    const isManager = req.user!.permissions.has("dashboard.manager");
    const today = new Date().toISOString().slice(0, 10);

    const myTasks = db
      .prepare(
        `SELECT id, title, status, due_date, completed_at, priority
         FROM tasks WHERE assignee_id = ?`
      )
      .all(userId) as Array<{
      id: number;
      title: string;
      status: string;
      due_date: string | null;
      completed_at: string | null;
      priority: string;
    }>;

    const completed = myTasks.filter((t) => t.status === "completed");
    const onTime = completed.filter(
      (t) => !t.due_date || !t.completed_at || t.completed_at.slice(0, 10) <= t.due_date
    );
    const revisions = myTasks.filter((t) => t.status === "revision_required");
    const pending = myTasks.filter((t) => t.status !== "completed");

    const statusBreakdown = [
      { stage: "Completed", count: completed.length },
      { stage: "In Progress", count: myTasks.filter((t) => t.status === "in_progress").length },
      { stage: "Under Review", count: myTasks.filter((t) => t.status === "under_review").length },
      { stage: "Revision", count: revisions.length },
      { stage: "To Do", count: myTasks.filter((t) => t.status === "todo").length },
    ];

    const teamSummary = isManager
      ? db
          .prepare(
            `SELECT u.id as user_id, ep.full_name, ep.designation,
                    COALESCE(d.name, 'Unassigned') as department_name,
                    COUNT(t.id) as total_tasks,
                    SUM(CASE WHEN t.status = 'completed' THEN 1 ELSE 0 END) as completed_tasks,
                    SUM(CASE WHEN t.status = 'revision_required' THEN 1 ELSE 0 END) as revision_tasks,
                    SUM(CASE WHEN t.status != 'completed' THEN 1 ELSE 0 END) as active_tasks,
                    SUM(CASE WHEN t.status != 'completed' AND t.due_date IS NOT NULL AND t.due_date < ? THEN 1 ELSE 0 END) as overdue_tasks
             FROM users u
             JOIN employee_profiles ep ON ep.user_id = u.id
             LEFT JOIN departments d ON d.id = ep.department_id
             LEFT JOIN tasks t ON t.assignee_id = u.id
             WHERE u.is_active = 1
             GROUP BY u.id
             ORDER BY completed_tasks DESC, active_tasks DESC`
          )
          .all(today)
      : null;

    res.json({
      personal: {
        totalTasks: myTasks.length,
        completedCount: completed.length,
        onTimeRate: completed.length > 0 ? Math.round((onTime.length / completed.length) * 100) : 100,
        pendingCount: pending.length,
        revisionCount: revisions.length,
        statusBreakdown,
      },
      teamSummary,
      isManager,
    });
  });

  // Page 17: Reports & Analytics (Manager only)
  router.get("/reports", requirePermission("dashboard.manager"), (req, res) => {
    const startDate =
      typeof req.query.startDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.startDate)
        ? req.query.startDate
        : new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    const endDate =
      typeof req.query.endDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.endDate)
        ? req.query.endDate
        : new Date().toISOString().slice(0, 10);

    const attendanceSummary = db
      .prepare(
        `SELECT u.id as user_id, ep.employee_code, ep.full_name, COALESCE(d.name, 'Unassigned') as department_name,
                COUNT(ar.id) as days_logged,
                SUM(CASE WHEN ar.status = 'present' THEN 1 ELSE 0 END) as present_days,
                SUM(CASE WHEN ar.status = 'late' THEN 1 ELSE 0 END) as late_days,
                SUM(CASE WHEN ar.status = 'on_leave' THEN 1 ELSE 0 END) as leave_days,
                COALESCE(SUM(ar.total_minutes), 0) as total_minutes
         FROM users u
         JOIN employee_profiles ep ON ep.user_id = u.id
         LEFT JOIN departments d ON d.id = ep.department_id
         LEFT JOIN attendance_records ar ON ar.user_id = u.id AND ar.work_date BETWEEN ? AND ?
         WHERE u.is_active = 1
         GROUP BY u.id
         ORDER BY ep.employee_code ASC`
      )
      .all(startDate, endDate);

    const leaveSummary = db
      .prepare(
        `SELECT lr.id, ep.full_name, lr.leave_type, lr.start_date, lr.end_date, lr.days_count, lr.status
         FROM leave_requests lr
         JOIN employee_profiles ep ON ep.user_id = lr.user_id
         ORDER BY lr.created_at DESC`
      )
      .all();

    const overdueTasks = db
      .prepare(
        `SELECT t.id, t.title, t.due_date, t.priority, t.status, ep.full_name as assignee_name, p.name as project_name
         FROM tasks t
         LEFT JOIN employee_profiles ep ON ep.user_id = t.assignee_id
         LEFT JOIN projects p ON p.id = t.project_id
         WHERE t.status != 'completed' AND t.due_date IS NOT NULL AND t.due_date < ?
         ORDER BY t.due_date ASC`
      )
      .all(new Date().toISOString().slice(0, 10));

    const departmentSummary = db
      .prepare(
        `SELECT d.name as department_name,
                COUNT(DISTINCT u.id) as headcount,
                COUNT(t.id) as total_tasks,
                SUM(CASE WHEN t.status = 'completed' THEN 1 ELSE 0 END) as completed_tasks
         FROM departments d
         LEFT JOIN employee_profiles ep ON ep.department_id = d.id
         LEFT JOIN users u ON u.id = ep.user_id AND u.is_active = 1
         LEFT JOIN tasks t ON t.assignee_id = u.id
         GROUP BY d.id
         ORDER BY headcount DESC`
      )
      .all();

    res.json({
      range: { startDate, endDate },
      attendanceSummary,
      leaveSummary,
      overdueTasks,
      departmentSummary,
    });
  });

  // CSV Export (Manager only)
  router.get("/reports/export.csv", requirePermission("dashboard.manager"), (req, res) => {
    const startDate =
      typeof req.query.startDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.startDate)
        ? req.query.startDate
        : new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    const endDate =
      typeof req.query.endDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.endDate)
        ? req.query.endDate
        : new Date().toISOString().slice(0, 10);

    const rows = db
      .prepare(
        `SELECT ep.employee_code, ep.full_name, COALESCE(d.name, 'Unassigned') as department_name,
                COUNT(ar.id) as days_logged,
                SUM(CASE WHEN ar.status = 'present' THEN 1 ELSE 0 END) as present_days,
                SUM(CASE WHEN ar.status = 'late' THEN 1 ELSE 0 END) as late_days,
                COALESCE(SUM(ar.total_minutes), 0) as total_minutes
         FROM users u
         JOIN employee_profiles ep ON ep.user_id = u.id
         LEFT JOIN departments d ON d.id = ep.department_id
         LEFT JOIN attendance_records ar ON ar.user_id = u.id AND ar.work_date BETWEEN ? AND ?
         WHERE u.is_active = 1
         GROUP BY u.id
         ORDER BY ep.employee_code ASC`
      )
      .all(startDate, endDate) as Array<{
      employee_code: string;
      full_name: string;
      department_name: string;
      days_logged: number;
      present_days: number;
      late_days: number;
      total_minutes: number;
    }>;

    const escapeCsv = (val: string | number) => `"${String(val).replace(/"/g, '""')}"`;
    const header = [
      "Employee ID",
      "Full Name",
      "Department",
      "Days Logged",
      "Present Days",
      "Late Days",
      "Total Hours",
    ].join(",");
    const lines = rows.map((r) =>
      [
        escapeCsv(r.employee_code),
        escapeCsv(r.full_name),
        escapeCsv(r.department_name),
        r.days_logged,
        r.present_days,
        r.late_days,
        (r.total_minutes / 60).toFixed(2),
      ].join(",")
    );

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="grow-socialee-report-${startDate}-to-${endDate}.csv"`
    );
    res.send([header, ...lines].join("\n"));
  });

  // Page 19: My Profile preferences & personal activity
  router.get("/profile/extras", requireAuth, (req, res) => {
    db.prepare(`INSERT OR IGNORE INTO user_preferences (user_id) VALUES (?)`).run(req.user!.id);
    const prefs = db
      .prepare(`SELECT * FROM user_preferences WHERE user_id = ?`)
      .get(req.user!.id) as {
      email_notifications: number;
      task_alerts: number;
      leave_alerts: number;
      announcement_alerts: number;
    };

    const activity = db
      .prepare(
        `SELECT id, action, target_type, target_id, created_at
         FROM audit_logs
         WHERE actor_user_id = ?
         ORDER BY id DESC
         LIMIT 12`
      )
      .all(req.user!.id);

    res.json({
      preferences: {
        email_notifications: prefs.email_notifications === 1,
        task_alerts: prefs.task_alerts === 1,
        leave_alerts: prefs.leave_alerts === 1,
        announcement_alerts: prefs.announcement_alerts === 1,
      },
      activity,
    });
  });

  router.put("/profile/preferences", requireAuth, (req, res) => {
    const parsed = prefsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid preferences" });
      return;
    }
    const p = parsed.data;
    db.prepare(
      `INSERT INTO user_preferences (user_id, email_notifications, task_alerts, leave_alerts, announcement_alerts)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         email_notifications = excluded.email_notifications,
         task_alerts = excluded.task_alerts,
         leave_alerts = excluded.leave_alerts,
         announcement_alerts = excluded.announcement_alerts`
    ).run(
      req.user!.id,
      p.email_notifications ? 1 : 0,
      p.task_alerts ? 1 : 0,
      p.leave_alerts ? 1 : 0,
      p.announcement_alerts ? 1 : 0
    );
    res.json({ ok: true });
  });

  // Page 20: Admin Settings updates
  router.patch("/settings/company", requirePermission("settings.manage"), (req, res) => {
    const parsed = companySettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid company settings" });
      return;
    }
    const upsert = db.prepare(
      `INSERT INTO company_settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    );
    for (const [k, v] of Object.entries(parsed.data)) {
      if (v !== undefined) upsert.run(k, String(v));
    }
    logAudit(db, req.user!.id, "settings.company_updated", "settings", "company", parsed.data);
    res.json({ ok: true });
  });

  router.post("/settings/departments", requirePermission("settings.manage"), (req, res) => {
    const parsed = departmentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid department" });
      return;
    }
    const existing = db
      .prepare(`SELECT id FROM departments WHERE LOWER(name) = LOWER(?)`)
      .get(parsed.data.name.trim());
    if (existing) {
      res.status(409).json({ error: "Department already exists" });
      return;
    }
    const insert = db
      .prepare(`INSERT INTO departments (name, description) VALUES (?, ?)`)
      .run(parsed.data.name.trim(), parsed.data.description);
    logAudit(db, req.user!.id, "department.created", "department", Number(insert.lastInsertRowid), {
      name: parsed.data.name,
    });
    res.status(201).json({ id: Number(insert.lastInsertRowid) });
  });

  // Toggle role permission (Admin only, prevents locking out admin role's core access)
  router.put("/settings/role-permissions", requirePermission("settings.manage"), (req, res) => {
    const parsed = toggleRolePermSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid permission toggle payload" });
      return;
    }

    const { roleId, permissionKey, enabled } = parsed.data;
    const role = db.prepare(`SELECT id, slug FROM roles WHERE id = ?`).get(roleId) as
      | { id: number; slug: string }
      | undefined;
    const perm = db.prepare(`SELECT id FROM permissions WHERE key = ?`).get(permissionKey) as
      | { id: number }
      | undefined;

    if (!role || !perm) {
      res.status(404).json({ error: "Role or permission not found" });
      return;
    }

    if (
      role.slug === "admin" &&
      !enabled &&
      ["settings.manage", "employees.manage", "dashboard.manager"].includes(permissionKey)
    ) {
      res.status(400).json({ error: "Core Admin permissions cannot be disabled." });
      return;
    }

    if (enabled) {
      db.prepare(`INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)`).run(
        role.id,
        perm.id
      );
    } else {
      db.prepare(`DELETE FROM role_permissions WHERE role_id = ? AND permission_id = ?`).run(
        role.id,
        perm.id
      );
    }

    logAudit(db, req.user!.id, "settings.role_permission_updated", "role", role.id, {
      roleSlug: role.slug,
      permissionKey,
      enabled,
    });
    res.json({ ok: true });
  });

  return router;
}
