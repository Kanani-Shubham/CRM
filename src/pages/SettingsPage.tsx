import { Building2, Plus, Save, Shield, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Badge, Button, Card, EmptyState, Skeleton, Switch } from "@/components/ui/Primitives";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { apiRequest } from "@/lib/api";

interface SettingsMeta {
  departments: Array<{ id: string; name: string; description: string }>;
  companySettings: Record<string, string>;
  permissionsMatrix: Array<{
    id: string;
    slug: string;
    name: string;
    description: string;
    permissions: Array<{ key: string; category: string; description: string }>;
  }> | null;
  allPermissions: Array<{ key: string; category: string; description: string }> | null;
  auditLogs: Array<{
    id: string;
    action: string;
    target_type: string;
    target_id: string;
    details_json: string;
    created_at: string;
    actor_name: string | null;
  }> | null;
}

export function SettingsPage() {
  const { hasPermission } = useAuth();
  const { pushToast } = useToast();

  const [meta, setMeta] = useState<SettingsMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingCompany, setSavingCompany] = useState(false);

  const [companyForm, setCompanyForm] = useState({
    company_name: "",
    tagline: "",
    timezone: "",
    work_start_hour: 10,
    work_start_minute: 0,
    late_grace_minutes: 15,
  });

  const [deptName, setDeptName] = useState("");
  const [deptDesc, setDeptDesc] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<SettingsMeta>("/api/settings/meta");
      setMeta(res);
      setCompanyForm({
        company_name: res.companySettings.company_name || "Grow Socialee",
        tagline: res.companySettings.tagline || "",
        timezone: res.companySettings.timezone || "Asia/Kolkata",
        work_start_hour: Number(res.companySettings.work_start_hour || 10),
        work_start_minute: Number(res.companySettings.work_start_minute || 0),
        late_grace_minutes: Number(res.companySettings.late_grace_minutes || 15),
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!hasPermission("settings.manage")) {
    return (
      <EmptyState
        icon={<Shield className="h-5 w-5" />}
        title="Admin access required"
        description="Company configuration, roles & permissions, and audit logs are restricted to Admin accounts."
      />
    );
  }

  const handleSaveCompany = async (e: FormEvent) => {
    e.preventDefault();
    setSavingCompany(true);
    try {
      await apiRequest("/api/settings/company", {
        method: "PATCH",
        body: JSON.stringify(companyForm),
      });
      pushToast("Company & attendance configuration saved", "success");
      await load();
    } catch (err) {
      pushToast("Save failed", "error", err instanceof Error ? err.message : undefined);
    } finally {
      setSavingCompany(false);
    }
  };

  const handleAddDept = async (e: FormEvent) => {
    e.preventDefault();
    if (!deptName.trim()) return;
    try {
      await apiRequest("/api/settings/departments", {
        method: "POST",
        body: JSON.stringify({ name: deptName.trim(), description: deptDesc.trim() }),
      });
      setDeptName("");
      setDeptDesc("");
      pushToast("Department added", "success");
      await load();
    } catch (err) {
      pushToast("Could not add department", "error", err instanceof Error ? err.message : undefined);
    }
  };

  const toggleRolePerm = async (roleId: string, permissionKey: string, enabled: boolean) => {
    try {
      await apiRequest("/api/settings/role-permissions", {
        method: "PUT",
        body: JSON.stringify({ roleId, permissionKey, enabled }),
      });
      pushToast("Permission updated", "success");
      await load();
    } catch (err) {
      pushToast("Update blocked", "error", err instanceof Error ? err.message : undefined);
    }
  };

  if (loading || !meta) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-9 w-52" />
        <Skeleton className="h-64 rounded-[14px]" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[28px] sm:text-[30px] font-semibold tracking-tight">
          Settings & Governance
        </h1>
        <p className="mt-1 text-[14px] text-[var(--gs-muted)]">
          Company profile, working hours configuration, departments, RBAC matrix, and audit logs.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card>
          <div className="flex items-center gap-2">
            <Building2 className="h-4.5 w-4.5 text-[var(--gs-accent-text)]" />
            <h2 className="text-[17px] font-semibold">Company & Attendance Configuration</h2>
          </div>
          <form onSubmit={handleSaveCompany} className="mt-4 space-y-3.5">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[12px] font-medium">Company Name</label>
                <input
                  value={companyForm.company_name}
                  onChange={(e) => setCompanyForm({ ...companyForm, company_name: e.target.value })}
                  className="h-9 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13px]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-medium">Timezone</label>
                <input
                  value={companyForm.timezone}
                  onChange={(e) => setCompanyForm({ ...companyForm, timezone: e.target.value })}
                  className="h-9 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13px]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-medium">Shift Start Hour (0–23)</label>
                <input
                  type="number"
                  min={0}
                  max={23}
                  value={companyForm.work_start_hour}
                  onChange={(e) =>
                    setCompanyForm({ ...companyForm, work_start_hour: Number(e.target.value) })
                  }
                  className="h-9 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13px]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-medium">Late Grace (minutes)</label>
                <input
                  type="number"
                  min={0}
                  max={120}
                  value={companyForm.late_grace_minutes}
                  onChange={(e) =>
                    setCompanyForm({ ...companyForm, late_grace_minutes: Number(e.target.value) })
                  }
                  className="h-9 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13px]"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <Button type="submit" size="sm" loading={savingCompany} icon={<Save className="h-3.5 w-3.5" />}>
                Save Configuration
              </Button>
            </div>
          </form>
        </Card>

        <Card>
          <h2 className="text-[17px] font-semibold">Departments</h2>
          <div className="mt-3 space-y-2 max-h-44 overflow-y-auto">
            {meta.departments.map((d) => (
              <div
                key={d.id}
                className="rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3.5 py-2"
              >
                <p className="text-[13.5px] font-medium">{d.name}</p>
                <p className="text-[12px] text-[var(--gs-muted)]">{d.description}</p>
              </div>
            ))}
          </div>
          <form onSubmit={handleAddDept} className="mt-3 flex gap-2 border-t border-[var(--gs-border)] pt-3">
            <input
              value={deptName}
              onChange={(e) => setDeptName(e.target.value)}
              placeholder="New department name..."
              className="h-9 flex-1 rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13px]"
            />
            <Button type="submit" size="sm" variant="secondary" icon={<Plus className="h-3.5 w-3.5" />}>
              Add
            </Button>
          </form>
        </Card>
      </div>

      {meta.permissionsMatrix && (
        <Card>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4.5 w-4.5 text-[var(--gs-accent-text)]" />
              <h2 className="text-[17px] font-semibold">Roles & Server-Enforced Permissions</h2>
            </div>
            <span className="text-[12px] text-[var(--gs-muted)]">
              Changes enforce immediately on backend routes
            </span>
          </div>
          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
            {meta.permissionsMatrix.map((role) => {
              const granted = new Set(role.permissions.map((p) => p.key));
              const permsList = meta.allPermissions ?? role.permissions;
              return (
                <div
                  key={role.id}
                  className="rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] p-4"
                >
                  <div className="flex items-center justify-between">
                    <p className="text-[15px] font-semibold">{role.name}</p>
                    <Badge tone="sage">{role.permissions.length} perms</Badge>
                  </div>
                  <p className="mt-1 text-[12.5px] text-[var(--gs-muted)]">{role.description}</p>
                  <div className="mt-3 max-h-60 space-y-1.5 overflow-y-auto pr-1">
                    {permsList.map((p) => {
                      const isOn = granted.has(p.key);
                      const isLocked =
                        role.slug === "admin" &&
                        ["settings.manage", "employees.manage", "dashboard.manager"].includes(p.key);
                      return (
                        <div
                          key={p.key}
                          className="flex items-center justify-between gap-2 rounded-xl border border-[var(--gs-border)] bg-[var(--gs-card)] px-2.5 py-1.5 text-[11.5px]"
                          title={p.description}
                        >
                          <span className="font-mono truncate">{p.key}</span>
                          <Switch
                            checked={isOn}
                            disabled={isLocked}
                            ariaLabel={`${role.name} ${p.key}`}
                            onChange={() => void toggleRolePerm(role.id, p.key, !isOn)}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {meta.auditLogs && (
        <Card>
          <h2 className="text-[17px] font-semibold">System Audit Logs</h2>
          {meta.auditLogs.length === 0 ? (
            <p className="mt-3 text-[13px] text-[var(--gs-muted)]">No audit events recorded yet.</p>
          ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead>
                <tr className="border-b border-[var(--gs-border)] text-[11.5px] uppercase tracking-wider text-[var(--gs-muted)]">
                  <th className="py-2.5 pr-4 font-medium">Timestamp</th>
                  <th className="py-2.5 pr-4 font-medium">Actor</th>
                  <th className="py-2.5 pr-4 font-medium">Action</th>
                  <th className="py-2.5 font-medium">Target</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--gs-border)]">
                {meta.auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 pr-4 text-[var(--gs-muted)] whitespace-nowrap">
                      {new Date(log.created_at).toLocaleString()}
                    </td>
                    <td className="py-2.5 pr-4 font-medium">{log.actor_name || "System"}</td>
                    <td className="py-2.5 pr-4">
                      <Badge tone="neutral" className="font-mono text-[11.5px]">
                        {log.action}
                      </Badge>
                    </td>
                    <td className="py-2.5 text-[var(--gs-muted)]">
                      {log.target_type} #{log.target_id}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )}
        </Card>
      )}
    </div>
  );
}
