import { Router } from "express";
import type { FirebaseAdminServices } from "../firebase/admin.js";
import { logAudit } from "../firebase/audit.js";
import { COLLECTIONS, nextEmployeeCode, serverTimestamp } from "../firebase/firestore.js";
import { createNotification } from "../firebase/notifications.js";
import { loadAuthenticatedUser, requireAuth, requireFirebaseIdentity, type RoleSlug } from "../middleware/firebaseAuth.js";

function extractProvidersFromToken(token: Record<string, unknown>, authProviders?: string[]): string[] {
  const set = new Set<string>(authProviders || []);
  const fb = token.firebase as { sign_in_provider?: string } | undefined;
  if (fb?.sign_in_provider) set.add(fb.sign_in_provider);
  return Array.from(set);
}

async function serializeUserPayload(services: FirebaseAdminServices, uid: string, emailVerified: boolean) {
  const user = await loadAuthenticatedUser(services.db, uid, emailVerified);
  if (!user) return null;
  return {
    id: user.id,
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    photoURL: user.photoURL,
    roleSlug: user.roleSlug,
    roleName: user.roleName,
    accountStatus: user.accountStatus,
    emailVerified: user.emailVerified,
    authProviders: user.authProviders,
    permissions: Array.from(user.permissions),
    profile: user.profile,
  };
}

/**
 * Checks if a verified email matches an active pending invitation and claims it atomically.
 */
async function tryClaimInvitation(
  services: FirebaseAdminServices,
  uid: string,
  email: string,
  displayName: string,
  photoURL: string,
  authProviders: string[]
): Promise<boolean> {
  const db = services.db;
  const invSnap = await db
    .collection(COLLECTIONS.invitations)
    .where("email", "==", email)
    .where("status", "==", "pending")
    .limit(1)
    .get();

  if (invSnap.empty) return false;
  const invDoc = invSnap.docs[0]!;
  const inv = invDoc.data() || {};
  const expiresAt = inv.expiresAt?.toDate ? inv.expiresAt.toDate().getTime() : null;
  if (expiresAt && expiresAt < Date.now()) {
    await invDoc.ref.update({ status: "expired", updatedAt: serverTimestamp() });
    return false;
  }

  const roleSlug: RoleSlug =
    inv.roleSlug === "admin" || inv.roleSlug === "manager" ? inv.roleSlug : "employee";
  const employeeCode =
    typeof inv.employeeCode === "string" && inv.employeeCode.trim()
      ? inv.employeeCode.trim().toUpperCase()
      : await nextEmployeeCode(db);

  await db.runTransaction(async (tx) => {
    const freshInv = await tx.get(invDoc.ref);
    if (!freshInv.exists || freshInv.data()?.status !== "pending") {
      return;
    }
    tx.set(
      db.collection(COLLECTIONS.users).doc(uid),
      {
        uid,
        email,
        displayName,
        photoURL,
        roleSlug,
        accountStatus: "approved",
        emailVerified: true,
        authProviders,
        approvedBy: inv.invitedBy || null,
        approvedAt: serverTimestamp(),
        lastLoginAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdAt: serverTimestamp(),
      },
      { merge: true }
    );
    tx.set(
      db.collection(COLLECTIONS.employeeProfiles).doc(uid),
      {
        userId: uid,
        employeeCode,
        fullName: String(inv.fullName || displayName || email.split("@")[0]),
        designation: String(inv.designation || "Team Member"),
        departmentId: typeof inv.departmentId === "string" ? inv.departmentId : null,
        managerId: typeof inv.managerId === "string" ? inv.managerId : null,
        joiningDate: String(inv.joiningDate || new Date().toISOString().slice(0, 10)),
        workEmail: email,
        phone: String(inv.phone || ""),
        personalEmail: "",
        emergencyContact: "",
        address: "",
        dateOfBirth: "",
        skills: Array.isArray(inv.skills) ? inv.skills : [],
        avatarUrl: photoURL,
        bio: "",
        employmentStatus: "active",
        hrNotes: "",
        updatedAt: serverTimestamp(),
        createdAt: serverTimestamp(),
      },
      { merge: true }
    );
    tx.set(
      db.collection(COLLECTIONS.userPreferences).doc(uid),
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
    tx.update(invDoc.ref, {
      status: "accepted",
      acceptedByUid: uid,
      acceptedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  await services.auth.setCustomUserClaims(uid, { roleSlug, accountStatus: "approved" });
  await logAudit(db, uid, "invitation.accepted", "invitation", invDoc.id, { email, roleSlug, employeeCode });
  await createNotification(db, {
    userId: uid,
    type: "welcome",
    title: "Welcome to Grow Socialee",
    body: "Your invited employee account is now active.",
    link: "/profile",
    emailEventType: "welcome",
    emailIdempotencyKey: `welcome:${uid}`,
  });
  return true;
}

export function createAuthRouter(services: FirebaseAdminServices): Router {
  const router = Router();
  const { db, auth } = services;

  // Current authentication & account approval state
  router.get("/me", async (req, res) => {
    if (!req.firebaseToken) {
      res.json({
        user: null,
        authState: "unauthenticated",
        errorCode: req.authErrorCode || null,
      });
      return;
    }

    const uid = req.firebaseToken.uid;
    const email = String(req.firebaseToken.email || "").trim().toLowerCase();
    const emailVerified = Boolean(req.firebaseToken.email_verified);

    let userSnap = await db.collection(COLLECTIONS.users).doc(uid).get();

    // If user verified their email after signing up and matches a pending invitation, auto-apply it.
    if (emailVerified && email) {
      const currentStatus = userSnap.data()?.accountStatus;
      if (!userSnap.exists || currentStatus === "pending") {
        const fbRecord = await auth.getUser(uid);
        const providers = Array.from(
          new Set([
            ...extractProvidersFromToken(req.firebaseToken as unknown as Record<string, unknown>),
            ...fbRecord.providerData.map((p) => p.providerId),
          ])
        );
        const claimed = await tryClaimInvitation(
          services,
          uid,
          email,
          fbRecord.displayName || String(req.firebaseToken.name || email.split("@")[0]),
          fbRecord.photoURL || String(req.firebaseToken.picture || ""),
          providers
        );
        if (claimed) {
          userSnap = await db.collection(COLLECTIONS.users).doc(uid).get();
        } else if (userSnap.exists && currentStatus === "pending") {
          // Promote previously pending signups automatically once email is verified (no admin approval required).
          const profRef = db.collection(COLLECTIONS.employeeProfiles).doc(uid);
          const profSnap = await profRef.get();
          const existingCode = String(profSnap.data()?.employeeCode || "").trim();
          const employeeCode = existingCode || (await nextEmployeeCode(db));
          const batch = db.batch();
          batch.update(userSnap.ref, {
            accountStatus: "approved",
            emailVerified: true,
            approvedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          batch.set(
            profRef,
            {
              employeeCode,
              designation:
                profSnap.data()?.designation === "Pending Assignment"
                  ? "Team Member"
                  : String(profSnap.data()?.designation || "Team Member"),
              employmentStatus: "active",
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
          await batch.commit();
          const roleSlug = (userSnap.data()?.roleSlug || "employee") as RoleSlug;
          await auth.setCustomUserClaims(uid, { roleSlug, accountStatus: "approved" });
          userSnap = await db.collection(COLLECTIONS.users).doc(uid).get();
        }
      }
    }

    if (!userSnap.exists) {
      res.json({
        user: null,
        authState: "needs_profile",
        firebaseIdentity: {
          uid,
          email,
          emailVerified,
          displayName: String(req.firebaseToken.name || ""),
          photoURL: String(req.firebaseToken.picture || ""),
        },
      });
      return;
    }

    // Keep emailVerified synced on user document
    if (emailVerified && userSnap.data()?.emailVerified !== true) {
      await userSnap.ref.update({ emailVerified: true, updatedAt: serverTimestamp() });
    }

    const payload = await serializeUserPayload(services, uid, emailVerified);
    if (!payload) {
      res.json({ user: null, authState: "unauthenticated" });
      return;
    }

    let authState: "approved" | "unverified" | "pending" | "rejected" | "disabled" = "approved";
    if (payload.accountStatus === "disabled") authState = "disabled";
    else if (payload.accountStatus === "rejected") authState = "rejected";
    else if (!emailVerified) authState = "unverified";
    else if (payload.accountStatus !== "approved") authState = "pending";

    res.json({ user: payload, authState });
  });

  // Idempotent registration profile initializer (called after Email signup or Google Sign-In)
  router.post("/register-profile", requireFirebaseIdentity, async (req, res) => {
    const token = req.firebaseToken!;
    const uid = token.uid;
    const email = String(token.email || "").trim().toLowerCase();
    const emailVerified = Boolean(token.email_verified);

    if (!email) {
      res.status(400).json({ error: "A valid email address is required from your authentication provider." });
      return;
    }

    const requestedName =
      typeof req.body?.fullName === "string" ? req.body.fullName.trim().slice(0, 120) : "";

    const fbUser = await auth.getUser(uid);
    const providers = Array.from(
      new Set([
        ...extractProvidersFromToken(token as unknown as Record<string, unknown>),
        ...fbUser.providerData.map((p) => p.providerId),
      ])
    );
    const displayName = requestedName || fbUser.displayName || String(token.name || email.split("@")[0]);
    const photoURL = fbUser.photoURL || String(token.picture || "");

    const existingRef = db.collection(COLLECTIONS.users).doc(uid);
    const existingSnap = await existingRef.get();

    // Prevent creating multiple employee profiles for an existing work email under a different UID
    const duplicateEmailSnap = await db
      .collection(COLLECTIONS.users)
      .where("email", "==", email)
      .limit(2)
      .get();
    const otherUser = duplicateEmailSnap.docs.find((d) => d.id !== uid);
    if (otherUser) {
      res.status(409).json({
        error: "An account with this email already exists. Sign in with your original method to avoid duplicate profiles.",
        code: "account/duplicate-email",
      });
      return;
    }

    if (existingSnap.exists) {
      // Idempotent sync of provider/emailVerified metadata only; never alters role or status unless claiming invite
      const curr = existingSnap.data() || {};
      const mergedProviders = Array.from(
        new Set([...(Array.isArray(curr.authProviders) ? curr.authProviders.map(String) : []), ...providers])
      );
      if (curr.accountStatus === "pending" && emailVerified) {
        const claimed = await tryClaimInvitation(services, uid, email, displayName, photoURL, mergedProviders);
        if (claimed) {
          const payload = await serializeUserPayload(services, uid, true);
          res.json({ user: payload, authState: "approved" });
          return;
        }
        const profRef = db.collection(COLLECTIONS.employeeProfiles).doc(uid);
        const profSnap = await profRef.get();
        const existingCode = String(profSnap.data()?.employeeCode || "").trim();
        const employeeCode = existingCode || (await nextEmployeeCode(db));
        await db.batch()
          .update(existingRef, {
            accountStatus: "approved",
            emailVerified: true,
            authProviders: mergedProviders,
            approvedAt: serverTimestamp(),
            lastLoginAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
          .set(
            profRef,
            {
              employeeCode,
              designation:
                profSnap.data()?.designation === "Pending Assignment"
                  ? "Team Member"
                  : String(profSnap.data()?.designation || "Team Member"),
              employmentStatus: "active",
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          )
          .commit();
        const roleSlug = (curr.roleSlug || "employee") as RoleSlug;
        await auth.setCustomUserClaims(uid, { roleSlug, accountStatus: "approved" });
        const payload = await serializeUserPayload(services, uid, true);
        res.json({ user: payload, authState: "approved" });
        return;
      }
      await existingRef.update({
        emailVerified: Boolean(curr.emailVerified || emailVerified),
        authProviders: mergedProviders,
        lastLoginAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      const payload = await serializeUserPayload(services, uid, emailVerified);
      const authState =
        payload?.accountStatus === "disabled"
          ? "disabled"
          : payload?.accountStatus === "rejected"
            ? "rejected"
            : !emailVerified
              ? "unverified"
              : payload?.accountStatus === "approved"
                ? "approved"
                : "pending";
      res.json({ user: payload, authState });
      return;
    }

    // Check invitation match for brand-new verified identity
    if (emailVerified) {
      const claimed = await tryClaimInvitation(services, uid, email, displayName, photoURL, providers);
      if (claimed) {
        const payload = await serializeUserPayload(services, uid, true);
        res.status(201).json({ user: payload, authState: "approved" });
        return;
      }
    }

    // Self-registration creates an active normal employee account immediately (no admin approval step).
    // Email verification is still enforced before portal access, and roleSlug is ALWAYS "employee".
    const employeeCode = await nextEmployeeCode(db);
    const batch = db.batch();
    batch.set(existingRef, {
      uid,
      email,
      displayName,
      photoURL,
      roleSlug: "employee",
      accountStatus: "approved",
      emailVerified,
      authProviders: providers,
      approvedBy: null,
      approvedAt: serverTimestamp(),
      lastLoginAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(db.collection(COLLECTIONS.employeeProfiles).doc(uid), {
      userId: uid,
      employeeCode,
      fullName: displayName,
      designation: "Team Member",
      departmentId: null,
      managerId: null,
      joiningDate: new Date().toISOString().slice(0, 10),
      workEmail: email,
      phone: "",
      personalEmail: "",
      emergencyContact: "",
      address: "",
      dateOfBirth: "",
      skills: [],
      avatarUrl: photoURL,
      bio: "",
      employmentStatus: "active",
      hrNotes: "",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(db.collection(COLLECTIONS.userPreferences).doc(uid), {
      userId: uid,
      email_notifications: true,
      task_alerts: true,
      leave_alerts: true,
      announcement_alerts: true,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    await auth.setCustomUserClaims(uid, { roleSlug: "employee", accountStatus: "approved" });
    await logAudit(db, uid, "auth.registration_completed", "user", uid, {
      email,
      providers,
      employeeCode,
      emailVerified,
    });

    await createNotification(db, {
      userId: uid,
      type: "welcome",
      title: "Welcome to Grow Socialee",
      body: "Your portal account is ready once your email address is verified.",
      link: "/profile",
      emailEventType: "welcome",
      emailIdempotencyKey: `welcome:${uid}`,
    });

    const payload = await serializeUserPayload(services, uid, emailVerified);
    res.status(201).json({
      user: payload,
      authState: emailVerified ? "approved" : "unverified",
    });
  });

  // Record successful login event and sync provider/verification metadata
  router.post("/record-login", requireFirebaseIdentity, async (req, res) => {
    const uid = req.firebaseToken!.uid;
    const emailVerified = Boolean(req.firebaseToken!.email_verified);
    const userRef = db.collection(COLLECTIONS.users).doc(uid);
    const snap = await userRef.get();
    if (snap.exists) {
      const curr = snap.data() || {};
      const providers = Array.from(
        new Set([
          ...(Array.isArray(curr.authProviders) ? curr.authProviders.map(String) : []),
          ...extractProvidersFromToken(req.firebaseToken as unknown as Record<string, unknown>),
        ])
      );
      await userRef.update({
        lastLoginAt: serverTimestamp(),
        emailVerified: Boolean(curr.emailVerified || emailVerified),
        authProviders: providers,
        updatedAt: serverTimestamp(),
      });
      await logAudit(db, uid, "auth.login", "user", uid, { email: String(curr.email || "") });
    }
    res.json({ ok: true });
  });

  // Sync verified email change from Firebase Auth to Firestore records
  router.post("/sync-email", requireFirebaseIdentity, async (req, res) => {
    const uid = req.firebaseToken!.uid;
    const fbUser = await auth.getUser(uid);
    const email = String(fbUser.email || "").trim().toLowerCase();
    if (!email) {
      res.status(400).json({ error: "No email found on account." });
      return;
    }

    // Prevent linking or overwriting an email that already belongs to another employee profile
    const duplicateSnap = await db
      .collection(COLLECTIONS.users)
      .where("email", "==", email)
      .limit(2)
      .get();
    const otherUser = duplicateSnap.docs.find((d) => d.id !== uid);
    if (otherUser) {
      res.status(409).json({
        error: "That email address is already associated with another portal account.",
        code: "account/duplicate-email",
      });
      return;
    }

    const batch = db.batch();
    batch.update(db.collection(COLLECTIONS.users).doc(uid), {
      email,
      emailVerified: Boolean(fbUser.emailVerified),
      updatedAt: serverTimestamp(),
    });
    batch.update(db.collection(COLLECTIONS.employeeProfiles).doc(uid), {
      workEmail: email,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    await logAudit(db, uid, "auth.email_updated", "user", uid, { email });
    res.json({ ok: true, email, emailVerified: Boolean(fbUser.emailVerified) });
  });

  // Audit logout and optionally revoke refresh tokens across devices
  router.post("/logout", async (req, res) => {
    if (req.firebaseToken) {
      const uid = req.firebaseToken.uid;
      if (req.query.revoke === "1") {
        await auth.revokeRefreshTokens(uid);
      }
      await logAudit(db, uid, "auth.logout", "user", uid);
    }
    res.json({ ok: true });
  });

  router.post("/revoke-sessions", requireAuth, async (req, res) => {
    await auth.revokeRefreshTokens(req.user!.uid);
    await logAudit(db, req.user!.uid, "auth.sessions_revoked", "user", req.user!.uid);
    res.json({ ok: true });
  });

  return router;
}
