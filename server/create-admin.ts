import { createDatabase, logAudit } from "./db.js";
import { hashPassword } from "./auth.js";

/**
 * Production bootstrap CLI to create the initial Admin account without demo data.
 * Usage: npm.cmd run create-admin -- --email admin@growsocialee.com --name "Umesh Baraiya" --password "StrongPassword#2026"
 */
function parseArg(flag: string): string {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && process.argv[idx + 1]) {
    return process.argv[idx + 1].trim();
  }
  return "";
}

const email = (parseArg("--email") || process.env.ADMIN_EMAIL || "").toLowerCase();
const fullName = parseArg("--name") || process.env.ADMIN_NAME || "Umesh Baraiya";
const password = parseArg("--password") || process.env.ADMIN_PASSWORD || "";
const designation = parseArg("--designation") || "Founder & Operations Manager";

if (!email || !password || password.length < 8) {
  console.error(
    "Usage: npm.cmd run create-admin -- --email <email> --name <fullName> --password <min-8-chars>"
  );
  process.exit(1);
}

const db = createDatabase();

const existing = db.prepare(`SELECT id FROM users WHERE LOWER(email) = ?`).get(email);
if (existing) {
  console.error(`Account with email ${email} already exists.`);
  db.close();
  process.exit(1);
}

const adminRole = db.prepare(`SELECT id FROM roles WHERE slug = 'admin'`).get() as
  | { id: number }
  | undefined;
const mgmtDept = db.prepare(`SELECT id FROM departments WHERE name = 'Management'`).get() as
  | { id: number }
  | undefined;

if (!adminRole) {
  console.error("Admin role missing from database taxonomy.");
  db.close();
  process.exit(1);
}

const countRow = db.prepare(`SELECT COUNT(*) as cnt FROM employee_profiles`).get() as { cnt: number };
const code = `GS-${String(countRow.cnt + 1).padStart(3, "0")}`;

const res = db
  .prepare(`INSERT INTO users (email, password_hash, role_id, is_active, is_demo) VALUES (?, ?, ?, 1, 0)`)
  .run(email, hashPassword(password), adminRole.id);
const userId = Number(res.lastInsertRowid);

db.prepare(
  `INSERT INTO employee_profiles (
    user_id, employee_code, full_name, designation, department_id,
    joining_date, work_email, employment_status, is_demo
  ) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', 0)`
).run(
  userId,
  code,
  fullName,
  designation,
  mgmtDept?.id ?? null,
  new Date().toISOString().slice(0, 10),
  email
);

logAudit(db, userId, "admin.bootstrapped", "user", userId, { email, code });
console.log(`Created production Admin user: ${fullName} <${email}> (${code})`);
db.close();
