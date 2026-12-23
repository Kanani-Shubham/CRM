import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { createApp } from "../app.js";
import { getFirebaseAdmin } from "../firebase/admin.js";
import { COLLECTIONS, nextEmployeeCode, serverTimestamp } from "../firebase/firestore.js";
import { ensureSystemTaxonomy, invalidateRolePermissionsCache } from "../firebase/taxonomy.js";

// Point strictly to local Firebase Emulator Suite (isolated test environment)
process.env.FIREBASE_PROJECT_ID = "grow-socialee-portal";
process.env.FIREBASE_STORAGE_BUCKET = "grow-socialee-portal.firebasestorage.app";
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
process.env.FIREBASE_STORAGE_EMULATOR_HOST = "127.0.0.1:9199";
process.env.USE_FIREBASE_EMULATOR = "true";
process.env.MAIL_MODE = "disabled";

const AUTH_EMU_URL = "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1";

async function clearEmulators(projectId: string) {
  await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${projectId}/databases/(default)/documents`, {
    method: "DELETE",
  });
  await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${projectId}/accounts`, {
    method: "DELETE",
  });
}

async function getIdTokenForEmail(email: string, password: string): Promise<string> {
  const res = await fetch(`${AUTH_EMU_URL}/accounts:signInWithPassword?key=fake-emulator-key`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  const json = (await res.json()) as { idToken?: string; error?: { message?: string } };
  assert.ok(json.idToken, `Expected idToken for ${email}, got ${JSON.stringify(json)}`);
  return json.idToken;
}

async function createSeededAuthUser(
  email: string,
  password: string,
  displayName: string,
  emailVerified: boolean
) {
  const { auth } = getFirebaseAdmin();
  return auth.createUser({ email, password, displayName, emailVerified });
}

test("Firebase RBAC, approval lifecycle, transactions, Storage, and taxonomy", async () => {
  const services = getFirebaseAdmin();
  await clearEmulators(services.projectId);
  invalidateRolePermissionsCache();
  await ensureSystemTaxonomy(services.db);

  // Verify taxonomy matches exact production model with zero business records
  const [rolesSnap, permsSnap, rpSnap, usersSnap] = await Promise.all([
    services.db.collection(COLLECTIONS.roles).count().get(),
    services.db.collection(COLLECTIONS.permissions).count().get(),
    services.db.collection(COLLECTIONS.rolePermissions).count().get(),
    services.db.collection(COLLECTIONS.users).count().get(),
  ]);
  assert.equal(rolesSnap.data().count, 3);
  assert.equal(permsSnap.data().count, 16);
  assert.equal(rpSnap.data().count, 28);
  assert.equal(usersSnap.data().count, 0);

  const app = createApp(services);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 1. Health & Security headers
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get("x-content-type-options"), "nosniff");
    assert.equal(healthRes.headers.get("x-frame-options"), "DENY");
    const healthJson = (await healthRes.json()) as { backend: string; emulator: boolean };
    assert.equal(healthJson.backend, "firebase");
    assert.equal(healthJson.emulator, true);

    // 2. Unauthenticated access rejected
    const unauthDash = await fetch(`${baseUrl}/api/dashboard`);
    assert.equal(unauthDash.status, 401);

    // 3. Bootstrap Admin directly (isolated test fixture only)
    const testPass = "TestPass#2026!";
    const adminFb = await createSeededAuthUser("admin@test.local", testPass, "Admin Tester", true);
    const adminCode = await nextEmployeeCode(services.db);
    await services.db.collection(COLLECTIONS.users).doc(adminFb.uid).set({
      uid: adminFb.uid,
      email: "admin@test.local",
      displayName: "Admin Tester",
      photoURL: "",
      roleSlug: "admin",
      accountStatus: "approved",
      emailVerified: true,
      authProviders: ["password"],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await services.db.collection(COLLECTIONS.employeeProfiles).doc(adminFb.uid).set({
      userId: adminFb.uid,
      employeeCode: adminCode,
      fullName: "Admin Tester",
      designation: "Operations Lead",
      departmentId: "management",
      managerId: null,
      joiningDate: "2026-01-01",
      workEmail: "admin@test.local",
      phone: "+91 90000 00001",
      personalEmail: "admin.private@test.local",
      emergencyContact: "EC-1",
      address: "Private Admin Address",
      skills: ["Ops"],
      avatarUrl: "",
      bio: "",
      employmentStatus: "active",
      hrNotes: "Admin confidential note",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await services.auth.setCustomUserClaims(adminFb.uid, {
      roleSlug: "admin",
      accountStatus: "approved",
    });
    const adminToken = await getIdTokenForEmail("admin@test.local", testPass);

    // 4. Last active admin cannot be demoted
    const selfDemote = await fetch(`${baseUrl}/api/employees/${adminFb.uid}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ roleSlug: "employee" }),
    });
    assert.equal(selfDemote.status, 400);

    // 5. Public signup gets normal employee role (never self-assigned admin) with NO admin approval wait,
    //    but MUST verify email before accessing portal routes.
    const signupFb = await createSeededAuthUser("newuser@test.local", testPass, "New User", false);
    const signupTokenUnverified = await getIdTokenForEmail("newuser@test.local", testPass);

    const regRes = await fetch(`${baseUrl}/api/auth/register-profile`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${signupTokenUnverified}`,
      },
      body: JSON.stringify({ fullName: "New User", roleSlug: "admin", accountStatus: "disabled" }),
    });
    assert.equal(regRes.status, 201);
    const regJson = (await regRes.json()) as {
      authState: string;
      user: { roleSlug: string; accountStatus: string; profile: { employeeCode: string } };
    };
    assert.equal(regJson.authState, "unverified");
    assert.equal(regJson.user.roleSlug, "employee");
    assert.equal(regJson.user.accountStatus, "approved");
    assert.ok(regJson.user.profile.employeeCode.startsWith("GS-"));

    // Unverified user is STILL blocked until email verification link is clicked
    const unverifiedDash = await fetch(`${baseUrl}/api/dashboard`, {
      headers: { Authorization: `Bearer ${signupTokenUnverified}` },
    });
    assert.equal(unverifiedDash.status, 403);
    const unvErr = (await unverifiedDash.json()) as { code?: string };
    assert.equal(unvErr.code, "auth/email-not-verified");

    // 6. Once email is verified -> immediate access as normal Employee (NO admin approval step)
    await services.auth.updateUser(signupFb.uid, { emailVerified: true });
    const empToken = await getIdTokenForEmail("newuser@test.local", testPass);
    const empDashRes = await fetch(`${baseUrl}/api/dashboard`, {
      headers: { Authorization: `Bearer ${empToken}` },
    });
    assert.equal(empDashRes.status, 200);
    const pendingFb = signupFb;

    // 7. Create invitation & verify auto-claim grants Manager role cleanly
    const inviteRes = await fetch(`${baseUrl}/api/employees/invitations`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        email: "invited.mgr@test.local",
        fullName: "Invited Manager",
        designation: "Lead Video Editor",
        departmentId: "video-editing",
        roleSlug: "manager",
      }),
    });
    assert.equal(inviteRes.status, 201);
    const inviteJson = (await inviteRes.json()) as { emailStatus: string };
    assert.equal(inviteJson.emailStatus, "disabled"); // honest status when MAIL_MODE=disabled

    const mgrFb = await createSeededAuthUser("invited.mgr@test.local", testPass, "Invited Manager", true);
    const mgrToken = await getIdTokenForEmail("invited.mgr@test.local", testPass);
    const mgrReg = await fetch(`${baseUrl}/api/auth/register-profile`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${mgrToken}` },
      body: JSON.stringify({}),
    });
    assert.equal(mgrReg.status, 201);
    const mgrRegJson = (await mgrReg.json()) as {
      authState: string;
      user: { roleSlug: string; accountStatus: string };
    };
    assert.equal(mgrRegJson.authState, "approved");
    assert.equal(mgrRegJson.user.roleSlug, "manager");

    // 8. Dashboard adaptation (Admin gets manager stats; Manager & Employee get null)
    const adminDash = (await (
      await fetch(`${baseUrl}/api/dashboard`, { headers: { Authorization: `Bearer ${adminToken}` } })
    ).json()) as { manager: { stats: { totalEmployees: number } } | null };
    assert.equal(adminDash.manager?.stats.totalEmployees, 3);

    const mgrDash = (await (
      await fetch(`${baseUrl}/api/dashboard`, { headers: { Authorization: `Bearer ${mgrToken}` } })
    ).json()) as { manager: unknown };
    assert.equal(mgrDash.manager, null);

    const empDash = (await (
      await fetch(`${baseUrl}/api/dashboard`, { headers: { Authorization: `Bearer ${empToken}` } })
    ).json()) as { manager: unknown };
    assert.equal(empDash.manager, null);

    // 9. Directory & profile confidential HR privacy
    const adminProfAsEmp = (await (
      await fetch(`${baseUrl}/api/employees/${adminFb.uid}`, {
        headers: { Authorization: `Bearer ${empToken}` },
      })
    ).json()) as {
      employee: { confidential: unknown; phone: string };
      tabs: { attendanceRestricted: boolean; tasksRestricted: boolean };
    };
    assert.equal(adminProfAsEmp.employee.confidential, null);
    assert.equal(adminProfAsEmp.employee.phone, "");
    assert.equal(adminProfAsEmp.tabs.attendanceRestricted, true);
    assert.equal(adminProfAsEmp.tabs.tasksRestricted, true);

    const adminProfAsAdmin = (await (
      await fetch(`${baseUrl}/api/employees/${adminFb.uid}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
    ).json()) as { employee: { confidential: { hrNotes: string } | null; phone: string } };
    assert.ok(adminProfAsAdmin.employee.confidential?.hrNotes);
    assert.ok(adminProfAsAdmin.employee.phone.length > 0);

    // Self-escalation blocked
    const selfEsc = await fetch(`${baseUrl}/api/employees/${pendingFb.uid}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${empToken}` },
      body: JSON.stringify({ roleSlug: "admin" }),
    });
    assert.equal(selfEsc.status, 403);

    // 10. Attendance transactions (check-in, double check-in, break, double break, end break, check-out)
    const ci1 = await fetch(`${baseUrl}/api/attendance/check-in`, {
      method: "POST",
      headers: { Authorization: `Bearer ${empToken}` },
    });
    assert.equal(ci1.status, 200);
    const ci2 = await fetch(`${baseUrl}/api/attendance/check-in`, {
      method: "POST",
      headers: { Authorization: `Bearer ${empToken}` },
    });
    assert.equal(ci2.status, 409);

    const br1 = await fetch(`${baseUrl}/api/attendance/break/start`, {
      method: "POST",
      headers: { Authorization: `Bearer ${empToken}` },
    });
    assert.equal(br1.status, 200);
    const br2 = await fetch(`${baseUrl}/api/attendance/break/start`, {
      method: "POST",
      headers: { Authorization: `Bearer ${empToken}` },
    });
    assert.equal(br2.status, 409);
    const brEnd = await fetch(`${baseUrl}/api/attendance/break/end`, {
      method: "POST",
      headers: { Authorization: `Bearer ${empToken}` },
    });
    assert.equal(brEnd.status, 200);
    const co = await fetch(`${baseUrl}/api/attendance/check-out`, {
      method: "POST",
      headers: { Authorization: `Bearer ${empToken}` },
    });
    assert.equal(co.status, 200);

    // Employee cannot view colleague's attendance history
    const otherHist = await fetch(`${baseUrl}/api/attendance/history?userId=${adminFb.uid}`, {
      headers: { Authorization: `Bearer ${empToken}` },
    });
    assert.equal(otherHist.status, 403);

    // 11. Leave requests + overlap guard + double-approval guard + RBAC
    const leaveRes = await fetch(`${baseUrl}/api/leaves`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${empToken}` },
      body: JSON.stringify({
        leaveType: "Casual Leave",
        startDate: "2026-12-26",
        endDate: "2026-12-27",
        reason: "Family travel",
      }),
    });
    assert.equal(leaveRes.status, 201);
    const leaveId = ((await leaveRes.json()) as { id: string }).id;

    const overlapLeave = await fetch(`${baseUrl}/api/leaves`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${empToken}` },
      body: JSON.stringify({
        leaveType: "Sick Leave",
        startDate: "2026-12-27",
        endDate: "2026-12-28",
        reason: "Overlap check",
      }),
    });
    assert.equal(overlapLeave.status, 409);

    const mgrApprove = await fetch(`${baseUrl}/api/leaves/${leaveId}/decision`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${mgrToken}` },
      body: JSON.stringify({ decision: "approved" }),
    });
    assert.equal(mgrApprove.status, 403);

    const admApprove = await fetch(`${baseUrl}/api/leaves/${leaveId}/decision`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ decision: "approved", remarks: "Approved" }),
    });
    assert.equal(admApprove.status, 200);

    const doubleApprove = await fetch(`${baseUrl}/api/leaves/${leaveId}/decision`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ decision: "rejected" }),
    });
    assert.equal(doubleApprove.status, 409);

    // 12. Projects & Tasks RBAC
    const projAsEmp = await fetch(`${baseUrl}/api/projects`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${empToken}` },
      body: JSON.stringify({ name: "No", startDate: "2026-12-20", deadline: "2026-12-30" }),
    });
    assert.equal(projAsEmp.status, 403);

    const projAsMgr = await fetch(`${baseUrl}/api/projects`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${mgrToken}` },
      body: JSON.stringify({
        name: "Launch Sprint",
        clientName: "Acme",
        startDate: "2026-12-20",
        deadline: "2026-12-31",
        memberIds: [mgrFb.uid],
      }),
    });
    assert.equal(projAsMgr.status, 201);
    const projectId = ((await projAsMgr.json()) as { id: string }).id;

    // Task assigned to admin is inaccessible to employee
    const taskAsMgr = await fetch(`${baseUrl}/api/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${mgrToken}` },
      body: JSON.stringify({
        title: "Admin-only review task",
        projectId,
        assigneeId: adminFb.uid,
        priority: "high",
      }),
    });
    assert.equal(taskAsMgr.status, 201);
    const taskId = ((await taskAsMgr.json()) as { id: string }).id;

    const empTaskRead = await fetch(`${baseUrl}/api/tasks/${taskId}`, {
      headers: { Authorization: `Bearer ${empToken}` },
    });
    assert.equal(empTaskRead.status, 403);

    const empTaskUpdate = await fetch(`${baseUrl}/api/tasks/${taskId}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${empToken}` },
      body: JSON.stringify({ status: "completed" }),
    });
    assert.equal(empTaskUpdate.status, 403);

    // 13. Firebase Storage file upload, RBAC download, SVG XSS rejection, version guard, and delete
    const svgReject = await fetch(`${baseUrl}/api/files/upload`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        folder: "Graphics",
        name: "bad.svg",
        fileType: "design",
        mimeType: "image/svg+xml",
        base64Data: Buffer.from("<svg></svg>").toString("base64"),
      }),
    });
    assert.equal(svgReject.status, 400);

    const uploadRes = await fetch(`${baseUrl}/api/files/upload`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        folder: "Company documents",
        name: "Secret_Admin_Note.txt",
        fileType: "document",
        mimeType: "text/plain",
        base64Data: Buffer.from("Confidential Firebase Storage content").toString("base64"),
        accessLevel: "manager_only",
      }),
    });
    assert.equal(uploadRes.status, 201);
    const uploaded = (await uploadRes.json()) as { id: string; storageUrl: string };

    const empDownload = await fetch(`${baseUrl}${uploaded.storageUrl}`, {
      headers: { Authorization: `Bearer ${empToken}` },
    });
    assert.equal(empDownload.status, 403);

    const admDownload = await fetch(`${baseUrl}${uploaded.storageUrl}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(admDownload.status, 200);
    assert.equal(await admDownload.text(), "Confidential Firebase Storage content");

    const delFile = await fetch(`${baseUrl}/api/files/${uploaded.id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(delFile.status, 200);

    // 14. Project-linked channel access control
    const chRes = await fetch(`${baseUrl}/api/channels`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${mgrToken}` },
      body: JSON.stringify({ name: "launch-sprint", description: "Private sprint channel", projectId }),
    });
    assert.equal(chRes.status, 201);
    const chId = ((await chRes.json()) as { id: string }).id;

    assert.equal(
      (await fetch(`${baseUrl}/api/channels/${chId}/messages`, { headers: { Authorization: `Bearer ${empToken}` } })).status,
      403
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/channels/${chId}/messages`, { headers: { Authorization: `Bearer ${mgrToken}` } })).status,
      200
    );

    // 15. Reports & CSV export RBAC
    assert.equal((await fetch(`${baseUrl}/api/reports`, { headers: { Authorization: `Bearer ${mgrToken}` } })).status, 403);
    assert.equal((await fetch(`${baseUrl}/api/reports`, { headers: { Authorization: `Bearer ${empToken}` } })).status, 403);
    const csvRes = await fetch(`${baseUrl}/api/reports/export.csv`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(csvRes.status, 200);
    assert.ok((await csvRes.text()).includes("Employee ID,Full Name,Department"));

    // 16. Settings core admin lockout guard
    const lockout = await fetch(`${baseUrl}/api/settings/role-permissions`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ roleId: "admin", permissionKey: "settings.manage", enabled: false }),
    });
    assert.equal(lockout.status, 400);

    // 17. Deactivate employee immediately blocks access
    const deact = await fetch(`${baseUrl}/api/employees/${pendingFb.uid}/deactivate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(deact.status, 200);
    const disabledAttempt = await fetch(`${baseUrl}/api/dashboard`, {
      headers: { Authorization: `Bearer ${empToken}` },
    });
    assert.ok(
      disabledAttempt.status === 403 || disabledAttempt.status === 401,
      `Expected disabled user access to be rejected with 401/403, got ${disabledAttempt.status}`
    );

    // 18. Calendar masks colleague leave type for non-admin
    const calRes = await fetch(`${baseUrl}/api/calendar`, {
      headers: { Authorization: `Bearer ${mgrToken}` },
    });
    assert.equal(calRes.status, 200);
    const calJson = (await calRes.json()) as {
      approvedLeaves: Array<{ leave_type: string }>;
    };
    assert.equal(calJson.approvedLeaves[0]?.leave_type, "On Leave");
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
});
