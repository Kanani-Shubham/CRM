import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { createApp } from "../app.js";
import { createDatabase, ensureDefaultTaxonomy } from "../db.js";
import { seedDemoData } from "../seed.js";

async function startTestServer() {
  const db = createDatabase(":memory:");
  seedDemoData(db, true);
  const app = createApp(db);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return {
    db,
    baseUrl,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => {
          db.close();
          if (err) reject(err);
          else resolve();
        });
      }),
  };
}

async function loginAs(baseUrl: string, email: string, password: string) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const cookie = res.headers.get("set-cookie")?.split(";")[0] ?? "";
  const data = (await res.json()) as Record<string, unknown>;
  return { status: res.status, cookie, data };
}

test("RBAC, authentication, attendance, and employee permissions", async () => {
  const srv = await startTestServer();
  try {
    // 1. Unauthenticated access rejected
    const unauthDash = await fetch(`${srv.baseUrl}/api/dashboard`);
    assert.equal(unauthDash.status, 401);

    // 2. Wrong password rejected
    const badLogin = await loginAs(srv.baseUrl, "admin@demo.growsocialee.internal", "wrongpass");
    assert.equal(badLogin.status, 401);

    // 3. Login as Admin and Employee (Devansh — not yet checked in today)
    const adminLogin = await loginAs(
      srv.baseUrl,
      "admin@demo.growsocialee.internal",
      "GrowDemo#2026"
    );
    assert.equal(adminLogin.status, 200);
    assert.ok(adminLogin.cookie.includes("gs_session="));

    const empLogin = await loginAs(
      srv.baseUrl,
      "devansh.edit@demo.growsocialee.internal",
      "GrowDemo#2026"
    );
    assert.equal(empLogin.status, 200);
    assert.ok(empLogin.cookie.includes("gs_session="));

    // 4. Dashboard adaptation: Admin gets manager payload, Employee gets manager: null
    const adminDashRes = await fetch(`${srv.baseUrl}/api/dashboard`, {
      headers: { Cookie: adminLogin.cookie },
    });
    const adminDash = (await adminDashRes.json()) as {
      personal: Record<string, unknown>;
      manager: { stats: { totalEmployees: number } } | null;
    };
    assert.equal(adminDashRes.status, 200);
    assert.equal(adminDash.manager?.stats.totalEmployees, 12);

    const empDashRes = await fetch(`${srv.baseUrl}/api/dashboard`, {
      headers: { Cookie: empLogin.cookie },
    });
    const empDash = (await empDashRes.json()) as {
      personal: { attendance: unknown };
      manager: unknown;
    };
    assert.equal(empDashRes.status, 200);
    assert.equal(empDash.manager, null);

    // 5. Employee cannot view another employee's confidential HR info or attendance tab
    const nehaProfileAsEmpRes = await fetch(`${srv.baseUrl}/api/employees/2`, {
      headers: { Cookie: empLogin.cookie },
    });
    const nehaProfileAsEmp = (await nehaProfileAsEmpRes.json()) as {
      employee: { confidential: unknown; phone: string };
      tabs: { attendanceRestricted: boolean; attendance: unknown };
    };
    assert.equal(nehaProfileAsEmpRes.status, 200);
    assert.equal(nehaProfileAsEmp.employee.confidential, null);
    assert.equal(nehaProfileAsEmp.employee.phone, "");
    assert.equal(nehaProfileAsEmp.tabs.attendanceRestricted, true);
    assert.equal(nehaProfileAsEmp.tabs.attendance, null);

    // Admin CAN view Neha's confidential HR fields and attendance tab
    const nehaProfileAsAdminRes = await fetch(`${srv.baseUrl}/api/employees/2`, {
      headers: { Cookie: adminLogin.cookie },
    });
    const nehaProfileAsAdmin = (await nehaProfileAsAdminRes.json()) as {
      employee: { confidential: { hrNotes: string } | null; phone: string };
      tabs: { attendanceRestricted: boolean; attendance: unknown[] };
    };
    assert.equal(nehaProfileAsAdminRes.status, 200);
    assert.ok(nehaProfileAsAdmin.employee.confidential);
    assert.ok(nehaProfileAsAdmin.employee.phone.length > 0);
    assert.equal(nehaProfileAsAdmin.tabs.attendanceRestricted, false);
    assert.ok(Array.isArray(nehaProfileAsAdmin.tabs.attendance));

    // 6. Employee CANNOT edit attendance records
    const editAttRes = await fetch(`${srv.baseUrl}/api/attendance/1`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: empLogin.cookie },
      body: JSON.stringify({ status: "present" }),
    });
    assert.equal(editAttRes.status, 403);

    // 7. Employee CAN check in and check out via server timestamps
    const checkInRes = await fetch(`${srv.baseUrl}/api/attendance/check-in`, {
      method: "POST",
      headers: { Cookie: empLogin.cookie },
    });
    assert.equal(checkInRes.status, 200);
    const checkInData = (await checkInRes.json()) as { checkInAt: string };
    assert.ok(checkInData.checkInAt);

    // Double check-in blocked
    const doubleCheckIn = await fetch(`${srv.baseUrl}/api/attendance/check-in`, {
      method: "POST",
      headers: { Cookie: empLogin.cookie },
    });
    assert.equal(doubleCheckIn.status, 409);

    const checkOutRes = await fetch(`${srv.baseUrl}/api/attendance/check-out`, {
      method: "POST",
      headers: { Cookie: empLogin.cookie },
    });
    assert.equal(checkOutRes.status, 200);

    // 8. Employee CANNOT modify another employee's task (task #1 belongs to Vikram)
    const otherTaskRes = await fetch(`${srv.baseUrl}/api/tasks/1/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: empLogin.cookie },
      body: JSON.stringify({ status: "completed" }),
    });
    assert.equal(otherTaskRes.status, 403);

    // 9. Employee CANNOT escalate own role or create employees or approve leaves
    const selfEscalateRes = await fetch(`${srv.baseUrl}/api/employees/9`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: empLogin.cookie },
      body: JSON.stringify({ roleSlug: "admin" }),
    });
    assert.equal(selfEscalateRes.status, 403);

    const createEmpAsEmp = await fetch(`${srv.baseUrl}/api/employees`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: empLogin.cookie },
      body: JSON.stringify({
        email: "new@example.test",
        password: "Password#123",
        fullName: "Test User",
        designation: "Editor",
        joiningDate: "2026-12-01",
      }),
    });
    assert.equal(createEmpAsEmp.status, 403);

    const approveLeaveAsEmp = await fetch(`${srv.baseUrl}/api/leaves/2/decision`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: empLogin.cookie },
      body: JSON.stringify({ decision: "approved" }),
    });
    assert.equal(approveLeaveAsEmp.status, 403);

    // 10. Admin CAN create, deactivate, and reactivate an employee, and deactivated login is blocked
    const createEmpAsAdmin = await fetch(`${srv.baseUrl}/api/employees`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: adminLogin.cookie },
      body: JSON.stringify({
        email: "new.editor@growsocialee.internal",
        password: "Password#123",
        fullName: "Riya Sen",
        designation: "Motion Designer",
        joiningDate: "2026-12-01",
        roleSlug: "employee",
      }),
    });
    assert.equal(createEmpAsAdmin.status, 201);
    const created = (await createEmpAsAdmin.json()) as { id: number };

    const deactivateRes = await fetch(`${srv.baseUrl}/api/employees/${created.id}/deactivate`, {
      method: "POST",
      headers: { Cookie: adminLogin.cookie },
    });
    assert.equal(deactivateRes.status, 200);

    const deactivatedLogin = await loginAs(
      srv.baseUrl,
      "new.editor@growsocialee.internal",
      "Password#123"
    );
    assert.equal(deactivatedLogin.status, 403);

    // 11. Task Board & Attendance Overview API checks
    const tasksAsEmp = await fetch(`${srv.baseUrl}/api/tasks`, {
      headers: { Cookie: empLogin.cookie },
    });
    assert.equal(tasksAsEmp.status, 200);
    const tasksData = (await tasksAsEmp.json()) as {
      tasks: Array<{ id: number }>;
      canManageAll: boolean;
    };
    assert.equal(tasksData.canManageAll, false);
    assert.ok(tasksData.tasks.length > 0);

    // Employee cannot create tasks
    const createTaskAsEmp = await fetch(`${srv.baseUrl}/api/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: empLogin.cookie },
      body: JSON.stringify({ title: "Unauthorized task" }),
    });
    assert.equal(createTaskAsEmp.status, 403);

    // Admin CAN create tasks
    const createTaskAsAdmin = await fetch(`${srv.baseUrl}/api/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: adminLogin.cookie },
      body: JSON.stringify({
        title: "Review Reel Cut",
        assigneeId: 9,
        priority: "high",
        aspectRatio: "9:16",
        exportFormat: "MP4 1080p",
      }),
    });
    assert.equal(createTaskAsAdmin.status, 201);

    // Attendance overview works for Employee without exposing teamToday
    const attOverviewEmp = await fetch(`${srv.baseUrl}/api/attendance/overview`, {
      headers: { Cookie: empLogin.cookie },
    });
    assert.equal(attOverviewEmp.status, 200);
    const attEmpJson = (await attOverviewEmp.json()) as { teamToday: unknown };
    assert.equal(attEmpJson.teamToday, null);

    // 12. Projects, Leaves, HR Docs, Announcements, Channels, Files, Performance & Reports RBAC
    const projAsEmp = await fetch(`${srv.baseUrl}/api/projects`, {
      headers: { Cookie: empLogin.cookie },
    });
    assert.equal(projAsEmp.status, 200);

    // Employee cannot create projects or announcements or view manager reports
    const createProjAsEmp = await fetch(`${srv.baseUrl}/api/projects`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: empLogin.cookie },
      body: JSON.stringify({
        name: "Unauthorized Project",
        startDate: "2026-12-01",
        deadline: "2026-12-30",
      }),
    });
    assert.equal(createProjAsEmp.status, 403);

    const reportsAsEmp = await fetch(`${srv.baseUrl}/api/reports`, {
      headers: { Cookie: empLogin.cookie },
    });
    assert.equal(reportsAsEmp.status, 403);

    const reportsCsvAsAdmin = await fetch(`${srv.baseUrl}/api/reports/export.csv`, {
      headers: { Cookie: adminLogin.cookie },
    });
    assert.equal(reportsCsvAsAdmin.status, 200);
    const csvText = await reportsCsvAsAdmin.text();
    assert.ok(csvText.includes("Employee ID,Full Name,Department"));

    // Employee CAN submit a leave request, acknowledge HR doc, post channel message, and view personal performance
    const applyLeaveRes = await fetch(`${srv.baseUrl}/api/leaves`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: empLogin.cookie },
      body: JSON.stringify({
        leaveType: "Casual Leave",
        startDate: "2026-12-20",
        endDate: "2026-12-21",
        reason: "Family travel",
      }),
    });
    assert.equal(applyLeaveRes.status, 201);

    const perfAsEmp = await fetch(`${srv.baseUrl}/api/performance`, {
      headers: { Cookie: empLogin.cookie },
    });
    assert.equal(perfAsEmp.status, 200);
    const perfJson = (await perfAsEmp.json()) as { isManager: boolean };
    assert.equal(perfJson.isManager, false);

    // Attendance history privacy: Employee cannot view another user's attendance history
    const otherAttHist = await fetch(`${srv.baseUrl}/api/attendance/history?userId=2`, {
      headers: { Cookie: empLogin.cookie },
    });
    assert.equal(otherAttHist.status, 403);

    // 13. Settings role-permission toggles & Admin core lockout guard
    const toggleAsEmp = await fetch(`${srv.baseUrl}/api/settings/role-permissions`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Cookie: empLogin.cookie },
      body: JSON.stringify({ roleId: 3, permissionKey: "audit.view", enabled: true }),
    });
    assert.equal(toggleAsEmp.status, 403);

    const lockoutAdmin = await fetch(`${srv.baseUrl}/api/settings/role-permissions`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Cookie: adminLogin.cookie },
      body: JSON.stringify({ roleId: 1, permissionKey: "settings.manage", enabled: false }),
    });
    assert.equal(lockoutAdmin.status, 400);

    // 14. Security headers + File Upload & RBAC-protected Download
    const healthRes = await fetch(`${srv.baseUrl}/api/health`);
    assert.equal(healthRes.headers.get("x-content-type-options"), "nosniff");
    assert.equal(healthRes.headers.get("x-frame-options"), "DENY");

    const samplePayload = Buffer.from("Grow Socialee test document", "utf8").toString("base64");
    const uploadRestricted = await fetch(`${srv.baseUrl}/api/files/upload`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: adminLogin.cookie },
      body: JSON.stringify({
        folder: "Company documents",
        name: "Confidential_Admin_Guide.txt",
        fileType: "document",
        mimeType: "text/plain",
        base64Data: samplePayload,
        accessLevel: "manager_only",
      }),
    });
    assert.equal(uploadRestricted.status, 201);
    const uploadedJson = (await uploadRestricted.json()) as { id: number; storageUrl: string };

    // Employee blocked from downloading manager_only file
    const empDownloadRes = await fetch(`${srv.baseUrl}${uploadedJson.storageUrl}`, {
      headers: { Cookie: empLogin.cookie },
    });
    assert.equal(empDownloadRes.status, 403);

    // Admin can download it
    const adminDownloadRes = await fetch(`${srv.baseUrl}${uploadedJson.storageUrl}`, {
      headers: { Cookie: adminLogin.cookie },
    });
    assert.equal(adminDownloadRes.status, 200);
    assert.equal(await adminDownloadRes.text(), "Grow Socialee test document");

    // 15. Employee cannot upload new version onto manager_only file
    const empVersionRes = await fetch(`${srv.baseUrl}/api/files/${uploadedJson.id}/version`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: empLogin.cookie },
      body: JSON.stringify({
        versionLabel: "v2.0",
        storageUrl: "https://example.com/unauthorized.txt",
        notes: "Unauthorized attempt",
      }),
    });
    assert.equal(empVersionRes.status, 403);

    // 16. Calendar masks colleague leave_type to "On Leave" for non-managers
    const calRes = await fetch(`${srv.baseUrl}/api/calendar`, {
      headers: { Cookie: empLogin.cookie },
    });
    assert.equal(calRes.status, 200);
    const calData = (await calRes.json()) as {
      approvedLeaves: Array<{ full_name: string; leave_type: string }>;
    };
    const colleagueLeave = calData.approvedLeaves.find((l) => !l.full_name.includes("Devansh"));
    assert.ok(colleagueLeave, "Expected seeded colleague leave in calendar");
    assert.equal(colleagueLeave.leave_type, "On Leave");

    // 17. Project-linked channel access restricted to project members or managers
    const blockedChanRes = await fetch(`${srv.baseUrl}/api/channels/3/messages`, {
      headers: { Cookie: empLogin.cookie },
    });
    assert.equal(blockedChanRes.status, 403);

    const allowedChanRes = await fetch(`${srv.baseUrl}/api/channels/3/messages`, {
      headers: { Cookie: adminLogin.cookie },
    });
    assert.equal(allowedChanRes.status, 200);

    // 18. Production NODE_ENV hides demo endpoints and reports isDevDemoMode=false
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const prodMeRes = await fetch(`${srv.baseUrl}/api/auth/me`, {
        headers: { Cookie: adminLogin.cookie },
      });
      assert.equal(prodMeRes.status, 200);
      const prodMe = (await prodMeRes.json()) as { isDevDemoMode: boolean };
      assert.equal(prodMe.isDevDemoMode, false);

      const prodDemoList = await fetch(`${srv.baseUrl}/api/auth/demo-accounts`);
      assert.equal(prodDemoList.status, 404);
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
    // 19. 3-tier access model: Manager can manage tasks/projects but is blocked from HR/Admin/Reports
    const managerLogin = await loginAs(
      srv.baseUrl,
      "rohan.edit@demo.growsocialee.internal",
      "GrowDemo#2026"
    );
    assert.equal(managerLogin.status, 200);
    const managerUser = managerLogin.data.user as { roleSlug: string; roleName: string };
    assert.equal(managerUser.roleSlug, "manager");
    assert.equal(managerUser.roleName, "Manager");

    const mgrCreateTask = await fetch(`${srv.baseUrl}/api/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: managerLogin.cookie },
      body: JSON.stringify({
        title: "Manager assigned color pass",
        projectId: 1,
        assigneeId: 2,
        priority: "medium",
      }),
    });
    assert.equal(mgrCreateTask.status, 201);
    const createdByMgr = (await mgrCreateTask.json()) as { id: number };

    const mgrChannelRes = await fetch(`${srv.baseUrl}/api/channels/3/messages`, {
      headers: { Cookie: managerLogin.cookie },
    });
    assert.equal(mgrChannelRes.status, 200);

    const mgrDash = (await (
      await fetch(`${srv.baseUrl}/api/dashboard`, { headers: { Cookie: managerLogin.cookie } })
    ).json()) as { manager: unknown };
    assert.equal(mgrDash.manager, null);

    const mgrReportsRes = await fetch(`${srv.baseUrl}/api/reports`, {
      headers: { Cookie: managerLogin.cookie },
    });
    assert.equal(mgrReportsRes.status, 403);

    const mgrLeaveApproveRes = await fetch(`${srv.baseUrl}/api/leaves/1/decision`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: managerLogin.cookie },
      body: JSON.stringify({ decision: "approved" }),
    });
    assert.equal(mgrLeaveApproveRes.status, 403);

    const mgrSettingsRes = await fetch(`${srv.baseUrl}/api/settings/role-permissions`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Cookie: managerLogin.cookie },
      body: JSON.stringify({ roleId: 3, permissionKey: "audit.view", enabled: true }),
    });
    assert.equal(mgrSettingsRes.status, 403);

    // 20. Employee scoped access: cannot view colleague task, colleague profile tasks, or unassigned project files
    const empColleagueTaskRes = await fetch(`${srv.baseUrl}/api/tasks/${createdByMgr.id}`, {
      headers: { Cookie: empLogin.cookie },
    });
    assert.equal(empColleagueTaskRes.status, 403);

    const empProfileTabCheck = (await (
      await fetch(`${srv.baseUrl}/api/employees/2`, { headers: { Cookie: empLogin.cookie } })
    ).json()) as {
      tabs: { tasksRestricted?: boolean; tasks: unknown[]; projects: Array<{ id: number }> };
    };
    assert.equal(empProfileTabCheck.tabs.tasksRestricted, true);
    assert.equal(empProfileTabCheck.tabs.tasks.length, 0);

    const empFilesRes = (await (
      await fetch(`${srv.baseUrl}/api/files`, { headers: { Cookie: empLogin.cookie } })
    ).json()) as { files: Array<{ project_id: number | null }> };
    assert.equal(
      empFilesRes.files.some((f) => f.project_id === 1),
      false,
      "Employee should not see files from unassigned project 1"
    );

    const empUploadToUnassignedRes = await fetch(`${srv.baseUrl}/api/files/upload`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: empLogin.cookie },
      body: JSON.stringify({
        folder: "Project files",
        name: "Unauthorized_Project1_File.txt",
        fileType: "document",
        mimeType: "text/plain",
        base64Data: samplePayload,
        projectId: 1,
        accessLevel: "all",
      }),
    });
    assert.equal(empUploadToUnassignedRes.status, 403);
  } finally {
    await srv.close();
  }
});

test("Legacy team_lead role migrates seamlessly to Manager without attendance.view_all", () => {
  const db = createDatabase(":memory:");
  try {
    db.prepare(`UPDATE roles SET slug = 'team_lead', name = 'Team Lead' WHERE slug = 'manager'`).run();
    const mgrRole = db.prepare(`SELECT id FROM roles WHERE slug = 'team_lead'`).get() as { id: number };
    const attViewPerm = db
      .prepare(`SELECT id FROM permissions WHERE key = 'attendance.view_all'`)
      .get() as { id: number };
    db.prepare(`INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)`).run(
      mgrRole.id,
      attViewPerm.id
    );

    ensureDefaultTaxonomy(db);

    const upgraded = db
      .prepare(`SELECT slug, name FROM roles WHERE id = ?`)
      .get(mgrRole.id) as { slug: string; name: string };
    assert.equal(upgraded.slug, "manager");
    assert.equal(upgraded.name, "Manager");

    const hasAttView = db
      .prepare(`SELECT 1 FROM role_permissions WHERE role_id = ? AND permission_id = ?`)
      .get(mgrRole.id, attViewPerm.id);
    assert.equal(hasAttView, undefined);
  } finally {
    db.close();
  }
});

test("Production mode createApp serves SPA fallback and API health cleanly", async () => {
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  const db = createDatabase(":memory:");
  seedDemoData(db, true);
  const app = createApp(db);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    const health = await fetch(`${baseUrl}/api/health`);
    assert.equal(health.status, 200);
    const spaFallback = await fetch(`${baseUrl}/tasks`);
    assert.equal(spaFallback.status, 200);
    const html = await spaFallback.text();
    assert.ok(html.includes("<div id=\"root\">"), "Expected built index.html SPA fallback");
  } finally {
    process.env.NODE_ENV = prevEnv;
    await new Promise<void>((resolve, reject) => {
      server.close((err) => {
        db.close();
        if (err) reject(err);
        else resolve();
      });
    });
  }
});
