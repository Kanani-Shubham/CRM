import fs from "node:fs";
import path from "node:path";
import { getFirebaseProjectConfig, loadEnv } from "../server/env.js";
import { getFirebaseAdmin } from "../server/firebase/admin.js";
import { COLLECTIONS } from "../server/firebase/firestore.js";

/**
 * Safe non-secret Firebase diagnostic script.
 * Displays active project ID, mode (LIVE or EMULATOR), service connectivity,
 * admin bootstrap status, and missing configuration names — NEVER secrets or tokens.
 */
async function main() {
  loadEnv();

  const requiredWebVars = [
    "VITE_FIREBASE_API_KEY",
    "VITE_FIREBASE_AUTH_DOMAIN",
    "VITE_FIREBASE_PROJECT_ID",
    "VITE_FIREBASE_STORAGE_BUCKET",
    "VITE_FIREBASE_MESSAGING_SENDER_ID",
    "VITE_FIREBASE_APP_ID",
  ];
  const missingWebVars = requiredWebVars.filter((k) => !(process.env[k] || "").trim());

  const { projectId, storageBucket, useEmulator } = getFirebaseProjectConfig();
  const mode = useEmulator ? "EMULATOR" : "LIVE";

  console.log("=== Grow Socialee Firebase Diagnostics ===");
  console.log(`Active Project ID : ${projectId}`);
  console.log(`Firebase Mode     : ${mode}`);
  console.log(`Storage Bucket    : ${storageBucket}`);
  console.log(`Missing Web Vars  : ${missingWebVars.length ? missingWebVars.join(", ") : "none"}`);

  if (!useEmulator) {
    const credPath = (process.env.GOOGLE_APPLICATION_CREDENTIALS || "").trim();
    if (credPath) {
      const resolved = path.resolve(process.cwd(), credPath);
      if (fs.existsSync(resolved)) {
        const sa = JSON.parse(fs.readFileSync(resolved, "utf8")) as {
          type?: string;
          project_id?: string;
          client_email?: string;
        };
        console.log(`Service Account   : ${sa.client_email || "unknown"} (project_id=${sa.project_id || "missing"})`);
      } else {
        console.log(`Service Account   : MISSING FILE at ${resolved}`);
      }
    } else {
      console.log("Service Account   : ADC / unset GOOGLE_APPLICATION_CREDENTIALS");
    }
  }

  const { auth, db, storage } = getFirebaseAdmin();

  // 1. Auth connectivity
  try {
    const sample = await auth.listUsers(5);
    console.log(`Auth Status       : OK (sampled ${sample.users.length} user(s))`);
  } catch (err) {
    const e = err as { code?: string; message?: string };
    console.log(`Auth Status       : ERROR (${e.code || "unknown"}) ${e.message || ""}`);
  }

  // 2. Firestore connectivity
  try {
    const cols = await db.listCollections();
    console.log(`Firestore Status  : OK (${cols.length} populated collection(s))`);
    if (cols.length > 0) {
      console.log(`Collections       : ${cols.map((c) => c.id).sort().join(", ")}`);
    }
  } catch (err) {
    const e = err as { code?: string | number; message?: string };
    console.log(`Firestore Status  : ERROR (${e.code ?? "unknown"}) ${e.message || ""}`);
  }

  // 3. Storage connectivity
  try {
    const [exists] = await storage.bucket(storageBucket).exists();
    console.log(`Storage Status    : ${exists ? "OK (bucket exists)" : "NOT_FOUND (bucket does not exist yet)"}`);
  } catch (err) {
    const e = err as { code?: string | number; message?: string };
    console.log(`Storage Status    : ERROR (${e.code ?? "unknown"}) ${e.message || ""}`);
  }

  // 4. Admin profile initialization status
  const adminEmail = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  if (adminEmail) {
    try {
      const fbUser = await auth.getUserByEmail(adminEmail);
      const userSnap = await db.collection(COLLECTIONS.users).doc(fbUser.uid).get();
      const profSnap = await db.collection(COLLECTIONS.employeeProfiles).doc(fbUser.uid).get();
      const roleSlug = userSnap.data()?.roleSlug || "none";
      const accountStatus = userSnap.data()?.accountStatus || "missing";
      const employeeCode = profSnap.data()?.employeeCode || "none";
      console.log(
        `Admin Status      : AUTH_EXISTS (${adminEmail}, verified=${fbUser.emailVerified}) | FIRESTORE(role=${roleSlug}, status=${accountStatus}, code=${employeeCode})`
      );
    } catch (err) {
      const e = err as { code?: string; message?: string };
      console.log(`Admin Status      : ${e.code === "auth/user-not-found" ? "AUTH_USER_NOT_FOUND" : "ERROR"} (${adminEmail})`);
    }
  } else {
    console.log("Admin Status      : ADMIN_EMAIL not set in .env");
  }
}

main().catch((err) => {
  console.error("[firebase:check] Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
