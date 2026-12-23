import { Activity, Info } from "lucide-react";
import { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AnimatedNumber, Badge, Card, Skeleton, StaggerGrid, StaggerItem } from "@/components/ui/Primitives";
import { apiRequest } from "@/lib/api";

interface PerformancePayload {
  personal: {
    totalTasks: number;
    completedCount: number;
    onTimeRate: number | null;
    pendingCount: number;
    revisionCount: number;
    statusBreakdown: Array<{ stage: string; count: number }>;
  };
  teamSummary: Array<{
    user_id: string;
    full_name: string;
    designation: string;
    department_name: string;
    total_tasks: number;
    completed_tasks: number;
    revision_tasks: number;
    active_tasks: number;
    overdue_tasks: number;
  }> | null;
  isManager: boolean;
}

export function PerformancePage() {
  const [data, setData] = useState<PerformancePayload | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest<PerformancePayload>("/api/performance")
      .then(setData)
      .finally(() => setLoading(false));
  }, []);

  if (loading || !data) {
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
        <h1 className="text-[28px] sm:text-[30px] font-semibold tracking-tight">Performance</h1>
        <p className="mt-1 text-[14px] text-[var(--gs-muted)]">
          Transparent delivery metrics, on-time completion, and workload distribution.
        </p>
      </div>

      <Card variant="glass" className="p-4">
        <div className="flex items-start gap-3">
          <Info className="mt-0.5 h-4.5 w-4.5 shrink-0 text-[var(--gs-accent-text)]" />
          <p className="text-[13px] leading-relaxed text-[var(--gs-text)]">
            <span className="font-semibold">Creative Quality Principle:</span> Task velocity and
            editing speed are never treated as creative editing quality. Metrics track delivery
            reliability, open revision cycles, and workload balance transparently.
          </p>
        </div>
      </Card>

      <StaggerGrid className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StaggerItem>
          <Card interactive>
            <p className="text-[13px] text-[var(--gs-muted)]">Completed Tasks</p>
            <p className="mt-2 text-[28px] font-semibold">
              <AnimatedNumber value={data.personal.completedCount} />
            </p>
          </Card>
        </StaggerItem>
        <StaggerItem>
          <Card interactive>
            <p className="text-[13px] text-[var(--gs-muted)]">On-Time Completion</p>
            <p className="mt-2 text-[28px] font-semibold">
              {data.personal.onTimeRate === null ? (
                "—"
              ) : (
                <AnimatedNumber value={data.personal.onTimeRate} suffix="%" />
              )}
            </p>
          </Card>
        </StaggerItem>
        <StaggerItem>
          <Card interactive>
            <p className="text-[13px] text-[var(--gs-muted)]">Pending Work</p>
            <p className="mt-2 text-[28px] font-semibold">
              <AnimatedNumber value={data.personal.pendingCount} />
            </p>
          </Card>
        </StaggerItem>
        <StaggerItem>
          <Card interactive>
            <p className="text-[13px] text-[var(--gs-muted)]">In Revision</p>
            <p className="mt-2 text-[28px] font-semibold">
              <AnimatedNumber value={data.personal.revisionCount} />
            </p>
          </Card>
        </StaggerItem>
      </StaggerGrid>

      <Card>
        <div className="mb-4 flex items-center gap-2">
          <Activity className="h-4.5 w-4.5 text-[var(--gs-accent-text)]" />
          <h2 className="text-[17px] font-semibold">My Task Stage Distribution</h2>
        </div>
        <div className="h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data.personal.statusBreakdown} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--gs-border)" vertical={false} />
              <XAxis dataKey="stage" tick={{ fill: "var(--gs-muted)", fontSize: 12 }} axisLine={false} tickLine={false} />
              <YAxis allowDecimals={false} tick={{ fill: "var(--gs-muted)", fontSize: 12 }} axisLine={false} tickLine={false} />
              <Tooltip
                contentStyle={{
                  backgroundColor: "var(--gs-card-solid)",
                  borderColor: "var(--gs-border)",
                  borderRadius: "12px",
                }}
              />
              <Bar dataKey="count" fill="#007AFF" radius={[5, 5, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>

      {data.isManager && data.teamSummary && (
        <Card>
          <h2 className="mb-4 text-[17px] font-semibold">Team Work Distribution (Manager View)</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13.5px]">
              <thead>
                <tr className="border-b border-[var(--gs-border)] text-[11.5px] uppercase tracking-wider text-[var(--gs-muted)]">
                  <th className="py-2.5 pr-4 font-medium">Employee</th>
                  <th className="py-2.5 pr-4 font-medium">Department</th>
                  <th className="py-2.5 pr-4 font-medium">Completed</th>
                  <th className="py-2.5 pr-4 font-medium">Active</th>
                  <th className="py-2.5 pr-4 font-medium">Revisions</th>
                  <th className="py-2.5 font-medium">Overdue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--gs-border)]">
                {data.teamSummary.map((row) => (
                  <tr key={row.user_id}>
                    <td className="py-2.5 pr-4">
                      <p className="font-medium">{row.full_name}</p>
                      <p className="text-[11.5px] text-[var(--gs-muted)]">{row.designation}</p>
                    </td>
                    <td className="py-2.5 pr-4 text-[var(--gs-muted)]">{row.department_name}</td>
                    <td className="py-2.5 pr-4 tabular-nums font-semibold">{row.completed_tasks}</td>
                    <td className="py-2.5 pr-4 tabular-nums">{row.active_tasks}</td>
                    <td className="py-2.5 pr-4 tabular-nums">{row.revision_tasks}</td>
                    <td className="py-2.5">
                      <Badge tone={row.overdue_tasks > 0 ? "error" : "success"}>
                        {row.overdue_tasks}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
