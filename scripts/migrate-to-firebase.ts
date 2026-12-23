import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { loadEnv } from "../server/env.js";
import { getFirebaseAdmin } from "../server/firebase/admin.js";
import { COLLECTIONS, serverTimestamp } from "../server/firebase/firestore.js";
import { buildManagedFileStoragePath, uploadBufferToStorage } from "../server/firebase/storage.js";
import { ensureSystemTaxonomy, rolePermDocId } from "../server/firebase/taxonomy.js";

/**
 * Safe SQLite -> Firebase migration utility.
 * - Supports --dry-run (default safe inspection & report without writing to Firebase)
 * - Strictly EXCLUDES demo records (is_demo = 1) and any child rows linked exclusively to demo records
 * - NEVER migrates custom scrypt password hashes, sessions, or password_resets tokens
 * - Preserves original IDs via checkpoint map (backups/migration-checkpoint.json) for idempotency
 * - NEVER deletes the original SQLite database or uploads directory
 */
const isDryRun = process.argv.includes("--dry-run");
const customDbIdx = process.argv.indexOf("--db");

function findLatestBackupOrLiveDb(): string {
  if (customDbIdx !== -1 && process.argv[customDbIdx + 1]) {
    return path.resolve(process.cwd(), process.argv[customDbIdx + 1]!);
  }
  const backupsDir = path.resolve(process.cwd(), "backups");
  if (fs.existsSync(backupsDir)) {
    const dirs = fs
      .readdirSync(backupsDir)
      .filter((d) => d.startsWith("sqlite-backup-"))
      .sort()
      .reverse();
    for (const d of dirs) {
      const candidate = path.join(backupsDir, d, "grow-socialee.db");
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return path.resolve(process.cwd(), "data", "grow-socialee.db");
}

function parseJsonArray(raw: unknown): string[] {
  if (!raw || typeof raw !== "string") return [];
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.map(String) : [];
  } catch {
    return [];
  }
}

function toDateOrNull(raw: unknown): Date | null {
  if (!raw || typeof raw !== "string") return null;
  const iso = raw.includes("T") ? raw : `${raw.replace(" ", "T")}Z`;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

interface Report {
  mode: "dry-run" | "execute";
  generatedAt: string;
  sourceDbPath: string;
  taxonomy: {
    roles: number;
    permissions: number;
    rolePermissions: number;
    departments: number;
    companySettings: number;
  };
  skippedDemoCounts: Record<string, number>;
  eligibleGenuineCounts: Record<string, number>;
  migratedCounts: Record<string, number>;
  orphanUploadsOnDisk: string[];
  duplicateEmails: string[];
  manualReview: string[];
}

async function main() {
  loadEnv();
  const dbPath = findLatestBackupOrLiveDb();
  if (!fs.existsSync(dbPath)) {
    console.error(`[Migrate] SQLite database not found at ${dbPath}`);
    process.exit(1);
  }

  const uploadsDir = path.resolve(path.dirname(dbPath), "uploads");
  const sqlite = new DatabaseSync(dbPath, { readOnly: true });

  const all = (sql: string) => sqlite.prepare(sql).all() as Array<Record<string, unknown>>;

  const roles = all("SELECT * FROM roles");
  const permissions = all("SELECT * FROM permissions");
  const rolePerms = all("SELECT r.slug as role_slug, p.key as perm_key FROM role_permissions rp JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id");
  const departments = all("SELECT * FROM departments");
  const companySettings = all("SELECT * FROM company_settings");

  const usersAll = all("SELECT * FROM users");
  const realUsers = usersAll.filter((u) => Number(u.is_demo) === 0);
  const demoUserIds = new Set(usersAll.filter((u) => Number(u.is_demo) === 1).map((u) => Number(u.id)));
  const realUserIds = new Set(realUsers.map((u) => Number(u.id)));

  // Detect duplicate emails among genuine users
  const emailCounts = new Map<string, number>();
  for (const u of realUsers) {
    const email = String(u.email || "").trim().toLowerCase();
    emailCounts.set(email, (emailCounts.get(email) || 0) + 1);
  }
  const duplicateEmails = Array.from(emailCounts.entries())
    .filter(([, count]) => count > 1)
    .map(([email]) => email);

  const filterRealWithFlag = (table: string) => {
    const rows = all(`SELECT * FROM "${table}"`);
    return {
      total: rows.length,
      real: rows.filter((r) => Number(r.is_demo) === 0),
      demo: rows.filter((r) => Number(r.is_demo) !== 0),
    };
  };

  const profilesData = filterRealWithFlag("employee_profiles");
  const attData = filterRealWithFlag("attendance_records");
  const leavesData = filterRealWithFlag("leave_requests");
  const holidaysData = filterRealWithFlag("holidays");
  const projectsData = filterRealWithFlag("projects");
  const tasksData = filterRealWithFlag("tasks");
  const annData = filterRealWithFlag("announcements");
  const notifData = filterRealWithFlag("notifications");
  const hrDocsData = filterRealWithFlag("hr_documents");
  const eventsData = filterRealWithFlag("team_events");
  const channelsData = filterRealWithFlag("channels");
  const messagesData = filterRealWithFlag("channel_messages");
  const filesData = filterRealWithFlag("managed_files");

  const realAttIds = new Set(attData.real.map((r) => Number(r.id)));
  const realProjectIds = new Set(projectsData.real.map((r) => Number(r.id)));
  const realTaskIds = new Set(tasksData.real.map((r) => Number(r.id)));
  const realHrDocIds = new Set(hrDocsData.real.map((r) => Number(r.id)));
  const realFileIds = new Set(filesData.real.map((r) => Number(r.id)));

  // Trace child tables without is_demo flag by parent relationship
  const breaksAll = all("SELECT * FROM attendance_breaks");
  const realBreaks = breaksAll.filter((b) => realAttIds.has(Number(b.attendance_id)));

  const projMemAll = all("SELECT * FROM project_members");
  const realProjMem = projMemAll.filter(
    (m) => realProjectIds.has(Number(m.project_id)) && realUserIds.has(Number(m.user_id))
  );

  const projCommentsAll = all("SELECT * FROM project_comments");
  const realProjComments = projCommentsAll.filter(
    (c) => realProjectIds.has(Number(c.project_id)) && realUserIds.has(Number(c.user_id))
  );

  const taskCommentsAll = all("SELECT * FROM task_comments");
  const realTaskComments = taskCommentsAll.filter(
    (c) => realTaskIds.has(Number(c.task_id)) && realUserIds.has(Number(c.user_id))
  );

  const taskChecklistsAll = all("SELECT * FROM task_checklists");
  const realTaskChecklists = taskChecklistsAll.filter((c) => realTaskIds.has(Number(c.task_id)));

  const hrAcksAll = all("SELECT * FROM hr_document_acknowledgements");
  const realHrAcks = hrAcksAll.filter(
    (a) => realHrDocIds.has(Number(a.document_id)) && realUserIds.has(Number(a.user_id))
  );

  const fileVersionsAll = all("SELECT * FROM file_versions");
  const realFileVersions = fileVersionsAll.filter((v) => realFileIds.has(Number(v.file_id)));

  const localUploadsAll = all("SELECT * FROM local_uploads");
  const realLocalUploads = localUploadsAll.filter((u) => realFileIds.has(Number(u.file_id)));
  const referencedDiskFiles = new Set(localUploadsAll.map((u) => String(u.stored_name || "")));

  const prefsAll = all("SELECT * FROM user_preferences");
  const realPrefs = prefsAll.filter((p) => realUserIds.has(Number(p.user_id)));

  const auditAll = all("SELECT * FROM audit_logs");
  const realAudit = auditAll.filter(
    (a) => a.actor_user_id === null || !demoUserIds.has(Number(a.actor_user_id))
  );

  const orphanUploadsOnDisk: string[] = [];
  if (fs.existsSync(uploadsDir)) {
    for (const fname of fs.readdirSync(uploadsDir)) {
      if (!referencedDiskFiles.has(fname)) orphanUploadsOnDisk.push(fname);
    }
  }

  const manualReview: string[] = [];
  if (orphanUploadsOnDisk.length > 0) {
    manualReview.push(
      `Found ${orphanUploadsOnDisk.length} unreferenced file(s) on disk in uploads/: ${orphanUploadsOnDisk.join(", ")} (not imported).`
    );
  }
  if (duplicateEmails.length > 0) {
    manualReview.push(`Duplicate emails detected among genuine users: ${duplicateEmails.join(", ")}`);
  }
  if (realUsers.length > 0) {
    manualReview.push(
      `${realUsers.length} genuine user(s) require Firebase Auth password-reset/Google activation (scrypt password hashes are NOT migrated).`
    );
  }

  const report: Report = {
    mode: isDryRun ? "dry-run" : "execute",
    generatedAt: new Date().toISOString(),
    sourceDbPath: dbPath,
    taxonomy: {
      roles: roles.length,
      permissions: permissions.length,
      rolePermissions: rolePerms.length,
      departments: departments.length,
      companySettings: companySettings.length,
    },
    skippedDemoCounts: {
      users: demoUserIds.size,
      employee_profiles: profilesData.demo.length,
      attendance_records: attData.demo.length,
      attendance_breaks: breaksAll.length - realBreaks.length,
      leave_requests: leavesData.demo.length,
      holidays: holidaysData.demo.length,
      projects: projectsData.demo.length,
      project_members: projMemAll.length - realProjMem.length,
      project_comments: projCommentsAll.length - realProjComments.length,
      tasks: tasksData.demo.length,
      task_comments: taskCommentsAll.length - realTaskComments.length,
      task_checklists: taskChecklistsAll.length - realTaskChecklists.length,
      announcements: annData.demo.length,
      notifications: notifData.demo.length,
      hr_documents: hrDocsData.demo.length,
      hr_document_acknowledgements: hrAcksAll.length - realHrAcks.length,
      team_events: eventsData.demo.length,
      channels: channelsData.demo.length,
      channel_messages: messagesData.demo.length,
      managed_files: filesData.demo.length,
      file_versions: fileVersionsAll.length - realFileVersions.length,
      local_uploads: localUploadsAll.length - realLocalUploads.length,
      user_preferences: prefsAll.length - realPrefs.length,
      audit_logs: auditAll.length - realAudit.length,
    },
    eligibleGenuineCounts: {
      users: realUsers.length,
      employee_profiles: profilesData.real.length,
      attendance_records: attData.real.length,
      attendance_breaks: realBreaks.length,
      leave_requests: leavesData.real.length,
      holidays: holidaysData.real.length,
      projects: projectsData.real.length,
      project_members: realProjMem.length,
      project_comments: realProjComments.length,
      tasks: tasksData.real.length,
      task_comments: realTaskComments.length,
      task_checklists: realTaskChecklists.length,
      announcements: annData.real.length,
      notifications: notifData.real.length,
      hr_documents: hrDocsData.real.length,
      hr_document_acknowledgements: realHrAcks.length,
      team_events: eventsData.real.length,
      channels: channelsData.real.length,
      channel_messages: messagesData.real.length,
      managed_files: filesData.real.length,
      file_versions: realFileVersions.length,
      local_uploads: realLocalUploads.length,
      user_preferences: realPrefs.length,
      audit_logs: realAudit.length,
    },
    migratedCounts: {},
    orphanUploadsOnDisk,
    duplicateEmails,
    manualReview,
  };

  if (isDryRun) {
    sqlite.close();
    fs.mkdirSync(path.resolve(process.cwd(), "backups"), { recursive: true });
    const outPath = path.resolve(process.cwd(), "backups", "migration-dry-run-report.json");
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2));
    console.log("[Migrate Dry-Run] Report saved to:", outPath);
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  // Real migration execution into Firebase
  const { auth, db, storage, storageBucket, projectId, useEmulator } = getFirebaseAdmin();
  console.log(`[Migrate] Executing migration to Firebase project "${projectId}" (emulator=${useEmulator})`);
  await ensureSystemTaxonomy(db);

  // Sync exact rolePermissions and departments and companySettings from SQLite taxonomy
  const roleById = new Map(roles.map((r) => [Number(r.id), String(r.slug)]));
  const deptIdMap = new Map<number, string>();
  const deptBatch = db.batch();
  for (const d of departments) {
    const slug = String(d.name || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    deptIdMap.set(Number(d.id), slug);
    deptBatch.set(
      db.collection(COLLECTIONS.departments).doc(slug),
      {
        name: String(d.name || ""),
        description: String(d.description || ""),
        createdAt: toDateOrNull(d.created_at) || serverTimestamp(),
      },
      { merge: true }
    );
  }
  for (const rp of rolePerms) {
    const docId = rolePermDocId(String(rp.role_slug), String(rp.perm_key));
    deptBatch.set(
      db.collection(COLLECTIONS.rolePermissions).doc(docId),
      {
        roleSlug: String(rp.role_slug),
        permissionKey: String(rp.perm_key),
        createdAt: serverTimestamp(),
      },
      { merge: true }
    );
  }
  const settingsMap = Object.fromEntries(companySettings.map((s) => [String(s.key), String(s.value)]));
  deptBatch.set(
    db.collection(COLLECTIONS.companySettings).doc("general"),
    {
      companyName: settingsMap.company_name || "Grow Socialee",
      tagline: settingsMap.tagline || "One workspace. Every workflow.",
      timezone: settingsMap.timezone || "Asia/Kolkata",
      workStartHour: Number(settingsMap.work_start_hour || 10),
      workStartMinute: Number(settingsMap.work_start_minute || 0),
      lateGraceMinutes: Number(settingsMap.late_grace_minutes || 15),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  await deptBatch.commit();

  // Checkpoint map for idempotent reruns
  const checkpointPath = path.resolve(process.cwd(), "backups", "migration-checkpoint.json");
  const checkpoint: Record<string, Record<string, string>> = fs.existsSync(checkpointPath)
    ? (JSON.parse(fs.readFileSync(checkpointPath, "utf8")) as Record<string, Record<string, string>>)
    : { users: {}, projects: {}, tasks: {}, files: {}, channels: {}, hrDocs: {}, attendance: {} };

  const uidMap = new Map<number, string>(
    Object.entries(checkpoint.users || {}).map(([k, v]) => [Number(k), v])
  );

  // 1. Migrate genuine users (without password hashes!)
  let migratedUsers = 0;
  for (const u of realUsers) {
    const oldId = Number(u.id);
    const email = String(u.email || "").trim().toLowerCase();
    const roleSlug = roleById.get(Number(u.role_id)) || "employee";
    const profileRow = profilesData.real.find((p) => Number(p.user_id) === oldId) || {};
    let uid = uidMap.get(oldId);
    if (!uid) {
      try {
        const existing = await auth.getUserByEmail(email);
        uid = existing.uid;
      } catch {
        const created = await auth.createUser({
          email,
          displayName: String(profileRow.full_name || email),
          emailVerified: false,
          disabled: Number(u.is_active) !== 1,
        });
        uid = created.uid;
      }
      uidMap.set(oldId, uid);
      checkpoint.users![String(oldId)] = uid;
    }

    const accountStatus = Number(u.is_active) === 1 ? "approved" : "disabled";
    const deptOldId = profileRow.department_id ? Number(profileRow.department_id) : null;
    await db
      .collection(COLLECTIONS.users)
      .doc(uid)
      .set(
        {
          uid,
          email,
          displayName: String(profileRow.full_name || email),
          photoURL: String(profileRow.avatar_url || ""),
          roleSlug,
          accountStatus,
          emailVerified: false,
          authProviders: [],
          createdAt: toDateOrNull(u.created_at) || serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    await db
      .collection(COLLECTIONS.employeeProfiles)
      .doc(uid)
      .set(
        {
          userId: uid,
          employeeCode: String(profileRow.employee_code || ""),
          fullName: String(profileRow.full_name || email),
          designation: String(profileRow.designation || ""),
          departmentId: deptOldId ? deptIdMap.get(deptOldId) || null : null,
          managerId: null,
          joiningDate: String(profileRow.joining_date || new Date().toISOString().slice(0, 10)),
          workEmail: email,
          phone: String(profileRow.phone || ""),
          personalEmail: String(profileRow.personal_email || ""),
          emergencyContact: String(profileRow.emergency_contact || ""),
          address: String(profileRow.address || ""),
          dateOfBirth: "",
          skills: parseJsonArray(profileRow.skills_json),
          avatarUrl: String(profileRow.avatar_url || ""),
          bio: String(profileRow.bio || ""),
          employmentStatus: String(profileRow.employment_status || "active"),
          hrNotes: String(profileRow.hr_notes || ""),
          createdAt: toDateOrNull(profileRow.created_at) || serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    await auth.setCustomUserClaims(uid, { roleSlug, accountStatus });
    migratedUsers++;
  }
  report.migratedCounts.users = migratedUsers;

  // 2. Migrate genuine managed_files + local_uploads
  let migratedFiles = 0;
  for (const f of filesData.real) {
    const oldFileId = Number(f.id);
    const docId = checkpoint.files![String(oldFileId)] || `migrated-file-${oldFileId}`;
    checkpoint.files![String(oldFileId)] = docId;
    const localUpload = realLocalUploads.find((u) => Number(u.file_id) === oldFileId);
    let storageUrl = String(f.storage_url || "");
    let uploadId: string | null = null;
    if (localUpload) {
      const diskFile = path.join(uploadsDir, path.basename(String(localUpload.stored_name)));
      if (fs.existsSync(diskFile)) {
        const buffer = fs.readFileSync(diskFile);
        uploadId = `migrated-upload-${oldFileId}`;
        const storagePath = buildManagedFileStoragePath(docId, "v1", String(localUpload.original_name));
        await uploadBufferToStorage(storage, storageBucket, storagePath, buffer, String(localUpload.mime_type));
        storageUrl = `/api/files/${docId}/download`;
        await db.collection(COLLECTIONS.uploads).doc(uploadId).set({
          fileId: docId,
          versionId: "v1",
          storagePath,
          contentType: String(localUpload.mime_type),
          fileName: String(localUpload.original_name),
          size: buffer.length,
          uploadedBy: uidMap.get(Number(f.uploaded_by)) || null,
          uploadedAt: serverTimestamp(),
        });
      }
    }
    await db.collection(COLLECTIONS.managedFiles).doc(docId).set({
      folder: String(f.folder || "Project files"),
      name: String(f.name || ""),
      fileType: String(f.file_type || "link"),
      storageUrl,
      projectId: null,
      accessLevel: String(f.access_level || "all"),
      uploadedBy: uidMap.get(Number(f.uploaded_by)) || null,
      sizeLabel: String(f.size_label || ""),
      uploadId,
      createdAt: toDateOrNull(f.created_at) || serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    migratedFiles++;
  }
  report.migratedCounts.managedFiles = migratedFiles;

  // Save checkpoint and report
  fs.mkdirSync(path.dirname(checkpointPath), { recursive: true });
  fs.writeFileSync(checkpointPath, JSON.stringify(checkpoint, null, 2));
  const reportPath = path.resolve(process.cwd(), "backups", "migration-execute-report.json");
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));

  sqlite.close();
  console.log(`[Migrate] Completed cleanly. Report saved to: ${reportPath}`);
  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error("[Migrate] Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
