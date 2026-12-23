import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  FolderKanban,
  LogIn,
  LogOut,
  Megaphone,
  Pin,
  Shield,
  Users,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AnimatedNumber,
  AnimatedProgress,
  Badge,
  Button,
  Card,
  EmptyState,
  Modal,
  Skeleton,
  StaggerGrid,
  StaggerItem,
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
import type { DashboardResponse, TaskStatus } from "@/types/portal";

function getGreeting(): string {
  const hr = new Date().getHours();
  if (hr < 12) return "Good morning";
  if (hr < 17) return "Good afternoon";
  return "Good evening";
}

const TASK_STATUS_LABEL: Record<TaskStatus, { label: string; tone: BadgeTone }> = {
  todo: { label: "To Do", tone: "neutral" },
  in_progress: { label: "In Progress", tone: "sage" },
  under_review: { label: "Under Review", tone: "warning" },
  revision_required: { label: "Revision Required", tone: "error" },
  completed: { label: "Completed", tone: "success" },
};

const ATTENDANCE_TONE: Record<string, { label: string; tone: BadgeTone }> = {
  present: { label: "Present", tone: "success" },
  late: { label: "Late", tone: "warning" },
  half_day: { label: "Half Day", tone: "warning" },
  on_leave: { label: "On Leave", tone: "sage" },
  absent: { label: "Absent", tone: "error" },
  not_checked_in: { label: "Not Checked In", tone: "neutral" },
};

export function DashboardPage() {
  const { user, hasPermission } = useAuth();
  const { pushToast } = useToast();

  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<"manager" | "personal">(
    hasPermission("dashboard.manager") ? "manager" : "personal"
  );
  const [attLoading, setAttLoading] = useState(false);
  const [updatingTaskId, setUpdatingTaskId] = useState<string | null>(null);
  const [rosterFilter, setRosterFilter] = useState<"all" | "present" | "unmarked">("all");

  // Leave decision modal state
  const [leaveModal, setLeaveModal] = useState<{
    id: string;
    employeeName: string;
    decision: "approved" | "rejected";
  } | null>(null);
  const [leaveRemarks, setLeaveRemarks] = useState("");
  const [leaveSubmitting, setLeaveSubmitting] = useState(false);

  const loadDashboard = useCallback(async () => {
    try {
      const res = await apiRequest<DashboardResponse>("/api/dashboard");
      setData(res);
    } catch (err) {
      pushToast(
        "Unable to load dashboard",
        "error",
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const handleCheckIn = async () => {
    setAttLoading(true);
    try {
      const res = await apiRequest<{ status: string; lateMinutes: number }>(
        "/api/attendance/check-in",
        { method: "POST" }
      );
      pushToast(
        "Checked in",
        "success",
        res.lateMinutes > 0
          ? `Recorded at server time (${res.lateMinutes}m after shift start).`
          : "Attendance recorded using server timestamp."
      );
      await loadDashboard();
    } catch (err) {
      pushToast("Check-in failed", "error", err instanceof Error ? err.message : undefined);
    } finally {
      setAttLoading(false);
    }
  };

  const handleCheckOut = async () => {
    setAttLoading(true);
    try {
      const res = await apiRequest<{ totalMinutes: number }>("/api/attendance/check-out", {
        method: "POST",
      });
      pushToast(
        "Checked out",
        "success",
        `Total working time logged: ${formatMinutesAsHours(res.totalMinutes)}`
      );
      await loadDashboard();
    } catch (err) {
      pushToast("Check-out failed", "error", err instanceof Error ? err.message : undefined);
    } finally {
      setAttLoading(false);
    }
  };

  const handleTaskStatusChange = async (taskId: string, status: TaskStatus) => {
    setUpdatingTaskId(taskId);
    try {
      await apiRequest(`/api/tasks/${taskId}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      pushToast("Task updated", "success");
      await loadDashboard();
    } catch (err) {
      pushToast("Update failed", "error", err instanceof Error ? err.message : undefined);
    } finally {
      setUpdatingTaskId(null);
    }
  };

  const submitLeaveDecision = async () => {
    if (!leaveModal) return;
    setLeaveSubmitting(true);
    try {
      await apiRequest(`/api/leaves/${leaveModal.id}/decision`, {
        method: "POST",
        body: JSON.stringify({
          decision: leaveModal.decision,
          remarks: leaveRemarks,
        }),
      });
      pushToast(
        `Leave ${leaveModal.decision}`,
        "success",
        `${leaveModal.employeeName} has been notified.`
      );
      setLeaveModal(null);
      setLeaveRemarks("");
      await loadDashboard();
    } catch (err) {
      pushToast("Action failed", "error", err instanceof Error ? err.message : undefined);
    } finally {
      setLeaveSubmitting(false);
    }
  };

  if (loading || !data) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div className="space-y-2">
            <Skeleton className="h-8 w-64" />
            <Skeleton className="h-4 w-44" />
          </div>
          <Skeleton className="h-10 w-36" />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-28 rounded-[14px]" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <Skeleton className="h-72 rounded-[14px] lg:col-span-2" />
          <Skeleton className="h-72 rounded-[14px]" />
        </div>
      </div>
    );
  }

  const firstName = user?.profile.fullName.split(" ")[0] || "Team";
  const todayFormatted = new Date().toLocaleDateString([], {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });

  const isManager = Boolean(data.manager);
  const showManager = isManager && viewMode === "manager";
  const att = data.personal.attendance;
  const isCheckedIn = Boolean(att?.check_in_at && !att?.check_out_at);
  const isCheckedOut = Boolean(att?.check_in_at && att?.check_out_at);

  return (
    <div className="space-y-4">
      {/* Compact Hero Greeting & Shift Control */}
      <Card variant="glass" className="px-5 py-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-[24px] sm:text-[26px] font-semibold tracking-tight text-[var(--gs-text)]">
              {getGreeting()}, {firstName}
            </h1>
            <p className="mt-0.5 text-[13px] text-[var(--gs-muted)]">
              {todayFormatted} · {user?.profile.designation}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {isManager && (
              <div className="inline-flex rounded-xl border border-[var(--gs-border)] bg-black/[0.04] dark:bg-white/[0.07] p-1">
                <button
                  type="button"
                  onClick={() => setViewMode("manager")}
                  className={cn(
                    "rounded-lg px-3 py-1 text-[13px] font-medium transition cursor-pointer",
                    viewMode === "manager"
                      ? "bg-[var(--gs-card-solid)] text-[var(--gs-text)] shadow-xs"
                      : "text-[var(--gs-muted)] hover:text-[var(--gs-text)]"
                  )}
                >
                  Manager Overview
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("personal")}
                  className={cn(
                    "rounded-lg px-3 py-1 text-[13px] font-medium transition cursor-pointer",
                    viewMode === "personal"
                      ? "bg-[var(--gs-card-solid)] text-[var(--gs-text)] shadow-xs"
                      : "text-[var(--gs-muted)] hover:text-[var(--gs-text)]"
                  )}
                >
                  My Workspace
                </button>
              </div>
            )}

            {!isCheckedIn && !isCheckedOut && (
              <Button
                size="sm"
                onClick={handleCheckIn}
                loading={attLoading}
                icon={<LogIn className="h-3.5 w-3.5" />}
              >
                Check In
              </Button>
            )}
            {isCheckedIn && (
              <Button
                size="sm"
                variant="secondary"
                onClick={handleCheckOut}
                loading={attLoading}
                icon={<LogOut className="h-3.5 w-3.5" />}
              >
                Check Out ({formatMinutesAsHours(att?.liveMinutesToday ?? 0)})
              </Button>
            )}
            {isCheckedOut && (
              <Link to="/attendance">
                <Badge tone="success" className="px-3 py-1.5 text-[12.5px] cursor-pointer hover:opacity-90">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Logged {formatMinutesAsHours(att?.total_minutes ?? 0)} today
                </Badge>
              </Link>
            )}
          </div>
        </div>
      </Card>

      {/* MANAGER DASHBOARD */}
      {showManager && data.manager && (
        <div className="space-y-4">
          {/* Actionable KPI Grid */}
          <StaggerGrid className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <StaggerItem>
              <Card interactive className="h-full p-4">
                <div className="flex items-center justify-between">
                  <p className="text-[12.5px] font-medium text-[var(--gs-muted)]">Team Attendance</p>
                  <Users className="h-4 w-4 text-[var(--gs-accent-text)]" />
                </div>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="text-[24px] font-semibold tracking-tight">
                    <AnimatedNumber value={data.manager.stats.presentToday} />
                  </span>
                  <span className="text-[13px] text-[var(--gs-muted)]">
                    / {data.manager.stats.totalEmployees} present
                  </span>
                </div>
                <div className="mt-2.5 flex items-center justify-between gap-2 text-[12px]">
                  <div className="flex items-center gap-1.5">
                    <Badge tone="sage">{data.manager.stats.onLeaveToday} leave</Badge>
                    <Badge tone="neutral">{data.manager.stats.absentToday} unmarked</Badge>
                  </div>
                  <Link
                    to="/attendance"
                    className="font-medium text-[var(--gs-accent-text)] hover:underline whitespace-nowrap"
                  >
                    Roster →
                  </Link>
                </div>
              </Card>
            </StaggerItem>

            <StaggerItem>
              <Card interactive className="h-full p-4">
                <div className="flex items-center justify-between">
                  <p className="text-[12.5px] font-medium text-[var(--gs-muted)]">Task Pipeline</p>
                  <AlertTriangle className="h-4 w-4 text-[var(--gs-warning)]" />
                </div>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="text-[24px] font-semibold tracking-tight">
                    <AnimatedNumber value={data.manager.stats.pendingTasks} />
                  </span>
                  <span className="text-[13px] text-[var(--gs-muted)]">pending tasks</span>
                </div>
                <div className="mt-2.5 flex items-center justify-between gap-2 text-[12px]">
                  <Link to="/tasks?filter=overdue">
                    <Badge
                      tone={data.manager.stats.overdueTasks > 0 ? "error" : "success"}
                      className="cursor-pointer hover:opacity-85"
                    >
                      {data.manager.stats.overdueTasks} overdue
                    </Badge>
                  </Link>
                  <Link
                    to="/tasks"
                    className="font-medium text-[var(--gs-accent-text)] hover:underline"
                  >
                    Task Board →
                  </Link>
                </div>
              </Card>
            </StaggerItem>

            <StaggerItem>
              <Card interactive className="h-full p-4">
                <div className="flex items-center justify-between">
                  <p className="text-[12.5px] font-medium text-[var(--gs-muted)]">Active Projects</p>
                  <FolderKanban className="h-4 w-4 text-[var(--gs-accent-text)]" />
                </div>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="text-[24px] font-semibold tracking-tight">
                    <AnimatedNumber value={data.manager.stats.activeProjects} />
                  </span>
                  <span className="text-[13px] text-[var(--gs-muted)]">
                    <AnimatedNumber value={data.manager.stats.avgProjectCompletion} suffix="%" /> avg
                  </span>
                </div>
                <div className="mt-2.5 flex items-center gap-3">
                  <div className="flex-1">
                    <AnimatedProgress percent={data.manager.stats.avgProjectCompletion} />
                  </div>
                  <Link
                    to="/projects"
                    className="text-[12px] font-medium text-[var(--gs-accent-text)] hover:underline whitespace-nowrap"
                  >
                    Projects →
                  </Link>
                </div>
              </Card>
            </StaggerItem>

            <StaggerItem>
              <Card interactive className="h-full p-4">
                <div className="flex items-center justify-between">
                  <p className="text-[12.5px] font-medium text-[var(--gs-muted)]">Pending Approvals</p>
                  <Clock className="h-4 w-4 text-[var(--gs-warning)]" />
                </div>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="text-[24px] font-semibold tracking-tight">
                    <AnimatedNumber value={data.manager.stats.pendingApprovalsCount} />
                  </span>
                  <span className="text-[13px] text-[var(--gs-muted)]">leave requests</span>
                </div>
                <div className="mt-2.5 flex items-center justify-between text-[12px]">
                  <span className="text-[var(--gs-muted)]">
                    {data.manager.stats.pendingRegistrationsCount
                      ? `${data.manager.stats.pendingRegistrationsCount} access req.`
                      : "Action required"}
                  </span>
                  <Link
                    to={
                      data.manager.stats.pendingRegistrationsCount
                        ? "/employees"
                        : "/leaves"
                    }
                    className="font-medium text-[var(--gs-accent-text)] hover:underline"
                  >
                    Review All →
                  </Link>
                </div>
              </Card>
            </StaggerItem>
          </StaggerGrid>

          {/* Middle row: Workload Chart + Pending Approvals */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2 p-4 sm:p-5">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h2 className="text-[16px] font-semibold text-[var(--gs-text)]">
                    Team Workload Distribution
                  </h2>
                  <p className="text-[12.5px] text-[var(--gs-muted)]">
                    Active vs completed tasks across team members
                  </p>
                </div>
                <div className="flex items-center gap-3 text-[12.5px]">
                  <Link
                    to="/performance"
                    className="font-medium text-[var(--gs-muted)] hover:text-[var(--gs-text)]"
                  >
                    Performance
                  </Link>
                  <Link
                    to="/employees"
                    className="font-medium text-[var(--gs-accent-text)] hover:underline"
                  >
                    Directory →
                  </Link>
                </div>
              </div>
              <div className="h-52 w-full">
                {data.manager.teamWorkload.length === 0 ? (
                  <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-[var(--gs-border)] text-[13px] text-[var(--gs-muted)]">
                    No team workload data yet.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={data.manager.teamWorkload.map((w) => ({
                        name: w.full_name.split(" ")[0],
                        Active: w.active_tasks,
                        Completed: w.completed_tasks,
                      }))}
                      margin={{ top: 6, right: 8, left: -20, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--gs-border)" vertical={false} />
                      <XAxis
                        dataKey="name"
                        interval={0}
                        tickMargin={6}
                        tick={{ fill: "var(--gs-muted)", fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fill: "var(--gs-muted)", fontSize: 11.5 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "var(--gs-card-solid)",
                          borderColor: "var(--gs-border)",
                          borderRadius: "12px",
                          fontSize: "12.5px",
                        }}
                      />
                      <Bar dataKey="Active" fill="#007AFF" radius={[5, 5, 0, 0]} />
                      <Bar dataKey="Completed" fill="#93C5FD" radius={[5, 5, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </Card>

            <Card className="flex flex-col p-4 sm:p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-[16px] font-semibold text-[var(--gs-text)]">
                  Pending Leave Approvals
                </h2>
                <Link to="/leaves">
                  <Badge tone={data.manager.pendingApprovals.length > 0 ? "warning" : "success"}>
                    {data.manager.pendingApprovals.length} open
                  </Badge>
                </Link>
              </div>

              <div className="flex-1 space-y-2.5 overflow-y-auto max-h-56">
                {data.manager.pendingApprovals.length === 0 ? (
                  <div className="py-8 text-center">
                    <CheckCircle2 className="mx-auto h-6 w-6 text-[var(--gs-success)]" />
                    <p className="mt-2 text-[13.5px] font-medium">No pending leave requests</p>
                    <p className="text-[12px] text-[var(--gs-muted)]">All requests reviewed.</p>
                  </div>
                ) : (
                  data.manager.pendingApprovals.map((lr) => (
                    <div
                      key={lr.id}
                      className="rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)]/70 p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <Link
                            to={`/employees/${lr.user_id}`}
                            className="text-[13.5px] font-semibold text-[var(--gs-text)] hover:underline"
                          >
                            {lr.full_name}
                          </Link>
                          <p className="text-[12px] text-[var(--gs-muted)]">
                            {lr.leave_type} · {lr.days_count} day{lr.days_count > 1 ? "s" : ""}
                          </p>
                        </div>
                        <Badge tone="neutral">{formatDateReadable(lr.start_date)}</Badge>
                      </div>
                      <p className="mt-1.5 text-[12.5px] text-[var(--gs-muted)] line-clamp-2">{lr.reason}</p>
                      <div className="mt-2.5 flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          onClick={() =>
                            setLeaveModal({
                              id: lr.id,
                              employeeName: lr.full_name,
                              decision: "approved",
                            })
                          }
                          icon={<CheckCircle2 className="h-3.5 w-3.5" />}
                          className="min-w-[92px] flex-1"
                        >
                          Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setLeaveModal({
                              id: lr.id,
                              employeeName: lr.full_name,
                              decision: "rejected",
                            })
                          }
                          icon={<XCircle className="h-3.5 w-3.5" />}
                          className="min-w-[92px] flex-1"
                        >
                          Reject
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </Card>
          </div>

          {/* Bottom row: Filterable Attendance Snapshot + Active Projects + Recent Audit */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2 p-4 sm:p-5">
              <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-[16px] font-semibold text-[var(--gs-text)]">
                    Today&apos;s Attendance Roster
                  </h2>
                  <p className="text-[12px] text-[var(--gs-muted)]">
                    Live server-verified check-in status
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="inline-flex rounded-lg border border-[var(--gs-border)] bg-[var(--gs-bg)] p-0.5 text-[12px]">
                    {(["all", "present", "unmarked"] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setRosterFilter(f)}
                        className={cn(
                          "rounded-md px-2.5 py-1 font-medium capitalize transition cursor-pointer",
                          rosterFilter === f
                            ? "bg-[var(--gs-card-solid)] text-[var(--gs-text)] shadow-xs"
                            : "text-[var(--gs-muted)] hover:text-[var(--gs-text)]"
                        )}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                  <Link
                    to="/attendance"
                    className="text-[12.5px] font-medium text-[var(--gs-accent-text)] hover:underline whitespace-nowrap"
                  >
                    Manage →
                  </Link>
                </div>
              </div>
              <div className="overflow-x-auto max-h-72 overflow-y-auto">
                <table className="w-full text-left text-[13px]">
                  <thead className="sticky top-0 bg-[var(--gs-card-solid)]">
                    <tr className="border-b border-[var(--gs-border)] text-[11.5px] uppercase tracking-wider text-[var(--gs-muted)]">
                      <th className="py-2 pr-4 font-medium">Employee</th>
                      <th className="py-2 pr-4 font-medium">Department</th>
                      <th className="py-2 pr-4 font-medium">Status</th>
                      <th className="py-2 font-medium">Check In</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--gs-border)]">
                    {data.manager.attendanceSnapshot
                      .filter((row) => {
                        if (rosterFilter === "present") {
                          return row.status === "present" || row.status === "late";
                        }
                        if (rosterFilter === "unmarked") {
                          return row.status === "not_checked_in" || row.status === "absent";
                        }
                        return true;
                      })
                      .map((row) => {
                        const badge = ATTENDANCE_TONE[row.status] ?? {
                          label: row.status,
                          tone: "neutral" as BadgeTone,
                        };
                        return (
                          <tr key={row.userId} className="hover:bg-[var(--gs-sage-soft)]">
                            <td className="py-2 pr-4">
                              <Link
                                to={`/employees/${row.userId}`}
                                className="font-medium text-[var(--gs-text)] hover:underline"
                              >
                                {row.fullName}
                              </Link>
                              <span className="ml-2 text-[12px] text-[var(--gs-muted)]">
                                {row.designation}
                              </span>
                            </td>
                            <td className="py-2 pr-4 text-[var(--gs-muted)]">{row.departmentName}</td>
                            <td className="py-2 pr-4">
                              <Badge tone={badge.tone}>{badge.label}</Badge>
                            </td>
                            <td className="py-2 tabular-nums text-[var(--gs-muted)]">
                              {formatTimeShort(row.checkInAt)}
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            </Card>

            <div className="space-y-4">
              <Card className="p-4 sm:p-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-[16px] font-semibold text-[var(--gs-text)]">
                    Project Completion
                  </h2>
                  <Link
                    to="/projects"
                    className="text-[12px] font-medium text-[var(--gs-accent-text)] hover:underline"
                  >
                    All →
                  </Link>
                </div>
                <div className="mt-3 space-y-3">
                  {data.manager.projects.length === 0 ? (
                    <p className="text-[12.5px] text-[var(--gs-muted)] py-3 text-center">
                      No projects created yet.
                    </p>
                  ) : (
                    data.manager.projects.map((p) => (
                      <Link
                        key={p.id}
                        to={`/projects/${p.id}`}
                        className="block rounded-xl border border-[var(--gs-border)] p-2.5 transition hover:border-[var(--gs-forest)]/40"
                      >
                        <div className="flex items-center justify-between text-[13px]">
                          <span className="font-medium text-[var(--gs-text)] truncate pr-2">
                            {p.name}
                          </span>
                          <span className="font-semibold text-[var(--gs-accent-text)]">
                            {p.progressPercent}%
                          </span>
                        </div>
                        <div className="mt-1.5">
                          <AnimatedProgress percent={p.progressPercent} />
                        </div>
                        <p className="mt-1 text-[11.5px] text-[var(--gs-muted)]">
                          {p.completed_tasks}/{p.total_tasks} tasks · Due{" "}
                          {formatDateReadable(p.deadline)}
                        </p>
                      </Link>
                    ))
                  )}
                </div>
              </Card>

              <Card className="p-4 sm:p-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-[16px] font-semibold text-[var(--gs-text)]">
                    Recent Audit Trail
                  </h2>
                  <Link
                    to="/settings"
                    className="text-[12px] font-medium text-[var(--gs-accent-text)] hover:underline"
                  >
                    View all
                  </Link>
                </div>
                <div className="mt-3 space-y-2">
                  {data.manager.recentAuditLogs.length === 0 ? (
                    <p className="text-[12.5px] text-[var(--gs-muted)] py-2 text-center">
                      No activity logged yet.
                    </p>
                  ) : (
                    data.manager.recentAuditLogs.slice(0, 4).map((log) => (
                      <div key={log.id} className="flex items-start gap-2 text-[12px]">
                        <Shield className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--gs-muted)]" />
                        <div className="min-w-0">
                          <p className="truncate text-[var(--gs-text)]">
                            <span className="font-medium">{log.actor_name || "System"}</span>{" "}
                            <span className="text-[var(--gs-muted)]">{log.action}</span>
                          </p>
                          <p className="text-[11px] text-[var(--gs-muted)]">
                            {new Date(log.created_at).toLocaleString()}
                          </p>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </Card>
            </div>
          </div>
        </div>
      )}

      {/* EMPLOYEE DASHBOARD (also available when Admin toggles to My Workspace) */}
      {!showManager && (
        <div className="space-y-4">
          {/* Actionable Summary cards */}
          <StaggerGrid className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <StaggerItem>
              <Card interactive className="h-full p-4">
                <div className="flex items-center justify-between">
                  <p className="text-[12.5px] font-medium text-[var(--gs-muted)]">Attendance Today</p>
                  <Clock className="h-4 w-4 text-[var(--gs-accent-text)]" />
                </div>
                <div className="mt-2">
                  {att?.check_in_at ? (
                    <>
                      <p className="text-[20px] font-semibold">
                        {att.check_out_at ? "Shift Completed" : "Checked In"}
                      </p>
                      <div className="mt-1.5 flex items-center justify-between text-[12px] text-[var(--gs-muted)]">
                        <span>
                          In {formatTimeShort(att.check_in_at)}
                          {att.check_out_at ? ` · Out ${formatTimeShort(att.check_out_at)}` : ""}
                        </span>
                        <Link to="/attendance" className="font-medium text-[var(--gs-accent-text)] hover:underline">
                          Details →
                        </Link>
                      </div>
                    </>
                  ) : (
                    <>
                      <p className="text-[20px] font-semibold">Not Checked In</p>
                      <div className="mt-1.5 flex items-center justify-between text-[12px] text-[var(--gs-muted)]">
                        <span>Server clock ready</span>
                        <Link to="/attendance" className="font-medium text-[var(--gs-accent-text)] hover:underline">
                          Open →
                        </Link>
                      </div>
                    </>
                  )}
                </div>
              </Card>
            </StaggerItem>

            <StaggerItem>
              <Card interactive className="h-full p-4">
                <div className="flex items-center justify-between">
                  <p className="text-[12.5px] font-medium text-[var(--gs-muted)]">Working Hours Today</p>
                  <Clock className="h-4 w-4 text-[var(--gs-success)]" />
                </div>
                <p className="mt-2 text-[24px] font-semibold tracking-tight tabular-nums">
                  {formatMinutesAsHours(att?.liveMinutesToday ?? 0)}
                </p>
                <div className="mt-1.5 flex items-center justify-between text-[12px] text-[var(--gs-muted)]">
                  <span>{att?.late_minutes ? `${att.late_minutes}m late` : "On-time window"}</span>
                  <Link
                    to="/attendance/history"
                    className="font-medium text-[var(--gs-accent-text)] hover:underline"
                  >
                    History →
                  </Link>
                </div>
              </Card>
            </StaggerItem>

            <StaggerItem>
              <Card interactive className="h-full p-4">
                <div className="flex items-center justify-between">
                  <p className="text-[12.5px] font-medium text-[var(--gs-muted)]">Tasks Due Today</p>
                  <CheckCircle2 className="h-4 w-4 text-[var(--gs-warning)]" />
                </div>
                <p className="mt-2 text-[24px] font-semibold tracking-tight">
                  <AnimatedNumber value={data.personal.tasksDueToday.length} />
                </p>
                <div className="mt-1.5 flex items-center justify-between text-[12px] text-[var(--gs-muted)]">
                  <span>{data.personal.pendingTasks.length} pending</span>
                  <Link
                    to="/tasks"
                    className="font-medium text-[var(--gs-accent-text)] hover:underline"
                  >
                    Task Board →
                  </Link>
                </div>
              </Card>
            </StaggerItem>

            <StaggerItem>
              <Card interactive className="h-full p-4">
                <div className="flex items-center justify-between">
                  <p className="text-[12.5px] font-medium text-[var(--gs-muted)]">Assigned Projects</p>
                  <FolderKanban className="h-4 w-4 text-[var(--gs-accent-text)]" />
                </div>
                <p className="mt-2 text-[24px] font-semibold tracking-tight">
                  <AnimatedNumber value={data.personal.assignedProjects.length} />
                </p>
                <div className="mt-1.5 flex items-center justify-between text-[12px] text-[var(--gs-muted)]">
                  <span>Active workstreams</span>
                  <Link
                    to="/projects"
                    className="font-medium text-[var(--gs-accent-text)] hover:underline"
                  >
                    Projects →
                  </Link>
                </div>
              </Card>
            </StaggerItem>
          </StaggerGrid>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {/* Tasks & Upcoming Deadlines */}
            <Card className="lg:col-span-2 p-4 sm:p-5">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h2 className="text-[16px] font-semibold text-[var(--gs-text)]">
                    My Pending Tasks
                  </h2>
                  <p className="text-[12.5px] text-[var(--gs-muted)]">
                    Click a task for specs or update status inline
                  </p>
                </div>
                <Link
                  to="/tasks"
                  className="text-[12.5px] font-medium text-[var(--gs-accent-text)] hover:underline"
                >
                  Open Board →
                </Link>
              </div>

              {data.personal.pendingTasks.length === 0 ? (
                <EmptyState
                  icon={<CheckCircle2 className="h-5 w-5" />}
                  title="No pending tasks assigned"
                  description="You have cleared your assigned queue. New tasks from your manager will appear here."
                />
              ) : (
                <div className="space-y-2.5">
                  {data.personal.pendingTasks.map((task) => {
                    const badge = TASK_STATUS_LABEL[task.status];
                    return (
                      <div
                        key={task.id}
                        className="flex flex-col gap-2.5 rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)]/70 p-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <Link
                              to={`/tasks/${task.id}`}
                              className="text-[14px] font-medium text-[var(--gs-text)] hover:text-[var(--gs-accent-text)] hover:underline"
                            >
                              {task.title}
                            </Link>
                            {task.aspect_ratio && (
                              <Badge tone="sage">{task.aspect_ratio}</Badge>
                            )}
                            {task.export_format && (
                              <Badge tone="neutral">{task.export_format}</Badge>
                            )}
                          </div>
                          <p className="mt-1 text-[12px] text-[var(--gs-muted)]">
                            {task.project_name || "General"} · Priority:{" "}
                            <span className="capitalize font-medium">{task.priority}</span> · Due{" "}
                            {task.due_date ? formatDateReadable(task.due_date) : "Unscheduled"}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <Badge tone={badge.tone}>{badge.label}</Badge>
                          <select
                            aria-label={`Change status for ${task.title}`}
                            value={task.status}
                            disabled={updatingTaskId === task.id}
                            onChange={(e) =>
                              void handleTaskStatusChange(task.id, e.target.value as TaskStatus)
                            }
                            className="h-8 rounded-lg border border-[var(--gs-border)] bg-[var(--gs-card-solid)] px-2 text-[12.5px] text-[var(--gs-text)] cursor-pointer"
                          >
                            <option value="todo">To Do</option>
                            <option value="in_progress">In Progress</option>
                            <option value="under_review">Under Review</option>
                            <option value="revision_required">Revision Required</option>
                            <option value="completed">Completed</option>
                          </select>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>

            {/* Right sidebar column: Announcements + Holidays + Projects */}
            <div className="space-y-4">
              <Card className="p-4 sm:p-5">
                <div className="mb-2.5 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Megaphone className="h-4 w-4 text-[var(--gs-accent-text)]" />
                    <h2 className="text-[15.5px] font-semibold text-[var(--gs-text)]">
                      Announcements
                    </h2>
                  </div>
                  <Link
                    to="/announcements"
                    className="text-[12px] font-medium text-[var(--gs-accent-text)] hover:underline"
                  >
                    All →
                  </Link>
                </div>
                <div className="space-y-2.5">
                  {data.personal.recentAnnouncements.length === 0 ? (
                    <p className="text-[12.5px] text-[var(--gs-muted)] py-2 text-center">
                      No announcements yet.
                    </p>
                  ) : (
                    data.personal.recentAnnouncements.slice(0, 3).map((a) => (
                      <Link
                        key={a.id}
                        to="/announcements"
                        className="block rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)]/70 p-2.5 hover:border-[var(--gs-forest)]/40"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-[13px] font-medium text-[var(--gs-text)]">{a.title}</p>
                          {a.is_pinned === 1 && (
                            <Pin className="h-3.5 w-3.5 shrink-0 text-[var(--gs-accent-text)]" />
                          )}
                        </div>
                        <p className="mt-1 line-clamp-2 text-[12px] text-[var(--gs-muted)]">
                          {a.body}
                        </p>
                      </Link>
                    ))
                  )}
                </div>
              </Card>

              <Card className="p-4 sm:p-5">
                <div className="mb-2.5 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Calendar className="h-4 w-4 text-[var(--gs-accent-text)]" />
                    <h2 className="text-[15.5px] font-semibold text-[var(--gs-text)]">
                      Upcoming Holidays
                    </h2>
                  </div>
                  <Link
                    to="/calendar"
                    className="text-[12px] font-medium text-[var(--gs-accent-text)] hover:underline"
                  >
                    Calendar →
                  </Link>
                </div>
                <div className="space-y-2">
                  {data.personal.upcomingHolidays.length === 0 ? (
                    <p className="text-[12.5px] text-[var(--gs-muted)] py-2 text-center">
                      No upcoming holidays scheduled.
                    </p>
                  ) : (
                    data.personal.upcomingHolidays.slice(0, 3).map((h) => (
                      <div
                        key={h.id}
                        className="flex items-center justify-between rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)]/70 px-3 py-2"
                      >
                        <div>
                          <p className="text-[13px] font-medium text-[var(--gs-text)]">{h.title}</p>
                          <p className="text-[11.5px] text-[var(--gs-muted)] capitalize">{h.type}</p>
                        </div>
                        <Badge tone="sage">{formatDateReadable(h.holiday_date)}</Badge>
                      </div>
                    ))
                  )}
                </div>
              </Card>

              <Card className="p-4 sm:p-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-[15.5px] font-semibold text-[var(--gs-text)]">
                    Quick Access Projects
                  </h2>
                  <Link
                    to="/projects"
                    className="text-[12px] font-medium text-[var(--gs-accent-text)] hover:underline"
                  >
                    All →
                  </Link>
                </div>
                <div className="mt-2.5 space-y-2.5">
                  {data.personal.assignedProjects.length === 0 ? (
                    <p className="text-[12.5px] text-[var(--gs-muted)] py-2 text-center">
                      No projects assigned yet.
                    </p>
                  ) : (
                    data.personal.assignedProjects.map((p) => (
                      <Link
                        key={p.id}
                        to={`/projects/${p.id}`}
                        className="block rounded-xl border border-[var(--gs-border)] p-2.5 transition hover:border-[var(--gs-forest)]/40"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-[13px] font-medium">{p.name}</p>
                          <span className="text-[12px] font-semibold text-[var(--gs-accent-text)]">
                            {p.progressPercent}%
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11.5px] text-[var(--gs-muted)]">
                          {p.client_name} · Due {formatDateReadable(p.deadline)}
                        </p>
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--gs-sage-soft)]">
                          <div
                            className="h-full rounded-full bg-[var(--gs-forest)]"
                            style={{ width: `${p.progressPercent}%` }}
                          />
                        </div>
                      </Link>
                    ))
                  )}
                </div>
              </Card>
            </div>
          </div>
        </div>
      )}

      {/* Leave Decision Modal */}
      <Modal
        open={Boolean(leaveModal)}
        onClose={() => setLeaveModal(null)}
        title={
          leaveModal?.decision === "approved" ? "Approve Leave Request" : "Reject Leave Request"
        }
        subtitle={leaveModal ? `For ${leaveModal.employeeName}` : undefined}
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <div>
            <label className="mb-1.5 block text-[13px] font-medium text-[var(--gs-text)]">
              Remarks (optional)
            </label>
            <textarea
              rows={3}
              value={leaveRemarks}
              onChange={(e) => setLeaveRemarks(e.target.value)}
              placeholder="Add handover or approval notes..."
              className="w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] p-3 text-[13.5px] text-[var(--gs-text)] focus:border-[var(--gs-forest)] focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-2.5">
            <Button variant="outline" onClick={() => setLeaveModal(null)}>
              Cancel
            </Button>
            <Button
              variant={leaveModal?.decision === "rejected" ? "danger" : "primary"}
              loading={leaveSubmitting}
              onClick={submitLeaveDecision}
            >
              Confirm {leaveModal?.decision === "approved" ? "Approval" : "Rejection"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
