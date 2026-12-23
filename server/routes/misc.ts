import { Router } from "express";
import { z } from "zod";
import type { FirebaseAdminServices } from "../firebase/admin.js";
import { logAudit } from "../firebase/audit.js";
import {
  COLLECTIONS,
  getCompanySettings,
  getDocsByIds,
  serverTimestamp,
  toIsoString,
} from "../firebase/firestore.js";
import { createNotification } from "../firebase/notifications.js";
import { requireAuth, requirePermission } from "../middleware/firebaseAuth.js";

const taskStatusSchema = z.object({
  status: z.enum(["todo", "in_progress", "under_review", "revision_required", "completed"]),
});

const leaveDecisionSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  remarks: z.string().max(400).optional().default(""),
});

export function createMiscRouter(services: FirebaseAdminServices): Router {
  const router = Router();
  const { db } = services;

  // Notifications
  router.get("/notifications", requireAuth, async (req, res) => {
    const snap = await db
      .collection(COLLECTIONS.notifications)
      .where("userId", "==", req.user!.uid)
      .get();

    const notifications = snap.docs
      .map((d) => {
        const n = d.data() || {};
        return {
          id: d.id,
          type: String(n.type || "general"),
          title: String(n.title || ""),
          body: String(n.body || ""),
          link: String(n.link || ""),
          isRead: Boolean(n.isRead),
          created_at: toIsoString(n.createdAt),
        };
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 50);

    res.json({
      notifications,
      unreadCount: notifications.filter((n) => !n.isRead).length,
    });
  });

  router.patch("/notifications/:id/read", requireAuth, async (req, res) => {
    const id = String(req.params.id);
    const ref = db.collection(COLLECTIONS.notifications).doc(id);
    const snap = await ref.get();
    if (!snap.exists || snap.data()?.userId !== req.user!.uid) {
      res.status(404).json({ error: "Notification not found." });
      return;
    }
    await ref.update({ isRead: true });
    res.json({ ok: true });
  });

  router.post("/notifications/read-all", requireAuth, async (req, res) => {
    const snap = await db
      .collection(COLLECTIONS.notifications)
      .where("userId", "==", req.user!.uid)
      .where("isRead", "==", false)
      .get();
    const batch = db.batch();
    for (const d of snap.docs) {
      batch.update(d.ref, { isRead: true });
    }
    if (!snap.empty) await batch.commit();
    res.json({ ok: true });
  });

  // Global search (permission-scoped)
  router.get("/search", requireAuth, async (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q.trim().toLowerCase() : "";
    if (!q) {
      res.json({ employees: [], tasks: [], projects: [] });
      return;
    }

    const canManageEmployees = req.user!.permissions.has("employees.manage");
    const canManageTasks = req.user!.permissions.has("tasks.manage_all");
    const canManageProjects = req.user!.permissions.has("projects.manage");

    const [usersSnap, deptsSnap, tasksSnap, projectsSnap, myMemSnap] = await Promise.all([
      canManageEmployees
        ? db.collection(COLLECTIONS.users).where("accountStatus", "in", ["approved", "disabled"]).get()
        : db.collection(COLLECTIONS.users).where("accountStatus", "==", "approved").get(),
      db.collection(COLLECTIONS.departments).get(),
      canManageTasks
        ? db.collection(COLLECTIONS.tasks).get()
        : db.collection(COLLECTIONS.tasks).where("assigneeId", "==", req.user!.uid).get(),
      db.collection(COLLECTIONS.projects).get(),
      db.collection(COLLECTIONS.projectMembers).where("userId", "==", req.user!.uid).get(),
    ]);

    const deptNames = new Map(deptsSnap.docs.map((d) => [d.id, String(d.data()?.name || "Unassigned")]));
    const profiles = await getDocsByIds(
      db,
      COLLECTIONS.employeeProfiles,
      usersSnap.docs.map((d) => d.id)
    );

    const employees = usersSnap.docs
      .map((uDoc) => {
        const p = profiles.get(uDoc.id) || {};
        const deptId = p.departmentId ? String(p.departmentId) : "";
        return {
          id: uDoc.id,
          full_name: String(p.fullName || ""),
          designation: String(p.designation || ""),
          employee_code: String(p.employeeCode || ""),
          department_name: deptId ? deptNames.get(deptId) || "Unassigned" : "Unassigned",
        };
      })
      .filter((e) =>
        `${e.full_name} ${e.designation} ${e.employee_code}`.toLowerCase().includes(q)
      )
      .slice(0, 6);

    const projectNameMap = new Map(projectsSnap.docs.map((d) => [d.id, String(d.data()?.name || "")]));

    const tasks = tasksSnap.docs
      .map((d) => {
        const t = d.data() || {};
        const pid = t.projectId ? String(t.projectId) : "";
        return {
          id: d.id,
          title: String(t.title || ""),
          status: String(t.status || "todo"),
          project_name: pid ? projectNameMap.get(pid) || null : null,
        };
      })
      .filter((t) => t.title.toLowerCase().includes(q))
      .slice(0, 6);

    const myProjectIds = new Set(myMemSnap.docs.map((d) => String(d.data()?.projectId || "")));
    const projects = projectsSnap.docs
      .filter((d) => canManageProjects || myProjectIds.has(d.id) || d.data()?.managerId === req.user!.uid)
      .map((d) => {
        const p = d.data() || {};
        return {
          id: d.id,
          name: String(p.name || ""),
          client_name: String(p.clientName || ""),
          status: String(p.status || "active"),
        };
      })
      .filter((p) => `${p.name} ${p.client_name}`.toLowerCase().includes(q))
      .slice(0, 6);

    res.json({ employees, tasks, projects });
  });

  // Settings & Reference Metadata
  router.get("/settings/meta", requireAuth, async (req, res) => {
    const canManageSettings = req.user!.permissions.has("settings.manage");
    const canViewAudit = req.user!.permissions.has("audit.view");

    const [deptsSnap, rolesSnap, companySettings] = await Promise.all([
      db.collection(COLLECTIONS.departments).orderBy("name", "asc").get(),
      db.collection(COLLECTIONS.roles).orderBy("order", "asc").get(),
      getCompanySettings(db),
    ]);

    const departments = deptsSnap.docs.map((d) => ({
      id: d.id,
      name: String(d.data()?.name || ""),
      description: String(d.data()?.description || ""),
    }));

    const roles = rolesSnap.docs.map((d) => ({
      id: d.id,
      slug: String(d.data()?.slug || d.id),
      name: String(d.data()?.name || d.id),
      description: String(d.data()?.description || ""),
    }));

    let permissionsMatrix: Array<Record<string, unknown>> | null = null;
    let allPermissions: Array<{ key: string; category: string; description: string }> | null = null;

    if (canManageSettings) {
      const [permsSnap, rpSnap] = await Promise.all([
        db.collection(COLLECTIONS.permissions).get(),
        db.collection(COLLECTIONS.rolePermissions).get(),
      ]);
      const permByKey = new Map(
        permsSnap.docs.map((d) => {
          const p = d.data() || {};
          return [
            String(p.key || d.id),
            {
              key: String(p.key || d.id),
              category: String(p.category || ""),
              description: String(p.description || ""),
            },
          ];
        })
      );
      allPermissions = Array.from(permByKey.values()).sort(
        (a, b) => a.category.localeCompare(b.category) || a.key.localeCompare(b.key)
      );

      permissionsMatrix = roles.map((r) => {
        const keys = rpSnap.docs
          .filter((d) => d.data()?.roleSlug === r.slug)
          .map((d) => String(d.data()?.permissionKey || ""))
          .filter((k) => permByKey.has(k));
        return {
          ...r,
          permissions: keys
            .map((k) => permByKey.get(k)!)
            .sort((a, b) => a.category.localeCompare(b.category) || a.key.localeCompare(b.key)),
        };
      });
    }

    let auditLogs: Array<Record<string, unknown>> | null = null;
    if (canViewAudit) {
      const auditSnap = await db
        .collection(COLLECTIONS.auditLogs)
        .orderBy("createdAt", "desc")
        .limit(30)
        .get();
      const actorProfiles = await getDocsByIds(
        db,
        COLLECTIONS.employeeProfiles,
        auditSnap.docs.map((d) => String(d.data()?.actorUserId || "")).filter(Boolean)
      );
      auditLogs = auditSnap.docs.map((d) => {
        const al = d.data() || {};
        const aid = al.actorUserId ? String(al.actorUserId) : "";
        return {
          id: d.id,
          action: String(al.action || ""),
          target_type: String(al.targetType || ""),
          target_id: String(al.targetId || ""),
          details_json: JSON.stringify(al.details || {}),
          created_at: toIsoString(al.createdAt),
          actor_name: aid ? String(actorProfiles.get(aid)?.fullName || "") : null,
        };
      });
    }

    res.json({
      departments,
      roles,
      companySettings,
      permissionsMatrix,
      allPermissions,
      auditLogs,
    });
  });

  // Update task status
  router.patch("/tasks/:id/status", requireAuth, async (req, res) => {
    const taskId = String(req.params.id);
    const parsed = taskStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid task status." });
      return;
    }

    const taskRef = db.collection(COLLECTIONS.tasks).doc(taskId);
    const taskSnap = await taskRef.get();
    if (!taskSnap.exists) {
      res.status(404).json({ error: "Task not found." });
      return;
    }

    const task = taskSnap.data() || {};
    const canManageAll = req.user!.permissions.has("tasks.manage_all");
    if (!canManageAll && task.assigneeId !== req.user!.uid) {
      res.status(403).json({ error: "Employees cannot change another employee's tasks." });
      return;
    }

    const nextStatus = parsed.data.status;
    await taskRef.update({
      status: nextStatus,
      completedAt: nextStatus === "completed" ? serverTimestamp() : null,
      updatedAt: serverTimestamp(),
    });

    await logAudit(db, req.user!.uid, "task.status_updated", "task", taskId, {
      from: String(task.status || "todo"),
      to: nextStatus,
    });
    res.json({ ok: true, status: nextStatus });
  });

  // Leave approval / rejection (transactional — prevents duplicate approvals)
  router.post("/leaves/:id/decision", requirePermission("leaves.approve"), async (req, res) => {
    const leaveId = String(req.params.id);
    const parsed = leaveDecisionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid leave decision payload." });
      return;
    }

    const leaveRef = db.collection(COLLECTIONS.leaveRequests).doc(leaveId);
    let leaveData: Record<string, unknown> = {};

    try {
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(leaveRef);
        if (!snap.exists) throw new Error("NOT_FOUND");
        leaveData = snap.data() || {};
        if (leaveData.status !== "pending") throw new Error("ALREADY_REVIEWED");
        tx.update(leaveRef, {
          status: parsed.data.decision,
          reviewedBy: req.user!.uid,
          reviewerRemarks: parsed.data.remarks,
          reviewedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
    } catch (err) {
      if (err instanceof Error && err.message === "NOT_FOUND") {
        res.status(404).json({ error: "Leave request not found." });
        return;
      }
      if (err instanceof Error && err.message === "ALREADY_REVIEWED") {
        res.status(409).json({ error: "Leave request has already been reviewed." });
        return;
      }
      throw err;
    }

    const recipientUid = String(leaveData.userId || "");
    if (recipientUid) {
      await createNotification(db, {
        userId: recipientUid,
        type: "leave_decision",
        title: `Leave request ${parsed.data.decision}`,
        body: `Your ${String(leaveData.leaveType || "leave")} (${String(leaveData.startDate)} to ${String(leaveData.endDate)}) was ${parsed.data.decision}.${
          parsed.data.remarks ? ` Remarks: ${parsed.data.remarks}` : ""
        }`,
        link: "/leaves",
        emailEventType: parsed.data.decision === "approved" ? "leave_approved" : "leave_rejected",
        emailIdempotencyKey: `leave:${leaveId}:${parsed.data.decision}`,
      });
    }

    await logAudit(db, req.user!.uid, `leave.${parsed.data.decision}`, "leave_request", leaveId, {
      remarks: parsed.data.remarks,
    });
    res.json({ ok: true, status: parsed.data.decision });
  });

  return router;
}
