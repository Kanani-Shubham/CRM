import fs from "node:fs";
import path from "node:path";
import { loadEnv } from "../server/env.js";
import { getFirebaseAdmin } from "../server/firebase/admin.js";
import { COLLECTIONS } from "../server/firebase/firestore.js";

/**
 * Verifies destination Firestore & Storage state after bootstrap/migration:
 * - Confirms required taxonomy collections are populated
 * - Confirms ZERO demo users (@demo.growsocialee.internal) exist in Firebase Auth or Firestore
 * - Prints live counts for all collections
 */
async function main() {
  loadEnv();
  const { auth, db, projectId, useEmulator } = getFirebaseAdmin();

  const counts: Record<string, number> = {};
  for (const name of Object.values(COLLECTIONS)) {
    const snap = await db.collection(name).count().get();
    counts[name] = snap.data().count;
  }

  const demoUsersSnap = await db.collection(COLLECTIONS.users).get();
  const demoEmailsInFirestore = demoUsersSnap.docs
    .map((d) => String(d.data()?.email || ""))
    .filter((e) => e.endsWith("@demo.growsocialee.internal") || e.includes("example.test"));

  const fbUsers = await auth.listUsers(1000);
  const demoEmailsInAuth = fbUsers.users
    .map((u) => u.email || "")
    .filter((e) => e.endsWith("@demo.growsocialee.internal") || e.includes("example.test"));

  const verification = {
    verifiedAt: new Date().toISOString(),
    projectId,
    useEmulator,
    collectionCounts: counts,
    demoEmailsInFirestore,
    demoEmailsInAuth,
    passed:
      counts.roles === 3 &&
      counts.permissions === 16 &&
      counts.rolePermissions >= 28 &&
      demoEmailsInFirestore.length === 0 &&
      demoEmailsInAuth.length === 0,
  };

  fs.mkdirSync(path.resolve(process.cwd(), "backups"), { recursive: true });
  fs.writeFileSync(
    path.resolve(process.cwd(), "backups", "migration-verification-report.json"),
    JSON.stringify(verification, null, 2)
  );
  console.log(JSON.stringify(verification, null, 2));
  if (!verification.passed) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("[Verify Migration] Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
