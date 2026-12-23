import {
  applyActionCode,
  browserLocalPersistence,
  browserSessionPersistence,
  confirmPasswordReset,
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  getRedirectResult,
  onIdTokenChanged,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updatePassword,
  updateProfile,
  verifyBeforeUpdateEmail,
  verifyPasswordResetCode,
  type User as FirebaseUser,
} from "firebase/auth";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { apiRequest, setAuthTokenGetter } from "@/lib/api";
import { getFirebaseClient, getFirebaseErrorMessage } from "@/lib/firebase";
import type { AuthState, AuthUser } from "@/types/portal";

interface MeResponse {
  user: AuthUser | null;
  authState: AuthState;
}

interface AuthContextValue {
  firebaseUser: FirebaseUser | null;
  user: AuthUser | null;
  authState: AuthState;
  loading: boolean;
  configError: string;
  hasPermission: (key: string) => boolean;
  refreshUser: (forceToken?: boolean) => Promise<MeResponse | null>;
  signInWithEmail: (email: string, password: string, rememberMe: boolean) => Promise<AuthState>;
  signUpWithEmail: (
    fullName: string,
    email: string,
    password: string
  ) => Promise<{ authState: AuthState; verificationEmailSent: boolean; verificationError?: string }>;
  signInWithGoogle: (rememberMe: boolean) => Promise<AuthState | "redirect">;
  resendVerificationEmail: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  verifyResetCode: (oobCode: string) => Promise<string>;
  confirmReset: (oobCode: string, newPassword: string) => Promise<void>;
  verifyEmailCode: (oobCode: string) => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  changeEmail: (currentPassword: string, newEmail: string) => Promise<void>;
  logout: (revokeAllDevices?: boolean) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const AUTH_ACTION_URL_FALLBACK_CODES = new Set([
  "auth/unauthorized-continue-uri",
  "auth/invalid-continue-uri",
  "auth/missing-continue-uri",
]);

async function runWithContinueUrlFallback(
  fnWithUrl: () => Promise<void>,
  fnDefault: () => Promise<void>
): Promise<void> {
  try {
    await fnWithUrl();
  } catch (err) {
    const code = (err as { code?: string })?.code || "";
    if (AUTH_ACTION_URL_FALLBACK_CODES.has(code)) {
      await fnDefault();
      return;
    }
    throw err;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authState, setAuthState] = useState<AuthState>("loading");
  const [configError, setConfigError] = useState("");

  const syncMe = useCallback(async (fbUser: FirebaseUser | null, forceToken = false): Promise<MeResponse | null> => {
    if (!fbUser) {
      setUser(null);
      setAuthState("unauthenticated");
      return { user: null, authState: "unauthenticated" };
    }
    try {
      if (forceToken) {
        await fbUser.reload();
        await fbUser.getIdToken(true);
      }
      const data = await apiRequest<MeResponse>("/api/auth/me");
      if (data.authState === "needs_profile") {
        // Complete idempotent profile initialization (e.g. after Google redirect sign-in)
        const registered = await apiRequest<MeResponse>("/api/auth/register-profile", {
          method: "POST",
          body: JSON.stringify({ fullName: fbUser.displayName || "" }),
        });
        setUser(registered.user);
        setAuthState(registered.authState);
        return registered;
      }
      // If the user updated their email via Firebase verifyBeforeUpdateEmail, keep Firestore in sync
      if (
        data.user &&
        fbUser.email &&
        data.user.email.toLowerCase() !== fbUser.email.toLowerCase()
      ) {
        const synced = await apiRequest<{ ok: boolean; email: string; emailVerified: boolean }>(
          "/api/auth/sync-email",
          { method: "POST" }
        ).catch(() => null);
        if (synced?.ok) {
          const refreshed = await apiRequest<MeResponse>("/api/auth/me");
          setUser(refreshed.user);
          setAuthState(refreshed.authState);
          return refreshed;
        }
      }
      setUser(data.user);
      setAuthState(data.authState);
      return data;
    } catch {
      setUser(null);
      setAuthState("unauthenticated");
      return null;
    }
  }, []);

  useEffect(() => {
    let fb;
    try {
      fb = getFirebaseClient();
    } catch (err) {
      setConfigError(err instanceof Error ? err.message : "Firebase configuration error.");
      setAuthState("unauthenticated");
      return;
    }

    setAuthTokenGetter(async (forceRefresh = false) => {
      const current = fb.auth.currentUser;
      if (!current) return null;
      return current.getIdToken(forceRefresh);
    });

    // Complete Google redirect flow if returning from redirect
    void getRedirectResult(fb.auth).catch(() => {
      // Handled gracefully by auth state listener or UI
    });

    const unsub = onIdTokenChanged(fb.auth, (nextFbUser) => {
      setFirebaseUser(nextFbUser);
      void syncMe(nextFbUser, false);
    });

    return () => {
      unsub();
      setAuthTokenGetter(null);
    };
  }, [syncMe]);

  const refreshUser = useCallback(
    async (forceToken = false) => {
      try {
        const fb = getFirebaseClient();
        return await syncMe(fb.auth.currentUser, forceToken);
      } catch {
        return null;
      }
    },
    [syncMe]
  );

  const signInWithEmail = useCallback(
    async (email: string, password: string, rememberMe: boolean): Promise<AuthState> => {
      const fb = getFirebaseClient();
      try {
        await setPersistence(
          fb.auth,
          rememberMe ? browserLocalPersistence : browserSessionPersistence
        );
        const cred = await signInWithEmailAndPassword(fb.auth, email.trim(), password);
        setFirebaseUser(cred.user);
        const me = await syncMe(cred.user, true);
        if (me?.authState === "approved") {
          await apiRequest("/api/auth/record-login", { method: "POST" }).catch(() => {});
        }
        return me?.authState || "unauthenticated";
      } catch (err) {
        throw new Error(getFirebaseErrorMessage(err));
      }
    },
    [syncMe]
  );

  const signUpWithEmail = useCallback(
    async (
      fullName: string,
      email: string,
      password: string
    ): Promise<{ authState: AuthState; verificationEmailSent: boolean; verificationError?: string }> => {
      const fb = getFirebaseClient();
      try {
        await setPersistence(fb.auth, browserLocalPersistence);
        const cred = await createUserWithEmailAndPassword(fb.auth, email.trim(), password);
        await updateProfile(cred.user, { displayName: fullName.trim() });

        let verificationEmailSent = false;
        let verificationError: string | undefined;
        try {
          await runWithContinueUrlFallback(
            () =>
              sendEmailVerification(cred.user, {
                url: `${window.location.origin}/auth/action`,
              }),
            () => sendEmailVerification(cred.user)
          );
          verificationEmailSent = true;
        } catch (verifyErr) {
          verificationError = getFirebaseErrorMessage(verifyErr);
        }

        await cred.user.getIdToken(true);
        const registered = await apiRequest<MeResponse>("/api/auth/register-profile", {
          method: "POST",
          body: JSON.stringify({ fullName: fullName.trim() }),
        });
        setFirebaseUser(cred.user);
        setUser(registered.user);
        setAuthState(registered.authState);
        return {
          authState: registered.authState,
          verificationEmailSent,
          verificationError,
        };
      } catch (err) {
        throw new Error(getFirebaseErrorMessage(err));
      }
    },
    []
  );

  const signInWithGoogle = useCallback(
    async (rememberMe: boolean): Promise<AuthState | "redirect"> => {
      const fb = getFirebaseClient();
      try {
        await setPersistence(
          fb.auth,
          rememberMe ? browserLocalPersistence : browserSessionPersistence
        );
        const cred = await signInWithPopup(fb.auth, fb.googleProvider);
        await cred.user.getIdToken(true);
        const registered = await apiRequest<MeResponse>("/api/auth/register-profile", {
          method: "POST",
          body: JSON.stringify({ fullName: cred.user.displayName || "" }),
        });
        setFirebaseUser(cred.user);
        setUser(registered.user);
        setAuthState(registered.authState);
        if (registered.authState === "approved") {
          await apiRequest("/api/auth/record-login", { method: "POST" }).catch(() => {});
        }
        return registered.authState;
      } catch (err) {
        const code = (err as { code?: string })?.code;
        if (code === "auth/popup-blocked") {
          await signInWithRedirect(fb.auth, fb.googleProvider);
          return "redirect";
        }
        throw new Error(getFirebaseErrorMessage(err));
      }
    },
    []
  );

  const resendVerificationEmail = useCallback(async () => {
    const fb = getFirebaseClient();
    const curr = fb.auth.currentUser;
    if (!curr) throw new Error("No active account found. Please sign in again.");
    await curr.reload();
    if (curr.emailVerified) {
      await syncMe(curr, true);
      throw new Error("Your email address is already verified.");
    }
    try {
      await runWithContinueUrlFallback(
        () =>
          sendEmailVerification(curr, {
            url: `${window.location.origin}/auth/action`,
          }),
        () => sendEmailVerification(curr)
      );
    } catch (err) {
      throw new Error(getFirebaseErrorMessage(err));
    }
  }, [syncMe]);

  const sendPasswordReset = useCallback(async (email: string) => {
    const fb = getFirebaseClient();
    try {
      await runWithContinueUrlFallback(
        () =>
          sendPasswordResetEmail(fb.auth, email.trim(), {
            url: `${window.location.origin}/auth/action`,
          }),
        () => sendPasswordResetEmail(fb.auth, email.trim())
      );
    } catch (err) {
      throw new Error(getFirebaseErrorMessage(err));
    }
  }, []);

  const verifyResetCode = useCallback(async (oobCode: string) => {
    const fb = getFirebaseClient();
    try {
      return await verifyPasswordResetCode(fb.auth, oobCode);
    } catch (err) {
      throw new Error(getFirebaseErrorMessage(err));
    }
  }, []);

  const confirmReset = useCallback(async (oobCode: string, newPassword: string) => {
    const fb = getFirebaseClient();
    try {
      await confirmPasswordReset(fb.auth, oobCode, newPassword);
    } catch (err) {
      throw new Error(getFirebaseErrorMessage(err));
    }
  }, []);

  const verifyEmailCode = useCallback(
    async (oobCode: string) => {
      const fb = getFirebaseClient();
      try {
        await applyActionCode(fb.auth, oobCode);
        if (fb.auth.currentUser) {
          await syncMe(fb.auth.currentUser, true);
        }
      } catch (err) {
        throw new Error(getFirebaseErrorMessage(err));
      }
    },
    [syncMe]
  );

  const reauthenticate = useCallback(async (currentPassword: string) => {
    const fb = getFirebaseClient();
    const curr = fb.auth.currentUser;
    if (!curr) throw new Error("Not signed in.");
    const hasPasswordProvider = curr.providerData.some((p) => p.providerId === "password");
    if (hasPasswordProvider && curr.email) {
      const credential = EmailAuthProvider.credential(curr.email, currentPassword);
      await reauthenticateWithCredential(curr, credential);
    } else {
      await reauthenticateWithPopup(curr, fb.googleProvider);
    }
  }, []);

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string) => {
      const fb = getFirebaseClient();
      const curr = fb.auth.currentUser;
      if (!curr) throw new Error("Not signed in.");
      try {
        await reauthenticate(currentPassword);
        await updatePassword(curr, newPassword);
      } catch (err) {
        throw new Error(getFirebaseErrorMessage(err));
      }
    },
    [reauthenticate]
  );

  const changeEmail = useCallback(
    async (currentPassword: string, newEmail: string) => {
      const fb = getFirebaseClient();
      const curr = fb.auth.currentUser;
      if (!curr) throw new Error("Not signed in.");
      const normalized = newEmail.trim().toLowerCase();
      if (curr.email && curr.email.toLowerCase() === normalized) {
        throw new Error("New email must be different from your current email address.");
      }
      try {
        await reauthenticate(currentPassword);
        await runWithContinueUrlFallback(
          () =>
            verifyBeforeUpdateEmail(curr, normalized, {
              url: `${window.location.origin}/auth/action`,
            }),
          () => verifyBeforeUpdateEmail(curr, normalized)
        );
      } catch (err) {
        throw new Error(getFirebaseErrorMessage(err));
      }
    },
    [reauthenticate]
  );

  const logout = useCallback(async (revokeAllDevices = false) => {
    const fb = getFirebaseClient();
    try {
      if (fb.auth.currentUser) {
        await apiRequest(`/api/auth/logout${revokeAllDevices ? "?revoke=1" : ""}`, {
          method: "POST",
        }).catch(() => {});
      }
    } finally {
      await signOut(fb.auth);
      setFirebaseUser(null);
      setUser(null);
      setAuthState("unauthenticated");
    }
  }, []);

  const hasPermission = useCallback(
    (key: string) => Boolean(user?.accountStatus === "approved" && user.permissions.includes(key)),
    [user]
  );

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        user,
        authState,
        loading: authState === "loading",
        configError,
        hasPermission,
        refreshUser,
        signInWithEmail,
        signUpWithEmail,
        signInWithGoogle,
        resendVerificationEmail,
        sendPasswordReset,
        verifyResetCode,
        confirmReset,
        verifyEmailCode,
        changePassword,
        changeEmail,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
