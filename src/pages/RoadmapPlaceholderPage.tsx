import { ArrowLeft, Layers } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { Badge, Button, Card } from "@/components/ui/Primitives";
import { SIDEBAR_NAV } from "@/lib/navigation";

const PHASE_DETAILS: Record<number, string> = {
  2: "Phase 2 — Daily Operations (Attendance workspace, Task Kanban/Calendar + Video Editor fields, Projects & Leave Management)",
  3: "Phase 3 — Company Workspace (Announcements, File Management, HR Documents & Policies, Holidays & Calendar, Team Communication)",
  4: "Phase 4 — Management Intelligence (Performance insights, Reports & Analytics with CSV/PDF export)",
};

export function RoadmapPlaceholderPage() {
  const { section } = useParams();
  const allItems = SIDEBAR_NAV.flatMap((g) => g.items);
  const matched = allItems.find((i) => i.path === `/roadmap/${section}`);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-[28px] font-semibold tracking-tight">
              {matched?.label || "Upcoming Module"}
            </h1>
            {matched && <Badge tone="sage">Scheduled · Phase {matched.phase}</Badge>}
          </div>
          <p className="mt-1 text-[14px] text-[var(--gs-muted)]">
            {matched ? PHASE_DETAILS[matched.phase] : "Planned in the phased development roadmap."}
          </p>
        </div>
      </div>

      <Card className="p-8 text-center max-w-2xl">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--gs-sage)] text-[var(--gs-accent-text)]">
          <Layers className="h-6 w-6" />
        </div>
        <h2 className="mt-4 text-[18px] font-semibold">
          Visual Prototype Ready — Awaiting Design Sign-Off
        </h2>
        <p className="mt-2 text-[14px] leading-relaxed text-[var(--gs-muted)]">
          Per our implementation direction, the high-fidelity prototype covers the Dashboard,
          Sidebar, Task Board, Employee Profile, and Attendance Workspace. Once you approve the
          visual direction and interactions, we will roll out this Phase {matched?.phase ?? 2}{" "}
          module next.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link to="/">
            <Button variant="primary" icon={<ArrowLeft className="h-4 w-4" />}>
              Dashboard
            </Button>
          </Link>
          <Link to="/tasks">
            <Button variant="secondary">Task Board</Button>
          </Link>
          <Link to="/attendance">
            <Button variant="outline">Attendance</Button>
          </Link>
        </div>
      </Card>
    </div>
  );
}
