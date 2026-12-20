import { CalendarCheck, Clock } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge, Card, Skeleton, cn, type BadgeTone } from "@/components/ui/Primitives";
import { useToast } from "@/context/ToastContext";
import { apiRequest, formatDateReadable, formatMinutesAsHours, formatTimeShort } from "@/lib/api";

interface HistoryResponse {
  month: string;
  targetUserId: number;
  records: Array<{
    id: number;
    work_date: string;
    check_in_at: string | null;
    check_out_at: string | null;
    status: string;
    late_minutes: number;
    total_minutes: number;
    note: string;
  }>;
  summary: {
    present: number;
    late: number;
    halfDay: number;
    absent: number;
    onLeave: number;
    totalMinutes: number;
  };
  employees: Array<{ id: number; full_name: string; employee_code: string; designation: string }>;
  canViewAll: boolean;
}

const STATUS_META: Record<string, { label: string; tone: BadgeTone }> = {
  present: { label: "Present", tone: "success" },
  late: { label: "Late", tone: "warning" },
  half_day: { label: "Half Day", tone: "warning" },
  on_leave: { label: "Leave", tone: "sage" },
  absent: { label: "Absent", tone: "error" },
};

export function AttendanceHistoryPage() {
  const { pushToast } = useToast();
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [selectedUserId, setSelectedUserId] = useState<string>("");
  const [data, setData] = useState<HistoryResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ month });
      if (selectedUserId) qs.set("userId", selectedUserId);
      const res = await apiRequest<HistoryResponse>(`/api/attendance/history?${qs.toString()}`);
      setData(res);
    } catch (err) {
      pushToast("Failed to load history", "error", err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [month, selectedUserId, pushToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const calendarCells = useMemo(() => {
    const [y, m] = month.split("-").map(Number);
    const firstDay = new Date(y, m - 1, 1).getDay();
    const totalDays = new Date(y, m, 0).getDate();
    const cells: Array<{ date: string | null; day: number | null }> = [];
    for (let i = 0; i < firstDay; i++) cells.push({ date: null, day: null });
    for (let d = 1; d <= totalDays; d++) {
      cells.push({
        date: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
        day: d,
      });
    }
    return cells;
  }, [month]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[28px] sm:text-[30px] font-semibold tracking-tight">
            Attendance History
          </h1>
          <p className="mt-1 text-[14px] text-[var(--gs-muted)]">
            Monthly attendance calendar, late arrivals, and working hours summary.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {data?.canViewAll && (
            <select
              aria-label="Select employee"
              value={selectedUserId}
              onChange={(e) => setSelectedUserId(e.target.value)}
              className="h-9.5 rounded-xl border border-[var(--gs-border)] bg-[var(--gs-card)] px-3 text-[13.5px]"
            >
              <option value="">My Attendance</option>
              {data.employees.map((emp) => (
                <option key={emp.id} value={String(emp.id)}>
                  {emp.full_name} ({emp.employee_code})
                </option>
              ))}
            </select>
          )}
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="h-9.5 rounded-xl border border-[var(--gs-border)] bg-[var(--gs-card)] px-3 text-[13.5px]"
          />
        </div>
      </div>

      {loading || !data ? (
        <div className="space-y-4">
          <Skeleton className="h-28 rounded-[14px]" />
          <Skeleton className="h-80 rounded-[14px]" />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
            {[
              { label: "Present", val: data.summary.present, tone: "success" as BadgeTone },
              { label: "Late", val: data.summary.late, tone: "warning" as BadgeTone },
              { label: "Half Days", val: data.summary.halfDay, tone: "warning" as BadgeTone },
              { label: "On Leave", val: data.summary.onLeave, tone: "sage" as BadgeTone },
              { label: "Absent", val: data.summary.absent, tone: "error" as BadgeTone },
              {
                label: "Total Hours",
                val: formatMinutesAsHours(data.summary.totalMinutes),
                tone: "neutral" as BadgeTone,
              },
            ].map((item) => (
              <Card key={item.label} className="p-4">
                <p className="text-[12px] text-[var(--gs-muted)]">{item.label}</p>
                <p className="mt-1.5 text-[22px] font-semibold tabular-nums">{item.val}</p>
              </Card>
            ))}
          </div>

          <Card>
            <div className="mb-4 flex items-center gap-2">
              <CalendarCheck className="h-4.5 w-4.5 text-[var(--gs-accent-text)]" />
              <h2 className="text-[17px] font-semibold">Monthly Calendar View</h2>
            </div>
            <div className="grid grid-cols-7 gap-2 text-center text-[11.5px] font-semibold uppercase tracking-wider text-[var(--gs-muted)] mb-2">
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                <div key={d}>{d}</div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-2">
              {calendarCells.map((c, idx) => {
                const rec = c.date ? data.records.find((r) => r.work_date === c.date) : null;
                const meta = rec ? STATUS_META[rec.status] : null;
                return (
                  <div
                    key={idx}
                    className={cn(
                      "min-h-[82px] rounded-xl border border-[var(--gs-border)] p-2",
                      c.date ? "bg-[var(--gs-bg)]/60" : "border-transparent bg-transparent"
                    )}
                  >
                    {c.day && (
                      <>
                        <p className="text-[12px] font-semibold text-[var(--gs-muted)]">{c.day}</p>
                        {meta && rec && (
                          <div className="mt-1.5 space-y-1">
                            <Badge tone={meta.tone} className="px-2 py-0 text-[11px]">
                              {meta.label}
                            </Badge>
                            {rec.total_minutes > 0 && (
                              <p className="text-[11px] tabular-nums text-[var(--gs-muted)]">
                                {formatMinutesAsHours(rec.total_minutes)}
                              </p>
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </Card>

          <Card>
            <div className="mb-3 flex items-center gap-2">
              <Clock className="h-4.5 w-4.5 text-[var(--gs-accent-text)]" />
              <h2 className="text-[17px] font-semibold">Detailed Day Records</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13.5px]">
                <thead>
                  <tr className="border-b border-[var(--gs-border)] text-[11.5px] uppercase tracking-wider text-[var(--gs-muted)]">
                    <th className="py-2.5 pr-4 font-medium">Date</th>
                    <th className="py-2.5 pr-4 font-medium">Status</th>
                    <th className="py-2.5 pr-4 font-medium">Check In</th>
                    <th className="py-2.5 pr-4 font-medium">Check Out</th>
                    <th className="py-2.5 font-medium">Hours</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--gs-border)]">
                  {data.records.map((r) => {
                    const meta = STATUS_META[r.status] ?? {
                      label: r.status,
                      tone: "neutral" as BadgeTone,
                    };
                    return (
                      <tr key={r.id}>
                        <td className="py-2.5 pr-4 font-medium">{formatDateReadable(r.work_date)}</td>
                        <td className="py-2.5 pr-4">
                          <Badge tone={meta.tone}>{meta.label}</Badge>
                        </td>
                        <td className="py-2.5 pr-4 tabular-nums text-[var(--gs-muted)]">
                          {formatTimeShort(r.check_in_at)}
                        </td>
                        <td className="py-2.5 pr-4 tabular-nums text-[var(--gs-muted)]">
                          {formatTimeShort(r.check_out_at)}
                        </td>
                        <td className="py-2.5 tabular-nums">
                          {r.total_minutes > 0 ? formatMinutesAsHours(r.total_minutes) : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
