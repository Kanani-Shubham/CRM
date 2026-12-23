import { Router } from "express";
import type { FirebaseAdminServices } from "../firebase/admin.js";
import { COLLECTIONS, getBusinessDate, getDocsByIds, toIsoOrNull, toIsoString } from "../firebase/firestore.js";
import { requireAuth } from "../middleware/firebaseAuth.js";

export function createDashboardRouter(services: FirebaseAdminServices): Router {
  const router = Router();
  const { db } = services;

  router.get("/", requireAuth, async (req, res) => {
    const user = req.user!;
    const now = new Date();
    const today = getBusinessDate(now);

    const attDocId = `${user.uid}_${today}`;
    const [attSnap, myTasksSnap, myMembersSnap, annSnap, holSnap] = await Promise.all([
      db.collection(COLLECTIONS.attendanceRecords).doc(attDocId).get(),
      db.collection(COLLECTIONS.tasks).where("assigneeId", "==", user.uid).get(),
      db.collection(COLLECTIONS.projectMembers).where("userId", "==", user.uid).get(),
      db.collection(COLLECTIONS.announcements).get(),
      db.collection(COLLECTIONS.holidays).where("holidayDate", ">=", today).orderBy("holidayDate", "asc").limit(4).get(),
    ]);

    let todayAttendance: Record<string, unknown> | null = null;
    if (attSnap.exists) {
      const a = attSnap.data() || {};
      const checkInAt = toIsoOrNull(a.checkInAt);
      const checkOutAt = toIsoOrNull(a.checkOutAt);
      let liveMinutesToday = Number(a.totalMinutes || 0);
      if (checkInAt && !checkOutAt) {
        const breaksSnap = await db
          .collection(COLLECTIONS.attendanceBreaks)
          .where("attendanceId", "==", attSnap.id)
          .get();
        let breakMinutes = 0;
        for (const bDoc of breaksSnap.docs) {
          const b = bDoc.data() || {};
          const bEnd = toIsoOrNull(b.endAt);
          if (bEnd) {
            breakMinutes += Number(b.durationMinutes || 0);
          } else {
            const bStart = toIsoOrNull(b.startAt);
            if (bStart) {
              breakMinutes += Math.max(0, Math.floor((now.getTime() - new Date(bStart).getTime()) / 60000));
            }
          }
        }
        const elapsed = Math.max(0, Math.floor((now.getTime() - new Date(checkInAt).getTime()) / 60000));
        liveMinutesToday = Math.max(0, elapsed - breakMinutes);
      }
      todayAttendance = {
        id: attSnap.id,
        work_date: String(a.workDate || today),
        check_in_at: checkInAt,
        check_out_at: checkOutAt,
        status: String(a.status || "present"),
        late_minutes: Number(a.lateMinutes || 0),
        total_minutes: Number(a.totalMinutes || 0),
        liveMinutesToday,
      };
    }

    // Collect project names for user's tasks & assigned projects
    const myTaskProjectIds = myTasksSnap.docs
      .map((d) => String(d.data()?.projectId || ""))
      .filter(Boolean);
    const assignedProjectIds = myMembersSnap.docs
      .map((d) => String(d.data()?.projectId || ""))
      .filter(Boolean);
    const allNeededProjectIds = Array.from(new Set([...myTaskProjectIds, ...assignedProjectIds]));
    const projectMap = await getDocsByIds(db, COLLECTIONS.projects, allNeededProjectIds);

    const myTasks = myTasksSnap.docs
      .map((d) => {
        const t = d.data() || {};
        const projId = t.projectId ? String(t.projectId) : null;
        const proj = projId ? projectMap.get(projId) : undefined;
        return {
          id: d.id,
          title: String(t.title || ""),
          priority: String(t.priority || "medium"),
          status: String(t.status || "todo"),
          due_date: t.dueDate ? String(t.dueDate) : null,
          aspect_ratio: String(t.aspectRatio || ""),
          export_format: String(t.exportFormat || ""),
          project_id: projId,
          project_name: proj ? String(proj.name || "") : null,
        };
      })
      .sort((a, b) => {
        if (!a.due_date && b.due_date) return 1;
        if (a.due_date && !b.due_date) return -1;
        return (a.due_date || "").localeCompare(b.due_date || "");
      });

    const tasksDueToday = myTasks.filter((t) => t.status !== "completed" && t.due_date === today);
    const pendingTasks = myTasks.filter((t) => t.status !== "completed");
    const upcomingDeadlines = myTasks
      .filter((t) => t.status !== "completed" && t.due_date && t.due_date >= today)
      .slice(0, 5);

    // Compute task progress for assigned projects
    const assignedProjects = await Promise.all(
      assignedProjectIds.map(async (pid) => {
        const p = projectMap.get(pid);
        if (!p) return null;
        const projTasksSnap = await db
          .collection(COLLECTIONS.tasks)
          .where("projectId", "==", pid)
          .select("status")
          .get();
        const total = projTasksSnap.size;
        const completed = projTasksSnap.docs.filter((d) => d.data()?.status === "completed").length;
        return {
          id: pid,
          name: String(p.name || ""),
          client_name: String(p.clientName || ""),
          is_internal: p.isInternal ? 1 : 0,
          status: String(p.status || "active"),
          start_date: String(p.startDate || ""),
          deadline: String(p.deadline || ""),
          total_tasks: total,
          completed_tasks: completed,
          progressPercent: total > 0 ? Math.round((completed / total) * 100) : 0,
        };
      })
    );

    const formattedAssignedProjects = assignedProjects
      .filter((p): p is NonNullable<typeof p> => Boolean(p))
      .sort((a, b) => a.deadline.localeCompare(b.deadline));

    const sortedAnnDocs = [...annSnap.docs]
      .sort((a, b) => {
        const ap = a.data()?.isPinned ? 1 : 0;
        const bp = b.data()?.isPinned ? 1 : 0;
        if (ap !== bp) return bp - ap;
        return toIsoString(b.data()?.createdAt).localeCompare(toIsoString(a.data()?.createdAt));
      })
      .slice(0, 4);
    const authorIds = sortedAnnDocs.map((d) => String(d.data()?.authorId || "")).filter(Boolean);
    const authorProfiles = await getDocsByIds(db, COLLECTIONS.employeeProfiles, authorIds);
    const recentAnnouncements = sortedAnnDocs.map((d) => {
      const a = d.data() || {};
      const author = a.authorId ? authorProfiles.get(String(a.authorId)) : undefined;
      return {
        id: d.id,
        title: String(a.title || ""),
        body: String(a.body || ""),
        category: String(a.category || "company"),
        is_pinned: a.isPinned ? 1 : 0,
        created_at: toIsoString(a.createdAt),
        author_name: author ? String(author.fullName || "") : null,
        author_designation: author ? String(author.designation || "") : null,
      };
    });

    const upcomingHolidays = holSnap.docs.map((d) => {
      const h = d.data() || {};
      return {
        id: d.id,
        title: String(h.title || ""),
        holiday_date: String(h.holidayDate || ""),
        type: String(h.type || "company"),
        description: String(h.description || ""),
      };
    });

    const personal = {
      today,
      serverNow: now.toISOString(),
      attendance: todayAttendance,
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

    // Manager / Admin overview computed purely from real Firestore records
    const [
      approvedUsersSnap,
      pendingUsersSnap,
      todayAttAllSnap,
      allTasksSnap,
      allProjectsSnap,
      pendingLeavesSnap,
      recentAuditSnap,
      deptsSnap,
    ] = await Promise.all([
      db.collection(COLLECTIONS.users).where("accountStatus", "==", "approved").get(),
      db.collection(COLLECTIONS.users).where("accountStatus", "==", "pending").count().get(),
      db.collection(COLLECTIONS.attendanceRecords).where("workDate", "==", today).get(),
      db.collection(COLLECTIONS.tasks).get(),
      db.collection(COLLECTIONS.projects).get(),
      db.collection(COLLECTIONS.leaveRequests).where("status", "==", "pending").get(),
      db.collection(COLLECTIONS.auditLogs).orderBy("createdAt", "desc").limit(8).get(),
      db.collection(COLLECTIONS.departments).get(),
    ]);

    const deptNames = new Map(deptsSnap.docs.map((d) => [d.id, String(d.data()?.name || "Unassigned")]));
    const activeUserIds = approvedUsersSnap.docs.map((d) => d.id);
    const profilesMap = await getDocsByIds(db, COLLECTIONS.employeeProfiles, activeUserIds);

    const activeEmployees = approvedUsersSnap.docs
      .map((uDoc) => {
        const p = profilesMap.get(uDoc.id) || {};
        const deptId = p.departmentId ? String(p.departmentId) : "";
        return {
          id: uDoc.id,
          fullName: String(p.fullName || uDoc.data()?.displayName || uDoc.data()?.email || ""),
          designation: String(p.designation || ""),
          employeeCode: String(p.employeeCode || ""),
          employmentStatus: String(p.employmentStatus || "active"),
          departmentName: deptId ? deptNames.get(deptId) || "Unassigned" : "Unassigned",
        };
      })
      .sort((a, b) => a.employeeCode.localeCompare(b.employeeCode));

    const attByUser = new Map(
      todayAttAllSnap.docs.map((d) => [String(d.data()?.userId || ""), d.data() || {}])
    );

    let presentTodayCount = 0;
    let onLeaveTodayCount = 0;
    let absentOrUnmarkedCount = 0;

    const attendanceSnapshot = activeEmployees.map((emp) => {
      const att = attByUser.get(emp.id);
      let effectiveStatus = "not_checked_in";
      if (att) {
        effectiveStatus = String(att.status || "present");
        if (effectiveStatus === "on_leave") onLeaveTodayCount++;
        else if (effectiveStatus === "absent") absentOrUnmarkedCount++;
        else presentTodayCount++;
      } else if (emp.employmentStatus === "on_leave") {
        effectiveStatus = "on_leave";
        onLeaveTodayCount++;
      } else {
        absentOrUnmarkedCount++;
      }
      return {
        userId: emp.id,
        employeeCode: emp.employeeCode,
        fullName: emp.fullName,
        designation: emp.designation,
        departmentName: emp.departmentName,
        status: effectiveStatus,
        checkInAt: toIsoOrNull(att?.checkInAt),
        checkOutAt: toIsoOrNull(att?.checkOutAt),
        lateMinutes: Number(att?.lateMinutes || 0),
      };
    });

    let pendingTasksCount = 0;
    let overdueTasksCount = 0;
    const taskCountByProject = new Map<string, { total: number; completed: number }>();
    const workloadByUser = new Map<string, { active: number; completed: number; review: number }>();

    for (const tDoc of allTasksSnap.docs) {
      const t = tDoc.data() || {};
      const status = String(t.status || "todo");
      const dueDate = t.dueDate ? String(t.dueDate) : null;
      if (status !== "completed") {
        pendingTasksCount++;
        if (dueDate && dueDate < today) overdueTasksCount++;
      }
      const pid = t.projectId ? String(t.projectId) : "";
      if (pid) {
        const curr = taskCountByProject.get(pid) || { total: 0, completed: 0 };
        curr.total++;
        if (status === "completed") curr.completed++;
        taskCountByProject.set(pid, curr);
      }
      const aid = t.assigneeId ? String(t.assigneeId) : "";
      if (aid) {
        const w = workloadByUser.get(aid) || { active: 0, completed: 0, review: 0 };
        if (status === "completed") w.completed++;
        else w.active++;
        if (status === "under_review" || status === "revision_required") w.review++;
        workloadByUser.set(aid, w);
      }
    }

    const projectsWithProgress = allProjectsSnap.docs
      .map((pDoc) => {
        const p = pDoc.data() || {};
        const counts = taskCountByProject.get(pDoc.id) || { total: 0, completed: 0 };
        return {
          id: pDoc.id,
          name: String(p.name || ""),
          client_name: String(p.clientName || ""),
          is_internal: p.isInternal ? 1 : 0,
          status: String(p.status || "active"),
          deadline: String(p.deadline || ""),
          total_tasks: counts.total,
          completed_tasks: counts.completed,
          progressPercent: counts.total > 0 ? Math.round((counts.completed / counts.total) * 100) : 0,
        };
      })
      .sort((a, b) => a.deadline.localeCompare(b.deadline));

    const activeProjects = projectsWithProgress.filter((p) => p.status === "active");
    const avgProjectCompletion =
      projectsWithProgress.length > 0
        ? Math.round(
            projectsWithProgress.reduce((acc, p) => acc + p.progressPercent, 0) /
              projectsWithProgress.length
          )
        : 0;

    const teamWorkload = activeEmployees
      .map((emp) => {
        const w = workloadByUser.get(emp.id) || { active: 0, completed: 0, review: 0 };
        return {
          user_id: emp.id,
          full_name: emp.fullName,
          designation: emp.designation,
          department_name: emp.departmentName,
          active_tasks: w.active,
          completed_tasks: w.completed,
          review_tasks: w.review,
        };
      })
      .sort((a, b) => b.active_tasks - a.active_tasks || a.full_name.localeCompare(b.full_name));

    const leaveUserIds = pendingLeavesSnap.docs.map((d) => String(d.data()?.userId || "")).filter(Boolean);
    const leaveProfiles = await getDocsByIds(db, COLLECTIONS.employeeProfiles, leaveUserIds);
    const pendingApprovals = pendingLeavesSnap.docs.map((d) => {
      const l = d.data() || {};
      const uid = String(l.userId || "");
      const p = leaveProfiles.get(uid) || {};
      const deptId = p.departmentId ? String(p.departmentId) : "";
      return {
        id: d.id,
        user_id: uid,
        leave_type: String(l.leaveType || ""),
        start_date: String(l.startDate || ""),
        end_date: String(l.endDate || ""),
        days_count: Number(l.daysCount || 1),
        reason: String(l.reason || ""),
        created_at: toIsoString(l.createdAt),
        full_name: String(p.fullName || "Unknown"),
        designation: String(p.designation || ""),
        department_name: deptId ? deptNames.get(deptId) || "Unassigned" : "Unassigned",
      };
    });

    const auditActorIds = recentAuditSnap.docs
      .map((d) => String(d.data()?.actorUserId || ""))
      .filter(Boolean);
    const auditProfiles = await getDocsByIds(db, COLLECTIONS.employeeProfiles, auditActorIds);
    const recentAuditLogs = recentAuditSnap.docs.map((d) => {
      const al = d.data() || {};
      const aid = al.actorUserId ? String(al.actorUserId) : "";
      const actor = aid ? auditProfiles.get(aid) : undefined;
      return {
        id: d.id,
        action: String(al.action || ""),
        target_type: String(al.targetType || ""),
        target_id: String(al.targetId || ""),
        created_at: toIsoString(al.createdAt),
        actor_name: actor ? String(actor.fullName || "") : null,
      };
    });

    res.json({
      personal,
      manager: {
        stats: {
          totalEmployees: activeEmployees.length,
          presentToday: presentTodayCount,
          absentToday: absentOrUnmarkedCount,
          onLeaveToday: onLeaveTodayCount,
          pendingTasks: pendingTasksCount,
          overdueTasks: overdueTasksCount,
          activeProjects: activeProjects.length,
          avgProjectCompletion,
          pendingApprovalsCount: pendingApprovals.length,
          pendingRegistrationsCount: pendingUsersSnap.data().count,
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
