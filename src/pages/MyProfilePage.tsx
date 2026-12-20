import { Activity, Bell, KeyRound, Save, ShieldCheck } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Avatar, Badge, Button, Card, Skeleton, Switch } from "@/components/ui/Primitives";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { apiRequest } from "@/lib/api";
import type { EmployeeProfileResponse } from "@/types/portal";

interface ExtrasPayload {
  preferences: {
    email_notifications: boolean;
    task_alerts: boolean;
    leave_alerts: boolean;
    announcement_alerts: boolean;
  };
  activity: Array<{
    id: number;
    action: string;
    target_type: string;
    target_id: string;
    created_at: string;
  }>;
}

export function MyProfilePage() {
  const { user, refreshUser } = useAuth();
  const { pushToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  const [form, setForm] = useState({
    phone: "",
    personalEmail: "",
    emergencyContact: "",
    address: "",
    skills: "",
    bio: "",
  });

  const [pwForm, setPwForm] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });

  const [prefs, setPrefs] = useState({
    email_notifications: true,
    task_alerts: true,
    leave_alerts: true,
    announcement_alerts: true,
  });
  const [activity, setActivity] = useState<ExtrasPayload["activity"]>([]);

  useEffect(() => {
    if (!user) return;
    Promise.all([
      apiRequest<EmployeeProfileResponse>(`/api/employees/${user.id}`),
      apiRequest<ExtrasPayload>("/api/profile/extras"),
    ])
      .then(([res, extras]) => {
        setForm({
          phone: res.employee.phone || "",
          personalEmail: res.employee.confidential?.personalEmail || "",
          emergencyContact: res.employee.confidential?.emergencyContact || "",
          address: res.employee.confidential?.address || "",
          skills: res.employee.skills.join(", "),
          bio: res.employee.bio || "",
        });
        setPrefs(extras.preferences);
        setActivity(extras.activity);
      })
      .finally(() => setLoading(false));
  }, [user]);

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSavingProfile(true);
    try {
      await apiRequest(`/api/employees/${user.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          phone: form.phone,
          personalEmail: form.personalEmail,
          emergencyContact: form.emergencyContact,
          address: form.address,
          skills: form.skills
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          bio: form.bio,
        }),
      });
      await refreshUser();
      pushToast("Profile updated", "success");
    } catch (err) {
      pushToast("Could not save profile", "error", err instanceof Error ? err.message : undefined);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (pwForm.newPassword !== pwForm.confirmPassword) {
      pushToast("Passwords do not match", "error");
      return;
    }
    setSavingPassword(true);
    try {
      await apiRequest("/api/auth/change-password", {
        method: "POST",
        body: JSON.stringify({
          currentPassword: pwForm.currentPassword,
          newPassword: pwForm.newPassword,
        }),
      });
      setPwForm({ currentPassword: "", newPassword: "", confirmPassword: "" });
      pushToast("Password changed", "success");
    } catch (err) {
      pushToast("Password update failed", "error", err instanceof Error ? err.message : undefined);
    } finally {
      setSavingPassword(false);
    }
  };

  const togglePref = async (key: keyof typeof prefs) => {
    const next = { ...prefs, [key]: !prefs[key] };
    setPrefs(next);
    await apiRequest("/api/profile/preferences", {
      method: "PUT",
      body: JSON.stringify(next),
    });
    pushToast("Preferences saved", "success");
  };

  if (loading || !user) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-9 w-48" />
        <Skeleton className="h-64 rounded-[14px]" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[28px] sm:text-[30px] font-semibold tracking-tight">My Profile</h1>
        <p className="mt-1 text-[14px] text-[var(--gs-muted)]">
          Manage your personal details, notification preferences, and account security.
        </p>
      </div>

      <Card variant="glass" className="p-6">
        <div className="flex flex-wrap items-center gap-4">
          <Avatar name={user.profile.fullName} src={user.profile.avatarUrl} size="xl" />
          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="text-[20px] font-semibold">{user.profile.fullName}</h2>
              <Badge tone="sage">{user.roleName}</Badge>
            </div>
            <p className="text-[13.5px] text-[var(--gs-muted)]">
              {user.profile.designation} · {user.profile.departmentName} ·{" "}
              {user.profile.employeeCode}
            </p>
            <p className="mt-1 text-[12.5px] text-[var(--gs-muted)]">{user.email}</p>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Card>
            <h3 className="text-[17px] font-semibold">Personal Information</h3>
            <p className="mt-0.5 text-[12.5px] text-[var(--gs-muted)]">
              Role, department, and employment status can only be modified by an Admin.
            </p>
            <form onSubmit={handleSaveProfile} className="mt-5 space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[12.5px] font-medium">Work Phone</label>
                  <input
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12.5px] font-medium">Personal Email</label>
                  <input
                    type="email"
                    value={form.personalEmail}
                    onChange={(e) => setForm({ ...form, personalEmail: e.target.value })}
                    className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12.5px] font-medium">Emergency Contact</label>
                  <input
                    value={form.emergencyContact}
                    onChange={(e) => setForm({ ...form, emergencyContact: e.target.value })}
                    className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12.5px] font-medium">Address</label>
                  <input
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[12.5px] font-medium">Skills (comma-separated)</label>
                <input
                  value={form.skills}
                  onChange={(e) => setForm({ ...form, skills: e.target.value })}
                  className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
                />
              </div>

              <div>
                <label className="mb-1 block text-[12.5px] font-medium">Bio</label>
                <textarea
                  rows={3}
                  value={form.bio}
                  onChange={(e) => setForm({ ...form, bio: e.target.value })}
                  className="w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] p-3 text-[13.5px]"
                />
              </div>

              <div className="flex justify-end">
                <Button type="submit" loading={savingProfile} icon={<Save className="h-4 w-4" />}>
                  Save Personal Details
                </Button>
              </div>
            </form>
          </Card>

          <Card>
            <div className="flex items-center gap-2">
              <Bell className="h-4.5 w-4.5 text-[var(--gs-accent-text)]" />
              <h3 className="text-[16px] font-semibold">Notification Preferences</h3>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {[
                { key: "task_alerts" as const, label: "Task assignments & reviews" },
                { key: "leave_alerts" as const, label: "Leave approval updates" },
                { key: "announcement_alerts" as const, label: "Company announcements" },
                { key: "email_notifications" as const, label: "Email digest alerts" },
              ].map((item) => (
                <div
                  key={item.key}
                  className="flex items-center justify-between rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3.5 py-2.5 text-[13px]"
                >
                  <span>{item.label}</span>
                  <Switch
                    checked={prefs[item.key]}
                    onChange={() => void togglePref(item.key)}
                    ariaLabel={item.label}
                  />
                </div>
              ))}
            </div>
          </Card>
        </div>

        <div className="space-y-5">
          <Card>
            <div className="flex items-center gap-2">
              <KeyRound className="h-4.5 w-4.5 text-[var(--gs-accent-text)]" />
              <h3 className="text-[16px] font-semibold">Change Password</h3>
            </div>
            <form onSubmit={handleChangePassword} className="mt-4 space-y-3.5">
              <div>
                <label className="mb-1 block text-[12.5px] font-medium">Current Password</label>
                <input
                  type="password"
                  required
                  value={pwForm.currentPassword}
                  onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })}
                  className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[12.5px] font-medium">New Password</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={pwForm.newPassword}
                  onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })}
                  className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[12.5px] font-medium">Confirm Password</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={pwForm.confirmPassword}
                  onChange={(e) => setPwForm({ ...pwForm, confirmPassword: e.target.value })}
                  className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
                />
              </div>
              <Button type="submit" loading={savingPassword} className="w-full">
                Update Password
              </Button>
            </form>
          </Card>

          <Card>
            <div className="flex items-center gap-2">
              <Activity className="h-4.5 w-4.5 text-[var(--gs-accent-text)]" />
              <h3 className="text-[16px] font-semibold">Personal Activity</h3>
            </div>
            <div className="mt-3 space-y-2 max-h-48 overflow-y-auto">
              {activity.map((a) => (
                <div key={a.id} className="border-l-2 border-[var(--gs-border)] pl-2.5 text-[12px]">
                  <p className="font-mono">{a.action}</p>
                  <p className="text-[11px] text-[var(--gs-muted)]">
                    {new Date(a.created_at).toLocaleString()}
                  </p>
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4.5 w-4.5 text-[var(--gs-accent-text)]" />
              <h3 className="text-[16px] font-semibold">Granted Permissions</h3>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {user.permissions.map((p) => (
                <Badge key={p} tone="neutral" className="font-mono text-[11px]">
                  {p}
                </Badge>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
