import { Router } from "express";
import { z } from "zod";
import type { FirebaseAdminServices } from "../firebase/admin.js";
import { logAudit } from "../firebase/audit.js";
import { COLLECTIONS, getDocsByIds, serverTimestamp, toIsoOrNull, toIsoString } from "../firebase/firestore.js";
import { createNotification } from "../firebase/notifications.js";
import { requireAuth } from "../middleware/firebaseAuth.js";

const createTaskSchema = z.object({
  title: z.string().min(2).max(160),
  description: z.string().max(1500).optional().default(""),
  projectId: z.string().min(1).nullable().optional(),
  assigneeId: z.string().min(1).nullable().optional(),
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
  title: z.string().min(2).max(160).optional(),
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
  assigneeId: z.string().min(1).nullable().optional(),
});

const checklistCreateSchema = z.object({
  label: z.string().min(1).max(200),
});

const PRIORITY_RANK: Record<string, number> = { urgent: 1, high: 2, medium: 3, low: 4 };

export function createTasksRouter(services: FirebaseAdminServices): Router {
  const router = Router();
  const { db } = services;

  router.get("/", requireAuth, async (req, res) => {
    const canManageAll = req.user!.permissions.has("tasks.manage_all");
    const canManageProjects = req.user!.permissions.has("projects.manage");
    const projectIdFilter = typeof req.query.projectId === "string" ? req.query.projectId : "";
    const assigneeIdFilter = typeof req.query.assigneeId === "string" ? req.query.assigneeId : "";

    const tasksSnap = canManageAll
      ? await db.collection(COLLECTIONS.tasks).get()
      : await db.collection(COLLECTIONS.tasks).where("assigneeId", "==", req.user!.uid).get();

    const filteredDocs = tasksSnap.docs.filter((d) => {
      const t = d.data() || {};
      if (projectIdFilter && t.projectId !== projectIdFilter) return false;
      if (assigneeIdFilter && t.assigneeId !== assigneeIdFilter) return false;
      return true;
    });

    const projectIds = filteredDocs.map((d) => String(d.data()?.projectId || "")).filter(Boolean);
    const assigneeIds = filteredDocs.map((d) => String(d.data()?.assigneeId || "")).filter(Boolean);

    const [projectMap, assigneeMap, deptsSnap] = await Promise.all([
      getDocsByIds(db, COLLECTIONS.projects, projectIds),
      getDocsByIds(db, COLLECTIONS.employeeProfiles, assigneeIds),
      db.collection(COLLECTIONS.departments).get(),
    ]);
    const deptNames = new Map(deptsSnap.docs.map((d) => [d.id, String(d.data()?.name || "Unassigned")]));

    const tasks = filteredDocs
      .map((d) => {
        const t = d.data() || {};
        const pid = t.projectId ? String(t.projectId) : null;
        const aid = t.assigneeId ? String(t.assigneeId) : null;
        const proj = pid ? projectMap.get(pid) : undefined;
        const asg = aid ? assigneeMap.get(aid) : undefined;
        const deptId = asg?.departmentId ? String(asg.departmentId) : "";
        return {
          id: d.id,
          project_id: pid,
          title: String(t.title || ""),
          description: String(t.description || ""),
          assignee_id: aid,
          created_by: t.createdBy ? String(t.createdBy) : null,
          priority: String(t.priority || "medium"),
          status: String(t.status || "todo"),
          start_date: t.startDate ? String(t.startDate) : null,
          due_date: t.dueDate ? String(t.dueDate) : null,
          completed_at: toIsoOrNull(t.completedAt),
          raw_footage_link: String(t.rawFootageLink || ""),
          reference_video_link: String(t.referenceVideoLink || ""),
          script_link: String(t.scriptLink || ""),
          aspect_ratio: String(t.aspectRatio || ""),
          export_format: String(t.exportFormat || ""),
          client_feedback: String(t.clientFeedback || ""),
          final_delivery_link: String(t.finalDeliveryLink || ""),
          created_at: toIsoString(t.createdAt),
          updated_at: toIsoString(t.updatedAt),
          project_name: proj ? String(proj.name || "") : null,
          client_name: proj ? String(proj.clientName || "") : null,
          assignee_name: asg ? String(asg.fullName || "") : null,
          assignee_designation: asg ? String(asg.designation || "") : null,
          assignee_department: deptId ? deptNames.get(deptId) || "Unassigned" : "Unassigned",
          canEditStatus: canManageAll || aid === req.user!.uid,
        };
      })
      .sort((a, b) => {
        const pr = (PRIORITY_RANK[a.priority] || 4) - (PRIORITY_RANK[b.priority] || 4);
        if (pr !== 0) return pr;
        if (!a.due_date && b.due_date) return 1;
        if (a.due_date && !b.due_date) return -1;
        return (a.due_date || "").localeCompare(b.due_date || "");
      });

    let projects: Array<{ id: string; name: string; client_name: string }> = [];
    if (canManageProjects) {
      const pSnap = await db.collection(COLLECTIONS.projects).orderBy("name", "asc").get();
      projects = pSnap.docs.map((d) => ({
        id: d.id,
        name: String(d.data()?.name || ""),
        client_name: String(d.data()?.clientName || ""),
      }));
    } else {
      const memSnap = await db
        .collection(COLLECTIONS.projectMembers)
        .where("userId", "==", req.user!.uid)
        .get();
      const pids = memSnap.docs.map((d) => String(d.data()?.projectId || "")).filter(Boolean);
      const pMap = await getDocsByIds(db, COLLECTIONS.projects, pids);
      projects = Array.from(pMap.values())
        .map((p) => ({
          id: String(p.id),
          name: String(p.name || ""),
          client_name: String(p.clientName || ""),
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
    }

    let assignees: Array<{ id: string; full_name: string; designation: string; department_name: string }> = [];
    if (canManageAll) {
      const uSnap = await db.collection(COLLECTIONS.users).where("accountStatus", "==", "approved").get();
      const profiles = await getDocsByIds(
        db,
        COLLECTIONS.employeeProfiles,
        uSnap.docs.map((d) => d.id)
      );
      assignees = uSnap.docs
        .map((d) => {
          const p = profiles.get(d.id) || {};
          const deptId = p.departmentId ? String(p.departmentId) : "";
          return {
            id: d.id,
            full_name: String(p.fullName || d.data()?.displayName || ""),
            designation: String(p.designation || ""),
            department_name: deptId ? deptNames.get(deptId) || "Unassigned" : "Unassigned",
          };
        })
        .sort((a, b) => a.full_name.localeCompare(b.full_name));
    }

    res.json({ tasks, projects, assignees, canManageAll });
  });

  router.get("/:id", requireAuth, async (req, res) => {
    const taskId = String(req.params.id);
    const taskSnap = await db.collection(COLLECTIONS.tasks).doc(taskId).get();
    if (!taskSnap.exists) {
      res.status(404).json({ error: "Task not found." });
      return;
    }

    const t = taskSnap.data() || {};
    const canManageAll = req.user!.permissions.has("tasks.manage_all");
    if (!canManageAll && t.assigneeId !== req.user!.uid) {
      res.status(403).json({ error: "Access restricted to your assigned tasks." });
      return;
    }

    const [commentsSnap, checklistsSnap, activitySnap, projMap] = await Promise.all([
      db.collection(COLLECTIONS.taskComments).where("taskId", "==", taskId).get(),
      db.collection(COLLECTIONS.taskChecklists).where("taskId", "==", taskId).get(),
      db
        .collection(COLLECTIONS.auditLogs)
        .where("targetType", "==", "task")
        .where("targetId", "==", taskId)
        .get(),
      t.projectId
        ? getDocsByIds(db, COLLECTIONS.projects, [String(t.projectId)])
        : Promise.resolve(new Map<string, Record<string, unknown>>()),
    ]);

    const profileIds = Array.from(
      new Set([
        String(t.assigneeId || ""),
        ...commentsSnap.docs.map((d) => String(d.data()?.userId || "")),
        ...activitySnap.docs.map((d) => String(d.data()?.actorUserId || "")),
      ])
    ).filter(Boolean);
    const profiles = await getDocsByIds(db, COLLECTIONS.employeeProfiles, profileIds);

    const pid = t.projectId ? String(t.projectId) : null;
    const aid = t.assigneeId ? String(t.assigneeId) : null;
    const asg = aid ? profiles.get(aid) : undefined;

    res.json({
      task: {
        id: taskId,
        project_id: pid,
        project_name: pid && projMap.has(pid) ? String(projMap.get(pid)?.name || "") : null,
        title: String(t.title || ""),
        description: String(t.description || ""),
        assignee_id: aid,
        assignee_name: asg ? String(asg.fullName || "") : null,
        assignee_designation: asg ? String(asg.designation || "") : null,
        priority: String(t.priority || "medium"),
        status: String(t.status || "todo"),
        start_date: t.startDate ? String(t.startDate) : null,
        due_date: t.dueDate ? String(t.dueDate) : null,
        completed_at: toIsoOrNull(t.completedAt),
        raw_footage_link: String(t.rawFootageLink || ""),
        reference_video_link: String(t.referenceVideoLink || ""),
        script_link: String(t.scriptLink || ""),
        aspect_ratio: String(t.aspectRatio || ""),
        export_format: String(t.exportFormat || ""),
        client_feedback: String(t.clientFeedback || ""),
        final_delivery_link: String(t.finalDeliveryLink || ""),
        canEditStatus: canManageAll || aid === req.user!.uid,
      },
      comments: commentsSnap.docs.map((d) => {
        const c = d.data() || {};
        const cp = profiles.get(String(c.userId || "")) || {};
        return {
          id: d.id,
          body: String(c.body || ""),
          created_at: toIsoString(c.createdAt),
          author_name: String(cp.fullName || ""),
          author_designation: String(cp.designation || ""),
        };
      }),
      checklists: checklistsSnap.docs.map((d) => ({
        id: d.id,
        label: String(d.data()?.label || ""),
        is_done: d.data()?.isDone ? 1 : 0,
      })),
      activity: activitySnap.docs.map((d) => {
        const al = d.data() || {};
        const ap = al.actorUserId ? profiles.get(String(al.actorUserId)) : undefined;
        return {
          id: d.id,
          action: String(al.action || ""),
          details_json: JSON.stringify(al.details || {}),
          created_at: toIsoString(al.createdAt),
          actor_name: ap ? String(ap.fullName || "") : null,
        };
      }),
    });
  });

  router.post("/", requireAuth, async (req, res) => {
    if (!req.user!.permissions.has("tasks.manage_all")) {
      res.status(403).json({ error: "Only Admins or Managers can create and assign tasks." });
      return;
    }

    const parsed = createTaskSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid task payload." });
      return;
    }

    const d = parsed.data;
    const taskRef = await db.collection(COLLECTIONS.tasks).add({
      projectId: d.projectId ?? null,
      title: d.title.trim(),
      description: d.description,
      assigneeId: d.assigneeId ?? null,
      createdBy: req.user!.uid,
      priority: d.priority,
      status: d.status,
      startDate: d.startDate ?? null,
      dueDate: d.dueDate ?? null,
      completedAt: d.status === "completed" ? serverTimestamp() : null,
      rawFootageLink: d.rawFootageLink,
      referenceVideoLink: d.referenceVideoLink,
      scriptLink: d.scriptLink,
      aspectRatio: d.aspectRatio,
      exportFormat: d.exportFormat,
      clientFeedback: d.clientFeedback,
      finalDeliveryLink: d.finalDeliveryLink,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (d.assigneeId && d.assigneeId !== req.user!.uid) {
      await createNotification(db, {
        userId: d.assigneeId,
        type: "task_assigned",
        title: "New task assigned",
        body: `You were assigned "${d.title.trim()}".`,
        link: `/tasks/${taskRef.id}`,
        emailEventType: "task_assigned",
        emailIdempotencyKey: `task:${taskRef.id}:${d.assigneeId}`,
      });
    }

    await logAudit(db, req.user!.uid, "task.created", "task", taskRef.id, {
      title: d.title,
      assigneeId: d.assigneeId ?? null,
    });
    res.status(201).json({ id: taskRef.id });
  });

  router.post("/:id/comments", requireAuth, async (req, res) => {
    const taskId = String(req.params.id);
    const parsed = commentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Comment cannot be empty." });
      return;
    }

    const taskSnap = await db.collection(COLLECTIONS.tasks).doc(taskId).get();
    if (!taskSnap.exists) {
      res.status(404).json({ error: "Task not found." });
      return;
    }

    const canManageAll = req.user!.permissions.has("tasks.manage_all");
    if (!canManageAll && taskSnap.data()?.assigneeId !== req.user!.uid) {
      res.status(403).json({ error: "Permission denied." });
      return;
    }

    const ref = await db.collection(COLLECTIONS.taskComments).add({
      taskId,
      userId: req.user!.uid,
      body: parsed.data.body.trim(),
      createdAt: serverTimestamp(),
    });
    res.status(201).json({ ok: true, id: ref.id });
  });

  router.patch("/:id", requireAuth, async (req, res) => {
    const taskId = String(req.params.id);
    const parsed = updateTaskDetailsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid task update payload." });
      return;
    }

    const taskRef = db.collection(COLLECTIONS.tasks).doc(taskId);
    const taskSnap = await taskRef.get();
    if (!taskSnap.exists) {
      res.status(404).json({ error: "Task not found." });
      return;
    }

    const canManageAll = req.user!.permissions.has("tasks.manage_all");
    if (!canManageAll && taskSnap.data()?.assigneeId !== req.user!.uid) {
      res.status(403).json({ error: "Permission denied." });
      return;
    }

    const d = parsed.data;
    const updates: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (d.rawFootageLink !== undefined) updates.rawFootageLink = d.rawFootageLink;
    if (d.referenceVideoLink !== undefined) updates.referenceVideoLink = d.referenceVideoLink;
    if (d.scriptLink !== undefined) updates.scriptLink = d.scriptLink;
    if (d.aspectRatio !== undefined) updates.aspectRatio = d.aspectRatio;
    if (d.exportFormat !== undefined) updates.exportFormat = d.exportFormat;
    if (d.clientFeedback !== undefined) updates.clientFeedback = d.clientFeedback;
    if (d.finalDeliveryLink !== undefined) updates.finalDeliveryLink = d.finalDeliveryLink;
    if (d.description !== undefined) updates.description = d.description;
    if (d.priority !== undefined && canManageAll) updates.priority = d.priority;
    if (d.dueDate !== undefined && canManageAll) updates.dueDate = d.dueDate;
    if (d.title !== undefined && canManageAll) updates.title = d.title.trim();
    if (d.assigneeId !== undefined && canManageAll) updates.assigneeId = d.assigneeId;

    await taskRef.update(updates);
    await logAudit(db, req.user!.uid, "task.updated", "task", taskId, { fields: Object.keys(d) });
    res.json({ ok: true });
  });

  router.delete("/:id", requireAuth, async (req, res) => {
    if (!req.user!.permissions.has("tasks.manage_all")) {
      res.status(403).json({ error: "Only Admins or Managers can delete tasks." });
      return;
    }
    const taskId = String(req.params.id);
    const taskRef = db.collection(COLLECTIONS.tasks).doc(taskId);
    const snap = await taskRef.get();
    if (!snap.exists) {
      res.status(404).json({ error: "Task not found." });
      return;
    }

    const [commentsSnap, checklistsSnap] = await Promise.all([
      db.collection(COLLECTIONS.taskComments).where("taskId", "==", taskId).get(),
      db.collection(COLLECTIONS.taskChecklists).where("taskId", "==", taskId).get(),
    ]);
    const batch = db.batch();
    for (const c of commentsSnap.docs) batch.delete(c.ref);
    for (const c of checklistsSnap.docs) batch.delete(c.ref);
    batch.delete(taskRef);
    await batch.commit();

    await logAudit(db, req.user!.uid, "task.deleted", "task", taskId, {
      title: String(snap.data()?.title || ""),
    });
    res.json({ ok: true });
  });

  router.post("/:id/checklists", requireAuth, async (req, res) => {
    const taskId = String(req.params.id);
    const parsed = checklistCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Checklist item label required." });
      return;
    }
    const taskSnap = await db.collection(COLLECTIONS.tasks).doc(taskId).get();
    if (!taskSnap.exists) {
      res.status(404).json({ error: "Task not found." });
      return;
    }
    const canManageAll = req.user!.permissions.has("tasks.manage_all");
    if (!canManageAll && taskSnap.data()?.assigneeId !== req.user!.uid) {
      res.status(403).json({ error: "Permission denied." });
      return;
    }
    const ref = await db.collection(COLLECTIONS.taskChecklists).add({
      taskId,
      label: parsed.data.label.trim(),
      isDone: false,
      createdAt: serverTimestamp(),
    });
    res.status(201).json({ id: ref.id });
  });

  router.patch("/:id/checklists/:cid", requireAuth, async (req, res) => {
    const taskId = String(req.params.id);
    const cid = String(req.params.cid);
    const taskSnap = await db.collection(COLLECTIONS.tasks).doc(taskId).get();
    if (!taskSnap.exists) {
      res.status(404).json({ error: "Task not found." });
      return;
    }
    const canManageAll = req.user!.permissions.has("tasks.manage_all");
    if (!canManageAll && taskSnap.data()?.assigneeId !== req.user!.uid) {
      res.status(403).json({ error: "Permission denied." });
      return;
    }
    const cRef = db.collection(COLLECTIONS.taskChecklists).doc(cid);
    const cSnap = await cRef.get();
    if (!cSnap.exists || cSnap.data()?.taskId !== taskId) {
      res.status(404).json({ error: "Checklist item not found." });
      return;
    }
    const nextDone = !Boolean(cSnap.data()?.isDone);
    await cRef.update({ isDone: nextDone });
    res.json({ ok: true, is_done: nextDone ? 1 : 0 });
  });

  return router;
}
