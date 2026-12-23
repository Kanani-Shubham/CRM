import { loadEnv } from "../server/env.js";
import { getFirebaseAdmin } from "../server/firebase/admin.js";
import { COLLECTIONS } from "../server/firebase/firestore.js";
import { ensureSystemTaxonomy } from "../server/firebase/taxonomy.js";

/**
 * Idempotently initializes required Firebase system taxonomy ONLY:
 * - roles (admin, manager, employee)
 * - permissions (16 keys)
 * - rolePermissions (28 default mappings)
 * - departments (4 default studio departments)
 * - companySettings/general
 * - counters/employeeCode
 *
 * Does NOT insert any demo accounts or sample business records.
 */
async function main() {
  loadEnv();
  const { db, projectId, useEmulator } = getFirebaseAdmin();
  await ensureSystemTaxonomy(db);

  const [roles, perms, rolePerms, depts] = await Promise.all([
    db.collection(COLLECTIONS.roles).count().get(),
    db.collection(COLLECTIONS.permissions).count().get(),
    db.collection(COLLECTIONS.rolePermissions).count().get(),
    db.collection(COLLECTIONS.departments).count().get(),
  ]);

  console.log(`[Bootstrap] Firebase project: ${projectId} (emulator=${useEmulator})`);
  console.log(
    `[Bootstrap] System taxonomy verified: roles=${roles.data().count}, permissions=${perms.data().count}, rolePermissions=${rolePerms.data().count}, departments=${depts.data().count}`
  );
}

main().catch((err) => {
  console.error("[Bootstrap] Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
