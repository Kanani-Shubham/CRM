import { Router } from "express";
import { z } from "zod";
import type { FirebaseAdminServices } from "../firebase/admin.js";
import { logAudit } from "../firebase/audit.js";
import { COLLECTIONS, getDocsByIds, serverTimestamp, toIsoString } from "../firebase/firestore.js";
import { createNotification } from "../firebase/notifications.js";
import { requireAuth, requirePermission } from "../middleware/firebaseAuth.js";

const createProjectSchema = z.object({
  name: z.string().min(2).max(140),
  clientName: z.string().max(120).optional().default(""),
  isInternal: z.boolean().optional().default(false),
  managerId: z.string().min(1).nullable().optional(),
  status: z.enum(["planning", "active", "on_hold", "completed"]).optional().default("active"),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  description: z.string().max(1500).optional().default(""),
  memberIds: z.array(z.string().min(1)).optional().default([]),
});

const updateProjectSchema = z.object({
  name: z.string().min(2).max(140).optional(),
  clientName: z.string().max(120).optional(),
  status: z.enum(["planning", "active", "on_hold", "completed"]).optional(),
  deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  description: z.string().max(1500).optional(),
  memberIds: z.array(z.string().min(1)).optional(),
});

const commentSchema = z.object({
  body: z.string().min(1).max(1000),
});

export function createProjectsRouter(services: FirebaseAdminServices): Router {
  const router = Router();
  const { db } = services;

  router.get("/", requirePermission("projects.view"), async (req, res) => {
    const canManage = req.user!.permissions.has("projects.manage");

    const [projectsSnap, allTasksSnap, myMembersSnap] = await Promise.all([
      db.collection(COLLECTIONS.projects).orderBy("deadline", "asc").get(),
      db.collection(COLLECTIONS.tasks).select("projectId", "status").get(),
      db.collection(COLLECTIONS.projectMembers).where("userId", "==", req.user!.uid).get(),
    ]);

    const taskStats = new Map<string, { total: number; completed: number }>();
    for (const doc of allTasksSnap.docs) {
      const t = doc.data() || {};
      const pid = t.projectId ? String(t.projectId) : "";
      if (!pid) continue;
      const curr = taskStats.get(pid) || { total: 0, completed: 0 };
      curr.total++;
      if (t.status === "completed") curr.completed++;
      taskStats.set(pid, curr);
    }

    const myProjectIds = new Set(myMembersSnap.docs.map((d) => String(d.data()?.projectId || "")));
    const visibleDocs = canManage
      ? projectsSnap.docs
      : projectsSnap.docs.filter((d) => myProjectIds.has(d.id) || d.data()?.managerId === req.user!.uid);

    const managerIds = visibleDocs.map((d) => String(d.data()?.managerId || "")).filter(Boolean);
    const managerProfiles = await getDocsByIds(db, COLLECTIONS.employeeProfiles, managerIds);

    const projects = await Promise.all(
      visibleDocs.map(async (pDoc) => {
        const p = pDoc.data() || {};
        const memSnap = await db
          .collection(COLLECTIONS.projectMembers)
          .where("projectId", "==", pDoc.id)
          .get();
        const memberUids = memSnap.docs.map((m) => String(m.data()?.userId || "")).filter(Boolean);
        const memberProfiles = await getDocsByIds(db, COLLECTIONS.employeeProfiles, memberUids);
        const members = memSnap.docs.map((m) => {
          const uid = String(m.data()?.userId || "");
          const mp = memberProfiles.get(uid) || {};
          return {
            user_id: uid,
            role_in_project: String(m.data()?.roleInProject || "contributor"),
            full_name: String(mp.fullName || ""),
            designation: String(mp.designation || ""),
          };
        });
        const stats = taskStats.get(pDoc.id) || { total: 0, completed: 0 };
        const mgrId = p.managerId ? String(p.managerId) : "";
        return {
          id: pDoc.id,
          name: String(p.name || ""),
          client_name: String(p.clientName || ""),
          is_internal: p.isInternal ? 1 : 0,
          isInternal: Boolean(p.isInternal),
          manager_id: mgrId || null,
          manager_name: mgrId ? String(managerProfiles.get(mgrId)?.fullName || "") : null,
          status: String(p.status || "active"),
          start_date: String(p.startDate || ""),
          deadline: String(p.deadline || ""),
          description: String(p.description || ""),
          created_at: toIsoString(p.createdAt),
          total_tasks: stats.total,
          completed_tasks: stats.completed,
          progressPercent: stats.total > 0 ? Math.round((stats.completed / stats.total) * 100) : 0,
          members,
        };
      })
    );

    let staff: Array<{ id: string; full_name: string; designation: string }> = [];
    if (canManage) {
      const usersSnap = await db.collection(COLLECTIONS.users).where("accountStatus", "==", "approved").get();
      const profiles = await getDocsByIds(
        db,
        COLLECTIONS.employeeProfiles,
        usersSnap.docs.map((d) => d.id)
      );
      staff = usersSnap.docs
        .map((d) => {
          const p = profiles.get(d.id) || {};
          return {
            id: d.id,
            full_name: String(p.fullName || d.data()?.displayName || ""),
            designation: String(p.designation || ""),
          };
        })
        .sort((a, b) => a.full_name.localeCompare(b.full_name));
    }

    res.json({ projects, staff, canManage });
  });

  router.get("/:id", requirePermission("projects.view"), async (req, res) => {
    const projectId = String(req.params.id);
    const projectSnap = await db.collection(COLLECTIONS.projects).doc(projectId).get();
    if (!projectSnap.exists) {
      res.status(404).json({ error: "Project not found." });
      return;
    }

    const p = projectSnap.data() || {};
    const canManage = req.user!.permissions.has("projects.manage");
    const memDoc = await db
      .collection(COLLECTIONS.projectMembers)
      .doc(`${projectId}__${req.user!.uid}`)
      .get();

    if (!canManage && !memDoc.exists && p.managerId !== req.user!.uid) {
      res.status(403).json({ error: "You are not assigned to this project." });
      return;
    }

    const [memSnap, tasksSnap, filesSnap, commentsSnap, activitySnap, deptsSnap] = await Promise.all([
      db.collection(COLLECTIONS.projectMembers).where("projectId", "==", projectId).get(),
      db.collection(COLLECTIONS.tasks).where("projectId", "==", projectId).get(),
      db.collection(COLLECTIONS.managedFiles).where("projectId", "==", projectId).get(),
      db.collection(COLLECTIONS.projectComments).where("projectId", "==", projectId).get(),
      db
        .collection(COLLECTIONS.auditLogs)
        .where("targetType", "==", "project")
        .where("targetId", "==", projectId)
        .get(),
      db.collection(COLLECTIONS.departments).get(),
    ]);

    const deptNames = new Map(deptsSnap.docs.map((d) => [d.id, String(d.data()?.name || "Unassigned")]));

    const allProfileIds = Array.from(
      new Set([
        String(p.managerId || ""),
        ...memSnap.docs.map((d) => String(d.data()?.userId || "")),
        ...tasksSnap.docs.map((d) => String(d.data()?.assigneeId || "")),
        ...filesSnap.docs.map((d) => String(d.data()?.uploadedBy || "")),
        ...commentsSnap.docs.map((d) => String(d.data()?.userId || "")),
        ...activitySnap.docs.map((d) => String(d.data()?.actorUserId || "")),
      ])
    ).filter(Boolean);
    const profiles = await getDocsByIds(db, COLLECTIONS.employeeProfiles, allProfileIds);

    const members = memSnap.docs.map((d) => {
      const m = d.data() || {};
      const uid = String(m.userId || "");
      const mp = profiles.get(uid) || {};
      const deptId = mp.departmentId ? String(mp.departmentId) : "";
      return {
        user_id: uid,
        role_in_project: String(m.roleInProject || "contributor"),
        full_name: String(mp.fullName || ""),
        designation: String(mp.designation || ""),
        employee_code: String(mp.employeeCode || ""),
        department_name: deptId ? deptNames.get(deptId) || "Unassigned" : "Unassigned",
      };
    });

    const canManageTasks = req.user!.permissions.has("tasks.manage_all");
    const allProjectTasks = tasksSnap.docs
      .map((d) => {
        const t = d.data() || {};
        const aid = t.assigneeId ? String(t.assigneeId) : null;
        return {
          id: d.id,
          title: String(t.title || ""),
          priority: String(t.priority || "medium"),
          status: String(t.status || "todo"),
          start_date: t.startDate ? String(t.startDate) : null,
          due_date: t.dueDate ? String(t.dueDate) : null,
          aspect_ratio: String(t.aspectRatio || ""),
          export_format: String(t.exportFormat || ""),
          assignee_id: aid,
          assignee_name: aid ? String(profiles.get(aid)?.fullName || "") : null,
        };
      })
      .sort((a, b) => String(a.due_date || "9999").localeCompare(String(b.due_date || "9999")));

    const tasks = canManageTasks
      ? allProjectTasks
      : allProjectTasks.filter((t) => t.assignee_id === req.user!.uid);

    const totalTasks = allProjectTasks.length;
    const completedTasks = allProjectTasks.filter((t) => t.status === "completed").length;
    const progressPercent = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

    const files = filesSnap.docs
      .filter((d) => d.data()?.accessLevel === "all" || canManage || req.user!.permissions.has("employees.manage"))
      .map((d) => {
        const f = d.data() || {};
        const uid = String(f.uploadedBy || "");
        return {
          id: d.id,
          folder: String(f.folder || ""),
          name: String(f.name || ""),
          file_type: String(f.fileType || "link"),
          storage_url: String(f.storageUrl || ""),
          size_label: String(f.sizeLabel || ""),
          created_at: toIsoString(f.createdAt),
          uploaded_by_name: uid ? String(profiles.get(uid)?.fullName || "") : null,
        };
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at));

    const comments = commentsSnap.docs.map((d) => {
      const c = d.data() || {};
      const uid = String(c.userId || "");
      const cp = profiles.get(uid) || {};
      return {
        id: d.id,
        body: String(c.body || ""),
        created_at: toIsoString(c.createdAt),
        author_name: String(cp.fullName || ""),
        author_designation: String(cp.designation || ""),
      };
    });

    const activity = activitySnap.docs.map((d) => {
      const al = d.data() || {};
      const uid = String(al.actorUserId || "");
      return {
        id: d.id,
        action: String(al.action || ""),
        target_type: String(al.targetType || ""),
        target_id: String(al.targetId || ""),
        created_at: toIsoString(al.createdAt),
        actor_name: uid ? String(profiles.get(uid)?.fullName || "") : null,
      };
    });

    const mgrId = p.managerId ? String(p.managerId) : "";
    const mgrProfile = mgrId ? profiles.get(mgrId) : undefined;

    res.json({
      project: {
        id: projectId,
        name: String(p.name || ""),
        client_name: String(p.clientName || ""),
        is_internal: p.isInternal ? 1 : 0,
        manager_id: mgrId || null,
        manager_name: mgrProfile ? String(mgrProfile.fullName || "") : null,
        manager_designation: mgrProfile ? String(mgrProfile.designation || "") : null,
        status: String(p.status || "active"),
        start_date: String(p.startDate || ""),
        deadline: String(p.deadline || ""),
        description: String(p.description || ""),
        created_at: toIsoString(p.createdAt),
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

  router.post("/", requirePermission("projects.manage"), async (req, res) => {
    const parsed = createProjectSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid project payload." });
      return;
    }

    const d = parsed.data;
    const managerId = d.managerId ?? req.user!.uid;
    const projectRef = db.collection(COLLECTIONS.projects).doc();
    const uniqueMembers = Array.from(new Set([managerId, ...d.memberIds]));

    const batch = db.batch();
    batch.set(projectRef, {
      name: d.name.trim(),
      clientName: d.isInternal ? "Internal" : d.clientName.trim() || "Client",
      isInternal: d.isInternal,
      managerId,
      status: d.status,
      startDate: d.startDate,
      deadline: d.deadline,
      description: d.description,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    for (const uid of uniqueMembers) {
      batch.set(db.collection(COLLECTIONS.projectMembers).doc(`${projectRef.id}__${uid}`), {
        projectId: projectRef.id,
        userId: uid,
        roleInProject: uid === managerId ? "manager" : "contributor",
        addedAt: serverTimestamp(),
      });
    }
    await batch.commit();

    await Promise.all(
      uniqueMembers
        .filter((uid) => uid !== req.user!.uid)
        .map((uid) =>
          createNotification(db, {
            userId: uid,
            type: "project_assigned",
            title: "Added to project",
            body: `You were added to "${d.name.trim()}".`,
            link: `/projects/${projectRef.id}`,
            emailEventType: "project_assigned",
            emailIdempotencyKey: `proj:${projectRef.id}:${uid}`,
          })
        )
    );

    await logAudit(db, req.user!.uid, "project.created", "project", projectRef.id, { name: d.name });
    res.status(201).json({ id: projectRef.id });
  });

  router.patch("/:id", requirePermission("projects.manage"), async (req, res) => {
    const projectId = String(req.params.id);
    const parsed = updateProjectSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid project update." });
      return;
    }

    const projectRef = db.collection(COLLECTIONS.projects).doc(projectId);
    const snap = await projectRef.get();
    if (!snap.exists) {
      res.status(404).json({ error: "Project not found." });
      return;
    }

    const d = parsed.data;
    const managerId = String(snap.data()?.managerId || "");
    const batch = db.batch();
    const updates: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (d.name !== undefined) updates.name = d.name.trim();
    if (d.clientName !== undefined) updates.clientName = d.clientName.trim();
    if (d.status !== undefined) updates.status = d.status;
    if (d.deadline !== undefined) updates.deadline = d.deadline;
    if (d.description !== undefined) updates.description = d.description;
    batch.update(projectRef, updates);

    if (d.memberIds) {
      const existingMem = await db
        .collection(COLLECTIONS.projectMembers)
        .where("projectId", "==", projectId)
        .get();
      for (const mDoc of existingMem.docs) {
        batch.delete(mDoc.ref);
      }
      for (const uid of Array.from(new Set(d.memberIds))) {
        batch.set(db.collection(COLLECTIONS.projectMembers).doc(`${projectId}__${uid}`), {
          projectId,
          userId: uid,
          roleInProject: uid === managerId ? "manager" : "contributor",
          addedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
    await logAudit(db, req.user!.uid, "project.updated", "project", projectId, d);
    res.json({ ok: true });
  });

  router.delete("/:id", requirePermission("projects.manage"), async (req, res) => {
    const projectId = String(req.params.id);
    const projectRef = db.collection(COLLECTIONS.projects).doc(projectId);
    const snap = await projectRef.get();
    if (!snap.exists) {
      res.status(404).json({ error: "Project not found." });
      return;
    }

    const [memSnap, commentsSnap, tasksSnap] = await Promise.all([
      db.collection(COLLECTIONS.projectMembers).where("projectId", "==", projectId).get(),
      db.collection(COLLECTIONS.projectComments).where("projectId", "==", projectId).get(),
      db.collection(COLLECTIONS.tasks).where("projectId", "==", projectId).get(),
    ]);

    const batch = db.batch();
    for (const d of memSnap.docs) batch.delete(d.ref);
    for (const d of commentsSnap.docs) batch.delete(d.ref);
    for (const d of tasksSnap.docs) batch.update(d.ref, { projectId: null, updatedAt: serverTimestamp() });
    batch.delete(projectRef);
    await batch.commit();

    await logAudit(db, req.user!.uid, "project.deleted", "project", projectId, {
      name: String(snap.data()?.name || ""),
    });
    res.json({ ok: true });
  });

  router.post("/:id/comments", requireAuth, async (req, res) => {
    const projectId = String(req.params.id);
    const parsed = commentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Comment cannot be empty." });
      return;
    }

    const projectSnap = await db.collection(COLLECTIONS.projects).doc(projectId).get();
    if (!projectSnap.exists) {
      res.status(404).json({ error: "Project not found." });
      return;
    }

    const canManage = req.user!.permissions.has("projects.manage");
    const memSnap = await db
      .collection(COLLECTIONS.projectMembers)
      .doc(`${projectId}__${req.user!.uid}`)
      .get();
    if (!canManage && !memSnap.exists && projectSnap.data()?.managerId !== req.user!.uid) {
      res.status(403).json({ error: "Permission denied." });
      return;
    }

    const ref = await db.collection(COLLECTIONS.projectComments).add({
      projectId,
      userId: req.user!.uid,
      body: parsed.data.body.trim(),
      createdAt: serverTimestamp(),
    });
    res.status(201).json({ ok: true, id: ref.id });
  });

  return router;
}
