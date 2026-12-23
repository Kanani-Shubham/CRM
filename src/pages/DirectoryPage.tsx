import {
  CheckCircle2,
  LayoutGrid,
  List,
  Mail,
  Phone,
  Search,
  Send,
  ShieldAlert,
  UserPlus,
  Users,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  Modal,
  Skeleton,
  cn,
  type BadgeTone,
} from "@/components/ui/Primitives";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { apiRequest } from "@/lib/api";
import type { EmployeeListItem, InvitationItem, PendingRegistrationItem } from "@/types/portal";

const STATUS_BADGE: Record<string, { label: string; tone: BadgeTone }> = {
  active: { label: "Active", tone: "success" },
  on_leave: { label: "On Leave", tone: "warning" },
  inactive: { label: "Inactive", tone: "error" },
};

interface DepartmentOption {
  id: string;
  name: string;
}

export function DirectoryPage() {
  const { hasPermission } = useAuth();
  const { pushToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [employees, setEmployees] = useState<EmployeeListItem[]>([]);
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [deptFilter, setDeptFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");

  // Add Employee modal
  const [addOpen, setAddOpen] = useState(searchParams.get("new") === "1");
  const [creating, setCreating] = useState(false);
  const [pendingRequests, setPendingRequests] = useState<PendingRegistrationItem[]>([]);
  const [invitations, setInvitations] = useState<InvitationItem[]>([]);
  const [approveTarget, setApproveTarget] = useState<PendingRegistrationItem | null>(null);
  const [approveForm, setApproveForm] = useState({
    roleSlug: "employee",
    departmentId: "",
    designation: "Team Member",
    employeeCode: "",
  });
  const [approving, setApproving] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [inviteForm, setInviteForm] = useState({
    fullName: "",
    email: "",
    designation: "",
    departmentId: "",
    roleSlug: "employee",
  });
  const [form, setForm] = useState({
    fullName: "",
    email: "",
    password: "",
    designation: "",
    departmentId: "",
    roleSlug: "employee",
    joiningDate: new Date().toISOString().slice(0, 10),
    phone: "",
    skills: "",
    bio: "",
  });

  const canManage = hasPermission("employees.manage");

  useEffect(() => {
    if (searchParams.get("new") === "1" && canManage) {
      setAddOpen(true);
    }
  }, [searchParams, canManage]);

  const loadMeta = useCallback(async () => {
    try {
      const meta = await apiRequest<{ departments: DepartmentOption[] }>("/api/settings/meta");
      setDepartments(meta.departments);
    } catch {
      // ignore
    }
  }, []);

  const loadEmployees = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set("q", query.trim());
      if (deptFilter) params.set("departmentId", deptFilter);
      if (statusFilter && statusFilter !== "all") params.set("status", statusFilter);

      const res = await apiRequest<{ employees: EmployeeListItem[] }>(
        `/api/employees?${params.toString()}`
      );
      setEmployees(res.employees);
    } catch (err) {
      pushToast(
        "Failed to load directory",
        "error",
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setLoading(false);
    }
  }, [query, deptFilter, statusFilter, pushToast]);

  const loadAdminQueues = useCallback(async () => {
    if (!canManage) return;
    try {
      const [pendingRes, inviteRes] = await Promise.all([
        apiRequest<{ requests: PendingRegistrationItem[] }>("/api/employees/pending"),
        apiRequest<{ invitations: InvitationItem[] }>("/api/employees/invitations"),
      ]);
      setPendingRequests(pendingRes.requests.filter((r) => r.accountStatus === "pending"));
      setInvitations(inviteRes.invitations.filter((i) => i.status === "pending"));
    } catch {
      // ignore
    }
  }, [canManage]);

  useEffect(() => {
    void loadMeta();
    void loadAdminQueues();
  }, [loadMeta, loadAdminQueues]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadEmployees();
    }, 150);
    return () => clearTimeout(t);
  }, [loadEmployees]);

  const closeAddModal = () => {
    setAddOpen(false);
    if (searchParams.has("new")) {
      searchParams.delete("new");
      setSearchParams(searchParams, { replace: true });
    }
  };

  const handleCreateEmployee = async (e: FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      await apiRequest("/api/employees", {
        method: "POST",
        body: JSON.stringify({
          fullName: form.fullName,
          email: form.email,
          password: form.password,
          designation: form.designation,
          departmentId: form.departmentId || null,
          roleSlug: form.roleSlug,
          joiningDate: form.joiningDate,
          phone: form.phone,
          skills: form.skills
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          bio: form.bio,
        }),
      });
      pushToast("Employee added", "success", `${form.fullName} has been added to the directory.`);
      setForm({
        fullName: "",
        email: "",
        password: "",
        designation: "",
        departmentId: "",
        roleSlug: "employee",
        joiningDate: new Date().toISOString().slice(0, 10),
        phone: "",
        skills: "",
        bio: "",
      });
      closeAddModal();
      await Promise.all([loadEmployees(), loadAdminQueues()]);
    } catch (err) {
      pushToast("Could not create employee", "error", err instanceof Error ? err.message : undefined);
    } finally {
      setCreating(false);
    }
  };

  const handleApproveRequest = async (e: FormEvent) => {
    e.preventDefault();
    if (!approveTarget) return;
    setApproving(true);
    try {
      await apiRequest(`/api/employees/${approveTarget.id}/approve`, {
        method: "POST",
        body: JSON.stringify({
          roleSlug: approveForm.roleSlug,
          departmentId: approveForm.departmentId || null,
          designation: approveForm.designation,
          ...(approveForm.employeeCode.trim() ? { employeeCode: approveForm.employeeCode.trim() } : {}),
        }),
      });
      pushToast("Access approved", "success", `${approveTarget.fullName} can now access the portal.`);
      setApproveTarget(null);
      await Promise.all([loadEmployees(), loadAdminQueues()]);
    } catch (err) {
      pushToast("Approval failed", "error", err instanceof Error ? err.message : undefined);
    } finally {
      setApproving(false);
    }
  };

  const handleRejectRequest = async (reqItem: PendingRegistrationItem) => {
    try {
      await apiRequest(`/api/employees/${reqItem.id}/reject`, { method: "POST" });
      pushToast("Access request declined", "info");
      await loadAdminQueues();
    } catch (err) {
      pushToast("Action failed", "error", err instanceof Error ? err.message : undefined);
    }
  };

  const handleCreateInvitation = async (e: FormEvent) => {
    e.preventDefault();
    setInviting(true);
    try {
      const res = await apiRequest<{ emailStatus: string; emailMessage: string }>(
        "/api/employees/invitations",
        {
          method: "POST",
          body: JSON.stringify({
            fullName: inviteForm.fullName,
            email: inviteForm.email,
            designation: inviteForm.designation,
            departmentId: inviteForm.departmentId || null,
            roleSlug: inviteForm.roleSlug,
          }),
        }
      );
      pushToast(
        res.emailStatus === "sent" ? "Invitation sent" : "Invitation created",
        res.emailStatus === "sent" ? "success" : "info",
        res.emailMessage
      );
      setInviteOpen(false);
      setInviteForm({ fullName: "", email: "", designation: "", departmentId: "", roleSlug: "employee" });
      await loadAdminQueues();
    } catch (err) {
      pushToast("Could not invite employee", "error", err instanceof Error ? err.message : undefined);
    } finally {
      setInviting(false);
    }
  };

  const handleRevokeInvitation = async (id: string) => {
    try {
      await apiRequest(`/api/employees/invitations/${id}`, { method: "DELETE" });
      pushToast("Invitation revoked", "info");
      await loadAdminQueues();
    } catch (err) {
      pushToast("Failed to revoke", "error", err instanceof Error ? err.message : undefined);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[28px] sm:text-[30px] font-semibold tracking-tight text-[var(--gs-text)]">
            Employee Directory
          </h1>
          <p className="mt-1 text-[14px] text-[var(--gs-muted)]">
            {employees.length} team member{employees.length === 1 ? "" : "s"} across Grow Socialee
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="inline-flex rounded-xl border border-[var(--gs-border)] bg-black/[0.04] dark:bg-white/[0.06] p-1">
            <button
              type="button"
              onClick={() => setViewMode("grid")}
              className={cn(
                "rounded-lg p-1.5 transition cursor-pointer",
                viewMode === "grid"
                  ? "bg-[var(--gs-card-solid)] text-[var(--gs-forest)] shadow-xs"
                  : "text-[var(--gs-muted)] hover:text-[var(--gs-text)]"
              )}
              aria-label="Grid view"
            >
              <LayoutGrid className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode("list")}
              className={cn(
                "rounded-lg p-1.5 transition cursor-pointer",
                viewMode === "list"
                  ? "bg-[var(--gs-card-solid)] text-[var(--gs-forest)] shadow-xs"
                  : "text-[var(--gs-muted)] hover:text-[var(--gs-text)]"
              )}
              aria-label="List view"
            >
              <List className="h-4 w-4" />
            </button>
          </div>

          {canManage && (
            <>
              <Button variant="outline" onClick={() => setInviteOpen(true)} icon={<Send className="h-4 w-4" />}>
                Invite
              </Button>
              <Button onClick={() => setAddOpen(true)} icon={<UserPlus className="h-4 w-4" />}>
                Add Employee
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Admin Pending Access Approvals & Invitations */}
      {canManage && (pendingRequests.length > 0 || invitations.length > 0) && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {pendingRequests.length > 0 && (
            <Card className="p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-[15.5px] font-semibold">Pending Access Requests</h2>
                <Badge tone="warning">{pendingRequests.length} awaiting</Badge>
              </div>
              <div className="space-y-2.5">
                {pendingRequests.map((reqItem) => (
                  <div
                    key={reqItem.id}
                    className="flex flex-col gap-2.5 rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)]/70 p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[13.5px] font-semibold">{reqItem.fullName}</p>
                      <p className="truncate text-[12px] text-[var(--gs-muted)]">{reqItem.email}</p>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        <Badge tone={reqItem.emailVerified ? "success" : "warning"}>
                          {reqItem.emailVerified ? "Email Verified" : "Unverified Email"}
                        </Badge>
                        {reqItem.authProviders.map((pr) => (
                          <Badge key={pr} tone="neutral">
                            {pr === "google.com" ? "Google" : "Email"}
                          </Badge>
                        ))}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Button
                        size="sm"
                        disabled={!reqItem.emailVerified}
                        onClick={() => {
                          setApproveTarget(reqItem);
                          setApproveForm({
                            roleSlug: "employee",
                            departmentId: departments[0]?.id || "",
                            designation: "Team Member",
                            employeeCode: "",
                          });
                        }}
                        icon={<CheckCircle2 className="h-3.5 w-3.5" />}
                      >
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void handleRejectRequest(reqItem)}
                        icon={<XCircle className="h-3.5 w-3.5" />}
                      >
                        Decline
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {invitations.length > 0 && (
            <Card className="p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-[15.5px] font-semibold">Pending Invitations</h2>
                <Badge tone="sage">{invitations.length} open</Badge>
              </div>
              <div className="space-y-2.5">
                {invitations.map((inv) => (
                  <div
                    key={inv.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)]/70 p-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[13.5px] font-semibold">
                        {inv.fullName} · {inv.employeeCode}
                      </p>
                      <p className="truncate text-[12px] text-[var(--gs-muted)]">
                        {inv.email} · {inv.designation} ({inv.roleSlug})
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void handleRevokeInvitation(inv.id)}
                    >
                      Revoke
                    </Button>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
      )}

      {/* Filters Bar */}
      <Card className="p-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
          <div className="relative md:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--gs-muted)]" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by name, designation, employee ID, or skill..."
              className="h-10 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] pl-9.5 pr-3 text-[13.5px] text-[var(--gs-text)] placeholder:text-[var(--gs-muted)] focus:border-[var(--gs-forest)] focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter by department"
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="h-10 rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px] text-[var(--gs-text)] focus:border-[var(--gs-forest)] focus:outline-none cursor-pointer"
          >
            <option value="">All Departments</option>
            {departments.map((d) => (
              <option key={d.id} value={String(d.id)}>
                {d.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-10 rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px] text-[var(--gs-text)] focus:border-[var(--gs-forest)] focus:outline-none cursor-pointer"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="on_leave">On Leave</option>
            {canManage && <option value="inactive">Inactive</option>}
          </select>
        </div>
      </Card>

      {/* Content */}
      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <Skeleton key={i} className="h-52 rounded-[14px]" />
          ))}
        </div>
      ) : employees.length === 0 ? (
        <EmptyState
          icon={<Users className="h-5 w-5" />}
          title="No matching employees"
          description="Try clearing your search filter or choosing a different department."
          action={
            <Button
              variant="outline"
              onClick={() => {
                setQuery("");
                setDeptFilter("");
                setStatusFilter("all");
              }}
            >
              Reset Filters
            </Button>
          }
        />
      ) : viewMode === "grid" ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {employees.map((emp) => {
            const st = STATUS_BADGE[emp.employmentStatus] ?? {
              label: emp.employmentStatus,
              tone: "neutral" as BadgeTone,
            };
            return (
              <Card key={emp.id} interactive className="flex flex-col justify-between">
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar name={emp.fullName} src={emp.avatarUrl} size="lg" />
                      <div className="min-w-0">
                        <h3 className="truncate text-[16px] font-semibold text-[var(--gs-text)]">
                          {emp.fullName}
                        </h3>
                        <p className="truncate text-[13px] text-[var(--gs-muted)]">
                          {emp.designation}
                        </p>
                      </div>
                    </div>
                    <Badge tone={st.tone}>{st.label}</Badge>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-1.5">
                    <Badge tone="sage">{emp.departmentName}</Badge>
                    <Badge tone="neutral">{emp.employeeCode}</Badge>
                  </div>

                  <div className="mt-4 space-y-1.5 text-[13px] text-[var(--gs-muted)]">
                    <p className="flex items-center gap-2 truncate">
                      <Mail className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{emp.workEmail}</span>
                    </p>
                    <p className="flex items-center gap-2 truncate">
                      {emp.phoneRestricted ? (
                        <>
                          <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                          <span>Contact restricted by role</span>
                        </>
                      ) : (
                        <>
                          <Phone className="h-3.5 w-3.5 shrink-0" />
                          <span>{emp.phone || "No phone listed"}</span>
                        </>
                      )}
                    </p>
                  </div>
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-[var(--gs-border)] pt-3.5">
                  <span className="text-[12px] text-[var(--gs-muted)]">{emp.roleName}</span>
                  <Link
                    to={`/employees/${emp.id}`}
                    className="text-[13px] font-medium text-[var(--gs-accent-text)] hover:underline"
                  >
                    View Profile →
                  </Link>
                </div>
              </Card>
            );
          })}
        </div>
      ) : (
        <Card className="overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13.5px]">
              <thead>
                <tr className="border-b border-[var(--gs-border)] bg-[var(--gs-bg)] text-[11.5px] uppercase tracking-wider text-[var(--gs-muted)]">
                  <th className="px-5 py-3 font-medium">Employee</th>
                  <th className="px-4 py-3 font-medium">ID</th>
                  <th className="px-4 py-3 font-medium">Department</th>
                  <th className="px-4 py-3 font-medium">Contact</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--gs-border)]">
                {employees.map((emp) => {
                  const st = STATUS_BADGE[emp.employmentStatus] ?? {
                    label: emp.employmentStatus,
                    tone: "neutral" as BadgeTone,
                  };
                  return (
                    <tr key={emp.id} className="hover:bg-[var(--gs-sage-soft)]/40">
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-3">
                          <Avatar name={emp.fullName} src={emp.avatarUrl} size="sm" />
                          <div>
                            <p className="font-medium text-[var(--gs-text)]">{emp.fullName}</p>
                            <p className="text-[12px] text-[var(--gs-muted)]">{emp.designation}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-[12px] text-[var(--gs-muted)]">
                        {emp.employeeCode}
                      </td>
                      <td className="px-4 py-3 text-[var(--gs-muted)]">{emp.departmentName}</td>
                      <td className="px-4 py-3 text-[var(--gs-muted)]">
                        <p>{emp.workEmail}</p>
                        {!emp.phoneRestricted && emp.phone && (
                          <p className="text-[12px]">{emp.phone}</p>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={st.tone}>{st.label}</Badge>
                      </td>
                      <td className="px-5 py-3 text-right">
                        <Link
                          to={`/employees/${emp.id}`}
                          className="text-[13px] font-medium text-[var(--gs-accent-text)] hover:underline"
                        >
                          View Profile
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Admin Add Employee Modal */}
      <Modal
        open={addOpen}
        onClose={closeAddModal}
        title="Add New Employee"
        subtitle="Create a Grow Socialee account with role-scoped permissions."
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleCreateEmployee} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">Full Name *</label>
              <input
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px] focus:border-[var(--gs-forest)] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">Work Email *</label>
              <input
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px] focus:border-[var(--gs-forest)] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">
                Initial Password (min 8 chars) *
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px] focus:border-[var(--gs-forest)] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">Designation *</label>
              <input
                required
                placeholder="e.g. Video Editor"
                value={form.designation}
                onChange={(e) => setForm({ ...form, designation: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px] focus:border-[var(--gs-forest)] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">Department</label>
              <select
                value={form.departmentId}
                onChange={(e) => setForm({ ...form, departmentId: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px] focus:border-[var(--gs-forest)] focus:outline-none"
              >
                <option value="">Select department</option>
                {departments.map((d) => (
                  <option key={d.id} value={String(d.id)}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">Portal Role *</label>
              <select
                value={form.roleSlug}
                onChange={(e) => setForm({ ...form, roleSlug: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px] focus:border-[var(--gs-forest)] focus:outline-none"
              >
                <option value="employee">Employee</option>
                <option value="manager">Manager</option>
                <option value="admin">Admin</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">Joining Date *</label>
              <input
                type="date"
                required
                value={form.joiningDate}
                onChange={(e) => setForm({ ...form, joiningDate: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px] focus:border-[var(--gs-forest)] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">Phone</label>
              <input
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px] focus:border-[var(--gs-forest)] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[12.5px] font-medium">
              Skills (comma-separated)
            </label>
            <input
              placeholder="Premiere Pro, After Effects, Storytelling"
              value={form.skills}
              onChange={(e) => setForm({ ...form, skills: e.target.value })}
              className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px] focus:border-[var(--gs-forest)] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-[12.5px] font-medium">Role Summary / Bio</label>
            <textarea
              rows={2}
              value={form.bio}
              onChange={(e) => setForm({ ...form, bio: e.target.value })}
              className="w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] p-3 text-[13.5px] focus:border-[var(--gs-forest)] focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <Button type="button" variant="outline" onClick={closeAddModal}>
              Cancel
            </Button>
            <Button type="submit" loading={creating}>
              Create Employee
            </Button>
          </div>
        </form>
      </Modal>

      {/* Admin Approve Pending Access Request Modal */}
      <Modal
        open={Boolean(approveTarget)}
        onClose={() => setApproveTarget(null)}
        title={`Approve ${approveTarget?.fullName || ""}`}
        subtitle={approveTarget?.email}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleApproveRequest} className="space-y-4">
          <div>
            <label className="mb-1 block text-[12.5px] font-medium">Designation *</label>
            <input
              required
              value={approveForm.designation}
              onChange={(e) => setApproveForm({ ...approveForm, designation: e.target.value })}
              className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">Department</label>
              <select
                value={approveForm.departmentId}
                onChange={(e) => setApproveForm({ ...approveForm, departmentId: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
              >
                <option value="">Unassigned</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">Portal Role</label>
              <select
                value={approveForm.roleSlug}
                onChange={(e) => setApproveForm({ ...approveForm, roleSlug: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
              >
                <option value="employee">Employee</option>
                <option value="manager">Manager</option>
                <option value="admin">Admin</option>
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-[12.5px] font-medium">
              Employee Code (optional — auto-assigned if blank)
            </label>
            <input
              placeholder="e.g. GS-002"
              value={approveForm.employeeCode}
              onChange={(e) => setApproveForm({ ...approveForm, employeeCode: e.target.value })}
              className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
            />
          </div>
          <div className="flex justify-end gap-2.5 pt-2">
            <Button type="button" variant="outline" onClick={() => setApproveTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={approving}>
              Approve Access
            </Button>
          </div>
        </form>
      </Modal>

      {/* Admin Invite Employee Modal */}
      <Modal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Invite Employee"
        subtitle="Pre-assign role and department. Once they verify that email or sign in with Google, access activates automatically."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleCreateInvitation} className="space-y-4">
          <div>
            <label className="mb-1 block text-[12.5px] font-medium">Full Name *</label>
            <input
              required
              value={inviteForm.fullName}
              onChange={(e) => setInviteForm({ ...inviteForm, fullName: e.target.value })}
              className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[12.5px] font-medium">Work Email *</label>
            <input
              type="email"
              required
              value={inviteForm.email}
              onChange={(e) => setInviteForm({ ...inviteForm, email: e.target.value })}
              className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[12.5px] font-medium">Designation *</label>
            <input
              required
              value={inviteForm.designation}
              onChange={(e) => setInviteForm({ ...inviteForm, designation: e.target.value })}
              className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">Department</label>
              <select
                value={inviteForm.departmentId}
                onChange={(e) => setInviteForm({ ...inviteForm, departmentId: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
              >
                <option value="">Unassigned</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">Portal Role</label>
              <select
                value={inviteForm.roleSlug}
                onChange={(e) => setInviteForm({ ...inviteForm, roleSlug: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
              >
                <option value="employee">Employee</option>
                <option value="manager">Manager</option>
                <option value="admin">Admin</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2.5 pt-2">
            <Button type="button" variant="outline" onClick={() => setInviteOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={inviting}>
              Create Invitation
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
