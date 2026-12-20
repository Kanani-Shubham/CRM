import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { Router } from "express";
import { z } from "zod";
import {
  clearSessionCookie,
  createSession,
  hashPassword,
  hashToken,
  loadUserById,
  requireAuth,
  revokeSession,
  setSessionCookie,
  verifyPassword,
} from "../auth.js";
import { logAudit } from "../db.js";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8, "New password must be at least 8 characters"),
});

const forgotSchema = z.object({
  email: z.string().email(),
});

const resetSchema = z.object({
  token: z.string().min(10),
  newPassword: z.string().min(8, "New password must be at least 8 characters"),
});

export function createAuthRouter(db: DatabaseSync): Router {
  const router = Router();
  const authAttempts = new Map<string, { count: number; resetAt: number }>();

  const checkRateLimit = (ip: string): boolean => {
    const now = Date.now();
    const entry = authAttempts.get(ip);
    if (!entry || entry.resetAt <= now) {
      authAttempts.set(ip, { count: 1, resetAt: now + 15 * 60 * 1000 });
      return true;
    }
    if (entry.count >= 25) return false;
    entry.count++;
    return true;
  };

  router.post("/login", (req, res) => {
    if (!checkRateLimit(req.ip || "unknown") && process.env.NODE_ENV === "production") {
      res.status(429).json({ error: "Too many login attempts. Please wait 15 minutes." });
      return;
    }
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Please enter a valid email and password." });
      return;
    }

    const email = parsed.data.email.trim().toLowerCase();
    const userRow = db
      .prepare(`SELECT id, password_hash, is_active FROM users WHERE LOWER(email) = ?`)
      .get(email) as { id: number; password_hash: string; is_active: number } | undefined;

    if (!userRow || !verifyPassword(parsed.data.password, userRow.password_hash)) {
      res.status(401).json({ error: "Invalid email or password." });
      return;
    }

    if (userRow.is_active !== 1) {
      res.status(403).json({ error: "Your account has been deactivated. Contact an administrator." });
      return;
    }

    const { token, expiresAt } = createSession(db, userRow.id, req.headers["user-agent"] || "");
    db.prepare(`UPDATE users SET last_login_at = datetime('now') WHERE id = ?`).run(userRow.id);
    setSessionCookie(res, token, expiresAt);

    const user = loadUserById(db, userRow.id);
    logAudit(db, userRow.id, "auth.login", "user", userRow.id, { email });

    res.json({
      user: user
        ? {
            id: user.id,
            email: user.email,
            roleSlug: user.roleSlug,
            roleName: user.roleName,
            isDemo: user.isDemo,
            permissions: Array.from(user.permissions),
            profile: user.profile,
          }
        : null,
    });
  });

  router.post("/logout", (req, res) => {
    if (req.sessionToken) {
      revokeSession(db, req.sessionToken);
    }
    if (req.user) {
      logAudit(db, req.user.id, "auth.logout", "user", req.user.id);
    }
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  router.get("/me", (req, res) => {
    const demoCheck = db.prepare(`SELECT COUNT(*) as cnt FROM users WHERE is_demo = 1`).get() as {
      cnt: number;
    };
    const isDevDemoMode = process.env.NODE_ENV !== "production" && demoCheck.cnt > 0;

    if (!req.user) {
      res.json({ user: null, isDevDemoMode });
      return;
    }

    res.json({
      isDevDemoMode,
      user: {
        id: req.user.id,
        email: req.user.email,
        roleSlug: req.user.roleSlug,
        roleName: req.user.roleName,
        isDemo: req.user.isDemo,
        permissions: Array.from(req.user.permissions),
        profile: req.user.profile,
      },
    });
  });

  router.post("/change-password", requireAuth, (req, res) => {
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid input" });
      return;
    }

    const userRow = db
      .prepare(`SELECT password_hash FROM users WHERE id = ?`)
      .get(req.user!.id) as { password_hash: string } | undefined;

    if (!userRow || !verifyPassword(parsed.data.currentPassword, userRow.password_hash)) {
      res.status(400).json({ error: "Current password is incorrect." });
      return;
    }

    const newHash = hashPassword(parsed.data.newPassword);
    db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
      newHash,
      req.user!.id
    );
    logAudit(db, req.user!.id, "auth.password_changed", "user", req.user!.id);
    res.json({ ok: true, message: "Password updated successfully." });
  });

  router.post("/forgot-password", (req, res) => {
    const parsed = forgotSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Please enter a valid work email." });
      return;
    }

    const email = parsed.data.email.trim().toLowerCase();
    const userRow = db
      .prepare(`SELECT id, is_active FROM users WHERE LOWER(email) = ?`)
      .get(email) as { id: number; is_active: number } | undefined;

    let devResetToken: string | undefined;
    if (userRow && userRow.is_active === 1) {
      const token = crypto.randomBytes(24).toString("hex");
      const tokenHash = hashToken(token);
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
      db.prepare(
        `INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES (?, ?, ?)`
      ).run(userRow.id, tokenHash, expiresAt);
      logAudit(db, userRow.id, "auth.password_reset_requested", "user", userRow.id);
      if (process.env.NODE_ENV !== "production") {
        devResetToken = token;
      }
    }

    res.json({
      ok: true,
      message: "If an active account matches that email, recovery instructions have been generated.",
      ...(devResetToken ? { devResetToken } : {}),
    });
  });

  router.post("/reset-password", (req, res) => {
    const parsed = resetSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid reset request" });
      return;
    }

    const tokenHash = hashToken(parsed.data.token.trim());
    const resetRow = db
      .prepare(
        `SELECT id, user_id, expires_at, used_at FROM password_resets WHERE token_hash = ?`
      )
      .get(tokenHash) as
      | { id: number; user_id: number; expires_at: string; used_at: string | null }
      | undefined;

    if (!resetRow || resetRow.used_at || new Date(resetRow.expires_at).getTime() <= Date.now()) {
      res.status(400).json({ error: "Reset token is invalid or expired." });
      return;
    }

    const newHash = hashPassword(parsed.data.newPassword);
    db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
      newHash,
      resetRow.user_id
    );
    db.prepare(`UPDATE password_resets SET used_at = datetime('now') WHERE id = ?`).run(resetRow.id);
    db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(resetRow.user_id);
    logAudit(db, resetRow.user_id, "auth.password_reset_completed", "user", resetRow.user_id);

    res.json({ ok: true, message: "Password has been reset. You may now sign in." });
  });

  // Development-only demo account directory for testing roles
  router.get("/demo-accounts", (_req, res) => {
    if (process.env.NODE_ENV === "production") {
      res.status(404).json({ error: "Not available in production" });
      return;
    }

    const rows = db
      .prepare(
        `SELECT u.email, r.slug as role_slug, r.name as role_name,
                ep.full_name, ep.designation, d.name as department_name
         FROM users u
         JOIN roles r ON r.id = u.role_id
         JOIN employee_profiles ep ON ep.user_id = u.id
         LEFT JOIN departments d ON d.id = ep.department_id
         WHERE u.is_demo = 1 AND u.is_active = 1
         ORDER BY CASE r.slug WHEN 'admin' THEN 1 WHEN 'manager' THEN 2 ELSE 3 END, ep.id ASC`
      )
      .all();

    res.json({ accounts: rows });
  });

  return router;
}
