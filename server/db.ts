import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

const DEFAULT_DB_PATH = path.resolve(process.cwd(), "data", "grow-socialee.db");

export function createDatabase(dbPath = process.env.DATABASE_PATH || DEFAULT_DB_PATH): DatabaseSync {
  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  runMigrations(db);
  return db;
}

export function runMigrations(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS departments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      is_system INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS permissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      key TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL,
      description TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS role_permissions (
      role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
      permission_id INTEGER NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
      PRIMARY KEY (role_id, permission_id)
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role_id INTEGER NOT NULL REFERENCES roles(id),
      is_active INTEGER NOT NULL DEFAULT 1,
      is_demo INTEGER NOT NULL DEFAULT 0,
      last_login_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS employee_profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      employee_code TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      designation TEXT NOT NULL,
      department_id INTEGER REFERENCES departments(id),
      reporting_manager_id INTEGER REFERENCES users(id),
      joining_date TEXT NOT NULL,
      work_email TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      personal_email TEXT NOT NULL DEFAULT '',
      emergency_contact TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      skills_json TEXT NOT NULL DEFAULT '[]',
      avatar_url TEXT NOT NULL DEFAULT '',
      bio TEXT NOT NULL DEFAULT '',
      employment_status TEXT NOT NULL DEFAULT 'active' CHECK (employment_status IN ('active', 'on_leave', 'inactive')),
      hr_notes TEXT NOT NULL DEFAULT '',
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      user_agent TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS password_resets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS attendance_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      work_date TEXT NOT NULL,
      check_in_at TEXT,
      check_out_at TEXT,
      status TEXT NOT NULL DEFAULT 'present' CHECK (status IN ('present', 'late', 'half_day', 'absent', 'on_leave')),
      late_minutes INTEGER NOT NULL DEFAULT 0,
      total_minutes INTEGER NOT NULL DEFAULT 0,
      note TEXT NOT NULL DEFAULT '',
      corrected_by INTEGER REFERENCES users(id),
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, work_date)
    );

    CREATE TABLE IF NOT EXISTS attendance_breaks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      attendance_id INTEGER NOT NULL REFERENCES attendance_records(id) ON DELETE CASCADE,
      start_at TEXT NOT NULL,
      end_at TEXT,
      duration_minutes INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS leave_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      leave_type TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      days_count REAL NOT NULL DEFAULT 1,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
      reviewed_by INTEGER REFERENCES users(id),
      reviewer_remarks TEXT NOT NULL DEFAULT '',
      reviewed_at TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS holidays (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      holiday_date TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'company',
      description TEXT NOT NULL DEFAULT '',
      is_demo INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      client_name TEXT NOT NULL DEFAULT '',
      is_internal INTEGER NOT NULL DEFAULT 0,
      manager_id INTEGER REFERENCES users(id),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('planning', 'active', 'on_hold', 'completed')),
      start_date TEXT NOT NULL,
      deadline TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS project_members (
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role_in_project TEXT NOT NULL DEFAULT 'contributor',
      PRIMARY KEY (project_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      assignee_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_by INTEGER REFERENCES users(id),
      priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
      status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'under_review', 'revision_required', 'completed')),
      start_date TEXT,
      due_date TEXT,
      completed_at TEXT,
      raw_footage_link TEXT NOT NULL DEFAULT '',
      reference_video_link TEXT NOT NULL DEFAULT '',
      script_link TEXT NOT NULL DEFAULT '',
      aspect_ratio TEXT NOT NULL DEFAULT '',
      export_format TEXT NOT NULL DEFAULT '',
      client_feedback TEXT NOT NULL DEFAULT '',
      final_delivery_link TEXT NOT NULL DEFAULT '',
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS task_comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'general',
      author_id INTEGER REFERENCES users(id),
      is_pinned INTEGER NOT NULL DEFAULT 0,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      link TEXT NOT NULL DEFAULT '',
      is_read INTEGER NOT NULL DEFAULT 0,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS hr_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'general',
      description TEXT NOT NULL DEFAULT '',
      access_level TEXT NOT NULL DEFAULT 'all' CHECK (access_level IN ('all', 'manager_only', 'owner_only')),
      owner_user_id INTEGER REFERENCES users(id),
      file_url TEXT NOT NULL DEFAULT '',
      version TEXT NOT NULL DEFAULT '1.0',
      uploaded_by INTEGER REFERENCES users(id),
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS company_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_user_id INTEGER REFERENCES users(id),
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL DEFAULT '',
      details_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS task_checklists (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      label TEXT NOT NULL,
      is_done INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS project_comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS team_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      event_date TEXT NOT NULL,
      event_time TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'meeting',
      description TEXT NOT NULL DEFAULT '',
      created_by INTEGER REFERENCES users(id),
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS hr_document_acknowledgements (
      document_id INTEGER NOT NULL REFERENCES hr_documents(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      acknowledged_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (document_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS channels (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS channel_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body TEXT NOT NULL,
      attachment_label TEXT NOT NULL DEFAULT '',
      attachment_url TEXT NOT NULL DEFAULT '',
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS managed_files (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      folder TEXT NOT NULL DEFAULT 'Project files',
      name TEXT NOT NULL,
      file_type TEXT NOT NULL DEFAULT 'link',
      storage_url TEXT NOT NULL,
      project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
      access_level TEXT NOT NULL DEFAULT 'all' CHECK (access_level IN ('all', 'manager_only')),
      uploaded_by INTEGER REFERENCES users(id),
      size_label TEXT NOT NULL DEFAULT '',
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS file_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      file_id INTEGER NOT NULL REFERENCES managed_files(id) ON DELETE CASCADE,
      version_label TEXT NOT NULL,
      storage_url TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      uploaded_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS user_preferences (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      email_notifications INTEGER NOT NULL DEFAULT 1,
      task_alerts INTEGER NOT NULL DEFAULT 1,
      leave_alerts INTEGER NOT NULL DEFAULT 1,
      announcement_alerts INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS local_uploads (
      file_id INTEGER PRIMARY KEY REFERENCES managed_files(id) ON DELETE CASCADE,
      stored_name TEXT NOT NULL UNIQUE,
      mime_type TEXT NOT NULL,
      original_name TEXT NOT NULL,
      byte_size INTEGER NOT NULL DEFAULT 0
    );
  `);

  ensureDefaultTaxonomy(db);
}

export function ensureDefaultTaxonomy(db: DatabaseSync): void {
  // Seamlessly upgrade legacy team_lead role slug to manager on existing databases
  const legacyTeamLead = db
    .prepare(`SELECT id FROM roles WHERE slug = 'team_lead'`)
    .get() as { id: number } | undefined;
  const existingManager = db
    .prepare(`SELECT id FROM roles WHERE slug = 'manager'`)
    .get() as { id: number } | undefined;

  if (legacyTeamLead && !existingManager) {
    db.prepare(
      `UPDATE roles
       SET slug = 'manager',
           name = 'Manager',
           description = 'Manage team tasks, projects, deliverables, and project channels.'
       WHERE id = ?`
    ).run(legacyTeamLead.id);
    // Remove legacy attendance.view_all default when migrating team_lead -> manager
    db.prepare(
      `DELETE FROM role_permissions
       WHERE role_id = ?
         AND permission_id = (SELECT id FROM permissions WHERE key = 'attendance.view_all')`
    ).run(legacyTeamLead.id);
  }

  const roles = [
    {
      slug: "admin",
      name: "Admin",
      description: "Full access across company operations, people, approvals, analytics, and settings.",
    },
    {
      slug: "manager",
      name: "Manager",
      description: "Manage team tasks, projects, deliverables, and project channels.",
    },
    {
      slug: "employee",
      name: "Employee",
      description: "Scoped workspace: own attendance, assigned tasks and projects, directory, general channels and files.",
    },
  ];

  const insertRole = db.prepare(
    "INSERT OR IGNORE INTO roles (slug, name, description, is_system) VALUES (?, ?, ?, 1)"
  );
  const updateSystemRole = db.prepare(
    "UPDATE roles SET name = ?, description = ? WHERE slug = ? AND is_system = 1"
  );
  for (const r of roles) {
    insertRole.run(r.slug, r.name, r.description);
    updateSystemRole.run(r.name, r.description, r.slug);
  }

  const permissions = [
    { key: "dashboard.manager", category: "Dashboard", description: "View company-wide overview metrics and team workload" },
    { key: "employees.view_directory", category: "People", description: "Browse employee directory" },
    { key: "employees.view_confidential", category: "People", description: "View confidential HR fields, personal contacts, and HR notes" },
    { key: "employees.manage", category: "People", description: "Create, edit, and deactivate employee accounts" },
    { key: "attendance.self", category: "Time & HR", description: "Check in, check out, and view own attendance" },
    { key: "attendance.view_all", category: "Time & HR", description: "View all employees' attendance records" },
    { key: "attendance.edit_any", category: "Time & HR", description: "Correct or edit attendance records with audit logging" },
    { key: "tasks.view_own", category: "Work", description: "View and update status on own assigned tasks" },
    { key: "tasks.manage_all", category: "Work", description: "Assign, review, and manage team tasks" },
    { key: "projects.view", category: "Work", description: "View assigned projects" },
    { key: "projects.manage", category: "Work", description: "Create and manage projects and team assignments" },
    { key: "leaves.self", category: "Time & HR", description: "Submit and view own leave requests" },
    { key: "leaves.approve", category: "Time & HR", description: "Approve or reject employee leave requests" },
    { key: "announcements.manage", category: "Communication", description: "Create and pin company announcements" },
    { key: "settings.manage", category: "System", description: "Manage company settings, roles, and permissions" },
    { key: "audit.view", category: "System", description: "Access system audit logs" },
  ];

  const insertPerm = db.prepare(
    "INSERT OR IGNORE INTO permissions (key, category, description) VALUES (?, ?, ?)"
  );
  for (const p of permissions) {
    insertPerm.run(p.key, p.category, p.description);
  }

  const roleMap = new Map<string, number>();
  for (const row of db.prepare("SELECT id, slug FROM roles").all() as Array<{ id: number; slug: string }>) {
    roleMap.set(row.slug, row.id);
  }
  const permMap = new Map<string, number>();
  for (const row of db.prepare("SELECT id, key FROM permissions").all() as Array<{ id: number; key: string }>) {
    permMap.set(row.key, row.id);
  }

  const assignPerm = db.prepare(
    "INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)"
  );

  // Admin gets full access (every permission)
  const adminRoleId = roleMap.get("admin")!;
  for (const permId of permMap.values()) {
    assignPerm.run(adminRoleId, permId);
  }

  // Manager permissions (limited to managing tasks & projects + own staff baseline)
  const managerRoleId = roleMap.get("manager")!;
  const managerPermCount = (
    db.prepare(`SELECT COUNT(*) as cnt FROM role_permissions WHERE role_id = ?`).get(managerRoleId) as {
      cnt: number;
    }
  ).cnt;
  if (managerPermCount === 0) {
    const managerPerms = [
      "employees.view_directory",
      "attendance.self",
      "tasks.view_own",
      "tasks.manage_all",
      "projects.view",
      "projects.manage",
      "leaves.self",
    ];
    for (const key of managerPerms) {
      const pid = permMap.get(key);
      if (pid) assignPerm.run(managerRoleId, pid);
    }
  }

  // Employee permissions (scoped: own tasks/attendance/leaves, assigned projects, directory & general workspace)
  const employeeRoleId = roleMap.get("employee")!;
  const employeePermCount = (
    db.prepare(`SELECT COUNT(*) as cnt FROM role_permissions WHERE role_id = ?`).get(employeeRoleId) as {
      cnt: number;
    }
  ).cnt;
  if (employeePermCount === 0) {
    const employeePerms = [
      "employees.view_directory",
      "attendance.self",
      "tasks.view_own",
      "projects.view",
      "leaves.self",
    ];
    for (const key of employeePerms) {
      const pid = permMap.get(key);
      if (pid) assignPerm.run(employeeRoleId, pid);
    }
  }

  const defaultDepts = [
    { name: "Management", description: "Company leadership, operations, and client oversight" },
    { name: "Video Editing", description: "Short-form, long-form, motion reels, and post-production" },
    { name: "Graphic Design", description: "Brand identity, thumbnails, social creatives, and visual systems" },
    { name: "Technical & Operations", description: "Engineering, automation, IT systems, and studio support" },
  ];
  const insertDept = db.prepare(
    "INSERT OR IGNORE INTO departments (name, description) VALUES (?, ?)"
  );
  for (const d of defaultDepts) {
    insertDept.run(d.name, d.description);
  }

  const defaultSettings: Array<[string, string]> = [
    ["company_name", "Grow Socialee"],
    ["tagline", "One workspace. Every workflow."],
    ["timezone", process.env.COMPANY_TIMEZONE || "Asia/Kolkata"],
    ["work_start_hour", process.env.WORK_START_HOUR || "10"],
    ["work_start_minute", process.env.WORK_START_MINUTE || "0"],
    ["late_grace_minutes", process.env.LATE_GRACE_MINUTES || "15"],
  ];
  const insertSetting = db.prepare(
    "INSERT OR IGNORE INTO company_settings (key, value) VALUES (?, ?)"
  );
  for (const [k, v] of defaultSettings) {
    insertSetting.run(k, v);
  }
}

export function logAudit(
  db: DatabaseSync,
  actorUserId: number | null,
  action: string,
  targetType: string,
  targetId: string | number = "",
  details: Record<string, unknown> = {}
): void {
  db.prepare(
    `INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, details_json)
     VALUES (?, ?, ?, ?, ?)`
  ).run(actorUserId, action, targetType, String(targetId), JSON.stringify(details));
}
