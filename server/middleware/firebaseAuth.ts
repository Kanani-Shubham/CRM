import type { NextFunction, Request, Response } from "express";
import type { DecodedIdToken } from "firebase-admin/auth";
import type { Firestore } from "firebase-admin/firestore";
import type { FirebaseAdminServices } from "../firebase/admin.js";
import { COLLECTIONS, getDocsByIds } from "../firebase/firestore.js";
import { getRolePermissions } from "../firebase/taxonomy.js";

export type RoleSlug = "admin" | "manager" | "employee";
export type AccountStatus = "pending" | "approved" | "rejected" | "disabled";

export interface AuthenticatedUser {
  id: string; // Firebase UID
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  roleSlug: RoleSlug;
  roleName: string;
  accountStatus: AccountStatus;
  emailVerified: boolean;
  authProviders: string[];
  permissions: Set<string>;
  profile: {
    id: string;
    employeeCode: string;
    fullName: string;
    designation: string;
    departmentId: string | null;
    departmentName: string;
    avatarUrl: string;
    employmentStatus: string;
  };
}

declare global {
  namespace Express {
    interface Request {
      firebaseToken?: DecodedIdToken;
      user?: AuthenticatedUser;
      authErrorCode?: string;
    }
  }
}

export async function loadAuthenticatedUser(
  db: Firestore,
  uid: string,
  tokenEmailVerified: boolean
): Promise<AuthenticatedUser | null> {
  const userSnap = await db.collection(COLLECTIONS.users).doc(uid).get();
  if (!userSnap.exists) return null;

  const u = userSnap.data() || {};
  const roleSlug = (u.roleSlug || "employee") as RoleSlug;
  const accountStatus = (u.accountStatus || "pending") as AccountStatus;

  const [roleSnap, profileSnap, permissions] = await Promise.all([
    db.collection(COLLECTIONS.roles).doc(roleSlug).get(),
    db.collection(COLLECTIONS.employeeProfiles).doc(uid).get(),
    accountStatus === "approved" ? getRolePermissions(db, roleSlug) : Promise.resolve(new Set<string>()),
  ]);

  const roleName = String(roleSnap.data()?.name || roleSlug);
  const p = profileSnap.exists ? profileSnap.data() || {} : {};
  const departmentId = typeof p.departmentId === "string" && p.departmentId ? p.departmentId : null;
  let departmentName = "Unassigned";
  if (departmentId) {
    const deptMap = await getDocsByIds(db, COLLECTIONS.departments, [departmentId]);
    const dept = deptMap.get(departmentId);
    if (dept?.name) departmentName = String(dept.name);
  }

  return {
    id: uid,
    uid,
    email: String(u.email || "").toLowerCase(),
    displayName: String(u.displayName || p.fullName || u.email || ""),
    photoURL: String(u.photoURL || p.avatarUrl || ""),
    roleSlug,
    roleName,
    accountStatus,
    emailVerified: Boolean(tokenEmailVerified || u.emailVerified),
    authProviders: Array.isArray(u.authProviders) ? u.authProviders.map(String) : [],
    permissions,
    profile: {
      id: uid,
      employeeCode: String(p.employeeCode || ""),
      fullName: String(p.fullName || u.displayName || u.email || ""),
      designation: String(p.designation || roleName),
      departmentId,
      departmentName,
      avatarUrl: String(p.avatarUrl || u.photoURL || ""),
      employmentStatus: String(p.employmentStatus || "active"),
    },
  };
}

/**
 * Verifies Firebase ID token from Authorization: Bearer <idToken> header.
 * Never trusts client-provided roles, user IDs, or cookies from the legacy SQLite system.
 */
export function attachFirebaseAuth(services: FirebaseAdminServices) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

    if (!token) {
      next();
      return;
    }

    try {
      // Check token revocation in production; in emulator checkRevoked is also supported.
      const decoded = await services.auth.verifyIdToken(token, !services.useEmulator);
      req.firebaseToken = decoded;
      const loaded = await loadAuthenticatedUser(
        services.db,
        decoded.uid,
        Boolean(decoded.email_verified)
      );
      if (loaded) {
        req.user = loaded;
      }
    } catch (err) {
      const code = (err as { code?: string })?.code || "auth/invalid-token";
      req.authErrorCode = code;
    }
    next();
  };
}

/**
 * Requires a valid verified Firebase Auth identity token (used for registration sync, /me, resend).
 */
export function requireFirebaseIdentity(req: Request, res: Response, next: NextFunction): void {
  if (!req.firebaseToken) {
    if (req.authErrorCode === "auth/user-disabled") {
      res.status(403).json({
        error: "Your account has been disabled. Contact an administrator.",
        code: "account/disabled",
      });
      return;
    }
    const isExpired = req.authErrorCode === "auth/id-token-expired";
    const isRevoked = req.authErrorCode === "auth/id-token-revoked";
    res.status(401).json({
      error: isExpired
        ? "Your session expired. Please sign in again."
        : isRevoked
          ? "Your session was revoked. Please sign in again."
          : "Authentication required.",
      code: req.authErrorCode || "auth/unauthenticated",
    });
    return;
  }
  next();
}

/**
 * Requires a valid Firebase ID token, verified email, and approved internal account.
 */
export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!req.firebaseToken) {
    if (req.authErrorCode === "auth/user-disabled") {
      res.status(403).json({
        error: "Your account has been disabled. Contact an administrator.",
        code: "account/disabled",
      });
      return;
    }
    const isExpired = req.authErrorCode === "auth/id-token-expired";
    const isRevoked = req.authErrorCode === "auth/id-token-revoked";
    res.status(401).json({
      error: isExpired
        ? "Your session expired. Please sign in again."
        : isRevoked
          ? "Your session was revoked. Please sign in again."
          : "Authentication required.",
      code: req.authErrorCode || "auth/unauthenticated",
    });
    return;
  }

  if (!req.user) {
    res.status(403).json({
      error: "Account profile is not initialized. Please complete registration.",
      code: "account/missing-profile",
    });
    return;
  }

  if (req.user.accountStatus === "disabled") {
    res.status(403).json({
      error: "Your account has been disabled. Contact an administrator.",
      code: "account/disabled",
    });
    return;
  }

  if (req.user.accountStatus === "rejected") {
    res.status(403).json({
      error: "Your access request was declined by an administrator.",
      code: "account/rejected",
    });
    return;
  }

  if (!req.firebaseToken.email_verified) {
    res.status(403).json({
      error: "Please verify your email address before accessing the portal.",
      code: "auth/email-not-verified",
    });
    return;
  }

  if (req.user.accountStatus !== "approved") {
    res.status(403).json({
      error: "Your account is pending administrator approval.",
      code: "account/pending-approval",
    });
    return;
  }

  next();
}

export function requirePermission(permissionKey: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    requireAuth(req, res, () => {
      if (!req.user!.permissions.has(permissionKey)) {
        res.status(403).json({ error: "Insufficient permissions for this action." });
        return;
      }
      next();
    });
  };
}
