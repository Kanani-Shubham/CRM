import type { DatabaseSync } from "node:sqlite";
import { Router } from "express";
import { requireAuth } from "../auth.js";

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function createDashboardRouter(db: DatabaseSync): Router {
  const router = Router();

  router.get("/", requireAuth, (req, res) => {
    const user = req.user!;
    const today = todayIsoDate();

    const todayAttendance = db
      .prepare(
        `SELECT id, work_date, check_in_at, check_out_at, status, late_minutes, total_minutes
         FROM attendance_records
         WHERE user_id = ? AND work_date = ?`
      )
      .get(user.id, today) as
      | {
          id: number;
          work_date: string;
          check_in_at: string | null;
          check_out_at: string | null;
          status: string;
          late_minutes: number;
          total_minutes: number;
        }
      | undefined;

    // Calculate live working minutes if checked in and not yet checked out
    let liveMinutesToday = todayAttendance?.total_minutes ?? 0;
    if (todayAttendance?.check_in_at && !todayAttendance.check_out_at) {
      const diffMs = Date.now() - new Date(todayAttendance.check_in_at).getTime();
      liveMinutesToday = Math.max(0, Math.floor(diffMs / 60000));
    }

    const myTasks = db
      .prepare(
        `SELECT t.id, t.title, t.priority, t.status, t.due_date, t.aspect_ratio, t.export_format,
                p.id as project_id, p.name as project_name
         FROM tasks t
         LEFT JOIN projects p ON p.id = t.project_id
         WHERE t.assignee_id = ?
         ORDER BY CASE WHEN t.due_date IS NULL THEN 1 ELSE 0 END, t.due_date ASC, t.id DESC`
      )
      .all(user.id) as Array<{
      id: number;
      title: string;
      priority: string;
      status: string;
      due_date: string | null;
      aspect_ratio: string;
      export_format: string;
      project_id: number | null;
      project_name: string | null;
    }>;

    const tasksDueToday = myTasks.filter((t) => t.status !== "completed" && t.due_date === today);
    const pendingTasks = myTasks.filter((t) => t.status !== "completed");
    const upcomingDeadlines = myTasks
      .filter((t) => t.status !== "completed" && t.due_date && t.due_date >= today)
      .slice(0, 5);

    const assignedProjects = db
      .prepare(
        `SELECT p.id, p.name, p.client_name, p.is_internal, p.status, p.start_date, p.deadline,
                COUNT(t.id) as total_tasks,
                SUM(CASE WHEN t.status = 'completed' THEN 1 ELSE 0 END) as completed_tasks
         FROM projects p
         JOIN project_members pm ON pm.project_id = p.id
         LEFT JOIN tasks t ON t.project_id = p.id
         WHERE pm.user_id = ?
         GROUP BY p.id
         ORDER BY p.deadline ASC`
      )
      .all(user.id) as Array<{
      id: number;
      name: string;
      client_name: string;
      is_internal: number;
      status: string;
      start_date: string;
      deadline: string;
      total_tasks: number;
      completed_tasks: number;
    }>;

    const formattedAssignedProjects = assignedProjects.map((p) => ({
      ...p,
      progressPercent: p.total_tasks > 0 ? Math.round((p.completed_tasks / p.total_tasks) * 100) : 0,
    }));

    const recentAnnouncements = db
      .prepare(
        `SELECT a.id, a.title, a.body, a.category, a.is_pinned, a.created_at,
                ep.full_name as author_name, ep.designation as author_designation
         FROM announcements a
         LEFT JOIN employee_profiles ep ON ep.user_id = a.author_id
         ORDER BY a.is_pinned DESC, a.created_at DESC
         LIMIT 4`
      )
      .all();

    const upcomingHolidays = db
      .prepare(
        `SELECT id, title, holiday_date, type, description
         FROM holidays
         WHERE holiday_date >= ?
         ORDER BY holiday_date ASC
         LIMIT 4`
      )
      .all(today);

    const personal = {
      today,
      serverNow: new Date().toISOString(),
      attendance: todayAttendance
        ? {
            ...todayAttendance,
            liveMinutesToday,
          }
        : null,
      tasksDueToday,
      pendingTasks,
      upcomingDeadlines,
      assignedProjects: formattedAssignedProjects,
      recentAnnouncements,
      upcomingHolidays,
    };

    if (!user.permissions.has("dashboard.manager")) {
      res.json({ personal, manager: null });
      return;
    }

    // Manager / Admin overview (permission-gated)
    const activeEmployees = db
      .prepare(
        `SELECT u.id, ep.full_name, ep.designation, ep.employee_code, ep.employment_status,
                COALESCE(d.name, 'Unassigned') as department_name
         FROM users u
         JOIN employee_profiles ep ON ep.user_id = u.id
         LEFT JOIN departments d ON d.id = ep.department_id
         WHERE u.is_active = 1
         ORDER BY ep.employee_code ASC`
      )
      .all() as Array<{
      id: number;
      full_name: string;
      designation: string;
      employee_code: string;
      employment_status: string;
      department_name: string;
    }>;

    const todayAttendanceAll = db
      .prepare(
        `SELECT user_id, status, check_in_at, check_out_at, late_minutes
         FROM attendance_records
         WHERE work_date = ?`
      )
      .all(today) as Array<{
      user_id: number;
      status: string;
      check_in_at: string | null;
      check_out_at: string | null;
      late_minutes: number;
    }>;

    const attByUser = new Map(todayAttendanceAll.map((a) => [a.user_id, a]));

    let presentTodayCount = 0;
    let onLeaveTodayCount = 0;
    let absentOrUnmarkedCount = 0;

    const attendanceSnapshot = activeEmployees.map((emp) => {
      const att = attByUser.get(emp.id);
      let effectiveStatus = "not_checked_in";
      if (att) {
        effectiveStatus = att.status;
        if (att.status === "on_leave") {
          onLeaveTodayCount++;
        } else if (att.status === "absent") {
          absentOrUnmarkedCount++;
        } else {
          presentTodayCount++;
        }
      } else if (emp.employment_status === "on_leave") {
        effectiveStatus = "on_leave";
        onLeaveTodayCount++;
      } else {
        absentOrUnmarkedCount++;
      }
      return {
        userId: emp.id,
        employeeCode: emp.employee_code,
        fullName: emp.full_name,
        designation: emp.designation,
        departmentName: emp.department_name,
        status: effectiveStatus,
        checkInAt: att?.check_in_at ?? null,
        checkOutAt: att?.check_out_at ?? null,
        lateMinutes: att?.late_minutes ?? 0,
      };
    });

    const taskAgg = db
      .prepare(
        `SELECT
           SUM(CASE WHEN status != 'completed' THEN 1 ELSE 0 END) as pending_tasks,
           SUM(CASE WHEN status != 'completed' AND due_date IS NOT NULL AND due_date < ? THEN 1 ELSE 0 END) as overdue_tasks
         FROM tasks`
      )
      .get(today) as { pending_tasks: number | null; overdue_tasks: number | null };

    const allProjects = db
      .prepare(
        `SELECT p.id, p.name, p.client_name, p.is_internal, p.status, p.deadline,
                COUNT(t.id) as total_tasks,
                SUM(CASE WHEN t.status = 'completed' THEN 1 ELSE 0 END) as completed_tasks
         FROM projects p
         LEFT JOIN tasks t ON t.project_id = p.id
         GROUP BY p.id
         ORDER BY p.deadline ASC`
      )
      .all() as Array<{
      id: number;
      name: string;
      client_name: string;
      is_internal: number;
      status: string;
      deadline: string;
      total_tasks: number;
      completed_tasks: number;
    }>;

    const activeProjects = allProjects.filter((p) => p.status === "active");
    const projectsWithProgress = allProjects.map((p) => ({
      ...p,
      progressPercent: p.total_tasks > 0 ? Math.round((p.completed_tasks / p.total_tasks) * 100) : 0,
    }));
    const avgProjectCompletion =
      projectsWithProgress.length > 0
        ? Math.round(
            projectsWithProgress.reduce((acc, p) => acc + p.progressPercent, 0) /
              projectsWithProgress.length
          )
        : 0;

    const teamWorkload = db
      .prepare(
        `SELECT u.id as user_id, ep.full_name, ep.designation,
                COALESCE(d.name, 'Unassigned') as department_name,
                SUM(CASE WHEN t.status != 'completed' AND t.id IS NOT NULL THEN 1 ELSE 0 END) as active_tasks,
                SUM(CASE WHEN t.status = 'completed' THEN 1 ELSE 0 END) as completed_tasks,
                SUM(CASE WHEN t.status IN ('under_review', 'revision_required') THEN 1 ELSE 0 END) as review_tasks
         FROM users u
         JOIN employee_profiles ep ON ep.user_id = u.id
         LEFT JOIN departments d ON d.id = ep.department_id
         LEFT JOIN tasks t ON t.assignee_id = u.id
         WHERE u.is_active = 1
         GROUP BY u.id
         ORDER BY active_tasks DESC, ep.full_name ASC`
      )
      .all();

    const pendingApprovals = db
      .prepare(
        `SELECT lr.id, lr.user_id, lr.leave_type, lr.start_date, lr.end_date, lr.days_count, lr.reason, lr.created_at,
                ep.full_name, ep.designation, COALESCE(d.name, 'Unassigned') as department_name
         FROM leave_requests lr
         JOIN employee_profiles ep ON ep.user_id = lr.user_id
         LEFT JOIN departments d ON d.id = ep.department_id
         WHERE lr.status = 'pending'
         ORDER BY lr.created_at ASC`
      )
      .all();

    const recentAuditLogs = db
      .prepare(
        `SELECT al.id, al.action, al.target_type, al.target_id, al.created_at,
                ep.full_name as actor_name
         FROM audit_logs al
         LEFT JOIN employee_profiles ep ON ep.user_id = al.actor_user_id
         ORDER BY al.id DESC
         LIMIT 8`
      )
      .all();

    res.json({
      personal,
      manager: {
        stats: {
          totalEmployees: activeEmployees.length,
          presentToday: presentTodayCount,
          absentToday: absentOrUnmarkedCount,
          onLeaveToday: onLeaveTodayCount,
          pendingTasks: taskAgg.pending_tasks ?? 0,
          overdueTasks: taskAgg.overdue_tasks ?? 0,
          activeProjects: activeProjects.length,
          avgProjectCompletion,
          pendingApprovalsCount: pendingApprovals.length,
        },
        projects: projectsWithProgress,
        teamWorkload,
        attendanceSnapshot,
        pendingApprovals,
        recentAuditLogs,
      },
    });
  });

  return router;
}
