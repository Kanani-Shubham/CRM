import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  Briefcase,
  Calendar,
  CheckSquare,
  Clock,
  Edit3,
  FileText,
  FolderKanban,
  Lock,
  Mail,
  Phone,
  Shield,
  UserCheck,
  UserX,
} from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import {
  Avatar,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Modal,
  Skeleton,
  cn,
  type BadgeTone,
} from "@/components/ui/Primitives";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import {
  apiRequest,
  formatDateReadable,
  formatMinutesAsHours,
  formatTimeShort,
} from "@/lib/api";
import type { EmployeeProfileResponse } from "@/types/portal";

type ProfileTab = "overview" | "attendance" | "tasks" | "projects" | "documents";

const STATUS_BADGE: Record<string, { label: string; tone: BadgeTone }> = {
  active: { label: "Active", tone: "success" },
  on_leave: { label: "On Leave", tone: "warning" },
  inactive: { label: "Inactive", tone: "error" },
};

export function EmployeeProfilePage() {
  const { id } = useParams();
  const { user, hasPermission } = useAuth();
  const { pushToast } = useToast();

  const [data, setData] = useState<EmployeeProfileResponse | null>(null);
  const [departments, setDepartments] = useState<Array<{ id: number; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ProfileTab>("overview");

  const [editOpen, setEditOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);

  const [editForm, setEditForm] = useState({
    fullName: "",
    designation: "",
    departmentId: "",
    roleSlug: "employee",
    employmentStatus: "active",
    phone: "",
    personalEmail: "",
    emergencyContact: "",
    address: "",
    skills: "",
    bio: "",
    hrNotes: "",
  });

  const canManage = hasPermission("employees.manage");

  const loadProfile = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const [profileRes, metaRes] = await Promise.all([
        apiRequest<EmployeeProfileResponse>(`/api/employees/${id}`),
        apiRequest<{ departments: Array<{ id: number; name: string }> }>("/api/settings/meta"),
      ]);
      setData(profileRes);
      setDepartments(metaRes.departments);
      const emp = profileRes.employee;
      setEditForm({
        fullName: emp.fullName,
        designation: emp.designation,
        departmentId: emp.departmentId ? String(emp.departmentId) : "",
        roleSlug: emp.roleSlug,
        employmentStatus: emp.employmentStatus,
        phone: emp.phone || "",
        personalEmail: emp.confidential?.personalEmail || "",
        emergencyContact: emp.confidential?.emergencyContact || "",
        address: emp.confidential?.address || "",
        skills: emp.skills.join(", "),
        bio: emp.bio || "",
        hrNotes: emp.confidential?.hrNotes || "",
      });
    } catch (err) {
      pushToast(
        "Unable to load employee profile",
        "error",
        err instanceof Error ? err.message : undefined
      );
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [id, pushToast]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!data) return;
    setSaving(true);
    try {
      await apiRequest(`/api/employees/${data.employee.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          fullName: editForm.fullName,
          designation: editForm.designation,
          departmentId: editForm.departmentId ? Number(editForm.departmentId) : null,
          roleSlug: editForm.roleSlug,
          employmentStatus: editForm.employmentStatus,
          phone: editForm.phone,
          personalEmail: editForm.personalEmail,
          emergencyContact: editForm.emergencyContact,
          address: editForm.address,
          skills: editForm.skills
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          bio: editForm.bio,
          hrNotes: editForm.hrNotes,
        }),
      });
      pushToast("Employee profile updated", "success");
      setEditOpen(false);
      await loadProfile();
    } catch (err) {
      pushToast("Update failed", "error", err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const handleDeactivateToggle = async () => {
    if (!data) return;
    setActionLoading(true);
    try {
      const endpoint = data.employee.isActive ? "deactivate" : "reactivate";
      await apiRequest(`/api/employees/${data.employee.id}/${endpoint}`, {
        method: "POST",
      });
      pushToast(
        data.employee.isActive ? "Employee deactivated" : "Employee reactivated",
        "success"
      );
      setConfirmDeactivate(false);
      await loadProfile();
    } catch (err) {
      pushToast("Action failed", "error", err instanceof Error ? err.message : undefined);
    } finally {
      setActionLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-44 rounded-[14px]" />
        <Skeleton className="h-64 rounded-[14px]" />
      </div>
    );
  }

  if (!data) {
    return (
      <EmptyState
        icon={<Shield className="h-5 w-5" />}
        title="Employee record unavailable"
        description="This profile could not be found or you do not have permission to view it."
        action={
          <Link to="/employees">
            <Button variant="outline">Back to Directory</Button>
          </Link>
        }
      />
    );
  }

  const emp = data.employee;
  const st = STATUS_BADGE[emp.employmentStatus] ?? {
    label: emp.employmentStatus,
    tone: "neutral" as BadgeTone,
  };
  const isSelf = user?.id === emp.id;

  const tabs: Array<{ key: ProfileTab; label: string }> = [
    { key: "overview", label: "Overview" },
    { key: "attendance", label: "Attendance" },
    { key: "tasks", label: `Tasks (${data.tabs.tasks.length})` },
    { key: "projects", label: `Projects (${data.tabs.projects.length})` },
    { key: "documents", label: `Documents (${data.tabs.documents.length})` },
  ];

  return (
    <div className="space-y-6">
      <div>
        <Link
          to="/employees"
          className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--gs-muted)] hover:text-[var(--gs-text)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Employee Directory
        </Link>
      </div>

      {/* Profile Header Card */}
      <Card className="p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <Avatar name={emp.fullName} src={emp.avatarUrl} size="xl" />
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-[24px] sm:text-[26px] font-semibold tracking-tight text-[var(--gs-text)]">
                  {emp.fullName}
                </h1>
                <Badge tone={st.tone}>{st.label}</Badge>
                <Badge tone="neutral">{emp.employeeCode}</Badge>
              </div>
              <p className="mt-1 text-[14.5px] text-[var(--gs-muted)]">
                {emp.designation} · {emp.departmentName}
              </p>
              <div className="mt-2.5 flex flex-wrap items-center gap-4 text-[13px] text-[var(--gs-muted)]">
                <span className="inline-flex items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5" />
                  {emp.workEmail}
                </span>
                {emp.phone && (
                  <span className="inline-flex items-center gap-1.5">
                    <Phone className="h-3.5 w-3.5" />
                    {emp.phone}
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5" />
                  Joined {formatDateReadable(emp.joiningDate)}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {canManage && (
              <>
                <Button
                  variant="outline"
                  onClick={() => setEditOpen(true)}
                  icon={<Edit3 className="h-4 w-4" />}
                >
                  Edit Employee
                </Button>
                {!isSelf && (
                  <Button
                    variant={emp.isActive ? "danger" : "secondary"}
                    onClick={() =>
                      emp.isActive ? setConfirmDeactivate(true) : void handleDeactivateToggle()
                    }
                    loading={actionLoading}
                    icon={
                      emp.isActive ? (
                        <UserX className="h-4 w-4" />
                      ) : (
                        <UserCheck className="h-4 w-4" />
                      )
                    }
                  >
                    {emp.isActive ? "Deactivate" : "Reactivate"}
                  </Button>
                )}
              </>
            )}
            {isSelf && !canManage && (
              <Link to="/profile">
                <Button variant="outline" icon={<Edit3 className="h-4 w-4" />}>
                  Edit My Profile
                </Button>
              </Link>
            )}
          </div>
        </div>

        <div className="mt-5 flex gap-1 overflow-x-auto border-t border-[var(--gs-border)] pt-3.5">
          {tabs.map((t) => {
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={cn(
                  "relative rounded-lg px-3.5 py-1.5 text-[13px] font-medium whitespace-nowrap transition-colors duration-150 cursor-pointer",
                  active
                    ? "text-[var(--gs-text)] font-semibold"
                    : "text-[var(--gs-muted)] hover:bg-black/[0.04] dark:hover:bg-white/[0.06] hover:text-[var(--gs-text)]"
                )}
              >
                {active && (
                  <motion.span
                    layoutId="gs-profile-tab-active"
                    transition={{ duration: 0.2, ease: "easeOut" }}
                    className="absolute inset-0 rounded-lg border border-[var(--gs-border)] bg-[var(--gs-card-solid)] shadow-xs"
                  />
                )}
                <span className="relative z-10">{t.label}</span>
              </button>
            );
          })}
        </div>
      </Card>

      <AnimatePresence mode="wait">
        <motion.div
          key={tab}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.15, ease: "easeOut" }}
        >

      {/* TAB: OVERVIEW */}
      {tab === "overview" && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <Card className="lg:col-span-2 space-y-5">
            <div>
              <h2 className="text-[16px] font-semibold">About & Role Focus</h2>
              <p className="mt-2 text-[14px] leading-relaxed text-[var(--gs-muted)]">
                {emp.bio || "No bio added yet."}
              </p>
            </div>

            <div>
              <h3 className="text-[14px] font-semibold">Core Skills</h3>
              {emp.skills.length === 0 ? (
                <p className="mt-1.5 text-[13px] text-[var(--gs-muted)]">No skills listed.</p>
              ) : (
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {emp.skills.map((skill) => (
                    <Badge key={skill} tone="sage">
                      {skill}
                    </Badge>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 border-t border-[var(--gs-border)] pt-4 sm:grid-cols-2">
              <div>
                <p className="text-[12px] text-[var(--gs-muted)]">Reporting Manager</p>
                <p className="mt-0.5 text-[14px] font-medium">
                  {emp.reportingManagerName || "Executive / Self"}
                </p>
              </div>
              <div>
                <p className="text-[12px] text-[var(--gs-muted)]">Portal Role</p>
                <p className="mt-0.5 text-[14px] font-medium">{emp.roleName}</p>
              </div>
            </div>
          </Card>

          <Card>
            <div className="flex items-center justify-between">
              <h2 className="text-[16px] font-semibold">HR & Emergency Details</h2>
              <Lock className="h-4 w-4 text-[var(--gs-muted)]" />
            </div>

            {emp.confidential ? (
              <div className="mt-4 space-y-3.5 text-[13.5px]">
                <div>
                  <p className="text-[12px] text-[var(--gs-muted)]">Personal Email</p>
                  <p className="mt-0.5 font-medium">{emp.confidential.personalEmail || "—"}</p>
                </div>
                <div>
                  <p className="text-[12px] text-[var(--gs-muted)]">Emergency Contact</p>
                  <p className="mt-0.5 font-medium">{emp.confidential.emergencyContact || "—"}</p>
                </div>
                <div>
                  <p className="text-[12px] text-[var(--gs-muted)]">Address</p>
                  <p className="mt-0.5 font-medium">{emp.confidential.address || "—"}</p>
                </div>
                {emp.confidential.hrNotes !== null && (
                  <div className="border-t border-[var(--gs-border)] pt-3">
                    <p className="text-[12px] text-[var(--gs-muted)]">Confidential HR Notes</p>
                    <p className="mt-0.5 text-[13px] text-[var(--gs-text)]">
                      {emp.confidential.hrNotes || "No internal HR notes."}
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-5 rounded-xl border border-dashed border-[var(--gs-border)] bg-[var(--gs-bg)] p-4 text-center">
                <Shield className="mx-auto h-5 w-5 text-[var(--gs-muted)]" />
                <p className="mt-2 text-[13px] font-medium">Restricted Information</p>
                <p className="mt-1 text-[12px] text-[var(--gs-muted)]">
                  Confidential HR and emergency contacts are hidden based on your role permissions.
                </p>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* TAB: ATTENDANCE */}
      {tab === "attendance" && (
        <Card>
          {data.tabs.attendanceRestricted ? (
            <EmptyState
              icon={<Lock className="h-5 w-5" />}
              title="Attendance records are private"
              description="Employees can view only their own attendance records. Managers can view team attendance as permitted by their role."
            />
          ) : !data.tabs.attendance || data.tabs.attendance.length === 0 ? (
            <EmptyState
              icon={<Clock className="h-5 w-5" />}
              title="No attendance records yet"
              description="Check-in entries will appear here once recorded."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13.5px]">
                <thead>
                  <tr className="border-b border-[var(--gs-border)] text-[11.5px] uppercase tracking-wider text-[var(--gs-muted)]">
                    <th className="py-2.5 pr-4 font-medium">Date</th>
                    <th className="py-2.5 pr-4 font-medium">Status</th>
                    <th className="py-2.5 pr-4 font-medium">Check In</th>
                    <th className="py-2.5 pr-4 font-medium">Check Out</th>
                    <th className="py-2.5 font-medium">Total Worked</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--gs-border)]">
                  {data.tabs.attendance.map((a) => (
                    <tr key={a.id}>
                      <td className="py-2.5 pr-4 font-medium">
                        {formatDateReadable(a.work_date)}
                      </td>
                      <td className="py-2.5 pr-4 capitalize">
                        <Badge tone={a.status === "present" ? "success" : "warning"}>
                          {a.status.replace("_", " ")}
                        </Badge>
                      </td>
                      <td className="py-2.5 pr-4 text-[var(--gs-muted)]">
                        {formatTimeShort(a.check_in_at)}
                      </td>
                      <td className="py-2.5 pr-4 text-[var(--gs-muted)]">
                        {formatTimeShort(a.check_out_at)}
                      </td>
                      <td className="py-2.5 text-[var(--gs-muted)]">
                        {a.total_minutes > 0 ? formatMinutesAsHours(a.total_minutes) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* TAB: TASKS */}
      {tab === "tasks" && (
        <Card>
          {data.tabs.tasksRestricted ? (
            <EmptyState
              icon={<Lock className="h-5 w-5" />}
              title="Task list is private"
              description="Employees can view only their own assigned tasks. Admins and Managers can review team tasks."
            />
          ) : data.tabs.tasks.length === 0 ? (
            <EmptyState
              icon={<CheckSquare className="h-5 w-5" />}
              title="No tasks assigned"
              description="Tasks assigned to this team member will appear here."
            />
          ) : (
            <div className="space-y-2.5">
              {data.tabs.tasks.map((t) => (
                <div
                  key={t.id}
                  className="flex flex-col gap-2 rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] p-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <p className="text-[14px] font-medium">{t.title}</p>
                    <p className="text-[12px] text-[var(--gs-muted)]">
                      {t.project_name || "General"} · Due{" "}
                      {t.due_date ? formatDateReadable(t.due_date) : "Unscheduled"}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone="neutral" className="capitalize">
                      {t.priority}
                    </Badge>
                    <Badge tone={t.status === "completed" ? "success" : "sage"} className="capitalize">
                      {t.status.replace("_", " ")}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* TAB: PROJECTS */}
      {tab === "projects" && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {data.tabs.projects.length === 0 ? (
            <div className="md:col-span-2">
              <EmptyState
                icon={<FolderKanban className="h-5 w-5" />}
                title="No projects assigned"
                description="Active and past project memberships will appear here."
              />
            </div>
          ) : (
            data.tabs.projects.map((p) => (
              <Card key={p.id}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-[15.5px] font-semibold">{p.name}</h3>
                    <p className="text-[12.5px] text-[var(--gs-muted)]">
                      {p.client_name} · Role: <span className="capitalize">{p.role_in_project}</span>
                    </p>
                  </div>
                  <Badge tone="sage">{p.progressPercent}%</Badge>
                </div>
                <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[var(--gs-sage-soft)]">
                  <div
                    className="h-full rounded-full bg-[var(--gs-forest)]"
                    style={{ width: `${p.progressPercent}%` }}
                  />
                </div>
                <p className="mt-2 text-[12px] text-[var(--gs-muted)]">
                  Deadline: {formatDateReadable(p.deadline)}
                </p>
              </Card>
            ))
          )}
        </div>
      )}

      {/* TAB: DOCUMENTS */}
      {tab === "documents" && (
        <Card>
          {data.tabs.documents.length === 0 ? (
            <EmptyState
              icon={<FileText className="h-5 w-5" />}
              title="No accessible HR documents yet"
              description="HR documents and policies are scheduled for Phase 3."
            />
          ) : (
            <div className="space-y-2.5">
              {data.tabs.documents.map((doc) => (
                <div
                  key={doc.id}
                  className="flex items-center justify-between rounded-xl border border-[var(--gs-border)] p-3.5"
                >
                  <div className="flex items-center gap-3">
                    <Briefcase className="h-4.5 w-4.5 text-[var(--gs-forest)]" />
                    <div>
                      <p className="text-[14px] font-medium">{doc.title}</p>
                      <p className="text-[12px] text-[var(--gs-muted)]">
                        {doc.category} · v{doc.version}
                      </p>
                    </div>
                  </div>
                  <Badge tone="neutral">{doc.access_level}</Badge>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
        </motion.div>
      </AnimatePresence>

      {/* Admin Edit Modal */}
      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title={`Edit ${emp.fullName}`}
        subtitle="Changes are logged in the company audit trail."
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSaveEdit} className="space-y-4">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">Full Name</label>
              <input
                required
                value={editForm.fullName}
                onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px] focus:border-[var(--gs-forest)] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">Designation</label>
              <input
                required
                value={editForm.designation}
                onChange={(e) => setEditForm({ ...editForm, designation: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px] focus:border-[var(--gs-forest)] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">Department</label>
              <select
                value={editForm.departmentId}
                onChange={(e) => setEditForm({ ...editForm, departmentId: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px] focus:border-[var(--gs-forest)] focus:outline-none"
              >
                <option value="">Unassigned</option>
                {departments.map((d) => (
                  <option key={d.id} value={String(d.id)}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">Portal Role</label>
              <select
                value={editForm.roleSlug}
                onChange={(e) => setEditForm({ ...editForm, roleSlug: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px] focus:border-[var(--gs-forest)] focus:outline-none"
              >
                <option value="employee">Employee</option>
                <option value="manager">Manager</option>
                <option value="admin">Admin</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">Employment Status</label>
              <select
                value={editForm.employmentStatus}
                onChange={(e) => setEditForm({ ...editForm, employmentStatus: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px] focus:border-[var(--gs-forest)] focus:outline-none"
              >
                <option value="active">Active</option>
                <option value="on_leave">On Leave</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">Phone</label>
              <input
                value={editForm.phone}
                onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px] focus:border-[var(--gs-forest)] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[12.5px] font-medium">Skills (comma-separated)</label>
            <input
              value={editForm.skills}
              onChange={(e) => setEditForm({ ...editForm, skills: e.target.value })}
              className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px] focus:border-[var(--gs-forest)] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-[12.5px] font-medium">Confidential HR Notes</label>
            <textarea
              rows={2}
              value={editForm.hrNotes}
              onChange={(e) => setEditForm({ ...editForm, hrNotes: e.target.value })}
              className="w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] p-3 text-[13.5px] focus:border-[var(--gs-forest)] focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <Button type="button" variant="outline" onClick={() => setEditOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              Save Changes
            </Button>
          </div>
        </form>
      </Modal>

      {/* Deactivate Confirmation Dialog */}
      <ConfirmDialog
        open={confirmDeactivate}
        onClose={() => setConfirmDeactivate(false)}
        onConfirm={handleDeactivateToggle}
        title={`Deactivate ${emp.fullName}?`}
        description="This immediately revokes their active portal sessions and prevents sign-in until reactivated by an Admin."
        confirmLabel="Deactivate Account"
        danger
        loading={actionLoading}
      />
    </div>
  );
}
