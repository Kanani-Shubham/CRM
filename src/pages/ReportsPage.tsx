import { BarChart3, Download, Printer, Shield } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Badge, Button, Card, EmptyState, Skeleton } from "@/components/ui/Primitives";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { apiRequest, downloadAuthorizedFile, formatDateReadable, formatMinutesAsHours } from "@/lib/api";

interface ReportsPayload {
  range: { startDate: string; endDate: string };
  attendanceSummary: Array<{
    user_id: string;
    employee_code: string;
    full_name: string;
    department_name: string;
    days_logged: number;
    present_days: number;
    late_days: number;
    leave_days: number;
    total_minutes: number;
  }>;
  leaveSummary: Array<{
    id: string;
    full_name: string;
    leave_type: string;
    start_date: string;
    end_date: string;
    days_count: number;
    status: string;
  }>;
  overdueTasks: Array<{
    id: string;
    title: string;
    due_date: string;
    priority: string;
    assignee_name: string | null;
    project_name: string | null;
  }>;
  departmentSummary: Array<{
    department_name: string;
    headcount: number;
    total_tasks: number;
    completed_tasks: number;
  }>;
}

export function ReportsPage() {
  const { hasPermission } = useAuth();
  const { pushToast } = useToast();
  const [startDate, setStartDate] = useState(
    new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10)
  );
  const [endDate, setEndDate] = useState(new Date().toISOString().slice(0, 10));
  const [data, setData] = useState<ReportsPayload | null>(null);
  const [loading, setLoading] = useState(true);

  const canView = hasPermission("dashboard.manager");

  const load = useCallback(async () => {
    if (!canView) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<ReportsPayload>(
        `/api/reports?startDate=${startDate}&endDate=${endDate}`
      );
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [canView, startDate, endDate]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!canView) {
    return (
      <EmptyState
        icon={<Shield className="h-5 w-5" />}
        title="Admin access required"
        description="Company-wide analytics and attendance reports are restricted to Admin accounts."
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
        <div>
          <h1 className="text-[28px] sm:text-[30px] font-semibold tracking-tight">
            Reports & Analytics
          </h1>
          <p className="mt-1 text-[14px] text-[var(--gs-muted)]">
            Attendance, leave, overdue task, and department summaries with CSV & PDF export.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 print:hidden">
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="h-9 rounded-xl border border-[var(--gs-border)] bg-[var(--gs-card)] px-2.5 text-[12.5px]"
          />
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="h-9 rounded-xl border border-[var(--gs-border)] bg-[var(--gs-card)] px-2.5 text-[12.5px]"
          />
          <Button
            size="sm"
            variant="secondary"
            icon={<Download className="h-3.5 w-3.5" />}
            onClick={() =>
              void downloadAuthorizedFile(
                `/api/reports/export.csv?startDate=${startDate}&endDate=${endDate}`,
                `grow-socialee-report-${startDate}-to-${endDate}.csv`
              ).catch((err) =>
                pushToast(
                  "CSV export failed",
                  "error",
                  err instanceof Error ? err.message : undefined
                )
              )
            }
          >
            Export CSV
          </Button>
          <Button size="sm" variant="outline" onClick={() => window.print()} icon={<Printer className="h-3.5 w-3.5" />}>
            Print / PDF
          </Button>
        </div>
      </div>

      {loading || !data ? (
        <Skeleton className="h-72 rounded-[14px]" />
      ) : (
        <div className="space-y-6">
          <Card>
            <div className="mb-3 flex items-center gap-2">
              <BarChart3 className="h-4.5 w-4.5 text-[var(--gs-accent-text)]" />
              <h2 className="text-[17px] font-semibold">Department Summary</h2>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {data.departmentSummary.map((d) => (
                <div key={d.department_name} className="rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] p-3.5">
                  <p className="text-[13.5px] font-semibold">{d.department_name}</p>
                  <p className="mt-1 text-[12px] text-[var(--gs-muted)]">
                    {d.headcount} staff · {d.completed_tasks}/{d.total_tasks} tasks done
                  </p>
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <h2 className="mb-3 text-[17px] font-semibold">
              Attendance Summary ({formatDateReadable(data.range.startDate)} –{" "}
              {formatDateReadable(data.range.endDate)})
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead>
                  <tr className="border-b border-[var(--gs-border)] text-[11.5px] uppercase tracking-wider text-[var(--gs-muted)]">
                    <th className="py-2.5 pr-4 font-medium">ID</th>
                    <th className="py-2.5 pr-4 font-medium">Employee</th>
                    <th className="py-2.5 pr-4 font-medium">Department</th>
                    <th className="py-2.5 pr-4 font-medium">Present</th>
                    <th className="py-2.5 pr-4 font-medium">Late</th>
                    <th className="py-2.5 pr-4 font-medium">Leave</th>
                    <th className="py-2.5 font-medium">Total Worked</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--gs-border)]">
                  {data.attendanceSummary.map((r) => (
                    <tr key={r.user_id}>
                      <td className="py-2 pr-4 font-mono text-[12px] text-[var(--gs-muted)]">
                        {r.employee_code}
                      </td>
                      <td className="py-2 pr-4 font-medium">{r.full_name}</td>
                      <td className="py-2 pr-4 text-[var(--gs-muted)]">{r.department_name}</td>
                      <td className="py-2 pr-4 tabular-nums">{r.present_days}</td>
                      <td className="py-2 pr-4 tabular-nums">{r.late_days}</td>
                      <td className="py-2 pr-4 tabular-nums">{r.leave_days}</td>
                      <td className="py-2 tabular-nums font-medium">
                        {formatMinutesAsHours(r.total_minutes)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <Card>
              <h2 className="mb-3 text-[17px] font-semibold">Overdue Tasks ({data.overdueTasks.length})</h2>
              {data.overdueTasks.length === 0 ? (
                <p className="text-[13px] text-[var(--gs-muted)]">Zero overdue tasks.</p>
              ) : (
                <div className="space-y-2">
                  {data.overdueTasks.map((t) => (
                    <div key={t.id} className="flex items-center justify-between rounded-xl border border-[var(--gs-border)] p-3">
                      <div>
                        <p className="text-[13.5px] font-medium">{t.title}</p>
                        <p className="text-[12px] text-[var(--gs-muted)]">
                          {t.assignee_name || "Unassigned"} · {t.project_name || "General"}
                        </p>
                      </div>
                      <Badge tone="error">Due {formatDateReadable(t.due_date)}</Badge>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card>
              <h2 className="mb-3 text-[17px] font-semibold">Leave Report</h2>
              <div className="space-y-2">
                {data.leaveSummary.map((l) => (
                  <div key={l.id} className="flex items-center justify-between rounded-xl border border-[var(--gs-border)] p-3">
                    <div>
                      <p className="text-[13.5px] font-medium">
                        {l.full_name} · {l.leave_type}
                      </p>
                      <p className="text-[12px] text-[var(--gs-muted)]">
                        {formatDateReadable(l.start_date)} ({l.days_count}d)
                      </p>
                    </div>
                    <Badge
                      tone={l.status === "approved" ? "success" : l.status === "pending" ? "warning" : "error"}
                      className="capitalize"
                    >
                      {l.status}
                    </Badge>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
