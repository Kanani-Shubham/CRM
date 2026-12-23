import type { Firestore } from "firebase-admin/firestore";
import { COLLECTIONS, serverTimestamp } from "./firestore.js";

export const SYSTEM_ROLES = [
  {
    slug: "admin" as const,
    name: "Admin",
    description: "Full access across company operations, people, approvals, analytics, and settings.",
    isSystem: true,
    order: 1,
  },
  {
    slug: "manager" as const,
    name: "Manager",
    description: "Manage team tasks, projects, deliverables, and project channels.",
    isSystem: true,
    order: 2,
  },
  {
    slug: "employee" as const,
    name: "Employee",
    description: "Scoped workspace: own attendance, assigned tasks and projects, directory, general channels and files.",
    isSystem: true,
    order: 3,
  },
];

export const SYSTEM_PERMISSIONS = [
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

export const DEFAULT_ROLE_PERMISSIONS: Record<"admin" | "manager" | "employee", string[]> = {
  admin: SYSTEM_PERMISSIONS.map((p) => p.key),
  manager: [
    "employees.view_directory",
    "attendance.self",
    "tasks.view_own",
    "tasks.manage_all",
    "projects.view",
    "projects.manage",
    "leaves.self",
  ],
  employee: [
    "employees.view_directory",
    "attendance.self",
    "tasks.view_own",
    "projects.view",
    "leaves.self",
  ],
};

export const DEFAULT_DEPARTMENTS = [
  { id: "management", name: "Management", description: "Company leadership, operations, and client oversight" },
  { id: "video-editing", name: "Video Editing", description: "Short-form, long-form, motion reels, and post-production" },
  { id: "graphic-design", name: "Graphic Design", description: "Brand identity, thumbnails, social creatives, and visual systems" },
  { id: "technical-operations", name: "Technical & Operations", description: "Engineering, automation, IT systems, and studio support" },
];

export function rolePermDocId(roleSlug: string, permissionKey: string): string {
  return `${roleSlug}__${permissionKey}`;
}

/**
 * Idempotently bootstraps required system taxonomy (roles, permissions, default rolePermissions,
 * departments, companySettings/general, and counters/employeeCode).
 * Never inserts demo users or sample business records.
 */
export async function ensureSystemTaxonomy(db: Firestore, opts?: { forceDefaultRolePerms?: boolean }): Promise<void> {
  const batch = db.batch();

  for (const role of SYSTEM_ROLES) {
    batch.set(
      db.collection(COLLECTIONS.roles).doc(role.slug),
      {
        slug: role.slug,
        name: role.name,
        description: role.description,
        isSystem: role.isSystem,
        order: role.order,
      },
      { merge: true }
    );
  }

  for (const perm of SYSTEM_PERMISSIONS) {
    batch.set(
      db.collection(COLLECTIONS.permissions).doc(perm.key),
      {
        key: perm.key,
        category: perm.category,
        description: perm.description,
      },
      { merge: true }
    );
  }

  await batch.commit();

  // Only populate default rolePermissions if a role has none yet (or forceDefaultRolePerms is true),
  // so admin toggles are preserved across restarts/re-runs.
  for (const role of SYSTEM_ROLES) {
    const existingSnap = await db
      .collection(COLLECTIONS.rolePermissions)
      .where("roleSlug", "==", role.slug)
      .limit(1)
      .get();

    if (role.slug === "admin" || existingSnap.empty || opts?.forceDefaultRolePerms) {
      const rpBatch = db.batch();
      const targetPerms =
        role.slug === "admin"
          ? DEFAULT_ROLE_PERMISSIONS.admin
          : DEFAULT_ROLE_PERMISSIONS[role.slug];
      for (const permKey of targetPerms) {
        const docId = rolePermDocId(role.slug, permKey);
        const ref = db.collection(COLLECTIONS.rolePermissions).doc(docId);
        if (role.slug === "admin") {
          // Ensure core admin perms always exist; don't overwrite intentionally toggled non-core ones unless empty
          if (
            existingSnap.empty ||
            opts?.forceDefaultRolePerms ||
            ["settings.manage", "employees.manage", "dashboard.manager"].includes(permKey)
          ) {
            rpBatch.set(ref, { roleSlug: role.slug, permissionKey: permKey, createdAt: serverTimestamp() }, { merge: true });
          }
        } else {
          rpBatch.set(ref, { roleSlug: role.slug, permissionKey: permKey, createdAt: serverTimestamp() }, { merge: true });
        }
      }
      await rpBatch.commit();
    }
  }

  // Default departments (only insert if missing)
  const deptSnap = await db.collection(COLLECTIONS.departments).limit(1).get();
  if (deptSnap.empty) {
    const dBatch = db.batch();
    for (const d of DEFAULT_DEPARTMENTS) {
      dBatch.set(db.collection(COLLECTIONS.departments).doc(d.id), {
        name: d.name,
        description: d.description,
        createdAt: serverTimestamp(),
      });
    }
    await dBatch.commit();
  }

  // Company settings (only insert if missing)
  const settingsRef = db.collection(COLLECTIONS.companySettings).doc("general");
  const settingsSnap = await settingsRef.get();
  if (!settingsSnap.exists) {
    await settingsRef.set({
      companyName: "Grow Socialee",
      tagline: "One workspace. Every workflow.",
      timezone: process.env.COMPANY_TIMEZONE || "Asia/Kolkata",
      workStartHour: Number(process.env.WORK_START_HOUR || 10),
      workStartMinute: Number(process.env.WORK_START_MINUTE || 0),
      lateGraceMinutes: Number(process.env.LATE_GRACE_MINUTES || 15),
      updatedAt: serverTimestamp(),
    });
  }

  // Employee code counter
  const counterRef = db.collection(COLLECTIONS.counters).doc("employeeCode");
  const counterSnap = await counterRef.get();
  if (!counterSnap.exists) {
    await counterRef.set({ value: 0, updatedAt: serverTimestamp() });
  }
}

let cachedPerms = new Map<string, { keys: Set<string>; expiresAt: number }>();

export function invalidateRolePermissionsCache(roleSlug?: string): void {
  if (roleSlug) cachedPerms.delete(roleSlug);
  else cachedPerms.clear();
}

export async function getRolePermissions(db: Firestore, roleSlug: string): Promise<Set<string>> {
  const now = Date.now();
  const entry = cachedPerms.get(roleSlug);
  if (entry && entry.expiresAt > now) {
    return new Set(entry.keys);
  }
  const snap = await db
    .collection(COLLECTIONS.rolePermissions)
    .where("roleSlug", "==", roleSlug)
    .get();
  const keys = new Set<string>();
  for (const doc of snap.docs) {
    const k = doc.data()?.permissionKey;
    if (typeof k === "string") keys.add(k);
  }
  cachedPerms.set(roleSlug, { keys, expiresAt: now + 15_000 });
  return new Set(keys);
}
