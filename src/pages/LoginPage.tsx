import { ArrowRight, KeyRound, Lock, Mail, Sparkles } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Badge, Button, Card } from "@/components/ui/Primitives";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { apiRequest } from "@/lib/api";
import type { DemoAccount } from "@/types/portal";

export function LoginPage() {
  const { user, login, isDevDemoMode } = useAuth();
  const { pushToast } = useToast();
  const navigate = useNavigate();

  const [mode, setMode] = useState<"login" | "forgot" | "reset">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [demoAccounts, setDemoAccounts] = useState<DemoAccount[]>([]);

  useEffect(() => {
    if (user) {
      navigate("/", { replace: true });
    }
  }, [user, navigate]);

  useEffect(() => {
    if (!import.meta.env.DEV || !isDevDemoMode) return;
    apiRequest<{ accounts: DemoAccount[] }>("/api/auth/demo-accounts")
      .then((res) => setDemoAccounts(res.accounts))
      .catch(() => setDemoAccounts([]));
  }, [isDevDemoMode]);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const signedIn = await login(email, password);
      pushToast(`Welcome back, ${signedIn.profile.fullName}`, "success");
      navigate("/", { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to sign in");
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgot = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const res = await apiRequest<{ ok: boolean; message: string; devResetToken?: string }>(
        "/api/auth/forgot-password",
        {
          method: "POST",
          body: JSON.stringify({ email }),
        }
      );
      pushToast("Recovery request processed", "info", res.message);
      if (res.devResetToken) {
        setResetToken(res.devResetToken);
        setMode("reset");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      await apiRequest("/api/auth/reset-password", {
        method: "POST",
        body: JSON.stringify({ token: resetToken, newPassword }),
      });
      pushToast("Password reset successfully", "success", "Sign in with your new password.");
      setMode("login");
      setPassword("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Reset failed");
    } finally {
      setSubmitting(false);
    }
  };

  const quickFillDemo = (account: DemoAccount) => {
    setMode("login");
    setEmail(account.email);
    setPassword("GrowDemo#2026");
    setError("");
  };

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
            <div className="mb-6">
              <h2 className="text-[22px] font-semibold tracking-tight text-[var(--gs-text)]">
                {mode === "login" && "Sign in to your workspace"}
                {mode === "forgot" && "Recover account access"}
                {mode === "reset" && "Set a new password"}
              </h2>
              <p className="mt-1 text-[13.5px] text-[var(--gs-muted)]">
                {mode === "login" && "Use your Grow Socialee work credentials to continue."}
                {mode === "forgot" && "Enter your work email to generate a recovery token."}
                {mode === "reset" && "Confirm your recovery token and choose a new password."}
              </p>
            </div>

            {error && (
              <div className="mb-4 rounded-xl border border-[var(--gs-error)]/30 bg-[var(--gs-error)]/10 px-3.5 py-2.5 text-[13px] text-[var(--gs-error)]">
                {error}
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
                      }}
                      className="text-[12px] font-medium text-[var(--gs-accent-text)] hover:underline cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--gs-muted)]" />
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="h-10.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] pl-9.5 pr-3 text-[14px] text-[var(--gs-text)] focus:border-[var(--gs-forest)] focus:outline-none"
                    />
                  </div>
                </div>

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
                    className="h-10.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[14px] text-[var(--gs-text)] focus:border-[var(--gs-forest)] focus:outline-none"
                  />
                </div>
                <div className="flex items-center gap-2.5">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setMode("login")}
                    className="flex-1"
                  >
                    Back
                  </Button>
                  <Button type="submit" loading={submitting} className="flex-1">
                    Send Recovery
                  </Button>
                </div>
              </form>
            )}

            {mode === "reset" && (
              <form onSubmit={handleReset} className="space-y-4">
                <div>
                  <label className="mb-1.5 block text-[13px] font-medium text-[var(--gs-text)]">
                    Recovery Token
                  </label>
                  <div className="relative">
                    <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--gs-muted)]" />
                    <input
                      type="text"
                      required
                      value={resetToken}
                      onChange={(e) => setResetToken(e.target.value)}
                      className="h-10.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] pl-9.5 pr-3 text-[13px] font-mono text-[var(--gs-text)] focus:border-[var(--gs-forest)] focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1.5 block text-[13px] font-medium text-[var(--gs-text)]">
                    New Password (min 8 chars)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="h-10.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[14px] text-[var(--gs-text)] focus:border-[var(--gs-forest)] focus:outline-none"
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
          </Card>

          {/* Development Demo Accounts Drawer (excluded from production builds) */}
          {import.meta.env.DEV && isDevDemoMode && demoAccounts.length > 0 && (
            <Card className="p-5 bg-[var(--gs-sage-soft)]/70">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[var(--gs-accent-text)]" />
                  <p className="text-[13px] font-semibold text-[var(--gs-text)]">
                    Development Demo Accounts
                  </p>
                </div>
                <span className="text-[11px] font-mono text-[var(--gs-muted)]">
                  Pass: GrowDemo#2026
                </span>
              </div>
              <p className="mt-1 text-[12px] text-[var(--gs-muted)]">
                Select a role to pre-fill credentials and verify permissions:
              </p>
              <div className="mt-3 grid grid-cols-1 gap-1.5 max-h-48 overflow-y-auto pr-1">
                {demoAccounts.slice(0, 5).map((acc) => (
                  <button
                    key={acc.email}
                    type="button"
                    onClick={() => quickFillDemo(acc)}
                    className="flex items-center justify-between rounded-xl border border-[var(--gs-border)] bg-[var(--gs-card)] px-3 py-2 text-left transition hover:border-[var(--gs-forest)]/45 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-medium text-[var(--gs-text)]">
                        {acc.full_name}
                      </p>
                      <p className="truncate text-[11.5px] text-[var(--gs-muted)]">
                        {acc.designation} · {acc.department_name}
                      </p>
                    </div>
                    <Badge
                      tone={
                        acc.role_slug === "admin"
                          ? "sage"
                          : acc.role_slug === "manager"
                            ? "warning"
                            : "neutral"
                      }
                    >
                      {acc.role_name}
                    </Badge>
                  </button>
                ))}
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
