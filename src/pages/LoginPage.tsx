import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Lock,
  LogOut,
  Mail,
  RefreshCw,
  ShieldAlert,
  User,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Badge, Button, Card } from "@/components/ui/Primitives";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";

function GoogleIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

export function LoginPage() {
  const {
    firebaseUser,
    user,
    authState,
    configError,
    signInWithEmail,
    signUpWithEmail,
    signInWithGoogle,
    resendVerificationEmail,
    sendPasswordReset,
    verifyResetCode,
    confirmReset,
    verifyEmailCode,
    changeEmail,
    refreshUser,
    logout,
  } = useAuth();
  const { pushToast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [mode, setMode] = useState<"login" | "signup" | "forgot" | "reset">("login");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [confirmEmail, setConfirmEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [resetOobCode, setResetOobCode] = useState("");
  const [resetEmail, setResetEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [statusLoading, setStatusLoading] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [showChangeEmail, setShowChangeEmail] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [confirmNewEmail, setConfirmNewEmail] = useState("");
  const [currentPasswordForEmail, setCurrentPasswordForEmail] = useState("");
  const [changeEmailLoading, setChangeEmailLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  useEffect(() => {
    if (authState === "approved" && user) {
      navigate("/", { replace: true });
    }
  }, [authState, user, navigate]);

  // Handle Firebase email action links (?mode=resetPassword&oobCode=... or ?mode=verifyEmail&oobCode=...)
  useEffect(() => {
    const actionMode = searchParams.get("mode");
    const oobCode = searchParams.get("oobCode");
    if (!actionMode || !oobCode) return;

    if (actionMode === "resetPassword") {
      setSubmitting(true);
      setError("");
      verifyResetCode(oobCode)
        .then((targetEmail) => {
          setResetOobCode(oobCode);
          setResetEmail(targetEmail);
          setMode("reset");
        })
        .catch((err) => {
          setError(err instanceof Error ? err.message : "Reset link is invalid or expired.");
        })
        .finally(() => setSubmitting(false));
    } else if (actionMode === "verifyEmail") {
      setStatusLoading(true);
      setError("");
      verifyEmailCode(oobCode)
        .then(() => {
          setNotice("Your email address has been verified.");
          pushToast("Email verified", "success");
          searchParams.delete("mode");
          searchParams.delete("oobCode");
          setSearchParams(searchParams, { replace: true });
        })
        .catch((err) => {
          setError(err instanceof Error ? err.message : "Verification link is invalid or expired.");
        })
        .finally(() => setStatusLoading(false));
    }
  }, [searchParams, setSearchParams, verifyResetCode, verifyEmailCode, pushToast]);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setNotice("");
    setSubmitting(true);
    try {
      const nextState = await signInWithEmail(email, password, rememberMe);
      if (nextState === "approved") {
        pushToast("Welcome back", "success");
        navigate("/", { replace: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to sign in.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignUp = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setNotice("");
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const normalizedEmail = email.trim().toLowerCase();
    const normalizedConfirmEmail = confirmEmail.trim().toLowerCase();

    if (fullName.trim().length < 2) {
      setError("Please enter your full name.");
      return;
    }
    if (!emailPattern.test(normalizedEmail)) {
      setError("Please enter a valid work email address.");
      return;
    }
    if (!emailPattern.test(normalizedConfirmEmail)) {
      setError("Please enter a valid confirmation email address.");
      return;
    }
    if (normalizedEmail !== normalizedConfirmEmail) {
      setError("Email addresses do not match. Please double-check the spelling.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters long.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setSubmitting(true);
    try {
      const result = await signUpWithEmail(fullName, normalizedEmail, password);
      if (result.verificationEmailSent) {
        setResendCooldown(60);
        setNotice(
          `Firebase Authentication accepted the verification email request for ${normalizedEmail}. Check your inbox and spam folder, then click Refresh Status.`
        );
        pushToast(
          "Verification email requested",
          "info",
          `Check ${normalizedEmail} (including spam) for the verification link.`
        );
      } else {
        setError(
          `Account created, but sending the verification email failed: ${
            result.verificationError || "Please click Resend Verification Email to try again."
          }`
        );
      }
      setPassword("");
      setConfirmPassword("");
      setConfirmEmail("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to create account.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError("");
    setNotice("");
    setGoogleLoading(true);
    try {
      const res = await signInWithGoogle(rememberMe);
      if (res === "approved") {
        pushToast("Signed in with Google", "success");
        navigate("/", { replace: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Google sign-in failed.");
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleForgot = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setNotice("");
    setSubmitting(true);
    try {
      await sendPasswordReset(email);
      setNotice(
        "If an account exists for that email, a password reset link has been sent by Firebase Authentication. Check your inbox and spam folder."
      );
      pushToast("Password reset email sent", "info");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to send reset email.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmReset = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setNotice("");
    if (password.length < 8) {
      setError("New password must be at least 8 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setSubmitting(true);
    try {
      await confirmReset(resetOobCode, password);
      pushToast("Password updated", "success", "Sign in with your new password.");
      setMode("login");
      setEmail(resetEmail);
      setPassword("");
      setConfirmPassword("");
      setResetOobCode("");
      searchParams.delete("mode");
      searchParams.delete("oobCode");
      setSearchParams(searchParams, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Password reset failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    if (resendCooldown > 0) return;
    setError("");
    setNotice("");
    setStatusLoading(true);
    try {
      await resendVerificationEmail();
      setResendCooldown(60);
      const targetEmail = firebaseUser?.email || user?.email || "your email address";
      setNotice(
        `Firebase Authentication accepted the verification email request for ${targetEmail}. Open the link in your inbox (or spam folder), then click Refresh Status.`
      );
      pushToast("Verification email requested", "info");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not resend verification email.");
    } finally {
      setStatusLoading(false);
    }
  };

  const handleChangeEmail = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setNotice("");
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const target = newEmail.trim().toLowerCase();
    const confirmTarget = confirmNewEmail.trim().toLowerCase();
    const hasPasswordProvider = Boolean(
      firebaseUser?.providerData.some((p) => p.providerId === "password")
    );

    if (!emailPattern.test(target)) {
      setError("Please enter a valid new email address.");
      return;
    }
    if (target !== confirmTarget) {
      setError("New email addresses do not match. Please double-check the spelling.");
      return;
    }
    if (hasPasswordProvider && !currentPasswordForEmail) {
      setError("Please enter your current password to confirm this email change.");
      return;
    }
    setChangeEmailLoading(true);
    try {
      await changeEmail(currentPasswordForEmail, target);
      setResendCooldown(60);
      setShowChangeEmail(false);
      setNewEmail("");
      setConfirmNewEmail("");
      setCurrentPasswordForEmail("");
      setNotice(
        `Firebase Authentication accepted a verification email request to ${target}. Open that link in your inbox to confirm and update your account email, then click "I've Verified — Refresh Status".`
      );
      pushToast("Verification link requested for new email", "info", `Check ${target}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update email address.");
    } finally {
      setChangeEmailLoading(false);
    }
  };

  const handleRefreshStatus = async () => {
    setError("");
    setNotice("");
    setStatusLoading(true);
    try {
      const me = await refreshUser(true);
      if (me?.authState === "approved") {
        pushToast("Email verified — welcome!", "success");
        navigate("/", { replace: true });
      } else if (me?.authState === "unverified") {
        setError("Email is not verified yet. Please click the verification link in your inbox.");
      } else if (me?.authState === "pending") {
        setNotice("Your account is still being activated. Please try refreshing again.");
      }
    } finally {
      setStatusLoading(false);
    }
  };

  const showGateScreen =
    authState === "unverified" ||
    authState === "pending" ||
    authState === "rejected" ||
    authState === "disabled";

  return (
    <div className="min-h-screen text-[var(--gs-text)] flex flex-col lg:flex-row lg:p-5 lg:gap-5">
      {/* Left Brand Panel */}
      <div className="lg:w-[44%] lg:rounded-2xl border border-[var(--gs-border)] bg-[var(--gs-sidebar)] backdrop-blur-md text-[var(--gs-text)] p-8 sm:p-12 flex flex-col justify-between shadow-[0_2px_10px_rgba(15,23,42,0.04)]">
        <div>
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--gs-forest)] text-white font-bold tracking-tight">
              GS
            </div>
            <div>
              <p className="text-[17px] font-semibold tracking-tight">Grow Socialee</p>
              <p className="text-[12.5px] text-[var(--gs-muted)]">
                Internal Office Management Portal
              </p>
            </div>
          </div>

          <div className="mt-14 max-w-md">
            <Badge tone="sage">Internal Operating System</Badge>
            <h1 className="mt-5 text-[32px] sm:text-[36px] font-semibold leading-tight tracking-tight">
              One workspace. Every workflow.
            </h1>
            <p className="mt-4 text-[15px] leading-relaxed text-[var(--gs-muted)]">
              Centralize daily check-ins, creative production tasks, team directory, and
              company updates in one calm, permission-enforced studio workspace.
            </p>
          </div>
        </div>

        <div className="mt-12 grid grid-cols-3 gap-3 border-t border-[var(--gs-hairline)] pt-6 text-[12.5px]">
          <div>
            <p className="font-semibold">Role-Scoped</p>
            <p className="mt-0.5 text-[var(--gs-muted)]">Server-enforced RBAC</p>
          </div>
          <div>
            <p className="font-semibold">Server Time</p>
            <p className="mt-0.5 text-[var(--gs-muted)]">Trusted attendance logs</p>
          </div>
          <div>
            <p className="font-semibold">Creative Ops</p>
            <p className="mt-0.5 text-[var(--gs-muted)]">Built for 12+ team workflows</p>
          </div>
        </div>
      </div>

      {/* Right Auth Panel */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-md space-y-6">
          <Card variant="glass" className="p-7">
            {configError && (
              <div className="mb-4 rounded-xl border border-[var(--gs-error)]/30 bg-[var(--gs-error)]/10 px-3.5 py-2.5 text-[13px] text-[var(--gs-error)]">
                {configError}
              </div>
            )}

            {error && (
              <div className="mb-4 rounded-xl border border-[var(--gs-error)]/30 bg-[var(--gs-error)]/10 px-3.5 py-2.5 text-[13px] text-[var(--gs-error)]">
                {error}
              </div>
            )}

            {notice && (
              <div className="mb-4 rounded-xl border border-[var(--gs-forest)]/30 bg-[var(--gs-sage-soft)] px-3.5 py-2.5 text-[13px] text-[var(--gs-text)]">
                {notice}
              </div>
            )}

            {showGateScreen ? (
              <div className="space-y-5">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--gs-sage)] text-[var(--gs-accent-text)]">
                    {authState === "unverified" && <Mail className="h-5 w-5" />}
                    {authState === "pending" && <Clock className="h-5 w-5" />}
                    {(authState === "rejected" || authState === "disabled") && (
                      <ShieldAlert className="h-5 w-5 text-[var(--gs-error)]" />
                    )}
                  </div>
                  <div>
                    <h2 className="text-[20px] font-semibold tracking-tight">
                      {authState === "unverified" && "Verify your email"}
                      {authState === "pending" && "Pending administrator approval"}
                      {authState === "rejected" && "Access request declined"}
                      {authState === "disabled" && "Account disabled"}
                    </h2>
                    <p className="text-[12.5px] text-[var(--gs-muted)]">
                      Action required for your account
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3.5 py-2.5">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--gs-muted)]">
                    Registered Email
                  </p>
                  <p className="mt-0.5 break-all text-[14.5px] font-semibold text-[var(--gs-text)]">
                    {firebaseUser?.email || user?.email}
                  </p>
                </div>

                <p className="text-[13.5px] leading-relaxed text-[var(--gs-muted)]">
                  {authState === "unverified" &&
                    "Click the verification link sent to the address above to activate your account and enter the workspace. If you entered the wrong email, use Change Email Address below."}
                  {authState === "pending" &&
                    "Your account is being finalized. Click Refresh Status below to enter your workspace."}
                  {authState === "rejected" &&
                    "Your access request was declined by an administrator. Please contact your studio operations lead if you believe this was a mistake."}
                  {authState === "disabled" &&
                    "Your portal account has been disabled by an administrator. Active sessions are blocked until reactivated."}
                </p>

                {authState === "unverified" && showChangeEmail ? (
                  <form
                    onSubmit={handleChangeEmail}
                    className="space-y-3 rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] p-4"
                  >
                    <p className="text-[13px] font-semibold text-[var(--gs-text)]">
                      Correct your email address
                    </p>
                    <div>
                      <label className="mb-1 block text-[12px] font-medium text-[var(--gs-muted)]">
                        New Email Address
                      </label>
                      <input
                        type="email"
                        required
                        autoComplete="email"
                        value={newEmail}
                        onChange={(e) => setNewEmail(e.target.value)}
                        placeholder="correct@example.com"
                        className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-card-solid)] px-3 text-[13.5px] text-[var(--gs-text)] focus:border-[var(--gs-forest)] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[12px] font-medium text-[var(--gs-muted)]">
                        Confirm New Email Address
                      </label>
                      <input
                        type="email"
                        required
                        autoComplete="email"
                        value={confirmNewEmail}
                        onChange={(e) => setConfirmNewEmail(e.target.value)}
                        placeholder="Re-enter correct email"
                        className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-card-solid)] px-3 text-[13.5px] text-[var(--gs-text)] focus:border-[var(--gs-forest)] focus:outline-none"
                      />
                    </div>
                    {firebaseUser?.providerData.some((p) => p.providerId === "password") && (
                      <div>
                        <label className="mb-1 block text-[12px] font-medium text-[var(--gs-muted)]">
                          Current Password
                        </label>
                        <input
                          type="password"
                          required
                          autoComplete="current-password"
                          value={currentPasswordForEmail}
                          onChange={(e) => setCurrentPasswordForEmail(e.target.value)}
                          placeholder="Confirm your password"
                          className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-card-solid)] px-3 text-[13.5px] text-[var(--gs-text)] focus:border-[var(--gs-forest)] focus:outline-none"
                        />
                      </div>
                    )}
                    <div className="flex gap-2 pt-1">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          setShowChangeEmail(false);
                          setError("");
                        }}
                        className="flex-1"
                      >
                        Cancel
                      </Button>
                      <Button type="submit" loading={changeEmailLoading} className="flex-1">
                        Update & Send Link
                      </Button>
                    </div>
                  </form>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {authState === "unverified" && (
                      <>
                        <Button
                          variant="secondary"
                          loading={statusLoading}
                          disabled={resendCooldown > 0}
                          onClick={() => void handleResendVerification()}
                          className="w-full"
                        >
                          {resendCooldown > 0
                            ? `Resend Verification Email (${resendCooldown}s)`
                            : "Resend Verification Email"}
                        </Button>
                        <Button
                          variant="outline"
                          onClick={() => {
                            setShowChangeEmail(true);
                            setError("");
                            setNotice("");
                          }}
                          icon={<Mail className="h-4 w-4" />}
                          className="w-full"
                        >
                          Change Email Address
                        </Button>
                      </>
                    )}
                    {(authState === "unverified" || authState === "pending") && (
                      <Button
                        loading={statusLoading}
                        onClick={() => void handleRefreshStatus()}
                        icon={<RefreshCw className="h-4 w-4" />}
                        className="w-full"
                      >
                        {authState === "unverified" ? "I've Verified — Refresh Status" : "Check Approval Status"}
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      onClick={() => void logout()}
                      icon={<LogOut className="h-4 w-4" />}
                      className="w-full"
                    >
                      Sign Out
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <>
                <div className="mb-5">
                  <h2 className="text-[22px] font-semibold tracking-tight text-[var(--gs-text)]">
                    {mode === "login" && "Sign in to your workspace"}
                    {mode === "signup" && "Create your portal account"}
                    {mode === "forgot" && "Recover account access"}
                    {mode === "reset" && "Set a new password"}
                  </h2>
                  <p className="mt-1 text-[13.5px] text-[var(--gs-muted)]">
                    {mode === "login" && "Use your Grow Socialee work credentials to continue."}
                    {mode === "signup" && "Sign up with your email and verify the link sent to your inbox to log in."}
                    {mode === "forgot" && "We will email you a secure password reset link."}
                    {mode === "reset" && (resetEmail ? `Resetting password for ${resetEmail}` : "Choose a strong new password.")}
                  </p>
                </div>

                {(mode === "login" || mode === "signup") && (
                  <div className="mb-5 inline-flex w-full rounded-xl border border-[var(--gs-border)] bg-black/[0.04] dark:bg-white/[0.07] p-1">
                    <button
                      type="button"
                      onClick={() => {
                        setMode("login");
                        setError("");
                        setNotice("");
                      }}
                      className={`flex-1 rounded-lg py-1.5 text-[13px] font-medium transition cursor-pointer ${
                        mode === "login"
                          ? "bg-[var(--gs-card-solid)] text-[var(--gs-text)] shadow-xs"
                          : "text-[var(--gs-muted)] hover:text-[var(--gs-text)]"
                      }`}
                    >
                      Sign In
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMode("signup");
                        setError("");
                        setNotice("");
                      }}
                      className={`flex-1 rounded-lg py-1.5 text-[13px] font-medium transition cursor-pointer ${
                        mode === "signup"
                          ? "bg-[var(--gs-card-solid)] text-[var(--gs-text)] shadow-xs"
                          : "text-[var(--gs-muted)] hover:text-[var(--gs-text)]"
                      }`}
                    >
                      Sign Up
                    </button>
                  </div>
                )}

                {mode === "login" && (
                  <form onSubmit={handleLogin} className="space-y-4">
                    <div>
                      <label className="mb-1.5 block text-[13px] font-medium text-[var(--gs-text)]">
                        Work Email
                      </label>
                      <div className="relative">
                        <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--gs-muted)]" />
                        <input
                          type="email"
                          required
                          autoComplete="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="name@growsocialee.com"
                          className="h-10.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] pl-9.5 pr-3 text-[14px] text-[var(--gs-text)] focus:border-[var(--gs-forest)] focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <div className="mb-1.5 flex items-center justify-between">
                        <label className="text-[13px] font-medium text-[var(--gs-text)]">
                          Password
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setMode("forgot");
                            setError("");
                            setNotice("");
                          }}
                          className="text-[12px] font-medium text-[var(--gs-accent-text)] hover:underline cursor-pointer"
                        >
                          Forgot password?
                        </button>
                      </div>
                      <div className="relative">
                        <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--gs-muted)]" />
                        <input
                          type={showPassword ? "text" : "password"}
                          required
                          autoComplete="current-password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Enter your password"
                          className="h-10.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] pl-9.5 pr-10 text-[14px] text-[var(--gs-text)] focus:border-[var(--gs-forest)] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((s) => !s)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--gs-muted)] hover:text-[var(--gs-text)] cursor-pointer"
                          aria-label={showPassword ? "Hide password" : "Show password"}
                        >
                          {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>

                    <label className="flex items-center gap-2 text-[12.5px] text-[var(--gs-muted)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        className="h-4 w-4 accent-[var(--gs-forest)]"
                      />
                      Keep me signed in on this device
                    </label>

                    <Button
                      type="submit"
                      size="lg"
                      loading={submitting}
                      className="w-full"
                      icon={<ArrowRight className="h-4 w-4" />}
                    >
                      Sign In
                    </Button>
                  </form>
                )}

                {mode === "signup" && (
                  <form onSubmit={handleSignUp} className="space-y-3.5">
                    <div>
                      <label className="mb-1 block text-[13px] font-medium text-[var(--gs-text)]">
                        Full Name
                      </label>
                      <div className="relative">
                        <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--gs-muted)]" />
                        <input
                          type="text"
                          required
                          autoComplete="name"
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder="Your full name"
                          className="h-10.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] pl-9.5 pr-3 text-[14px] text-[var(--gs-text)]"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="mb-1 block text-[13px] font-medium text-[var(--gs-text)]">
                        Work Email
                      </label>
                      <div className="relative">
                        <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--gs-muted)]" />
                        <input
                          type="email"
                          required
                          autoComplete="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="name@growsocialee.com"
                          className="h-10.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] pl-9.5 pr-3 text-[14px] text-[var(--gs-text)]"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="mb-1 block text-[13px] font-medium text-[var(--gs-text)]">
                        Confirm Email
                      </label>
                      <div className="relative">
                        <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--gs-muted)]" />
                        <input
                          type="email"
                          required
                          autoComplete="email"
                          value={confirmEmail}
                          onChange={(e) => setConfirmEmail(e.target.value)}
                          placeholder="Re-enter your email address"
                          className="h-10.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] pl-9.5 pr-3 text-[14px] text-[var(--gs-text)]"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="mb-1 block text-[13px] font-medium text-[var(--gs-text)]">
                        Password (min 8 chars)
                      </label>
                      <div className="relative">
                        <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--gs-muted)]" />
                        <input
                          type={showPassword ? "text" : "password"}
                          required
                          minLength={8}
                          autoComplete="new-password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Create a strong password"
                          className="h-10.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] pl-9.5 pr-10 text-[14px] text-[var(--gs-text)]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((s) => !s)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--gs-muted)] hover:text-[var(--gs-text)] cursor-pointer"
                          aria-label={showPassword ? "Hide password" : "Show password"}
                        >
                          {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="mb-1 block text-[13px] font-medium text-[var(--gs-text)]">
                        Confirm Password
                      </label>
                      <input
                        type={showPassword ? "text" : "password"}
                        required
                        minLength={8}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter your password"
                        className="h-10.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[14px] text-[var(--gs-text)]"
                      />
                    </div>
                    <Button
                      type="submit"
                      size="lg"
                      loading={submitting}
                      className="w-full"
                      icon={<CheckCircle2 className="h-4 w-4" />}
                    >
                      Create Account
                    </Button>
                  </form>
                )}

                {(mode === "login" || mode === "signup") && (
                  <div className="mt-4 space-y-4">
                    <div className="flex items-center gap-3">
                      <div className="h-px flex-1 bg-[var(--gs-border)]" />
                      <span className="text-[11.5px] uppercase tracking-wider text-[var(--gs-muted)]">
                        or
                      </span>
                      <div className="h-px flex-1 bg-[var(--gs-border)]" />
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="lg"
                      loading={googleLoading}
                      onClick={() => void handleGoogleSignIn()}
                      className="w-full"
                      icon={<GoogleIcon />}
                    >
                      Continue with Google
                    </Button>
                  </div>
                )}

                {mode === "forgot" && (
                  <form onSubmit={handleForgot} className="space-y-4">
                    <div>
                      <label className="mb-1.5 block text-[13px] font-medium text-[var(--gs-text)]">
                        Work Email
                      </label>
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="name@growsocialee.com"
                        className="h-10.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[14px] text-[var(--gs-text)]"
                      />
                    </div>
                    <div className="flex items-center gap-2.5">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          setMode("login");
                          setError("");
                          setNotice("");
                        }}
                        className="flex-1"
                      >
                        Back
                      </Button>
                      <Button type="submit" loading={submitting} className="flex-1">
                        Send Reset Email
                      </Button>
                    </div>
                  </form>
                )}

                {mode === "reset" && (
                  <form onSubmit={handleConfirmReset} className="space-y-4">
                    <div>
                      <label className="mb-1.5 block text-[13px] font-medium text-[var(--gs-text)]">
                        New Password (min 8 chars)
                      </label>
                      <input
                        type={showPassword ? "text" : "password"}
                        required
                        minLength={8}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="h-10.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[14px] text-[var(--gs-text)]"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-[13px] font-medium text-[var(--gs-text)]">
                        Confirm New Password
                      </label>
                      <input
                        type={showPassword ? "text" : "password"}
                        required
                        minLength={8}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        className="h-10.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[14px] text-[var(--gs-text)]"
                      />
                    </div>
                    <div className="flex items-center gap-2.5">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setMode("login")}
                        className="flex-1"
                      >
                        Cancel
                      </Button>
                      <Button type="submit" loading={submitting} className="flex-1">
                        Reset Password
                      </Button>
                    </div>
                  </form>
                )}
              </>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
