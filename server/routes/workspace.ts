import crypto from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import type { FirebaseAdminServices } from "../firebase/admin.js";
import { logAudit } from "../firebase/audit.js";
import {
  COLLECTIONS,
  getBusinessDate,
  getDocsByIds,
  serverTimestamp,
  toIsoOrNull,
  toIsoString,
} from "../firebase/firestore.js";
import { createNotification } from "../firebase/notifications.js";
import {
  buildManagedFileStoragePath,
  deleteObjectQuietly,
  downloadBufferFromStorage,
  formatByteSize,
  isAllowedMimeType,
  MAX_UPLOAD_BYTES,
  uploadBufferToStorage,
} from "../firebase/storage.js";
import { invalidateRolePermissionsCache, rolePermDocId } from "../firebase/taxonomy.js";
import { requireAuth, requirePermission } from "../middleware/firebaseAuth.js";

const announcementSchema = z.object({
  title: z.string().min(2).max(140),
  body: z.string().min(3).max(2000),
  category: z.enum(["company", "operations", "hr", "event", "general"]).default("company"),
  isPinned: z.boolean().optional().default(false),
});

const channelSchema = z.object({
  name: z.string().min(2).max(50),
  description: z.string().max(240).optional().default(""),
  projectId: z.string().min(1).nullable().optional(),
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
  projectId: z.string().min(1).nullable().optional(),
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
  projectId: z.string().min(1).nullable().optional(),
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
  theme: z.enum(["light", "dark"]).optional(),
  atmosphere: z.enum(["tahoe", "mist", "aurora"]).optional(),
});

const toggleRolePermSchema = z.object({
  roleId: z.string().min(2),
  permissionKey: z.string().min(2),
  enabled: z.boolean(),
});

async function userHasProjectAccess(
  services: FirebaseAdminServices,
  uid: string,
  projectId: string
): Promise<boolean> {
  const [projSnap, memSnap] = await Promise.all([
    services.db.collection(COLLECTIONS.projects).doc(projectId).get(),
    services.db.collection(COLLECTIONS.projectMembers).doc(`${projectId}__${uid}`).get(),
  ]);
  if (!projSnap.exists) return false;
  return projSnap.data()?.managerId === uid || memSnap.exists;
}

export function createWorkspaceRouter(services: FirebaseAdminServices): Router {
  const router = Router();
  const { db, storage, storageBucket } = services;

  // Announcements
  router.get("/announcements", requireAuth, async (req, res) => {
    const snap = await db.collection(COLLECTIONS.announcements).get();
    const sortedDocs = [...snap.docs].sort((a, b) => {
      const ap = a.data()?.isPinned ? 1 : 0;
      const bp = b.data()?.isPinned ? 1 : 0;
      if (ap !== bp) return bp - ap;
      return toIsoString(b.data()?.createdAt).localeCompare(toIsoString(a.data()?.createdAt));
    });

    const profiles = await getDocsByIds(
      db,
      COLLECTIONS.employeeProfiles,
      sortedDocs.map((d) => String(d.data()?.authorId || "")).filter(Boolean)
    );

    res.json({
      announcements: sortedDocs.map((d) => {
        const a = d.data() || {};
        const author = a.authorId ? profiles.get(String(a.authorId)) : undefined;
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
      }),
      canManage: req.user!.permissions.has("announcements.manage"),
    });
  });

  router.post("/announcements", requirePermission("announcements.manage"), async (req, res) => {
    const parsed = announcementSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid announcement." });
      return;
    }

    const d = parsed.data;
    const ref = await db.collection(COLLECTIONS.announcements).add({
      title: d.title.trim(),
      body: d.body.trim(),
      category: d.category,
      authorId: req.user!.uid,
      isPinned: d.isPinned,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const activeUsersSnap = await db
      .collection(COLLECTIONS.users)
      .where("accountStatus", "==", "approved")
      .get();

    await Promise.all(
      activeUsersSnap.docs
        .filter((u) => u.id !== req.user!.uid)
        .map((u) =>
          createNotification(db, {
            userId: u.id,
            type: "announcement",
            title: `Announcement: ${d.title.trim()}`,
            body: d.body.trim().slice(0, 140),
            link: "/announcements",
            ...(d.isPinned
              ? {
                  emailEventType: "announcement" as const,
                  emailIdempotencyKey: `ann:${ref.id}:${u.id}`,
                }
              : {}),
          })
        )
    );

    await logAudit(db, req.user!.uid, "announcement.created", "announcement", ref.id, {
      title: d.title,
    });
    res.status(201).json({ id: ref.id });
  });

  router.patch("/announcements/:id/pin", requirePermission("announcements.manage"), async (req, res) => {
    const id = String(req.params.id);
    const ref = db.collection(COLLECTIONS.announcements).doc(id);
    const snap = await ref.get();
    if (!snap.exists) {
      res.status(404).json({ error: "Announcement not found." });
      return;
    }
    const nextPinned = !Boolean(snap.data()?.isPinned);
    await ref.update({ isPinned: nextPinned, updatedAt: serverTimestamp() });
    res.json({ ok: true, isPinned: nextPinned });
  });

  // Channels & Messages
  router.get("/channels", requireAuth, async (req, res) => {
    const canManageProjects = req.user!.permissions.has("projects.manage");
    const [channelsSnap, myMemSnap, usersSnap, projectsSnap] = await Promise.all([
      db.collection(COLLECTIONS.channels).orderBy("createdAt", "asc").get(),
      db.collection(COLLECTIONS.projectMembers).where("userId", "==", req.user!.uid).get(),
      db.collection(COLLECTIONS.users).where("accountStatus", "==", "approved").get(),
      db.collection(COLLECTIONS.projects).get(),
    ]);

    const myProjectIds = new Set(myMemSnap.docs.map((d) => String(d.data()?.projectId || "")));
    const projectNames = new Map(projectsSnap.docs.map((d) => [d.id, String(d.data()?.name || "")]));

    const visibleDocs = channelsSnap.docs.filter((d) => {
      const pid = d.data()?.projectId;
      return !pid || canManageProjects || myProjectIds.has(String(pid));
    });

    const channels = await Promise.all(
      visibleDocs.map(async (d) => {
        const c = d.data() || {};
        const countSnap = await db
          .collection(COLLECTIONS.channelMessages)
          .where("channelId", "==", d.id)
          .count()
          .get();
        const pid = c.projectId ? String(c.projectId) : null;
        return {
          id: d.id,
          slug: String(c.slug || d.id),
          name: String(c.name || ""),
          description: String(c.description || ""),
          project_id: pid,
          project_name: pid ? projectNames.get(pid) || null : null,
          message_count: countSnap.data().count,
        };
      })
    );

    const profiles = await getDocsByIds(
      db,
      COLLECTIONS.employeeProfiles,
      usersSnap.docs.map((d) => d.id)
    );
    const staff = usersSnap.docs
      .map((d) => {
        const p = profiles.get(d.id) || {};
        return {
          id: d.id,
          full_name: String(p.fullName || d.data()?.displayName || ""),
          designation: String(p.designation || ""),
        };
      })
      .sort((a, b) => a.full_name.localeCompare(b.full_name));

    res.json({ channels, staff, canCreateChannel: canManageProjects });
  });

  router.post("/channels", requireAuth, async (req, res) => {
    if (!req.user!.permissions.has("projects.manage")) {
      res.status(403).json({ error: "Only Admins or Managers can create channels." });
      return;
    }
    const parsed = channelSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid channel details." });
      return;
    }

    const rawName = parsed.data.name.trim().replace(/^#/, "");
    const slug = rawName.toLowerCase().replace(/[^a-z0-9-]+/g, "-");
    if (!slug) {
      res.status(400).json({ error: "Invalid channel name." });
      return;
    }
    const displayName = `#${rawName}`;

    const existing = await db.collection(COLLECTIONS.channels).where("slug", "==", slug).limit(1).get();
    if (!existing.empty) {
      res.status(409).json({ error: "Channel already exists." });
      return;
    }

    const ref = await db.collection(COLLECTIONS.channels).add({
      slug,
      name: displayName,
      description: parsed.data.description,
      projectId: parsed.data.projectId ?? null,
      createdAt: serverTimestamp(),
    });
    res.status(201).json({ id: ref.id });
  });

  router.get("/channels/:id/messages", requireAuth, async (req, res) => {
    const channelId = String(req.params.id);
    const chSnap = await db.collection(COLLECTIONS.channels).doc(channelId).get();
    if (!chSnap.exists) {
      res.status(404).json({ error: "Channel not found." });
      return;
    }
    const pid = chSnap.data()?.projectId;
    if (pid && !req.user!.permissions.has("projects.manage")) {
      const allowed = await userHasProjectAccess(services, req.user!.uid, String(pid));
      if (!allowed) {
        res.status(403).json({ error: "You do not have access to this project channel." });
        return;
      }
    }

    const msgsSnap = await db
      .collection(COLLECTIONS.channelMessages)
      .where("channelId", "==", channelId)
      .get();

    const sortedMsgs = [...msgsSnap.docs]
      .sort((a, b) => toIsoString(a.data()?.createdAt).localeCompare(toIsoString(b.data()?.createdAt)))
      .slice(-100);

    const profiles = await getDocsByIds(
      db,
      COLLECTIONS.employeeProfiles,
      sortedMsgs.map((d) => String(d.data()?.userId || "")).filter(Boolean)
    );

    res.json({
      messages: sortedMsgs.map((d) => {
        const m = d.data() || {};
        const mp = profiles.get(String(m.userId || "")) || {};
        return {
          id: d.id,
          channel_id: channelId,
          user_id: String(m.userId || ""),
          body: String(m.body || ""),
          attachment_label: String(m.attachmentLabel || ""),
          attachment_url: String(m.attachmentUrl || ""),
          created_at: toIsoString(m.createdAt),
          author_name: String(mp.fullName || ""),
          author_designation: String(mp.designation || ""),
        };
      }),
    });
  });

  router.post("/channels/:id/messages", requireAuth, async (req, res) => {
    const channelId = String(req.params.id);
    const parsed = messageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Message cannot be empty." });
      return;
    }

    const chSnap = await db.collection(COLLECTIONS.channels).doc(channelId).get();
    if (!chSnap.exists) {
      res.status(404).json({ error: "Channel not found." });
      return;
    }
    const ch = chSnap.data() || {};
    if (ch.projectId && !req.user!.permissions.has("projects.manage")) {
      const allowed = await userHasProjectAccess(services, req.user!.uid, String(ch.projectId));
      if (!allowed) {
        res.status(403).json({ error: "You do not have access to this project channel." });
        return;
      }
    }

    const d = parsed.data;
    const msgRef = await db.collection(COLLECTIONS.channelMessages).add({
      channelId,
      projectId: ch.projectId ?? null,
      userId: req.user!.uid,
      body: d.body.trim(),
      attachmentLabel: d.attachmentLabel,
      attachmentUrl: d.attachmentUrl,
      createdAt: serverTimestamp(),
    });

    // @FirstName mentions
    const mentionMatches = d.body.match(/@([A-Za-z]+)/g) || [];
    if (mentionMatches.length > 0) {
      const usersSnap = await db.collection(COLLECTIONS.users).where("accountStatus", "==", "approved").get();
      const profiles = await getDocsByIds(
        db,
        COLLECTIONS.employeeProfiles,
        usersSnap.docs.map((u) => u.id)
      );
      const notified = new Set<string>();
      for (const m of mentionMatches) {
        const token = m.slice(1).toLowerCase();
        for (const [uid, p] of profiles.entries()) {
          if (uid === req.user!.uid || notified.has(uid)) continue;
          if (String(p.fullName || "").toLowerCase().startsWith(token)) {
            notified.add(uid);
            await createNotification(db, {
              userId: uid,
              type: "mention",
              title: `Mentioned in ${String(ch.name || "channel")}`,
              body: `${req.user!.profile.fullName}: ${d.body.trim().slice(0, 120)}`,
              link: "/communication",
            });
            break;
          }
        }
      }
    }

    res.status(201).json({ id: msgRef.id });
  });

  // File Management (Firebase Storage + Cloud URLs + version history)
  router.get("/files", requireAuth, async (req, res) => {
    const canSeeRestricted = req.user!.permissions.has("employees.manage");
    const canManageProjects = req.user!.permissions.has("projects.manage");
    const folder = typeof req.query.folder === "string" ? req.query.folder : "";
    const q = typeof req.query.q === "string" ? req.query.q.trim().toLowerCase() : "";

    const [filesSnap, myMemSnap, managedProjSnap, allProjectsSnap] = await Promise.all([
      db.collection(COLLECTIONS.managedFiles).orderBy("createdAt", "desc").get(),
      db.collection(COLLECTIONS.projectMembers).where("userId", "==", req.user!.uid).get(),
      db.collection(COLLECTIONS.projects).where("managerId", "==", req.user!.uid).get(),
      db.collection(COLLECTIONS.projects).get(),
    ]);

    const myProjectIds = new Set([
      ...myMemSnap.docs.map((d) => String(d.data()?.projectId || "")),
      ...managedProjSnap.docs.map((d) => d.id),
    ]);
    const projectNames = new Map(allProjectsSnap.docs.map((d) => [d.id, String(d.data()?.name || "")]));

    const filteredDocs = filesSnap.docs.filter((doc) => {
      const f = doc.data() || {};
      if (f.accessLevel === "manager_only" && !canSeeRestricted) return false;
      if (!canManageProjects && !canSeeRestricted && f.projectId && !myProjectIds.has(String(f.projectId))) {
        return false;
      }
      if (folder && folder !== "all" && f.folder !== folder) return false;
      if (q) {
        const pName = f.projectId ? projectNames.get(String(f.projectId)) || "" : "";
        if (!`${f.name || ""} ${f.folder || ""} ${pName}`.toLowerCase().includes(q)) return false;
      }
      return true;
    });

    const uploaderIds = filteredDocs.map((d) => String(d.data()?.uploadedBy || "")).filter(Boolean);
    const profiles = await getDocsByIds(db, COLLECTIONS.employeeProfiles, uploaderIds);

    const files = await Promise.all(
      filteredDocs.map(async (d) => {
        const f = d.data() || {};
        const versionsSnap = await db
          .collection(COLLECTIONS.fileVersions)
          .where("fileId", "==", d.id)
          .get();
        const vUploaderIds = versionsSnap.docs
          .map((vd) => String(vd.data()?.uploadedBy || ""))
          .filter(Boolean);
        const vProfiles = await getDocsByIds(db, COLLECTIONS.employeeProfiles, vUploaderIds);
        const pid = f.projectId ? String(f.projectId) : null;
        return {
          id: d.id,
          folder: String(f.folder || ""),
          name: String(f.name || ""),
          file_type: String(f.fileType || "link"),
          storage_url: String(f.storageUrl || ""),
          project_id: pid,
          project_name: pid ? projectNames.get(pid) || null : null,
          access_level: String(f.accessLevel || "all"),
          size_label: String(f.sizeLabel || ""),
          uploaded_by_name: f.uploadedBy ? String(profiles.get(String(f.uploadedBy))?.fullName || "") : null,
          created_at: toIsoString(f.createdAt),
          is_storage_file: Boolean(f.uploadId),
          versions: versionsSnap.docs.map((vd) => {
            const v = vd.data() || {};
            return {
              id: vd.id,
              version_label: String(v.versionLabel || "v1.0"),
              storage_url: String(v.storageUrl || ""),
              notes: String(v.notes || ""),
              uploaded_by_name: v.uploadedBy ? String(vProfiles.get(String(v.uploadedBy))?.fullName || "") : null,
              created_at: toIsoString(v.createdAt),
            };
          }),
        };
      })
    );

    const projects = allProjectsSnap.docs
      .filter((d) => canManageProjects || myProjectIds.has(d.id))
      .map((d) => ({ id: d.id, name: String(d.data()?.name || "") }))
      .sort((a, b) => a.name.localeCompare(b.name));

    res.json({ files, projects, canManageRestricted: canSeeRestricted });
  });

  router.post("/files", requireAuth, async (req, res) => {
    const parsed = createFileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid file metadata." });
      return;
    }

    const d = parsed.data;
    if (d.accessLevel === "manager_only" && !req.user!.permissions.has("employees.manage")) {
      res.status(403).json({ error: "Only Admins can create manager-only restricted files." });
      return;
    }
    if (d.projectId && !req.user!.permissions.has("projects.manage")) {
      const allowed = await userHasProjectAccess(services, req.user!.uid, d.projectId);
      if (!allowed) {
        res.status(403).json({ error: "You can only link files to projects you are assigned to." });
        return;
      }
    }

    const fileRef = db.collection(COLLECTIONS.managedFiles).doc();
    const versionRef = db.collection(COLLECTIONS.fileVersions).doc();
    const batch = db.batch();
    batch.set(fileRef, {
      folder: d.folder,
      name: d.name.trim(),
      fileType: d.fileType,
      storageUrl: d.storageUrl.trim(),
      projectId: d.projectId ?? null,
      accessLevel: d.accessLevel,
      uploadedBy: req.user!.uid,
      sizeLabel: d.sizeLabel,
      uploadId: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(versionRef, {
      fileId: fileRef.id,
      versionLabel: "v1.0",
      storageUrl: d.storageUrl.trim(),
      notes: d.notes || "Initial cloud link registered",
      uploadedBy: req.user!.uid,
      createdAt: serverTimestamp(),
    });
    await batch.commit();

    await logAudit(db, req.user!.uid, "file.registered", "file", fileRef.id, {
      name: d.name,
      folder: d.folder,
    });
    res.status(201).json({ id: fileRef.id });
  });

  router.post("/files/upload", requireAuth, async (req, res) => {
    const parsed = uploadFileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid file upload." });
      return;
    }

    const d = parsed.data;
    if (d.accessLevel === "manager_only" && !req.user!.permissions.has("employees.manage")) {
      res.status(403).json({ error: "Only Admins can upload manager-only restricted files." });
      return;
    }
    if (d.projectId && !req.user!.permissions.has("projects.manage")) {
      const allowed = await userHasProjectAccess(services, req.user!.uid, d.projectId);
      if (!allowed) {
        res.status(403).json({ error: "You can only upload files to projects you are assigned to." });
        return;
      }
    }
    if (!isAllowedMimeType(d.mimeType)) {
      res.status(400).json({ error: "File type is not permitted for upload." });
      return;
    }

    const cleanBase64 = d.base64Data.includes(",") ? d.base64Data.split(",")[1]! : d.base64Data;
    const buffer = Buffer.from(cleanBase64, "base64");
    if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) {
      res.status(400).json({ error: "File size must be between 1 byte and 20 MB." });
      return;
    }

    const fileRef = db.collection(COLLECTIONS.managedFiles).doc();
    const versionRef = db.collection(COLLECTIONS.fileVersions).doc();
    const uploadId = crypto.randomUUID();
    const storagePath = buildManagedFileStoragePath(fileRef.id, versionRef.id, d.name);

    await uploadBufferToStorage(storage, storageBucket, storagePath, buffer, d.mimeType, {
      fileId: fileRef.id,
      versionId: versionRef.id,
      uploadedBy: req.user!.uid,
    });

    const sizeLabel = formatByteSize(buffer.length);
    const downloadUrl = `/api/files/${fileRef.id}/download`;

    try {
      const batch = db.batch();
      batch.set(fileRef, {
        folder: d.folder,
        name: d.name.trim(),
        fileType: d.fileType,
        storageUrl: downloadUrl,
        projectId: d.projectId ?? null,
        accessLevel: d.accessLevel,
        uploadedBy: req.user!.uid,
        sizeLabel,
        uploadId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(db.collection(COLLECTIONS.uploads).doc(uploadId), {
        fileId: fileRef.id,
        versionId: versionRef.id,
        storagePath,
        contentType: d.mimeType,
        fileName: d.name.trim(),
        size: buffer.length,
        uploadedBy: req.user!.uid,
        uploadedAt: serverTimestamp(),
      });
      batch.set(versionRef, {
        fileId: fileRef.id,
        versionLabel: "v1.0",
        storageUrl: downloadUrl,
        uploadId,
        notes: d.notes || "Uploaded to Firebase Storage",
        uploadedBy: req.user!.uid,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (err) {
      await deleteObjectQuietly(storage, storageBucket, storagePath);
      throw err;
    }

    await logAudit(db, req.user!.uid, "file.uploaded", "file", fileRef.id, {
      name: d.name,
      folder: d.folder,
      bytes: buffer.length,
    });
    res.status(201).json({ id: fileRef.id, storageUrl: downloadUrl, sizeLabel });
  });

  router.get("/files/:id/download", requireAuth, async (req, res) => {
    const fileId = String(req.params.id);
    const fileSnap = await db.collection(COLLECTIONS.managedFiles).doc(fileId).get();
    if (!fileSnap.exists) {
      res.status(404).json({ error: "Uploaded file not found." });
      return;
    }
    const f = fileSnap.data() || {};
    if (f.accessLevel === "manager_only" && !req.user!.permissions.has("employees.manage")) {
      res.status(403).json({ error: "You do not have permission to access this file." });
      return;
    }
    if (
      f.projectId &&
      !req.user!.permissions.has("projects.manage") &&
      !req.user!.permissions.has("employees.manage")
    ) {
      const allowed = await userHasProjectAccess(services, req.user!.uid, String(f.projectId));
      if (!allowed) {
        res.status(403).json({ error: "You are not assigned to this project's files." });
        return;
      }
    }

    const uploadId = String(f.uploadId || "");
    if (!uploadId) {
      res.status(404).json({ error: "No binary file associated with this record." });
      return;
    }
    const uploadSnap = await db.collection(COLLECTIONS.uploads).doc(uploadId).get();
    if (!uploadSnap.exists) {
      res.status(404).json({ error: "File metadata missing." });
      return;
    }
    const up = uploadSnap.data() || {};
    try {
      const { buffer, contentType } = await downloadBufferFromStorage(
        storage,
        storageBucket,
        String(up.storagePath || "")
      );
      const inline = req.query.inline === "1";
      const safeName = String(up.fileName || f.name || "file").replace(/["\r\n]/g, "");
      res.setHeader("Content-Type", String(up.contentType || contentType));
      res.setHeader("Content-Disposition", `${inline ? "inline" : "attachment"}; filename="${safeName}"`);
      res.send(buffer);
    } catch {
      res.status(404).json({ error: "File missing from Firebase Storage." });
    }
  });

  router.post("/files/:id/version", requireAuth, async (req, res) => {
    const fileId = String(req.params.id);
    const parsed = fileVersionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid version details." });
      return;
    }
    const fileRef = db.collection(COLLECTIONS.managedFiles).doc(fileId);
    const fileSnap = await fileRef.get();
    if (!fileSnap.exists) {
      res.status(404).json({ error: "File not found." });
      return;
    }
    const f = fileSnap.data() || {};
    if (f.accessLevel === "manager_only" && !req.user!.permissions.has("employees.manage")) {
      res.status(403).json({ error: "You do not have permission to update this restricted file." });
      return;
    }
    if (
      f.projectId &&
      !req.user!.permissions.has("projects.manage") &&
      !req.user!.permissions.has("employees.manage")
    ) {
      const allowed = await userHasProjectAccess(services, req.user!.uid, String(f.projectId));
      if (!allowed) {
        res.status(403).json({ error: "You are not assigned to this project's files." });
        return;
      }
    }

    const d = parsed.data;
    const batch = db.batch();
    batch.set(db.collection(COLLECTIONS.fileVersions).doc(), {
      fileId,
      versionLabel: d.versionLabel.trim(),
      storageUrl: d.storageUrl.trim(),
      notes: d.notes,
      uploadedBy: req.user!.uid,
      createdAt: serverTimestamp(),
    });
    batch.update(fileRef, {
      storageUrl: d.storageUrl.trim(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    res.status(201).json({ ok: true });
  });

  router.delete("/files/:id", requireAuth, async (req, res) => {
    const fileId = String(req.params.id);
    const fileRef = db.collection(COLLECTIONS.managedFiles).doc(fileId);
    const fileSnap = await fileRef.get();
    if (!fileSnap.exists) {
      res.status(404).json({ error: "File not found." });
      return;
    }
    const f = fileSnap.data() || {};
    const canDelete =
      req.user!.permissions.has("employees.manage") ||
      req.user!.permissions.has("projects.manage") ||
      f.uploadedBy === req.user!.uid;
    if (!canDelete) {
      res.status(403).json({ error: "Permission denied." });
      return;
    }

    const [versionsSnap, uploadsSnap] = await Promise.all([
      db.collection(COLLECTIONS.fileVersions).where("fileId", "==", fileId).get(),
      db.collection(COLLECTIONS.uploads).where("fileId", "==", fileId).get(),
    ]);

    for (const u of uploadsSnap.docs) {
      const sp = String(u.data()?.storagePath || "");
      if (sp) await deleteObjectQuietly(storage, storageBucket, sp);
    }

    const batch = db.batch();
    for (const v of versionsSnap.docs) batch.delete(v.ref);
    for (const u of uploadsSnap.docs) batch.delete(u.ref);
    batch.delete(fileRef);
    await batch.commit();

    await logAudit(db, req.user!.uid, "file.deleted", "file", fileId, { name: String(f.name || "") });
    res.json({ ok: true });
  });

  // Performance (pure genuine Firestore metrics; zero artificial/random scores)
  router.get("/performance", requireAuth, async (req, res) => {
    const userId = req.user!.uid;
    const isManager = req.user!.permissions.has("dashboard.manager");
    const today = getBusinessDate();

    const myTasksSnap = await db.collection(COLLECTIONS.tasks).where("assigneeId", "==", userId).get();
    const myTasks = myTasksSnap.docs.map((d) => d.data() || {});

    const completed = myTasks.filter((t) => t.status === "completed");
    const onTime = completed.filter((t) => {
      const due = t.dueDate ? String(t.dueDate) : null;
      const doneIso = toIsoOrNull(t.completedAt);
      return !due || !doneIso || doneIso.slice(0, 10) <= due;
    });
    const revisions = myTasks.filter((t) => t.status === "revision_required");
    const pending = myTasks.filter((t) => t.status !== "completed");

    const statusBreakdown = [
      { stage: "Completed", count: completed.length },
      { stage: "In Progress", count: myTasks.filter((t) => t.status === "in_progress").length },
      { stage: "Under Review", count: myTasks.filter((t) => t.status === "under_review").length },
      { stage: "Revision", count: revisions.length },
      { stage: "To Do", count: myTasks.filter((t) => t.status === "todo").length },
    ];

    let teamSummary: Array<Record<string, unknown>> | null = null;
    if (isManager) {
      const [usersSnap, deptsSnap, allTasksSnap] = await Promise.all([
        db.collection(COLLECTIONS.users).where("accountStatus", "==", "approved").get(),
        db.collection(COLLECTIONS.departments).get(),
        db.collection(COLLECTIONS.tasks).get(),
      ]);
      const deptNames = new Map(deptsSnap.docs.map((d) => [d.id, String(d.data()?.name || "Unassigned")]));
      const profiles = await getDocsByIds(
        db,
        COLLECTIONS.employeeProfiles,
        usersSnap.docs.map((d) => d.id)
      );

      const agg = new Map<
        string,
        { total: number; completed: number; revision: number; active: number; overdue: number }
      >();
      for (const tDoc of allTasksSnap.docs) {
        const t = tDoc.data() || {};
        const aid = t.assigneeId ? String(t.assigneeId) : "";
        if (!aid) continue;
        const curr = agg.get(aid) || { total: 0, completed: 0, revision: 0, active: 0, overdue: 0 };
        curr.total++;
        if (t.status === "completed") curr.completed++;
        else {
          curr.active++;
          if (t.dueDate && String(t.dueDate) < today) curr.overdue++;
        }
        if (t.status === "revision_required") curr.revision++;
        agg.set(aid, curr);
      }

      teamSummary = usersSnap.docs
        .map((uDoc) => {
          const p = profiles.get(uDoc.id) || {};
          const a = agg.get(uDoc.id) || { total: 0, completed: 0, revision: 0, active: 0, overdue: 0 };
          const deptId = p.departmentId ? String(p.departmentId) : "";
          return {
            user_id: uDoc.id,
            full_name: String(p.fullName || uDoc.data()?.displayName || ""),
            designation: String(p.designation || ""),
            department_name: deptId ? deptNames.get(deptId) || "Unassigned" : "Unassigned",
            total_tasks: a.total,
            completed_tasks: a.completed,
            revision_tasks: a.revision,
            active_tasks: a.active,
            overdue_tasks: a.overdue,
          };
        })
        .sort(
          (a, b) =>
            Number(b.completed_tasks) - Number(a.completed_tasks) ||
            Number(b.active_tasks) - Number(a.active_tasks)
        );
    }

    res.json({
      personal: {
        totalTasks: myTasks.length,
        completedCount: completed.length,
        onTimeRate: completed.length > 0 ? Math.round((onTime.length / completed.length) * 100) : null,
        pendingCount: pending.length,
        revisionCount: revisions.length,
        statusBreakdown,
      },
      teamSummary,
      isManager,
    });
  });

  // Reports & Analytics
  router.get("/reports", requirePermission("dashboard.manager"), async (req, res) => {
    const today = getBusinessDate();
    const startDate =
      typeof req.query.startDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.startDate)
        ? req.query.startDate
        : getBusinessDate(new Date(Date.now() - 30 * 86400000));
    const endDate =
      typeof req.query.endDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.endDate)
        ? req.query.endDate
        : today;

    const [usersSnap, deptsSnap, attSnap, leavesSnap, tasksSnap, projectsSnap] = await Promise.all([
      db.collection(COLLECTIONS.users).where("accountStatus", "==", "approved").get(),
      db.collection(COLLECTIONS.departments).get(),
      db
        .collection(COLLECTIONS.attendanceRecords)
        .where("workDate", ">=", startDate)
        .where("workDate", "<=", endDate)
        .get(),
      db.collection(COLLECTIONS.leaveRequests).orderBy("createdAt", "desc").get(),
      db.collection(COLLECTIONS.tasks).get(),
      db.collection(COLLECTIONS.projects).get(),
    ]);

    const deptNames = new Map(deptsSnap.docs.map((d) => [d.id, String(d.data()?.name || "Unassigned")]));
    const projectNames = new Map(projectsSnap.docs.map((d) => [d.id, String(d.data()?.name || "")]));
    const profiles = await getDocsByIds(
      db,
      COLLECTIONS.employeeProfiles,
      usersSnap.docs.map((d) => d.id)
    );

    const attByUid = new Map<string, { days: number; present: number; late: number; leave: number; mins: number }>();
    for (const d of attSnap.docs) {
      const a = d.data() || {};
      const uid = String(a.userId || "");
      const curr = attByUid.get(uid) || { days: 0, present: 0, late: 0, leave: 0, mins: 0 };
      curr.days++;
      if (a.status === "present") curr.present++;
      else if (a.status === "late") curr.late++;
      else if (a.status === "on_leave") curr.leave++;
      curr.mins += Number(a.totalMinutes || 0);
      attByUid.set(uid, curr);
    }

    const attendanceSummary = usersSnap.docs
      .map((uDoc) => {
        const p = profiles.get(uDoc.id) || {};
        const a = attByUid.get(uDoc.id) || { days: 0, present: 0, late: 0, leave: 0, mins: 0 };
        const deptId = p.departmentId ? String(p.departmentId) : "";
        return {
          user_id: uDoc.id,
          employee_code: String(p.employeeCode || ""),
          full_name: String(p.fullName || uDoc.data()?.displayName || ""),
          department_name: deptId ? deptNames.get(deptId) || "Unassigned" : "Unassigned",
          days_logged: a.days,
          present_days: a.present,
          late_days: a.late,
          leave_days: a.leave,
          total_minutes: a.mins,
        };
      })
      .sort((a, b) => a.employee_code.localeCompare(b.employee_code));

    const leaveSummary = leavesSnap.docs.map((d) => {
      const l = d.data() || {};
      const p = profiles.get(String(l.userId || "")) || {};
      return {
        id: d.id,
        full_name: String(p.fullName || "Unknown"),
        leave_type: String(l.leaveType || ""),
        start_date: String(l.startDate || ""),
        end_date: String(l.endDate || ""),
        days_count: Number(l.daysCount || 1),
        status: String(l.status || "pending"),
      };
    });

    const overdueTasks = tasksSnap.docs
      .filter((d) => {
        const t = d.data() || {};
        return t.status !== "completed" && t.dueDate && String(t.dueDate) < today;
      })
      .map((d) => {
        const t = d.data() || {};
        const aid = t.assigneeId ? String(t.assigneeId) : "";
        const pid = t.projectId ? String(t.projectId) : "";
        return {
          id: d.id,
          title: String(t.title || ""),
          due_date: String(t.dueDate || ""),
          priority: String(t.priority || "medium"),
          status: String(t.status || "todo"),
          assignee_name: aid ? String(profiles.get(aid)?.fullName || "") : null,
          project_name: pid ? projectNames.get(pid) || null : null,
        };
      })
      .sort((a, b) => a.due_date.localeCompare(b.due_date));

    const deptAgg = new Map<string, { name: string; headcount: number; total: number; completed: number }>();
    for (const d of deptsSnap.docs) {
      deptAgg.set(d.id, { name: String(d.data()?.name || ""), headcount: 0, total: 0, completed: 0 });
    }
    const userDeptMap = new Map<string, string>();
    for (const uDoc of usersSnap.docs) {
      const deptId = String(profiles.get(uDoc.id)?.departmentId || "");
      if (deptId && deptAgg.has(deptId)) {
        deptAgg.get(deptId)!.headcount++;
        userDeptMap.set(uDoc.id, deptId);
      }
    }
    for (const tDoc of tasksSnap.docs) {
      const t = tDoc.data() || {};
      const deptId = userDeptMap.get(String(t.assigneeId || ""));
      if (deptId && deptAgg.has(deptId)) {
        deptAgg.get(deptId)!.total++;
        if (t.status === "completed") deptAgg.get(deptId)!.completed++;
      }
    }
    const departmentSummary = Array.from(deptAgg.values())
      .map((d) => ({
        department_name: d.name,
        headcount: d.headcount,
        total_tasks: d.total,
        completed_tasks: d.completed,
      }))
      .sort((a, b) => b.headcount - a.headcount);

    res.json({
      range: { startDate, endDate },
      attendanceSummary,
      leaveSummary,
      overdueTasks,
      departmentSummary,
    });
  });

  router.get("/reports/export.csv", requirePermission("dashboard.manager"), async (req, res) => {
    const startDate =
      typeof req.query.startDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.startDate)
        ? req.query.startDate
        : getBusinessDate(new Date(Date.now() - 30 * 86400000));
    const endDate =
      typeof req.query.endDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.endDate)
        ? req.query.endDate
        : getBusinessDate();

    const [usersSnap, deptsSnap, attSnap] = await Promise.all([
      db.collection(COLLECTIONS.users).where("accountStatus", "==", "approved").get(),
      db.collection(COLLECTIONS.departments).get(),
      db
        .collection(COLLECTIONS.attendanceRecords)
        .where("workDate", ">=", startDate)
        .where("workDate", "<=", endDate)
        .get(),
    ]);

    const deptNames = new Map(deptsSnap.docs.map((d) => [d.id, String(d.data()?.name || "Unassigned")]));
    const profiles = await getDocsByIds(
      db,
      COLLECTIONS.employeeProfiles,
      usersSnap.docs.map((d) => d.id)
    );

    const attByUid = new Map<string, { days: number; present: number; late: number; mins: number }>();
    for (const d of attSnap.docs) {
      const a = d.data() || {};
      const uid = String(a.userId || "");
      const curr = attByUid.get(uid) || { days: 0, present: 0, late: 0, mins: 0 };
      curr.days++;
      if (a.status === "present") curr.present++;
      else if (a.status === "late") curr.late++;
      curr.mins += Number(a.totalMinutes || 0);
      attByUid.set(uid, curr);
    }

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

    const lines = usersSnap.docs
      .map((uDoc) => {
        const p = profiles.get(uDoc.id) || {};
        const a = attByUid.get(uDoc.id) || { days: 0, present: 0, late: 0, mins: 0 };
        const deptId = p.departmentId ? String(p.departmentId) : "";
        return {
          code: String(p.employeeCode || ""),
          line: [
            escapeCsv(String(p.employeeCode || "")),
            escapeCsv(String(p.fullName || "")),
            escapeCsv(deptId ? deptNames.get(deptId) || "Unassigned" : "Unassigned"),
            a.days,
            a.present,
            a.late,
            (a.mins / 60).toFixed(2),
          ].join(","),
        };
      })
      .sort((a, b) => a.code.localeCompare(b.code))
      .map((r) => r.line);

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="grow-socialee-report-${startDate}-to-${endDate}.csv"`
    );
    res.send([header, ...lines].join("\n"));
  });

  // Profile extras & preferences
  router.get("/profile/extras", requireAuth, async (req, res) => {
    const prefRef = db.collection(COLLECTIONS.userPreferences).doc(req.user!.uid);
    const [prefSnap, activitySnap] = await Promise.all([
      prefRef.get(),
      db
        .collection(COLLECTIONS.auditLogs)
        .where("actorUserId", "==", req.user!.uid)
        .get(),
    ]);

    const p = prefSnap.exists ? prefSnap.data() || {} : {};
    res.json({
      preferences: {
        email_notifications: p.email_notifications !== false,
        task_alerts: p.task_alerts !== false,
        leave_alerts: p.leave_alerts !== false,
        announcement_alerts: p.announcement_alerts !== false,
        theme: p.theme === "dark" ? "dark" : "light",
        atmosphere:
          p.atmosphere === "mist" || p.atmosphere === "aurora" ? p.atmosphere : "tahoe",
      },
      activity: activitySnap.docs.map((d) => {
        const al = d.data() || {};
        return {
          id: d.id,
          action: String(al.action || ""),
          target_type: String(al.targetType || ""),
          target_id: String(al.targetId || ""),
          created_at: toIsoString(al.createdAt),
        };
      }),
    });
  });

  router.put("/profile/preferences", requireAuth, async (req, res) => {
    const parsed = prefsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid preferences." });
      return;
    }
    await db
      .collection(COLLECTIONS.userPreferences)
      .doc(req.user!.uid)
      .set(
        {
          userId: req.user!.uid,
          ...parsed.data,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    res.json({ ok: true });
  });

  // Settings updates
  router.patch("/settings/company", requirePermission("settings.manage"), async (req, res) => {
    const parsed = companySettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid company settings." });
      return;
    }
    const d = parsed.data;
    const updates: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (d.company_name !== undefined) updates.companyName = d.company_name;
    if (d.tagline !== undefined) updates.tagline = d.tagline;
    if (d.timezone !== undefined) updates.timezone = d.timezone;
    if (d.work_start_hour !== undefined) updates.workStartHour = d.work_start_hour;
    if (d.work_start_minute !== undefined) updates.workStartMinute = d.work_start_minute;
    if (d.late_grace_minutes !== undefined) updates.lateGraceMinutes = d.late_grace_minutes;

    await db.collection(COLLECTIONS.companySettings).doc("general").set(updates, { merge: true });
    await logAudit(db, req.user!.uid, "settings.company_updated", "settings", "company", d);
    res.json({ ok: true });
  });

  router.post("/settings/departments", requirePermission("settings.manage"), async (req, res) => {
    const parsed = departmentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid department." });
      return;
    }
    const name = parsed.data.name.trim();
    const allSnap = await db.collection(COLLECTIONS.departments).get();
    if (allSnap.docs.some((d) => String(d.data()?.name || "").toLowerCase() === name.toLowerCase())) {
      res.status(409).json({ error: "Department already exists." });
      return;
    }
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || crypto.randomUUID().slice(0, 8);
    const ref = db.collection(COLLECTIONS.departments).doc(slug);
    await ref.set({
      name,
      description: parsed.data.description,
      createdAt: serverTimestamp(),
    });
    await logAudit(db, req.user!.uid, "department.created", "department", ref.id, { name });
    res.status(201).json({ id: ref.id });
  });

  router.put("/settings/role-permissions", requirePermission("settings.manage"), async (req, res) => {
    const parsed = toggleRolePermSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid permission toggle payload." });
      return;
    }

    const { roleId, permissionKey, enabled } = parsed.data;
    const [roleSnap, permSnap] = await Promise.all([
      db.collection(COLLECTIONS.roles).doc(roleId).get(),
      db.collection(COLLECTIONS.permissions).doc(permissionKey).get(),
    ]);
    if (!roleSnap.exists || !permSnap.exists) {
      res.status(404).json({ error: "Role or permission not found." });
      return;
    }

    const roleSlug = String(roleSnap.data()?.slug || roleId);
    if (
      roleSlug === "admin" &&
      !enabled &&
      ["settings.manage", "employees.manage", "dashboard.manager"].includes(permissionKey)
    ) {
      res.status(400).json({ error: "Core Admin permissions cannot be disabled." });
      return;
    }

    const rpRef = db.collection(COLLECTIONS.rolePermissions).doc(rolePermDocId(roleSlug, permissionKey));
    if (enabled) {
      await rpRef.set({
        roleSlug,
        permissionKey,
        createdAt: serverTimestamp(),
      });
    } else {
      await rpRef.delete();
    }

    invalidateRolePermissionsCache(roleSlug);
    await logAudit(db, req.user!.uid, "settings.role_permission_updated", "role", roleSlug, {
      roleSlug,
      permissionKey,
      enabled,
    });
    res.json({ ok: true });
  });

  return router;
}
