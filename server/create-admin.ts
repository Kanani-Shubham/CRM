import { loadEnv } from "./env.js";
import { getFirebaseAdmin } from "./firebase/admin.js";
import { logAudit } from "./firebase/audit.js";
import { COLLECTIONS, nextEmployeeCode, serverTimestamp } from "./firebase/firestore.js";
import { ensureSystemTaxonomy } from "./firebase/taxonomy.js";

/**
 * Secure, idempotent Admin bootstrap CLI for Firebase Authentication + Firestore.
 * NEVER hardcodes a password or creates default credentials.
 *
 * Usage:
 *   npm run create-admin -- --email admin@yourcompany.com --name "Full Name"
 * Or set ADMIN_EMAIL in .env and run:
 *   npm run create-admin
 */
function parseArg(flag: string): string {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && process.argv[idx + 1]) {
    return process.argv[idx + 1]!.trim();
  }
  return "";
}

async function main() {
  loadEnv();
  const email = (parseArg("--email") || process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const fullName = (parseArg("--name") || process.env.ADMIN_NAME || "Administrator").trim();
  const designation = (parseArg("--designation") || "Founder & Operations Manager").trim();

  if (!email || !email.includes("@")) {
    console.error("Usage: npm run create-admin -- --email <admin-email> [--name \"Full Name\"]");
    console.error("Alternatively, set ADMIN_EMAIL in .env.");
    process.exit(1);
  }

  const { auth, db, projectId, useEmulator } = getFirebaseAdmin();
  await ensureSystemTaxonomy(db);

  let fbUser;
  let createdAuthUser = false;
  try {
    fbUser = await auth.getUserByEmail(email);
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code !== "auth/user-not-found") throw err;
    // Create the Firebase Auth identity WITHOUT a hardcoded password.
    // The administrator sets their own password via Firebase password-reset link or Google Sign-In.
    fbUser = await auth.createUser({
      email,
      displayName: fullName,
      emailVerified: false,
      disabled: false,
    });
    createdAuthUser = true;
  }

  const uid = fbUser.uid;
  const userRef = db.collection(COLLECTIONS.users).doc(uid);
  const profileRef = db.collection(COLLECTIONS.employeeProfiles).doc(uid);
  const prefRef = db.collection(COLLECTIONS.userPreferences).doc(uid);

  const [userSnap, profileSnap] = await Promise.all([userRef.get(), profileRef.get()]);
  const existingCode = String(profileSnap.data()?.employeeCode || "").trim();
  const employeeCode = existingCode || (await nextEmployeeCode(db));

  const batch = db.batch();
  batch.set(
    userRef,
    {
      uid,
      email,
      displayName: String(userSnap.data()?.displayName || fbUser.displayName || fullName),
      photoURL: String(userSnap.data()?.photoURL || fbUser.photoURL || ""),
      roleSlug: "admin",
      accountStatus: "approved",
      emailVerified: Boolean(fbUser.emailVerified),
      authProviders: fbUser.providerData.map((p) => p.providerId),
      approvedBy: uid,
      approvedAt: userSnap.data()?.approvedAt || serverTimestamp(),
      createdAt: userSnap.data()?.createdAt || serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  batch.set(
    profileRef,
    {
      userId: uid,
      employeeCode,
      fullName: String(profileSnap.data()?.fullName || fullName),
      designation: String(profileSnap.data()?.designation || designation),
      departmentId: String(profileSnap.data()?.departmentId || "management"),
      managerId: null,
      joiningDate: String(profileSnap.data()?.joiningDate || new Date().toISOString().slice(0, 10)),
      workEmail: email,
      phone: String(profileSnap.data()?.phone || ""),
      personalEmail: String(profileSnap.data()?.personalEmail || ""),
      emergencyContact: String(profileSnap.data()?.emergencyContact || ""),
      address: String(profileSnap.data()?.address || ""),
      dateOfBirth: String(profileSnap.data()?.dateOfBirth || ""),
      skills: Array.isArray(profileSnap.data()?.skills) ? profileSnap.data()?.skills : [],
      avatarUrl: String(profileSnap.data()?.avatarUrl || fbUser.photoURL || ""),
      bio: String(profileSnap.data()?.bio || ""),
      employmentStatus: "active",
      hrNotes: String(profileSnap.data()?.hrNotes || ""),
      createdAt: profileSnap.data()?.createdAt || serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  batch.set(
    prefRef,
    {
      userId: uid,
      email_notifications: true,
      task_alerts: true,
      leave_alerts: true,
      announcement_alerts: true,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  await batch.commit();

  await auth.setCustomUserClaims(uid, { roleSlug: "admin", accountStatus: "approved" });
  await logAudit(db, uid, "admin.bootstrapped", "user", uid, { email, employeeCode, createdAuthUser });

  console.log(
    `[Admin Bootstrap] Success in project "${projectId}" (emulator=${useEmulator}): ${fullName} <${email}> (${employeeCode}, uid=${uid})`
  );

  if (createdAuthUser) {
    console.log(
      "[Admin Bootstrap] No password was set. Sign in with Google using this email OR request a password reset email from the login screen to set your password and verify email ownership."
    );
  }
}

main().catch((err) => {
  console.error("[Admin Bootstrap] Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
