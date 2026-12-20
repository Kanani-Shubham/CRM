import type { DatabaseSync } from "node:sqlite";
import { Router } from "express";
import { z } from "zod";
import { hashPassword, requireAuth, requirePermission } from "../auth.js";
import { logAudit } from "../db.js";

const createEmployeeSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  roleSlug: z.enum(["admin", "manager", "employee"]).default("employee"),
  employeeCode: z.string().min(2).max(20).optional(),
  fullName: z.string().min(2).max(120),
  designation: z.string().min(2).max(120),
  departmentId: z.number().int().positive().nullable().optional(),
  reportingManagerId: z.number().int().positive().nullable().optional(),
  joiningDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  phone: z.string().max(40).optional().default(""),
  personalEmail: z.string().max(120).optional().default(""),
  emergencyContact: z.string().max(160).optional().default(""),
  address: z.string().max(240).optional().default(""),
  skills: z.array(z.string().min(1).max(40)).optional().default([]),
  bio: z.string().max(600).optional().default(""),
  employmentStatus: z.enum(["active", "on_leave", "inactive"]).optional().default("active"),
  hrNotes: z.string().max(1000).optional().default(""),
});

const adminUpdateSchema = z.object({
  fullName: z.string().min(2).max(120).optional(),
  designation: z.string().min(2).max(120).optional(),
  departmentId: z.number().int().positive().nullable().optional(),
  roleSlug: z.enum(["admin", "manager", "employee"]).optional(),
  reportingManagerId: z.number().int().positive().nullable().optional(),
  joiningDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  phone: z.string().max(40).optional(),
  personalEmail: z.string().max(120).optional(),
  emergencyContact: z.string().max(160).optional(),
  address: z.string().max(240).optional(),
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
  skills: z.array(z.string().min(1).max(40)).optional(),
  bio: z.string().max(600).optional(),
  avatarUrl: z.string().max(500).optional(),
});

function parseSkills(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export function createEmployeesRouter(db: DatabaseSync): Router {
  const router = Router();

  // Directory listing
  router.get("/", requirePermission("employees.view_directory"), (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q.trim().toLowerCase() : "";
    const departmentId = req.query.departmentId ? Number(req.query.departmentId) : null;
    const status = typeof req.query.status === "string" ? req.query.status.trim() : "";

    const canSeeConfidential = req.user!.permissions.has("employees.view_confidential");
    const canManage = req.user!.permissions.has("employees.manage");

    const rows = db
      .prepare(
        `SELECT u.id, u.email, u.is_active, u.is_demo,
                r.slug as role_slug, r.name as role_name,
                ep.employee_code, ep.full_name, ep.designation,
                ep.department_id, COALESCE(d.name, 'Unassigned') as department_name,
                ep.joining_date, ep.work_email, ep.phone, ep.skills_json,
                ep.avatar_url, ep.employment_status,
                mgr.full_name as reporting_manager_name
         FROM users u
         JOIN roles r ON r.id = u.role_id
         JOIN employee_profiles ep ON ep.user_id = u.id
         LEFT JOIN departments d ON d.id = ep.department_id
         LEFT JOIN employee_profiles mgr ON mgr.user_id = ep.reporting_manager_id
         ORDER BY ep.employee_code ASC`
      )
      .all() as Array<{
      id: number;
      email: string;
      is_active: number;
      is_demo: number;
      role_slug: string;
      role_name: string;
      employee_code: string;
      full_name: string;
      designation: string;
      department_id: number | null;
      department_name: string;
      joining_date: string;
      work_email: string;
      phone: string;
      skills_json: string;
      avatar_url: string;
      employment_status: string;
      reporting_manager_name: string | null;
    }>;

    const filtered = rows.filter((row) => {
      // Non-admins only see active employees in the directory (not deactivated accounts)
      if (!canManage && row.is_active !== 1) return false;
      if (departmentId && row.department_id !== departmentId) return false;
      if (status && status !== "all" && row.employment_status !== status) return false;
      if (q) {
        const skills = parseSkills(row.skills_json).join(" ").toLowerCase();
        const hay = `${row.full_name} ${row.designation} ${row.department_name} ${row.employee_code} ${row.work_email} ${skills}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const employees = filtered.map((row) => {
      const isSelf = row.id === req.user!.id;
      return {
        id: row.id,
        employeeCode: row.employee_code,
        fullName: row.full_name,
        designation: row.designation,
        departmentId: row.department_id,
        departmentName: row.department_name,
        roleSlug: row.role_slug,
        roleName: row.role_name,
        joiningDate: row.joining_date,
        workEmail: row.work_email,
        // Phone number respects permissions: visible to Admin/Manager, self, or general work contact
        phone: canSeeConfidential || isSelf ? row.phone : "",
        phoneRestricted: !canSeeConfidential && !isSelf,
        skills: parseSkills(row.skills_json),
        avatarUrl: row.avatar_url,
        employmentStatus: row.employment_status,
        isActive: row.is_active === 1,
        isDemo: row.is_demo === 1,
        reportingManagerName: row.reporting_manager_name,
      };
    });

    res.json({ employees });
  });

  // Single Employee Profile
  router.get("/:id", requirePermission("employees.view_directory"), (req, res) => {
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      res.status(400).json({ error: "Invalid employee ID" });
      return;
    }

    const row = db
      .prepare(
        `SELECT u.id, u.email, u.is_active, u.is_demo,
                r.slug as role_slug, r.name as role_name,
                ep.id as profile_id, ep.employee_code, ep.full_name, ep.designation,
                ep.department_id, COALESCE(d.name, 'Unassigned') as department_name,
                ep.reporting_manager_id, mgr.full_name as reporting_manager_name,
                ep.joining_date, ep.work_email, ep.phone, ep.personal_email,
                ep.emergency_contact, ep.address, ep.skills_json, ep.avatar_url,
                ep.bio, ep.employment_status, ep.hr_notes
         FROM users u
         JOIN roles r ON r.id = u.role_id
         JOIN employee_profiles ep ON ep.user_id = u.id
         LEFT JOIN departments d ON d.id = ep.department_id
         LEFT JOIN employee_profiles mgr ON mgr.user_id = ep.reporting_manager_id
         WHERE u.id = ?`
      )
      .get(targetId) as
      | {
          id: number;
          email: string;
          is_active: number;
          is_demo: number;
          role_slug: string;
          role_name: string;
          profile_id: number;
          employee_code: string;
          full_name: string;
          designation: string;
          department_id: number | null;
          department_name: string;
          reporting_manager_id: number | null;
          reporting_manager_name: string | null;
          joining_date: string;
          work_email: string;
          phone: string;
          personal_email: string;
          emergency_contact: string;
          address: string;
          skills_json: string;
          avatar_url: string;
          bio: string;
          employment_status: string;
          hr_notes: string;
        }
      | undefined;

    if (!row) {
      res.status(404).json({ error: "Employee not found" });
      return;
    }

    const isSelf = req.user!.id === targetId;
    const canSeeConfidential = req.user!.permissions.has("employees.view_confidential");
    const canSeeAttendance = isSelf || req.user!.permissions.has("attendance.view_all");
    const canManage = req.user!.permissions.has("employees.manage");
    const canSeeTasks = isSelf || req.user!.permissions.has("tasks.manage_all");
    const canManageProjects = req.user!.permissions.has("projects.manage");

    if (!canManage && row.is_active !== 1 && !isSelf) {
      res.status(404).json({ error: "Employee not found" });
      return;
    }

    // Tabs data (permission-scoped)
    const attendance = canSeeAttendance
      ? db
          .prepare(
            `SELECT id, work_date, check_in_at, check_out_at, status, late_minutes, total_minutes, note
             FROM attendance_records
             WHERE user_id = ?
             ORDER BY work_date DESC
             LIMIT 14`
          )
          .all(targetId)
      : null;

    const tasks = canSeeTasks
      ? db
          .prepare(
            `SELECT t.id, t.title, t.priority, t.status, t.due_date, p.name as project_name
             FROM tasks t
             LEFT JOIN projects p ON p.id = t.project_id
             WHERE t.assignee_id = ?
             ORDER BY CASE WHEN t.status = 'completed' THEN 1 ELSE 0 END, t.due_date ASC`
          )
          .all(targetId)
      : [];

    const allTargetProjects = db
      .prepare(
        `SELECT p.id, p.name, p.client_name, p.status, p.deadline, pm.role_in_project,
                COUNT(t.id) as total_tasks,
                SUM(CASE WHEN t.status = 'completed' THEN 1 ELSE 0 END) as completed_tasks
         FROM projects p
         JOIN project_members pm ON pm.project_id = p.id
         LEFT JOIN tasks t ON t.project_id = p.id
         WHERE pm.user_id = ?
         GROUP BY p.id`
      )
      .all(targetId) as Array<{
      id: number;
      name: string;
      client_name: string;
      status: string;
      deadline: string;
      role_in_project: string;
      total_tasks: number;
      completed_tasks: number;
    }>;

    let projects = allTargetProjects;
    if (!isSelf && !canManageProjects) {
      const viewerProjectIds = new Set(
        (
          db
            .prepare(
              `SELECT project_id FROM project_members WHERE user_id = ?
               UNION SELECT id as project_id FROM projects WHERE manager_id = ?`
            )
            .all(req.user!.id, req.user!.id) as Array<{ project_id: number }>
        ).map((r) => r.project_id)
      );
      projects = allTargetProjects.filter((p) => viewerProjectIds.has(p.id));
    }

    const documents = db
      .prepare(
        `SELECT id, title, category, description, access_level, version, created_at
         FROM hr_documents
         WHERE access_level = 'all'
            OR (? = 1 AND access_level = 'manager_only')
            OR (access_level = 'owner_only' AND owner_user_id = ?)
         ORDER BY created_at DESC`
      )
      .all(canSeeConfidential ? 1 : 0, targetId);

    res.json({
      employee: {
        id: row.id,
        employeeCode: row.employee_code,
        fullName: row.full_name,
        designation: row.designation,
        departmentId: row.department_id,
        departmentName: row.department_name,
        roleSlug: row.role_slug,
        roleName: row.role_name,
        reportingManagerId: row.reporting_manager_id,
        reportingManagerName: row.reporting_manager_name,
        joiningDate: row.joining_date,
        workEmail: row.work_email,
        phone: canSeeConfidential || isSelf ? row.phone : "",
        skills: parseSkills(row.skills_json),
        avatarUrl: row.avatar_url,
        bio: row.bio,
        employmentStatus: row.employment_status,
        isActive: row.is_active === 1,
        isDemo: row.is_demo === 1,
        // Confidential fields strictly scoped
        confidential: canSeeConfidential || isSelf
          ? {
              personalEmail: row.personal_email,
              emergencyContact: row.emergency_contact,
              address: row.address,
              hrNotes: canSeeConfidential ? row.hr_notes : null,
            }
          : null,
      },
      tabs: {
        attendanceRestricted: !canSeeAttendance,
        attendance,
        tasksRestricted: !canSeeTasks,
        tasks,
        projects: projects.map((p) => ({
          ...p,
          progressPercent:
            p.total_tasks > 0 ? Math.round((p.completed_tasks / p.total_tasks) * 100) : 0,
        })),
        documents,
      },
    });
  });

  // Create employee (Admin only)
  router.post("/", requirePermission("employees.manage"), (req, res) => {
    const parsed = createEmployeeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid employee payload" });
      return;
    }

    const data = parsed.data;
    const email = data.email.trim().toLowerCase();

    const existing = db.prepare(`SELECT id FROM users WHERE LOWER(email) = ?`).get(email);
    if (existing) {
      res.status(409).json({ error: "An account with this work email already exists." });
      return;
    }

    const roleRow = db.prepare(`SELECT id FROM roles WHERE slug = ?`).get(data.roleSlug) as
      | { id: number }
      | undefined;
    if (!roleRow) {
      res.status(400).json({ error: "Invalid role specified." });
      return;
    }

    const countRow = db.prepare(`SELECT COUNT(*) as cnt FROM employee_profiles`).get() as {
      cnt: number;
    };
    const employeeCode =
      data.employeeCode?.trim().toUpperCase() ||
      `GS-${String(countRow.cnt + 1).padStart(3, "0")}`;

    const codeExists = db
      .prepare(`SELECT id FROM employee_profiles WHERE employee_code = ?`)
      .get(employeeCode);
    if (codeExists) {
      res.status(409).json({ error: `Employee ID ${employeeCode} is already in use.` });
      return;
    }

    const passwordHash = hashPassword(data.password);
    const userInsert = db
      .prepare(`INSERT INTO users (email, password_hash, role_id, is_active, is_demo) VALUES (?, ?, ?, 1, 0)`)
      .run(email, passwordHash, roleRow.id);
    const newUserId = Number(userInsert.lastInsertRowid);

    db.prepare(
      `INSERT INTO employee_profiles (
        user_id, employee_code, full_name, designation, department_id, reporting_manager_id,
        joining_date, work_email, phone, personal_email, emergency_contact, address,
        skills_json, bio, employment_status, hr_notes, is_demo
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
    ).run(
      newUserId,
      employeeCode,
      data.fullName.trim(),
      data.designation.trim(),
      data.departmentId ?? null,
      data.reportingManagerId ?? req.user!.id,
      data.joiningDate,
      email,
      data.phone,
      data.personalEmail,
      data.emergencyContact,
      data.address,
      JSON.stringify(data.skills),
      data.bio,
      data.employmentStatus,
      data.hrNotes
    );

    db.prepare(
      `INSERT INTO notifications (user_id, type, title, body, link, is_read, is_demo)
       VALUES (?, 'welcome', 'Welcome to Grow Socialee', 'Your portal profile has been set up.', '/profile', 0, 0)`
    ).run(newUserId);

    logAudit(db, req.user!.id, "employee.created", "user", newUserId, {
      employeeCode,
      fullName: data.fullName,
      roleSlug: data.roleSlug,
    });

    res.status(201).json({ id: newUserId, employeeCode });
  });

  // Update employee (Admin can edit full record; Employee can only update safe personal fields on self)
  router.patch("/:id", requireAuth, (req, res) => {
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      res.status(400).json({ error: "Invalid employee ID" });
      return;
    }

    const canManage = req.user!.permissions.has("employees.manage");
    const isSelf = req.user!.id === targetId;

    if (!canManage && !isSelf) {
      res.status(403).json({ error: "You do not have permission to edit another employee's profile." });
      return;
    }

    const existing = db
      .prepare(`SELECT id FROM users WHERE id = ?`)
      .get(targetId) as { id: number } | undefined;
    if (!existing) {
      res.status(404).json({ error: "Employee not found" });
      return;
    }

    if (!canManage) {
      // Check if employee attempted to alter restricted fields
      const restrictedKeys = [
        "fullName",
        "designation",
        "departmentId",
        "roleSlug",
        "reportingManagerId",
        "joiningDate",
        "employmentStatus",
        "hrNotes",
      ];
      const attemptedRestricted = restrictedKeys.some((k) => k in (req.body || {}));
      if (attemptedRestricted) {
        res.status(403).json({
          error: "Employees cannot change role, department, employment status, or HR records.",
        });
        return;
      }

      const parsed = selfUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid profile update" });
        return;
      }

      const d = parsed.data;
      const updates: string[] = [];
      const params: Array<string | number | null> = [];

      if (d.phone !== undefined) {
        updates.push("phone = ?");
        params.push(d.phone);
      }
      if (d.personalEmail !== undefined) {
        updates.push("personal_email = ?");
        params.push(d.personalEmail);
      }
      if (d.emergencyContact !== undefined) {
        updates.push("emergency_contact = ?");
        params.push(d.emergencyContact);
      }
      if (d.address !== undefined) {
        updates.push("address = ?");
        params.push(d.address);
      }
      if (d.skills !== undefined) {
        updates.push("skills_json = ?");
        params.push(JSON.stringify(d.skills));
      }
      if (d.bio !== undefined) {
        updates.push("bio = ?");
        params.push(d.bio);
      }
      if (d.avatarUrl !== undefined) {
        updates.push("avatar_url = ?");
        params.push(d.avatarUrl);
      }

      if (updates.length > 0) {
        updates.push("updated_at = datetime('now')");
        params.push(targetId);
        db.prepare(`UPDATE employee_profiles SET ${updates.join(", ")} WHERE user_id = ?`).run(
          ...params
        );
        logAudit(db, req.user!.id, "employee.self_updated", "user", targetId, {
          fields: Object.keys(d),
        });
      }

      res.json({ ok: true });
      return;
    }

    const parsed = adminUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid update payload" });
      return;
    }

    const d = parsed.data;
    if (d.roleSlug) {
      if (targetId === req.user!.id && d.roleSlug !== "admin") {
        res.status(400).json({ error: "You cannot downgrade your own admin role." });
        return;
      }
      const roleRow = db.prepare(`SELECT id FROM roles WHERE slug = ?`).get(d.roleSlug) as
        | { id: number }
        | undefined;
      if (!roleRow) {
        res.status(400).json({ error: "Invalid role" });
        return;
      }
      db.prepare(`UPDATE users SET role_id = ?, updated_at = datetime('now') WHERE id = ?`).run(
        roleRow.id,
        targetId
      );
    }

    const updates: string[] = [];
    const params: Array<string | number | null> = [];
    const mapField = (col: string, val: string | number | null | undefined) => {
      if (val !== undefined) {
        updates.push(`${col} = ?`);
        params.push(val);
      }
    };

    mapField("full_name", d.fullName);
    mapField("designation", d.designation);
    mapField("department_id", d.departmentId);
    mapField("reporting_manager_id", d.reportingManagerId);
    mapField("joining_date", d.joiningDate);
    mapField("phone", d.phone);
    mapField("personal_email", d.personalEmail);
    mapField("emergency_contact", d.emergencyContact);
    mapField("address", d.address);
    if (d.skills !== undefined) {
      mapField("skills_json", JSON.stringify(d.skills));
    }
    mapField("bio", d.bio);
    mapField("avatar_url", d.avatarUrl);
    mapField("employment_status", d.employmentStatus);
    mapField("hr_notes", d.hrNotes);

    if (updates.length > 0) {
      updates.push("updated_at = datetime('now')");
      params.push(targetId);
      db.prepare(`UPDATE employee_profiles SET ${updates.join(", ")} WHERE user_id = ?`).run(
        ...params
      );
    }

    logAudit(db, req.user!.id, "employee.admin_updated", "user", targetId, {
      fields: Object.keys(d),
    });

    res.json({ ok: true });
  });

  // Deactivate employee (Admin only)
  router.post("/:id/deactivate", requirePermission("employees.manage"), (req, res) => {
    const targetId = Number(req.params.id);
    if (targetId === req.user!.id) {
      res.status(400).json({ error: "You cannot deactivate your own account." });
      return;
    }

    const row = db.prepare(`SELECT id FROM users WHERE id = ?`).get(targetId);
    if (!row) {
      res.status(404).json({ error: "Employee not found" });
      return;
    }

    db.prepare(`UPDATE users SET is_active = 0, updated_at = datetime('now') WHERE id = ?`).run(
      targetId
    );
    db.prepare(
      `UPDATE employee_profiles SET employment_status = 'inactive', updated_at = datetime('now') WHERE user_id = ?`
    ).run(targetId);
    db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(targetId);

    logAudit(db, req.user!.id, "employee.deactivated", "user", targetId);
    res.json({ ok: true });
  });

  // Reactivate employee (Admin only)
  router.post("/:id/reactivate", requirePermission("employees.manage"), (req, res) => {
    const targetId = Number(req.params.id);
    const row = db.prepare(`SELECT id FROM users WHERE id = ?`).get(targetId);
    if (!row) {
      res.status(404).json({ error: "Employee not found" });
      return;
    }

    db.prepare(`UPDATE users SET is_active = 1, updated_at = datetime('now') WHERE id = ?`).run(
      targetId
    );
    db.prepare(
      `UPDATE employee_profiles SET employment_status = 'active', updated_at = datetime('now') WHERE user_id = ?`
    ).run(targetId);

    logAudit(db, req.user!.id, "employee.reactivated", "user", targetId);
    res.json({ ok: true });
  });

  return router;
}
