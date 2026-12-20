import {
  CheckCircle2,
  Clock,
  Coffee,
  Edit3,
  LogIn,
  LogOut,
  Play,
  ShieldCheck,
  Users,
} from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AnimatedProgress,
  Badge,
  Button,
  Card,
  EmptyState,
  Modal,
  Skeleton,
  StaggerGrid,
  StaggerItem,
  type BadgeTone,
} from "@/components/ui/Primitives";
import { useToast } from "@/context/ToastContext";
import {
  apiRequest,
  formatDateReadable,
  formatMinutesAsHours,
  formatTimeShort,
} from "@/lib/api";

interface AttendanceOverview {
  serverNow: string;
  today: string;
  shiftConfig: {
    startHour: number;
    startMinute: number;
    graceMinutes: number;
  };
  todayRecord: {
    id: number;
    work_date: string;
    check_in_at: string | null;
    check_out_at: string | null;
    status: string;
    late_minutes: number;
    total_minutes: number;
    liveWorkedMinutes: number;
    totalBreakMinutes: number;
    activeBreak: { id: number; start_at: string } | null;
    breaks: Array<{ id: number; start_at: string; end_at: string | null; duration_minutes: number }>;
  } | null;
  history: Array<{
    id: number;
    work_date: string;
    check_in_at: string | null;
    check_out_at: string | null;
    status: string;
    late_minutes: number;
    total_minutes: number;
    break_minutes: number;
    note: string;
  }>;
  teamToday: Array<{
    user_id: number;
    full_name: string;
    designation: string;
    employee_code: string;
    department_name: string;
    record_id: number | null;
    status: string | null;
    check_in_at: string | null;
    check_out_at: string | null;
    late_minutes: number | null;
    total_minutes: number | null;
  }> | null;
  canEditAny: boolean;
}

const STATUS_BADGE: Record<string, { label: string; tone: BadgeTone }> = {
  present: { label: "Present", tone: "success" },
  late: { label: "Late", tone: "warning" },
  half_day: { label: "Half Day", tone: "warning" },
  on_leave: { label: "On Leave", tone: "sage" },
  absent: { label: "Absent", tone: "error" },
};

function formatDurationHMS(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function AttendancePage() {
  const { pushToast } = useToast();

  const [data, setData] = useState<AttendanceOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState(false);
  const [tickNow, setTickNow] = useState(Date.now());
  const [editTarget, setEditTarget] = useState<{
    recordId: number;
    fullName: string;
    status: string;
    note: string;
  } | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const loadOverview = useCallback(async () => {
    try {
      const res = await apiRequest<AttendanceOverview>("/api/attendance/overview");
      setData(res);
    } catch (err) {
      pushToast(
        "Failed to load attendance",
        "error",
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    const id = setInterval(() => setTickNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const performAction = async (endpoint: string, successTitle: string) => {
    setActing(true);
    try {
      await apiRequest(endpoint, { method: "POST" });
      pushToast(successTitle, "success");
      await loadOverview();
    } catch (err) {
      pushToast("Action failed", "error", err instanceof Error ? err.message : undefined);
    } finally {
      setActing(false);
    }
  };

  const handleSaveCorrection = async (e: FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setSavingEdit(true);
    try {
      await apiRequest(`/api/attendance/${editTarget.recordId}`, {
        method: "PATCH",
        body: JSON.stringify({
          status: editTarget.status,
          note: editTarget.note,
        }),
      });
      pushToast("Attendance record corrected", "success", "Logged in audit trail.");
      setEditTarget(null);
      await loadOverview();
    } catch (err) {
      pushToast("Correction failed", "error", err instanceof Error ? err.message : undefined);
    } finally {
      setSavingEdit(false);
    }
  };

  if (loading || !data) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-9 w-56" />
        <Skeleton className="h-52 rounded-[14px]" />
        <Skeleton className="h-64 rounded-[14px]" />
      </div>
    );
  }

  const rec = data.todayRecord;
  const isCheckedIn = Boolean(rec?.check_in_at && !rec?.check_out_at);
  const isCheckedOut = Boolean(rec?.check_in_at && rec?.check_out_at);
  const onBreak = Boolean(rec?.activeBreak);

  let liveWorkedSeconds = (rec?.total_minutes ?? 0) * 60;
  if (isCheckedIn && rec?.check_in_at) {
    const grossSec = Math.max(
      0,
      Math.floor((tickNow - new Date(rec.check_in_at).getTime()) / 1000)
    );
    const completedBreakSec = rec.breaks
      .filter((b) => b.end_at)
      .reduce((acc, b) => acc + b.duration_minutes * 60, 0);
    const openBreakSec = rec.activeBreak
      ? Math.max(0, Math.floor((tickNow - new Date(rec.activeBreak.start_at).getTime()) / 1000))
      : 0;
    liveWorkedSeconds = Math.max(0, grossSec - completedBreakSec - openBreakSec);
  }

  const targetShiftMinutes = 8 * 60;
  const shiftProgress = Math.min(
    100,
    Math.round((liveWorkedSeconds / 60 / targetShiftMinutes) * 100)
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[28px] sm:text-[30px] font-semibold tracking-tight text-[var(--gs-text)]">
            Attendance
          </h1>
          <p className="mt-1 text-[14px] text-[var(--gs-muted)]">
            Server-verified check-in, break tracking, and shift summary.
          </p>
        </div>

        <Badge tone="sage" className="self-start sm:self-auto px-3 py-1">
          <ShieldCheck className="h-3.5 w-3.5" />
          Server Time · Shift {String(data.shiftConfig.startHour).padStart(2, "0")}:
          {String(data.shiftConfig.startMinute).padStart(2, "0")} (+
          {data.shiftConfig.graceMinutes}m grace)
        </Badge>
      </div>

      {/* Live Shift Control Card */}
      <Card variant="glass" className="p-6">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-[12.5px] font-semibold uppercase tracking-wider text-[var(--gs-muted)]">
                Today · {formatDateReadable(data.today)}
              </span>
              {!rec?.check_in_at && <Badge tone="neutral">Not Checked In</Badge>}
              {isCheckedIn && !onBreak && (
                <Badge tone="success">Active Working Session</Badge>
              )}
              {isCheckedIn && onBreak && <Badge tone="warning">On Break</Badge>}
              {isCheckedOut && <Badge tone="sage">Shift Completed</Badge>}
              {rec && rec.late_minutes > 0 && (
                <Badge tone="warning">{rec.late_minutes}m late arrival</Badge>
              )}
            </div>

            <div className="flex items-baseline gap-4 pt-1">
              <p className="text-[36px] sm:text-[42px] font-semibold tracking-tight tabular-nums text-[var(--gs-text)]">
                {formatDurationHMS(liveWorkedSeconds)}
              </p>
              <span className="text-[13px] text-[var(--gs-muted)]">
                net worked today (8h target)
              </span>
            </div>

            <div className="max-w-md pt-1">
              <AnimatedProgress percent={shiftProgress} />
            </div>
          </div>

          {/* Interactive Controls */}
          <div className="flex flex-wrap items-center gap-2.5">
            {!rec?.check_in_at && (
              <Button
                size="lg"
                loading={acting}
                onClick={() => void performAction("/api/attendance/check-in", "Checked in")}
                icon={<LogIn className="h-4 w-4" />}
              >
                Check In Now
              </Button>
            )}

            {isCheckedIn && !onBreak && (
              <Button
                size="lg"
                variant="outline"
                loading={acting}
                onClick={() => void performAction("/api/attendance/break/start", "Break started")}
                icon={<Coffee className="h-4 w-4" />}
              >
                Start Break
              </Button>
            )}

            {isCheckedIn && onBreak && (
              <Button
                size="lg"
                variant="secondary"
                loading={acting}
                onClick={() => void performAction("/api/attendance/break/end", "Break ended")}
                icon={<Play className="h-4 w-4" />}
              >
                Resume Work
              </Button>
            )}

            {isCheckedIn && (
              <Button
                size="lg"
                variant="primary"
                loading={acting}
                onClick={() => void performAction("/api/attendance/check-out", "Checked out")}
                icon={<LogOut className="h-4 w-4" />}
              >
                Check Out
              </Button>
            )}

            {isCheckedOut && (
              <div className="flex items-center gap-2 rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-4 py-2.5 text-[13.5px] font-medium">
                <CheckCircle2 className="h-4.5 w-4.5 text-[var(--gs-success)]" />
                Session closed for today
              </div>
            )}
          </div>
        </div>

        {/* Today's Metrics Row */}
        <StaggerGrid className="mt-6 grid grid-cols-2 gap-4 border-t border-[var(--gs-border)] pt-5 sm:grid-cols-4">
          <StaggerItem>
            <p className="text-[12px] text-[var(--gs-muted)]">Check-In Time</p>
            <p className="mt-1 text-[16px] font-semibold tabular-nums">
              {formatTimeShort(rec?.check_in_at ?? null)}
            </p>
          </StaggerItem>
          <StaggerItem>
            <p className="text-[12px] text-[var(--gs-muted)]">Check-Out Time</p>
            <p className="mt-1 text-[16px] font-semibold tabular-nums">
              {formatTimeShort(rec?.check_out_at ?? null)}
            </p>
          </StaggerItem>
          <StaggerItem>
            <p className="text-[12px] text-[var(--gs-muted)]">Break Duration</p>
            <p className="mt-1 text-[16px] font-semibold tabular-nums">
              {formatMinutesAsHours(rec?.totalBreakMinutes ?? 0)}
            </p>
          </StaggerItem>
          <StaggerItem>
            <p className="text-[12px] text-[var(--gs-muted)]">Arrival Status</p>
            <p className="mt-1 text-[16px] font-semibold capitalize">
              {rec ? rec.status.replace("_", " ") : "Pending"}
            </p>
          </StaggerItem>
        </StaggerGrid>
      </Card>

      {/* Recent Personal History */}
      <Card>
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Clock className="h-4.5 w-4.5 text-[var(--gs-accent-text)]" />
            <h2 className="text-[17px] font-semibold">Recent Attendance Log</h2>
          </div>
          <span className="text-[12px] text-[var(--gs-muted)]">
            Last {data.history.length} recorded days
          </span>
        </div>

        {data.history.length === 0 ? (
          <EmptyState
            icon={<Clock className="h-5 w-5" />}
            title="No attendance entries yet"
            description="Your server-timestamped check-ins and check-outs will appear here."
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
                  <th className="py-2.5 pr-4 font-medium">Break</th>
                  <th className="py-2.5 font-medium">Net Worked</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--gs-border)]">
                {data.history.map((row) => {
                  const st = STATUS_BADGE[row.status] ?? {
                    label: row.status,
                    tone: "neutral" as BadgeTone,
                  };
                  return (
                    <tr key={row.id} className="hover:bg-[var(--gs-sage-soft)]/35">
                      <td className="py-2.5 pr-4 font-medium">
                        {formatDateReadable(row.work_date)}
                      </td>
                      <td className="py-2.5 pr-4">
                        <Badge tone={st.tone}>{st.label}</Badge>
                      </td>
                      <td className="py-2.5 pr-4 tabular-nums text-[var(--gs-muted)]">
                        {formatTimeShort(row.check_in_at)}
                      </td>
                      <td className="py-2.5 pr-4 tabular-nums text-[var(--gs-muted)]">
                        {formatTimeShort(row.check_out_at)}
                      </td>
                      <td className="py-2.5 pr-4 tabular-nums text-[var(--gs-muted)]">
                        {row.break_minutes > 0 ? formatMinutesAsHours(row.break_minutes) : "—"}
                      </td>
                      <td className="py-2.5 tabular-nums font-medium">
                        {row.total_minutes > 0 ? formatMinutesAsHours(row.total_minutes) : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Manager/Team Lead Team Attendance Today */}
      {data.teamToday && (
        <Card>
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Users className="h-4.5 w-4.5 text-[var(--gs-accent-text)]" />
              <h2 className="text-[17px] font-semibold">Team Attendance Today</h2>
            </div>
            <Badge tone="neutral">{data.teamToday.length} active staff</Badge>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13.5px]">
              <thead>
                <tr className="border-b border-[var(--gs-border)] text-[11.5px] uppercase tracking-wider text-[var(--gs-muted)]">
                  <th className="py-2.5 pr-4 font-medium">Employee</th>
                  <th className="py-2.5 pr-4 font-medium">Department</th>
                  <th className="py-2.5 pr-4 font-medium">Status</th>
                  <th className="py-2.5 pr-4 font-medium">Check In</th>
                  <th className="py-2.5 pr-4 font-medium">Check Out</th>
                  {data.canEditAny && <th className="py-2.5 text-right font-medium">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--gs-border)]">
                {data.teamToday.map((m) => {
                  const st = m.status
                    ? STATUS_BADGE[m.status] ?? { label: m.status, tone: "neutral" as BadgeTone }
                    : { label: "Not Checked In", tone: "neutral" as BadgeTone };
                  return (
                    <tr key={m.user_id} className="hover:bg-[var(--gs-sage-soft)]/35">
                      <td className="py-2.5 pr-4">
                        <p className="font-medium">{m.full_name}</p>
                        <p className="text-[11.5px] text-[var(--gs-muted)]">{m.designation}</p>
                      </td>
                      <td className="py-2.5 pr-4 text-[var(--gs-muted)]">{m.department_name}</td>
                      <td className="py-2.5 pr-4">
                        <Badge tone={st.tone}>{st.label}</Badge>
                      </td>
                      <td className="py-2.5 pr-4 tabular-nums text-[var(--gs-muted)]">
                        {formatTimeShort(m.check_in_at)}
                      </td>
                      <td className="py-2.5 pr-4 tabular-nums text-[var(--gs-muted)]">
                        {formatTimeShort(m.check_out_at)}
                      </td>
                      {data.canEditAny && (
                        <td className="py-2.5 text-right">
                          {m.record_id ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                setEditTarget({
                                  recordId: m.record_id!,
                                  fullName: m.full_name,
                                  status: m.status || "present",
                                  note: "",
                                })
                              }
                              icon={<Edit3 className="h-3.5 w-3.5" />}
                            >
                              Correct
                            </Button>
                          ) : (
                            <span className="text-[12px] text-[var(--gs-muted)]">—</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title="Correct Attendance Record"
        subtitle={editTarget ? `Employee: ${editTarget.fullName} (Audit Logged)` : undefined}
        maxWidth="max-w-md"
      >
        {editTarget && (
          <form onSubmit={handleSaveCorrection} className="space-y-4">
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">Attendance Status</label>
              <select
                value={editTarget.status}
                onChange={(e) => setEditTarget({ ...editTarget, status: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
              >
                <option value="present">Present</option>
                <option value="late">Late</option>
                <option value="half_day">Half Day</option>
                <option value="on_leave">On Leave</option>
                <option value="absent">Absent</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">Correction Note</label>
              <textarea
                rows={2}
                required
                placeholder="Reason for admin correction..."
                value={editTarget.note}
                onChange={(e) => setEditTarget({ ...editTarget, note: e.target.value })}
                className="w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] p-3 text-[13.5px]"
              />
            </div>
            <div className="flex justify-end gap-2.5">
              <Button type="button" variant="outline" onClick={() => setEditTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" loading={savingEdit}>
                Save Correction
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
