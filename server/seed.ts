import type { DatabaseSync } from "node:sqlite";
import { createDatabase, logAudit } from "./db.js";
import { hashPassword } from "./auth.js";

function isoDateOffset(daysOffset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  return d.toISOString().slice(0, 10);
}

function isoTimeToday(hour: number, minute: number): string {
  const d = new Date();
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}

export function seedDemoData(db: DatabaseSync, force = false): { seeded: boolean; count: number } {
  if (process.env.NODE_ENV === "production" && !force) {
    return { seeded: false, count: 0 };
  }

  const existing = db.prepare("SELECT COUNT(*) as cnt FROM users").get() as { cnt: number };
  if (existing.cnt > 0 && !force) {
    return { seeded: false, count: existing.cnt };
  }

  if (force) {
    db.exec(`
      DELETE FROM notifications WHERE is_demo = 1;
      DELETE FROM announcements WHERE is_demo = 1;
      DELETE FROM channel_messages WHERE is_demo = 1;
      DELETE FROM channels WHERE is_demo = 1;
      DELETE FROM file_versions;
      DELETE FROM managed_files WHERE is_demo = 1;
      DELETE FROM team_events WHERE is_demo = 1;
      DELETE FROM hr_document_acknowledgements;
      DELETE FROM task_checklists;
      DELETE FROM project_comments;
      DELETE FROM task_comments;
      DELETE FROM tasks WHERE is_demo = 1;
      DELETE FROM project_members;
      DELETE FROM projects WHERE is_demo = 1;
      DELETE FROM holidays WHERE is_demo = 1;
      DELETE FROM leave_requests WHERE is_demo = 1;
      DELETE FROM attendance_breaks;
      DELETE FROM attendance_records WHERE is_demo = 1;
      DELETE FROM hr_documents WHERE is_demo = 1;
      DELETE FROM user_preferences;
      DELETE FROM password_resets;
      DELETE FROM sessions;
      DELETE FROM audit_logs;
      DELETE FROM employee_profiles WHERE is_demo = 1;
      DELETE FROM users WHERE is_demo = 1;
    `);
  }

  const roleRows = db.prepare("SELECT id, slug FROM roles").all() as Array<{ id: number; slug: string }>;
  const roleBySlug = new Map(roleRows.map((r) => [r.slug, r.id]));

  const deptRows = db.prepare("SELECT id, name FROM departments").all() as Array<{ id: number; name: string }>;
  const deptByName = new Map(deptRows.map((d) => [d.name, d.id]));

  const demoPasswordHash = hashPassword("GrowDemo#2026");

  // Exact 12-person Grow Socialee team composition (Development Demo Data)
  const team = [
    {
      email: "admin@demo.growsocialee.internal",
      role: "admin",
      code: "GS-001",
      name: "Umesh Baraiya",
      designation: "Founder & Operations Manager",
      dept: "Management",
      joining: "2023-03-15",
      phone: "+91 98200 10001",
      personalEmail: "umesh.personal@example.test",
      emergency: "Family Contact (+91 98200 10099)",
      skills: ["Agency Operations", "Creative Direction", "Client Strategy"],
      status: "active",
      bio: "Oversees production workflows, client accounts, and studio operations at Grow Socialee.",
      hrNotes: "Demo manager account for Phase 1 RBAC verification.",
    },
    {
      email: "neha.design@demo.growsocialee.internal",
      role: "employee",
      code: "GS-002",
      name: "Neha Kapoor",
      designation: "Senior Graphic Designer",
      dept: "Graphic Design",
      joining: "2023-06-01",
      phone: "+91 98200 10002",
      personalEmail: "neha.personal@example.test",
      emergency: "Rajesh Kapoor (+91 98200 10092)",
      skills: ["Brand Identity", "YouTube Thumbnails", "Figma", "Illustrator"],
      status: "active",
      bio: "Leads visual systems, high-CTR thumbnails, and social campaign design.",
      hrNotes: "Demo employee HR note (confidential — visible only to Admin).",
    },
    {
      email: "rohan.edit@demo.growsocialee.internal",
      role: "manager",
      code: "GS-003",
      name: "Rohan Verma",
      designation: "Lead Video Editor",
      dept: "Video Editing",
      joining: "2023-05-10",
      phone: "+91 98200 10003",
      personalEmail: "rohan.personal@example.test",
      emergency: "Sunita Verma (+91 98200 10093)",
      skills: ["Premiere Pro", "After Effects", "Long-Form Storytelling", "Color Grading"],
      status: "active",
      bio: "Guides pacing, retention structure, and final QA for flagship client channels.",
      hrNotes: "Demo manager account.",
    },
    {
      email: "priya.edit@demo.growsocialee.internal",
      role: "employee",
      code: "GS-004",
      name: "Priya Nair",
      designation: "Senior Video Editor",
      dept: "Video Editing",
      joining: "2023-08-14",
      phone: "+91 98200 10004",
      personalEmail: "priya.personal@example.test",
      emergency: "Suresh Nair (+91 98200 10094)",
      skills: ["Premiere Pro", "Motion Graphics", "Documentary Cuts"],
      status: "active",
      bio: "Specializes in narrative YouTube essays and documentary-style client edits.",
      hrNotes: "",
    },
    {
      email: "kabir.edit@demo.growsocialee.internal",
      role: "employee",
      code: "GS-005",
      name: "Kabir Sharma",
      designation: "Video Editor — Motion & Reels",
      dept: "Video Editing",
      joining: "2024-01-08",
      phone: "+91 98200 10005",
      personalEmail: "kabir.personal@example.test",
      emergency: "Anita Sharma (+91 98200 10095)",
      skills: ["After Effects", "Short-Form Reels", "Kinetic Typography"],
      status: "active",
      bio: "Produces fast-paced vertical reels and kinetic motion sequences.",
      hrNotes: "",
    },
    {
      email: "ananya.edit@demo.growsocialee.internal",
      role: "employee",
      code: "GS-006",
      name: "Ananya Joshi",
      designation: "Video Editor",
      dept: "Video Editing",
      joining: "2024-02-19",
      phone: "+91 98200 10006",
      personalEmail: "ananya.personal@example.test",
      emergency: "Prakash Joshi (+91 98200 10096)",
      skills: ["DaVinci Resolve", "Sound Design", "Podcast Production"],
      status: "on_leave",
      bio: "Focuses on multi-cam podcast edits, audio cleanup, and short-form highlights.",
      hrNotes: "Approved leave in demo data.",
    },
    {
      email: "vikram.edit@demo.growsocialee.internal",
      role: "employee",
      code: "GS-007",
      name: "Vikram Singh",
      designation: "Video Editor",
      dept: "Video Editing",
      joining: "2024-04-03",
      phone: "+91 98200 10007",
      personalEmail: "vikram.personal@example.test",
      emergency: "Kavita Singh (+91 98200 10097)",
      skills: ["Premiere Pro", "3D Camera Tracking", "Explainer Edits"],
      status: "active",
      bio: "Builds high-retention SaaS and creator explainer videos.",
      hrNotes: "",
    },
    {
      email: "meera.edit@demo.growsocialee.internal",
      role: "employee",
      code: "GS-008",
      name: "Meera Patel",
      designation: "Video Editor",
      dept: "Video Editing",
      joining: "2024-07-15",
      phone: "+91 98200 10008",
      personalEmail: "meera.personal@example.test",
      emergency: "Nitin Patel (+91 98200 10098)",
      skills: ["CapCut Pro", "Premiere Pro", "UGC Ad Creatives"],
      status: "active",
      bio: "Edits performance ad variations and creator-style social hooks.",
      hrNotes: "",
    },
    {
      email: "devansh.edit@demo.growsocialee.internal",
      role: "employee",
      code: "GS-009",
      name: "Devansh Kulkarni",
      designation: "Junior Video Editor",
      dept: "Video Editing",
      joining: "2025-01-12",
      phone: "+91 98200 10009",
      personalEmail: "devansh.personal@example.test",
      emergency: "Sneha Kulkarni (+91 98200 10091)",
      skills: ["Premiere Pro", "Rough Cuts", "Subtitling"],
      status: "active",
      bio: "Handles assembly cuts, transcript syncing, and caption passes.",
      hrNotes: "",
    },
    {
      email: "siddharth.tech@demo.growsocialee.internal",
      role: "employee",
      code: "GS-010",
      name: "Siddharth Rao",
      designation: "Systems & Automation Specialist",
      dept: "Technical & Operations",
      joining: "2023-11-01",
      phone: "+91 98200 10010",
      personalEmail: "siddharth.personal@example.test",
      emergency: "Lakshmi Rao (+91 98200 10090)",
      skills: ["TypeScript", "Workflow Automation", "Cloud Storage", "NAS Ops"],
      status: "active",
      bio: "Maintains internal tooling, asset pipelines, and studio network infrastructure.",
      hrNotes: "",
    },
    {
      email: "ishita.ops@demo.growsocialee.internal",
      role: "employee",
      code: "GS-011",
      name: "Ishita Roy",
      designation: "Production Coordinator",
      dept: "Technical & Operations",
      joining: "2024-03-04",
      phone: "+91 98200 10011",
      personalEmail: "ishita.personal@example.test",
      emergency: "Amit Roy (+91 98200 10089)",
      skills: ["Content Calendars", "Client Delivery", "QA Checklists"],
      status: "active",
      bio: "Coordinates raw footage intake, delivery timelines, and client review cycles.",
      hrNotes: "",
    },
    {
      email: "arjun.tech@demo.growsocialee.internal",
      role: "employee",
      code: "GS-012",
      name: "Arjun Das",
      designation: "Media & IT Support Associate",
      dept: "Technical & Operations",
      joining: "2024-09-09",
      phone: "+91 98200 10012",
      personalEmail: "arjun.personal@example.test",
      emergency: "Rina Das (+91 98200 10088)",
      skills: ["Workstation Setup", "Render Farm", "Archival Backups"],
      status: "active",
      bio: "Supports editing workstations, footage backups, and export delivery queues.",
      hrNotes: "",
    },
  ];

  const insertUser = db.prepare(
    `INSERT INTO users (email, password_hash, role_id, is_active, is_demo) VALUES (?, ?, ?, 1, 1)`
  );
  const insertProfile = db.prepare(
    `INSERT INTO employee_profiles (
      user_id, employee_code, full_name, designation, department_id, reporting_manager_id,
      joining_date, work_email, phone, personal_email, emergency_contact, address,
      skills_json, avatar_url, bio, employment_status, hr_notes, is_demo
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
  );

  const userIdsByCode = new Map<string, number>();

  for (const member of team) {
    const roleId = roleBySlug.get(member.role)!;
    const res = insertUser.run(member.email, demoPasswordHash, roleId);
    const userId = Number(res.lastInsertRowid);
    userIdsByCode.set(member.code, userId);

    const managerId = member.code === "GS-001" ? null : userIdsByCode.get("GS-001")!;
    insertProfile.run(
      userId,
      member.code,
      member.name,
      member.designation,
      deptByName.get(member.dept) ?? null,
      managerId,
      member.joining,
      member.email,
      member.phone,
      member.personalEmail,
      member.emergency,
      "Studio Workspace — Demo Address",
      JSON.stringify(member.skills),
      "",
      member.bio,
      member.status,
      member.hrNotes
    );
  }

  const adminId = userIdsByCode.get("GS-001")!;
  const nehaId = userIdsByCode.get("GS-002")!;
  const rohanId = userIdsByCode.get("GS-003")!;
  const priyaId = userIdsByCode.get("GS-004")!;
  const kabirId = userIdsByCode.get("GS-005")!;
  const ananyaId = userIdsByCode.get("GS-006")!;
  const vikramId = userIdsByCode.get("GS-007")!;
  const meeraId = userIdsByCode.get("GS-008")!;
  const devanshId = userIdsByCode.get("GS-009")!;
  const siddharthId = userIdsByCode.get("GS-010")!;
  const ishitaId = userIdsByCode.get("GS-011")!;
  const arjunId = userIdsByCode.get("GS-012")!;

  // Attendance for today (sample studio check-ins)
  const today = isoDateOffset(0);
  const insertAtt = db.prepare(
    `INSERT INTO attendance_records (user_id, work_date, check_in_at, check_out_at, status, late_minutes, total_minutes, note, is_demo)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`
  );
  const presentToday = [
    { uid: adminId, h: 9, m: 48, late: 0, status: "present" },
    { uid: nehaId, h: 9, m: 55, late: 0, status: "present" },
    { uid: rohanId, h: 9, m: 58, late: 0, status: "present" },
    { uid: priyaId, h: 10, m: 4, late: 0, status: "present" },
    { uid: kabirId, h: 10, m: 22, late: 22, status: "late" },
    { uid: vikramId, h: 9, m: 50, late: 0, status: "present" },
    { uid: meeraId, h: 10, m: 8, late: 0, status: "present" },
    { uid: siddharthId, h: 9, m: 45, late: 0, status: "present" },
    { uid: ishitaId, h: 10, m: 2, late: 0, status: "present" },
    { uid: arjunId, h: 10, m: 26, late: 26, status: "late" },
  ];
  for (const a of presentToday) {
    insertAtt.run(a.uid, today, isoTimeToday(a.h, a.m), null, a.status, a.late, 0, "");
  }
  // Ananya is on approved leave today
  insertAtt.run(ananyaId, today, null, null, "on_leave", 0, 0, "Approved planned leave");
  // Leave Devansh unchecked-in yet so Employee Dashboard check-in action can be tested with Devansh or any user!

  // Leave requests (1 pending for Manager approval + 1 approved)
  db.prepare(
    `INSERT INTO leave_requests (user_id, leave_type, start_date, end_date, days_count, reason, status, reviewed_by, reviewer_remarks, reviewed_at, is_demo)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
  ).run(ananyaId, "Planned Leave", today, isoDateOffset(1), 2, "Family function out of town", "approved", adminId, "Approved — coverage assigned to Priya.", new Date().toISOString());

  db.prepare(
    `INSERT INTO leave_requests (user_id, leave_type, start_date, end_date, days_count, reason, status, is_demo)
     VALUES (?, ?, ?, ?, ?, ?, 'pending', 1)`
  ).run(kabirId, "Casual Leave", isoDateOffset(4), isoDateOffset(4), 1, "Personal appointment", );

  db.prepare(
    `INSERT INTO leave_requests (user_id, leave_type, start_date, end_date, days_count, reason, status, is_demo)
     VALUES (?, ?, ?, ?, ?, ?, 'pending', 1)`
  ).run(meeraId, "Sick Leave", isoDateOffset(2), isoDateOffset(3), 2, "Dental procedure recovery");

  // Upcoming holidays
  const insertHoliday = db.prepare(
    `INSERT INTO holidays (title, holiday_date, type, description, is_demo) VALUES (?, ?, ?, ?, 1)`
  );
  insertHoliday.run("Winter Creative Recharge Day", isoDateOffset(9), "company", "Studio-wide rest day after Q4 client sprint.");
  insertHoliday.run("Christmas Day", "2026-12-25", "public", "Official public holiday.");
  insertHoliday.run("New Year's Day", "2027-01-01", "public", "Studio closed for New Year.");

  // Projects & project members
  const insertProject = db.prepare(
    `INSERT INTO projects (name, client_name, is_internal, manager_id, status, start_date, deadline, description, is_demo)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`
  );
  const p1 = Number(
    insertProject.run(
      "FinFlow SaaS Launch Campaign",
      "FinFlow Technologies",
      0,
      adminId,
      "active",
      isoDateOffset(-14),
      isoDateOffset(7),
      "6-part YouTube explainer series + 12 vertical launch reels and thumbnail pack."
    ).lastInsertRowid
  );
  const p2 = Number(
    insertProject.run(
      "Apex Creators Documentary Sprint",
      "Apex Media Network",
      0,
      rohanId,
      "active",
      isoDateOffset(-10),
      isoDateOffset(12),
      "Long-form creator documentary edits with motion graphics and custom titles."
    ).lastInsertRowid
  );
  const p3 = Number(
    insertProject.run(
      "Grow Socialee Brand & Portal Rollout",
      "Internal",
      1,
      adminId,
      "active",
      isoDateOffset(-20),
      isoDateOffset(15),
      "Internal studio SOP consolidation and portal onboarding workflow."
    ).lastInsertRowid
  );

  const insertMember = db.prepare(
    `INSERT INTO project_members (project_id, user_id, role_in_project) VALUES (?, ?, ?)`
  );
  for (const uid of [adminId, rohanId, nehaId, kabirId, vikramId, ishitaId]) {
    insertMember.run(p1, uid, uid === adminId ? "manager" : "contributor");
  }
  for (const uid of [rohanId, priyaId, devanshId, nehaId, arjunId]) {
    insertMember.run(p2, uid, uid === rohanId ? "lead" : "contributor");
  }
  for (const uid of [adminId, siddharthId, ishitaId, meeraId]) {
    insertMember.run(p3, uid, uid === adminId ? "manager" : "contributor");
  }

  // Tasks (real states drive project completion %!)
  const insertTask = db.prepare(
    `INSERT INTO tasks (
      project_id, title, description, assignee_id, created_by, priority, status,
      start_date, due_date, completed_at, aspect_ratio, export_format, is_demo
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
  );

  const taskRows = [
    [p1, "Hero Product Explainer Cut v2", "Tighten hook pacing and add UI zoom callouts.", vikramId, adminId, "high", "in_progress", isoDateOffset(-3), today, null, "16:9", "MP4 H.264 4K"],
    [p1, "Launch Reels Batch (4x Vertical)", "Kinetic captions and beat-synced transitions.", kabirId, adminId, "urgent", "under_review", isoDateOffset(-4), today, null, "9:16", "MP4 H.264 1080p"],
    [p1, "Thumbnail Variations (Set of 3)", "High-contrast sage/charcoal typography variants.", nehaId, adminId, "high", "completed", isoDateOffset(-5), isoDateOffset(-1), new Date().toISOString(), "16:9", "PNG"],
    [p1, "Final Delivery QC & Client Link", "Verify audio loudness (-14 LUFS) and upload masters.", ishitaId, adminId, "medium", "todo", today, isoDateOffset(3), null, "", ""],
    [p2, "Documentary Episode 1 — Rough Assembly", "Sync A-cam/B-cam and mark B-roll selects.", devanshId, rohanId, "medium", "in_progress", isoDateOffset(-2), today, null, "16:9", "ProRes Proxy"],
    [p2, "Episode 1 — Narrative Fine Cut", "Color pass, sound design stems, and chapter cards.", priyaId, rohanId, "high", "revision_required", isoDateOffset(-6), isoDateOffset(-1), null, "16:9", "MP4 4K"],
    [p2, "Title Sequence Motion Package", "Lower thirds and archival paper textures.", rohanId, adminId, "high", "completed", isoDateOffset(-8), isoDateOffset(-2), new Date().toISOString(), "16:9", "MOV ProRes 4444"],
    [p2, "Backup Raw Camera Cards to NAS", "Verify checksums across primary and offsite mirror.", arjunId, rohanId, "medium", "completed", isoDateOffset(-7), isoDateOffset(-3), new Date().toISOString(), "", ""],
    [p3, "Configure Role Permission Matrix", "Audit Phase 1 RBAC boundaries for Employee vs Admin.", siddharthId, adminId, "high", "completed", isoDateOffset(-4), isoDateOffset(-1), new Date().toISOString(), "", ""],
    [p3, "UGC Ad Creative Templates", "Standardize 9:16 safe-zone overlay guides.", meeraId, adminId, "medium", "todo", today, isoDateOffset(5), null, "9:16", "MP4 1080p"],
  ];

  const insertedTaskIds: number[] = [];
  for (const t of taskRows) {
    const tRes = insertTask.run(...t);
    insertedTaskIds.push(Number(tRes.lastInsertRowid));
  }

  // Announcements
  const insertAnn = db.prepare(
    `INSERT INTO announcements (title, body, category, author_id, is_pinned, is_demo) VALUES (?, ?, ?, ?, ?, 1)`
  );
  insertAnn.run(
    "Welcome to Grow Socialee Portal — Phase 1 Foundation",
    "We are rolling out our internal Office Management Portal in phases. Use the dashboard for daily check-in/out and browse the Employee Directory for team contacts.",
    "company",
    adminId,
    1
  );
  insertAnn.run(
    "Q4 Delivery Sprint Checkpoints",
    "All client video exports for FinFlow and Apex Creators must include -14 LUFS loudness checks before moving tasks to Under Review.",
    "operations",
    rohanId,
    0
  );

  // Notifications
  const insertNotif = db.prepare(
    `INSERT INTO notifications (user_id, type, title, body, link, is_read, is_demo) VALUES (?, ?, ?, ?, ?, ?, 1)`
  );
  insertNotif.run(adminId, "leave_request", "2 pending leave requests", "Kabir Sharma and Meera Patel submitted leave requests awaiting review.", "/leaves", 0);
  insertNotif.run(adminId, "task_review", "Task ready for review", "Kabir Sharma moved 'Launch Reels Batch (4x Vertical)' to Under Review.", "/tasks", 0);
  insertNotif.run(devanshId, "task_assigned", "Task due today", "Documentary Episode 1 — Rough Assembly is due today.", "/tasks", 0);
  insertNotif.run(nehaId, "announcement", "New pinned announcement", "Welcome to Grow Socialee Portal — Phase 1 Foundation", "/announcements", 1);

  // Sample past attendance days for demo history & calendar visualization
  for (const offset of [-1, -2, -3, -4]) {
    const pastDate = isoDateOffset(offset);
    for (const uid of [adminId, nehaId, rohanId, priyaId, kabirId, vikramId, devanshId, siddharthId]) {
      insertAtt.run(uid, pastDate, `${pastDate}T04:25:00.000Z`, `${pastDate}T13:05:00.000Z`, "present", 0, 490, "");
    }
  }

  // Task Checklists (demo)
  const insertChecklist = db.prepare(
    `INSERT INTO task_checklists (task_id, label, is_done) VALUES (?, ?, ?)`
  );
  if (insertedTaskIds[0]) {
    insertChecklist.run(insertedTaskIds[0], "Sync intro hook voiceover & B-roll", 1);
    insertChecklist.run(insertedTaskIds[0], "Add SaaS UI zoom callouts", 0);
  }
  if (insertedTaskIds[1]) {
    insertChecklist.run(insertedTaskIds[1], "Verify -14 LUFS loudness normalization", 1);
    insertChecklist.run(insertedTaskIds[1], "Export 9:16 H.264 master", 1);
  }

  // Team Events (demo)
  const insertEvent = db.prepare(
    `INSERT INTO team_events (title, event_date, event_time, category, description, created_by, is_demo)
     VALUES (?, ?, ?, ?, ?, ?, 1)`
  );
  insertEvent.run("Weekly Studio Production Sync", isoDateOffset(2), "11:00", "meeting", "Review editing queues and upcoming client deliverables.", adminId);
  insertEvent.run("FinFlow Client Review Call", isoDateOffset(5), "16:30", "client", "Walk through launch campaign cuts and thumbnail selects.", rohanId);

  // HR Documents (clearly labeled demo templates, no fabricated policies)
  const insertHrDoc = db.prepare(
    `INSERT INTO hr_documents (title, category, description, access_level, file_url, version, uploaded_by, is_demo)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
  );
  const doc1 = Number(
    insertHrDoc.run(
      "Studio Onboarding Checklist (Demo Template)",
      "Onboarding",
      "Standard workstation setup, NAS access, and portal orientation steps for new team members.",
      "all",
      "https://drive.google.com/demo-onboarding-template",
      "1.0",
      adminId
    ).lastInsertRowid
  );
  insertHrDoc.run(
    "Video Delivery & Export Guidelines (Demo Template)",
    "Guidelines",
    "Naming conventions, loudness targets, and folder routing for client exports.",
    "all",
    "https://drive.google.com/demo-delivery-guidelines",
    "1.2",
    rohanId
  );
  insertHrDoc.run(
    "Management Review & HR Reference Template",
    "Management",
    "Internal management reference template restricted to Admin accounts.",
    "manager_only",
    "https://drive.google.com/demo-manager-ref",
    "1.0",
    adminId
  );
  db.prepare(`INSERT OR IGNORE INTO hr_document_acknowledgements (document_id, user_id) VALUES (?, ?)`).run(doc1, nehaId);

  // Team Communication Channels & Messages (demo)
  const insertChannel = db.prepare(
    `INSERT INTO channels (slug, name, description, project_id, is_demo) VALUES (?, ?, ?, ?, 1)`
  );
  const chGeneral = Number(insertChannel.run("general", "#general", "Studio-wide daily coordination and quick updates", null).lastInsertRowid);
  const chEditors = Number(insertChannel.run("video-editors", "#video-editors", "Cuts, LUTs, audio stems, and render queues", null).lastInsertRowid);
  const chFinflow = Number(insertChannel.run("finflow-launch", "#finflow-launch", "FinFlow SaaS Launch Campaign project channel", p1).lastInsertRowid);

  const insertMsg = db.prepare(
    `INSERT INTO channel_messages (channel_id, user_id, body, attachment_label, attachment_url, is_demo)
     VALUES (?, ?, ?, ?, ?, 1)`
  );
  insertMsg.run(chGeneral, adminId, "Morning team! Please keep task statuses updated on the Task Board before 6 PM.", "", "");
  insertMsg.run(chEditors, rohanId, "@Vikram @Kabir Please make sure all FinFlow masters use the updated lower-third template.", "Lower Thirds v2 Pack", "https://drive.google.com/demo-lower-thirds");
  insertMsg.run(chFinflow, nehaId, "Uploaded the 3 thumbnail variants for Episode 1 — ready for review.", "FinFlow Thumbnails PNG", "https://drive.google.com/demo-thumbnails");

  // File Management (cloud storage links + version history)
  const insertFile = db.prepare(
    `INSERT INTO managed_files (folder, name, file_type, storage_url, project_id, access_level, uploaded_by, size_label, is_demo)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`
  );
  const f1 = Number(insertFile.run("Video exports", "FinFlow_Launch_Reels_Batch_v2.mp4", "video", "https://storage.example.test/finflow-reels-v2.mp4", p1, "all", kabirId, "412 MB").lastInsertRowid);
  const f2 = Number(insertFile.run("Graphics", "FinFlow_Thumbnails_Set_v1.fig", "design", "https://figma.com/file/demo-finflow-thumbs", p1, "all", nehaId, "28 MB").lastInsertRowid);
  const f3 = Number(insertFile.run("Scripts", "Apex_Doc_Ep1_Script_Final.pdf", "document", "https://docs.google.com/demo-apex-script", p2, "all", rohanId, "1.4 MB").lastInsertRowid);
  insertFile.run("Company documents", "Studio_Asset_Checklist_Admin.pdf", "document", "https://docs.google.com/demo-admin-checklist", p3, "manager_only", adminId, "620 KB");

  const insertVer = db.prepare(
    `INSERT INTO file_versions (file_id, version_label, storage_url, notes, uploaded_by) VALUES (?, ?, ?, ?, ?)`
  );
  insertVer.run(f1, "v1.0", "https://storage.example.test/finflow-reels-v1.mp4", "Initial rough export", kabirId);
  insertVer.run(f1, "v2.0", "https://storage.example.test/finflow-reels-v2.mp4", "Added kinetic captions and audio balance", kabirId);
  insertVer.run(f2, "v1.0", "https://figma.com/file/demo-finflow-thumbs", "First 3 high-contrast concepts", nehaId);
  insertVer.run(f3, "v1.0", "https://docs.google.com/demo-apex-script", "Approved narrative script", rohanId);

  logAudit(db, adminId, "demo.seed", "system", "all", { note: "Seeded 12-person development demo dataset" });

  return { seeded: true, count: team.length };
}

// Allow running via `npm run seed`
const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/"));
if (isMain || process.argv.includes("--run")) {
  const db = createDatabase();
  const force = process.argv.includes("--force");
  const result = seedDemoData(db, force);
  console.log("Seed result:", result);
  db.close();
}
