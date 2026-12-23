import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { getFirebaseAdmin } from "../firebase/admin.js";

process.env.FIREBASE_PROJECT_ID = "grow-socialee-portal";
process.env.FIREBASE_STORAGE_BUCKET = "grow-socialee-portal.firebasestorage.app";
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
process.env.FIREBASE_STORAGE_EMULATOR_HOST = "127.0.0.1:9199";
process.env.USE_FIREBASE_EMULATOR = "true";

const PROJECT_ID = "grow-socialee-portal";
const BUCKET = "grow-socialee-portal.firebasestorage.app";
const AUTH_EMU_URL = "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1";
const FS_REST_BASE = `http://127.0.0.1:8080/v1/projects/${PROJECT_ID}/databases/(default)/documents`;
const STORAGE_UPLOAD_BASE = `http://127.0.0.1:9199/v0/b/${BUCKET}/o`;

async function clearAll() {
  await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`, {
    method: "DELETE",
  });
  await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${PROJECT_ID}/accounts`, {
    method: "DELETE",
  });
}

async function signInEmulator(email: string, password: string): Promise<string> {
  const res = await fetch(`${AUTH_EMU_URL}/accounts:signInWithPassword?key=fake-key`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  const json = (await res.json()) as { idToken?: string };
  assert.ok(json.idToken, `Expected ID token for ${email}`);
  return json.idToken;
}

async function fsGet(docPath: string, idToken?: string): Promise<number> {
  const headers: Record<string, string> = {};
  if (idToken) headers.Authorization = `Bearer ${idToken}`;
  const res = await fetch(`${FS_REST_BASE}/${docPath}`, { headers });
  return res.status;
}

async function fsPatch(
  docPath: string,
  fields: Record<string, unknown>,
  idToken?: string
): Promise<number> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (idToken) headers.Authorization = `Bearer ${idToken}`;
  const res = await fetch(`${FS_REST_BASE}/${docPath}`, {
    method: "PATCH",
    headers,
    body: JSON.stringify({ fields }),
  });
  return res.status;
}

async function storageUpload(
  objectPath: string,
  body: Uint8Array,
  contentType: string,
  idToken?: string
): Promise<number> {
  const headers: Record<string, string> = { "Content-Type": contentType };
  if (idToken) headers.Authorization = `Bearer ${idToken}`;
  const res = await fetch(
    `${STORAGE_UPLOAD_BASE}?uploadType=media&name=${encodeURIComponent(objectPath)}`,
    { method: "POST", headers, body: Buffer.from(body) }
  );
  return res.status;
}

async function storageRead(objectPath: string, idToken?: string): Promise<number> {
  const headers: Record<string, string> = {};
  if (idToken) headers.Authorization = `Bearer ${idToken}`;
  const res = await fetch(`${STORAGE_UPLOAD_BASE}/${encodeURIComponent(objectPath)}?alt=media`, {
    headers,
  });
  return res.status;
}

test("Firestore and Storage Security Rules enforce default-deny RBAC with real emulator tokens", async () => {
  // Confirm rule files exist and are non-empty and never allow open access
  const firestoreRules = fs.readFileSync(path.resolve(process.cwd(), "firestore.rules"), "utf8");
  const storageRules = fs.readFileSync(path.resolve(process.cwd(), "storage.rules"), "utf8");
  assert.ok(!firestoreRules.includes("allow read, write: if true"));
  assert.ok(!storageRules.includes("allow read, write: if true"));

  const { auth, db } = getFirebaseAdmin();
  await clearAll();

  const pass = "RulesPass#2026!";
  const adminFb = await auth.createUser({ email: "rules-admin@test.local", password: pass, emailVerified: true });
  const empFb = await auth.createUser({ email: "rules-emp@test.local", password: pass, emailVerified: true });
  const unverifiedFb = await auth.createUser({ email: "rules-unv@test.local", password: pass, emailVerified: false });
  const pendingFb = await auth.createUser({ email: "rules-pend@test.local", password: pass, emailVerified: true });

  // Seed rules test documents using Admin SDK (rules bypassed)
  await Promise.all([
    db.collection("rolePermissions").doc("admin__employees.view_confidential").set({
      roleSlug: "admin",
      permissionKey: "employees.view_confidential",
    }),
    db.collection("rolePermissions").doc("admin__audit.view").set({
      roleSlug: "admin",
      permissionKey: "audit.view",
    }),
    db.collection("rolePermissions").doc("employee__employees.view_directory").set({
      roleSlug: "employee",
      permissionKey: "employees.view_directory",
    }),
    db.collection("users").doc(adminFb.uid).set({
      uid: adminFb.uid,
      email: "rules-admin@test.local",
      roleSlug: "admin",
      accountStatus: "approved",
    }),
    db.collection("users").doc(empFb.uid).set({
      uid: empFb.uid,
      email: "rules-emp@test.local",
      roleSlug: "employee",
      accountStatus: "approved",
    }),
    db.collection("users").doc(unverifiedFb.uid).set({
      uid: unverifiedFb.uid,
      email: "rules-unv@test.local",
      roleSlug: "employee",
      accountStatus: "approved",
    }),
    db.collection("users").doc(pendingFb.uid).set({
      uid: pendingFb.uid,
      email: "rules-pend@test.local",
      roleSlug: "employee",
      accountStatus: "pending",
    }),
    db.collection("employeeProfiles").doc(adminFb.uid).set({
      userId: adminFb.uid,
      fullName: "Admin",
      hrNotes: "Confidential",
    }),
    db.collection("employeeProfiles").doc(empFb.uid).set({
      userId: empFb.uid,
      fullName: "Employee",
    }),
    db.collection("companySettings").doc("general").set({
      companyName: "Grow Socialee",
    }),
    db.collection("auditLogs").doc("log-1").set({
      action: "test.action",
    }),
    db.collection("invitations").doc("inv-1").set({
      email: "invite@test.local",
      status: "pending",
    }),
    db.collection("notifications").doc("n-emp").set({
      userId: empFb.uid,
      title: "Hello",
    }),
    db.collection("notifications").doc("n-admin").set({
      userId: adminFb.uid,
      title: "Secret",
    }),
    db.collection("projects").doc("proj-1").set({
      name: "Private Proj",
      managerId: adminFb.uid,
    }),
    db.collection("channels").doc("ch-priv").set({
      name: "#private",
      projectId: "proj-1",
    }),
    db.collection("channelMessages").doc("msg-priv").set({
      channelId: "ch-priv",
      body: "Restricted",
    }),
  ]);

  const adminTok = await signInEmulator("rules-admin@test.local", pass);
  const empTok = await signInEmulator("rules-emp@test.local", pass);
  const unvTok = await signInEmulator("rules-unv@test.local", pass);
  const pendTok = await signInEmulator("rules-pend@test.local", pass);

  // Unauthenticated denied
  assert.equal(await fsGet("companySettings/general"), 403);
  assert.equal(await fsGet(`employeeProfiles/${empFb.uid}`), 403);

  // Unverified denied from approved collections
  assert.equal(await fsGet("companySettings/general", unvTok), 403);
  assert.equal(await fsGet("notifications/n-emp", unvTok), 403);

  // Pending user: can read ONLY own users/{uid}, denied everywhere else
  assert.equal(await fsGet(`users/${pendingFb.uid}`, pendTok), 200);
  assert.equal(await fsGet("companySettings/general", pendTok), 403);
  assert.equal(await fsGet(`employeeProfiles/${empFb.uid}`, pendTok), 403);

  // Approved employee read permissions
  assert.equal(await fsGet("companySettings/general", empTok), 200);
  assert.equal(await fsGet(`employeeProfiles/${empFb.uid}`, empTok), 200);
  assert.equal(await fsGet("notifications/n-emp", empTok), 200);
  assert.equal(await fsGet("notifications/n-admin", empTok), 403);
  assert.equal(await fsGet(`employeeProfiles/${adminFb.uid}`, empTok), 403);
  assert.equal(await fsGet("auditLogs/log-1", empTok), 403);
  assert.equal(await fsGet("invitations/inv-1", empTok), 403);
  assert.equal(await fsGet("channelMessages/msg-priv", empTok), 403);

  // Privilege escalation & direct mutations denied
  assert.equal(
    await fsPatch(
      `users/${empFb.uid}`,
      { roleSlug: { stringValue: "admin" }, accountStatus: { stringValue: "approved" } },
      empTok
    ),
    403
  );
  assert.equal(
    await fsPatch("companySettings/general", { companyName: { stringValue: "Hacked" } }, empTok),
    403
  );

  // Safe userPreferences write allowed for owner
  assert.equal(
    await fsPatch(
      `userPreferences/${empFb.uid}`,
      {
        userId: { stringValue: empFb.uid },
        email_notifications: { booleanValue: true },
        task_alerts: { booleanValue: true },
        leave_alerts: { booleanValue: true },
        announcement_alerts: { booleanValue: true },
      },
      empTok
    ),
    200
  );

  // Admin allowed to read confidential profile, audit logs, and project channel messages
  assert.equal(await fsGet(`employeeProfiles/${adminFb.uid}`, adminTok), 200);
  assert.equal(await fsGet("auditLogs/log-1", adminTok), 200);
  assert.equal(await fsGet("channelMessages/msg-priv", adminTok), 200);
  // Still denied direct client write to audit logs (Admin SDK only)
  assert.equal(
    await fsPatch("auditLogs/fake-log", { action: { stringValue: "forged" } }, adminTok),
    403
  );

  // Storage Rules with real emulator tokens
  const pngBytes = new Uint8Array([137, 80, 78, 71]);
  // Unauthenticated denied
  assert.equal(await storageUpload(`avatars/${empFb.uid}/a.png`, pngBytes, "image/png"), 403);
  // Pending/unverified denied
  assert.equal(await storageUpload(`avatars/${pendingFb.uid}/a.png`, pngBytes, "image/png", pendTok), 403);
  assert.equal(await storageUpload(`avatars/${unverifiedFb.uid}/a.png`, pngBytes, "image/png", unvTok), 403);
  // Approved owner allowed valid image upload + read
  assert.equal(await storageUpload(`avatars/${empFb.uid}/a.png`, pngBytes, "image/png", empTok), 200);
  assert.equal(await storageRead(`avatars/${empFb.uid}/a.png`, empTok), 200);
  // Cross-user avatar upload denied
  assert.equal(await storageUpload(`avatars/${adminFb.uid}/a.png`, pngBytes, "image/png", empTok), 403);
  // Non-image avatar upload denied
  assert.equal(await storageUpload(`avatars/${empFb.uid}/bad.html`, pngBytes, "text/html", empTok), 403);
  // Direct writes/reads to managed-files and hr-documents denied (Express API only)
  assert.equal(await storageUpload("managed-files/f1/versions/v1.txt", pngBytes, "text/plain", adminTok), 403);
  assert.equal(await storageRead("hr-documents/d1/file.pdf", adminTok), 403);
});
