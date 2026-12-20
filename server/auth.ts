import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { NextFunction, Request, Response } from "express";

export const SESSION_COOKIE_NAME = "gs_session";
const SESSION_TTL_DAYS = 7;

export interface AuthenticatedUser {
  id: number;
  email: string;
  roleSlug: "admin" | "manager" | "employee";
  roleName: string;
  isActive: boolean;
  isDemo: boolean;
  permissions: Set<string>;
  profile: {
    id: number;
    employeeCode: string;
    fullName: string;
    designation: string;
    departmentId: number | null;
    departmentName: string;
    avatarUrl: string;
    employmentStatus: string;
  };
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      sessionToken?: string;
    }
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuffer = Buffer.from(keyHex, "hex");
  const derived = crypto.scryptSync(password, salt, 64);
  if (keyBuffer.length !== derived.length) return false;
  return crypto.timingSafeEqual(keyBuffer, derived);
}

export function hashToken(token: string): string {
  const secret = process.env.SESSION_SECRET || "grow-socialee-dev-secret-key";
  return crypto.createHmac("sha256", secret).update(token).digest("hex");
}

export function createSession(
  db: DatabaseSync,
  userId: number,
  userAgent = ""
): { token: string; expiresAt: string } {
  const token = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
  db.prepare(
    `INSERT INTO sessions (user_id, token_hash, expires_at, user_agent) VALUES (?, ?, ?, ?)`
  ).run(userId, tokenHash, expiresAt, userAgent.slice(0, 250));
  return { token, expiresAt };
}

export function revokeSession(db: DatabaseSync, token: string): void {
  const tokenHash = hashToken(token);
  db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(tokenHash);
}

export function loadUserById(db: DatabaseSync, userId: number): AuthenticatedUser | null {
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.is_active, u.is_demo,
              r.id as role_id, r.slug as role_slug, r.name as role_name,
              ep.id as profile_id, ep.employee_code, ep.full_name, ep.designation,
              ep.department_id, COALESCE(d.name, 'Unassigned') as department_name,
              ep.avatar_url, ep.employment_status
       FROM users u
       JOIN roles r ON r.id = u.role_id
       LEFT JOIN employee_profiles ep ON ep.user_id = u.id
       LEFT JOIN departments d ON d.id = ep.department_id
       WHERE u.id = ?`
    )
    .get(userId) as
    | {
        id: number;
        email: string;
        is_active: number;
        is_demo: number;
        role_id: number;
        role_slug: "admin" | "manager" | "employee";
        role_name: string;
        profile_id: number;
        employee_code: string;
        full_name: string;
        designation: string;
        department_id: number | null;
        department_name: string;
        avatar_url: string;
        employment_status: string;
      }
    | undefined;

  if (!row || row.is_active !== 1) return null;

  const permRows = db
    .prepare(
      `SELECT p.key
       FROM role_permissions rp
       JOIN permissions p ON p.id = rp.permission_id
       WHERE rp.role_id = ?`
    )
    .all(row.role_id) as Array<{ key: string }>;

  return {
    id: row.id,
    email: row.email,
    roleSlug: row.role_slug,
    roleName: row.role_name,
    isActive: row.is_active === 1,
    isDemo: row.is_demo === 1,
    permissions: new Set(permRows.map((p) => p.key)),
    profile: {
      id: row.profile_id,
      employeeCode: row.employee_code || `GS-${String(row.id).padStart(3, "0")}`,
      fullName: row.full_name || row.email,
      designation: row.designation || row.role_name,
      departmentId: row.department_id,
      departmentName: row.department_name,
      avatarUrl: row.avatar_url || "",
      employmentStatus: row.employment_status || "active",
    },
  };
}

export function attachSession(db: DatabaseSync) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const cookieToken = req.cookies?.[SESSION_COOKIE_NAME];
    const authHeader = req.headers.authorization;
    const bearerToken = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : undefined;
    const token = cookieToken || bearerToken;

    if (!token) {
      next();
      return;
    }

    const tokenHash = hashToken(token);
    const sessionRow = db
      .prepare(`SELECT user_id, expires_at FROM sessions WHERE token_hash = ?`)
      .get(tokenHash) as { user_id: number; expires_at: string } | undefined;

    if (!sessionRow) {
      next();
      return;
    }

    if (new Date(sessionRow.expires_at).getTime() <= Date.now()) {
      db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(tokenHash);
      next();
      return;
    }

    const user = loadUserById(db, sessionRow.user_id);
    if (user) {
      req.user = user;
      req.sessionToken = token;
    }
    next();
  };
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }
  next();
}

export function requirePermission(permissionKey: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }
    if (!req.user.permissions.has(permissionKey)) {
      res.status(403).json({ error: "Insufficient permissions for this action" });
      return;
    }
    next();
  };
}

export function setSessionCookie(res: Response, token: string, expiresAt: string): void {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    expires: new Date(expiresAt),
    path: "/",
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
  });
}
