import { FolderKanban, Plus, Users } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  AnimatedProgress,
  Avatar,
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
import { apiRequest, formatDateReadable } from "@/lib/api";

interface ProjectItem {
  id: number;
  name: string;
  client_name: string;
  isInternal: boolean;
  status: string;
  start_date: string;
  deadline: string;
  description: string;
  manager_name: string | null;
  total_tasks: number;
  completed_tasks: number;
  progressPercent: number;
  members: Array<{ user_id: number; full_name: string }>;
}

const STATUS_TONE: Record<string, BadgeTone> = {
  planning: "neutral",
  active: "sage",
  on_hold: "warning",
  completed: "success",
};

export function ProjectsPage() {
  const { pushToast } = useToast();
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [staff, setStaff] = useState<Array<{ id: number; full_name: string; designation: string }>>([]);
  const [canManage, setCanManage] = useState(false);
  const [loading, setLoading] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({
    name: "",
    clientName: "",
    isInternal: false,
    startDate: new Date().toISOString().slice(0, 10),
    deadline: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
    description: "",
    memberIds: [] as number[],
  });

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<{
        projects: ProjectItem[];
        staff: Array<{ id: number; full_name: string; designation: string }>;
        canManage: boolean;
      }>("/api/projects");
      setProjects(res.projects);
      setStaff(res.staff);
      setCanManage(res.canManage);
    } catch (err) {
      pushToast("Failed to load projects", "error", err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleMember = (uid: number) => {
    setForm((prev) => ({
      ...prev,
      memberIds: prev.memberIds.includes(uid)
        ? prev.memberIds.filter((id) => id !== uid)
        : [...prev.memberIds, uid],
    }));
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      await apiRequest("/api/projects", {
        method: "POST",
        body: JSON.stringify(form),
      });
      pushToast("Project created", "success", form.name);
      setCreateOpen(false);
      setForm({
        name: "",
        clientName: "",
        isInternal: false,
        startDate: new Date().toISOString().slice(0, 10),
        deadline: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
        description: "",
        memberIds: [],
      });
      await load();
    } catch (err) {
      pushToast("Could not create project", "error", err instanceof Error ? err.message : undefined);
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[28px] sm:text-[30px] font-semibold tracking-tight">Projects</h1>
          <p className="mt-1 text-[14px] text-[var(--gs-muted)]">
            Client and internal workstreams — progress is calculated from real task completion.
          </p>
        </div>
        {canManage && (
          <Button onClick={() => setCreateOpen(true)} icon={<Plus className="h-4 w-4" />}>
            New Project
          </Button>
        )}
      </div>

      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-56 rounded-[14px]" />
          ))}
        </div>
      ) : projects.length === 0 ? (
        <EmptyState
          icon={<FolderKanban className="h-5 w-5" />}
          title="No projects available"
          description="Projects you manage or contribute to will appear here."
        />
      ) : (
        <StaggerGrid className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {projects.map((p) => (
            <StaggerItem key={p.id}>
              <Card interactive className="flex h-full flex-col justify-between">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <Badge tone={p.isInternal ? "neutral" : "sage"}>
                      {p.isInternal ? "Internal" : p.client_name}
                    </Badge>
                    <Badge tone={STATUS_TONE[p.status] ?? "neutral"} className="capitalize">
                      {p.status.replace("_", " ")}
                    </Badge>
                  </div>

                  <h2 className="mt-3 text-[17px] font-semibold text-[var(--gs-text)]">{p.name}</h2>
                  <p className="mt-1 line-clamp-2 text-[13px] text-[var(--gs-muted)]">
                    {p.description || "No project brief."}
                  </p>

                  <div className="mt-4">
                    <div className="flex items-center justify-between text-[12.5px]">
                      <span className="text-[var(--gs-muted)]">
                        {p.completed_tasks}/{p.total_tasks} tasks completed
                      </span>
                      <span className="font-semibold text-[var(--gs-accent-text)]">
                        {p.progressPercent}%
                      </span>
                    </div>
                    <div className="mt-1.5">
                      <AnimatedProgress percent={p.progressPercent} />
                    </div>
                  </div>
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-[var(--gs-border)] pt-3.5">
                  <div className="flex items-center gap-2">
                    <div className="flex -space-x-2">
                      {p.members.slice(0, 4).map((m) => (
                        <Avatar
                          key={m.user_id}
                          name={m.full_name}
                          size="sm"
                          className="h-7 w-7 text-[10px] ring-2 ring-[var(--gs-card)]"
                        />
                      ))}
                    </div>
                    <span className="inline-flex items-center gap-1 text-[11.5px] text-[var(--gs-muted)]">
                      <Users className="h-3 w-3" />
                      {p.members.length}
                    </span>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="text-[11.5px] text-[var(--gs-muted)]">
                      Due {formatDateReadable(p.deadline)}
                    </span>
                    <Link
                      to={`/projects/${p.id}`}
                      className="text-[13px] font-medium text-[var(--gs-accent-text)] hover:underline"
                    >
                      Open →
                    </Link>
                  </div>
                </div>
              </Card>
            </StaggerItem>
          ))}
        </StaggerGrid>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create New Project"
        subtitle="Assign team members and timeline."
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label className="mb-1 block text-[12.5px] font-medium">Project Name *</label>
            <input
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
            />
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">Client Name</label>
              <input
                disabled={form.isInternal}
                value={form.isInternal ? "Internal" : form.clientName}
                onChange={(e) => setForm({ ...form, clientName: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px] disabled:opacity-55"
              />
            </div>
            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 text-[13px] font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isInternal}
                  onChange={(e) => setForm({ ...form, isInternal: e.target.checked })}
                  className="h-4 w-4 accent-[var(--gs-forest)]"
                />
                Internal company project
              </label>
            </div>
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">Start Date *</label>
              <input
                type="date"
                required
                value={form.startDate}
                onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">Deadline *</label>
              <input
                type="date"
                required
                value={form.deadline}
                onChange={(e) => setForm({ ...form, deadline: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[12.5px] font-medium">Team Members</label>
            <div className="grid max-h-36 grid-cols-2 gap-1.5 overflow-y-auto rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] p-2.5">
              {staff.map((s) => (
                <label key={s.id} className="flex items-center gap-2 text-[12.5px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.memberIds.includes(s.id)}
                    onChange={() => toggleMember(s.id)}
                    className="h-3.5 w-3.5 accent-[var(--gs-forest)]"
                  />
                  <span className="truncate">{s.full_name}</span>
                </label>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[12.5px] font-medium">Brief / Description</label>
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] p-3 text-[13.5px]"
            />
          </div>

          <div className="flex justify-end gap-2.5">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={creating}>
              Create Project
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
