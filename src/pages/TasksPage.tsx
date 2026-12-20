import { motion } from "framer-motion";
import {
  Calendar as CalendarIcon,
  CheckCircle2,
  Film,
  Kanban,
  List as ListIcon,
  Lock,
  MessageSquare,
  Plus,
  Search,
  Send,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type DragEvent, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Avatar,
  Badge,
  Button,
  Card,
  Drawer,
  EmptyState,
  Modal,
  Skeleton,
  cn,
  type BadgeTone,
} from "@/components/ui/Primitives";
import { useToast } from "@/context/ToastContext";
import { apiRequest, formatDateReadable } from "@/lib/api";
import type { TaskStatus } from "@/types/portal";

interface TaskItem {
  id: number;
  project_id: number | null;
  title: string;
  description: string;
  assignee_id: number | null;
  priority: "low" | "medium" | "high" | "urgent";
  status: TaskStatus;
  start_date: string | null;
  due_date: string | null;
  raw_footage_link: string;
  reference_video_link: string;
  script_link: string;
  aspect_ratio: string;
  export_format: string;
  client_feedback: string;
  final_delivery_link: string;
  project_name: string | null;
  client_name: string | null;
  assignee_name: string | null;
  assignee_designation: string | null;
  canEditStatus: boolean;
}

interface TaskComment {
  id: number;
  body: string;
  created_at: string;
  author_name: string;
  author_designation: string;
}

const COLUMNS: Array<{ status: TaskStatus; label: string; dot: string }> = [
  { status: "todo", label: "To Do", dot: "bg-[var(--gs-muted)]" },
  { status: "in_progress", label: "In Progress", dot: "bg-[#007AFF]" },
  { status: "under_review", label: "Under Review", dot: "bg-[var(--gs-warning)]" },
  { status: "revision_required", label: "Revision Required", dot: "bg-[var(--gs-error)]" },
  { status: "completed", label: "Completed", dot: "bg-[var(--gs-success)]" },
];

const PRIORITY_TONE: Record<string, BadgeTone> = {
  low: "neutral",
  medium: "sage",
  high: "warning",
  urgent: "error",
};

export function TasksPage() {
  const { pushToast } = useToast();

  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [projects, setProjects] = useState<Array<{ id: number; name: string }>>([]);
  const [assignees, setAssignees] = useState<Array<{ id: number; full_name: string; designation: string }>>([]);
  const [canManageAll, setCanManageAll] = useState(false);
  const [loading, setLoading] = useState(true);

  const [searchParams, setSearchParams] = useSearchParams();
  const [viewMode, setViewMode] = useState<"kanban" | "list" | "calendar">("kanban");
  const [search, setSearch] = useState("");
  const [projectFilter, setProjectFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");
  const overdueOnly = searchParams.get("filter") === "overdue";

  // Drag & drop state
  const [draggingId, setDraggingId] = useState<number | null>(null);
  const [dragOverCol, setDragOverCol] = useState<TaskStatus | null>(null);

  // Task Detail Drawer
  const [selectedTask, setSelectedTask] = useState<TaskItem | null>(null);
  const [comments, setComments] = useState<TaskComment[]>([]);
  const [commentText, setCommentText] = useState("");
  const [postingComment, setPostingComment] = useState(false);

  // Create Task Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newTask, setNewTask] = useState({
    title: "",
    description: "",
    projectId: "",
    assigneeId: "",
    priority: "medium",
    dueDate: new Date().toISOString().slice(0, 10),
    aspectRatio: "",
    exportFormat: "",
    rawFootageLink: "",
    referenceVideoLink: "",
    scriptLink: "",
  });

  const loadTasks = useCallback(async () => {
    try {
      const res = await apiRequest<{
        tasks: TaskItem[];
        projects: Array<{ id: number; name: string }>;
        assignees: Array<{ id: number; full_name: string; designation: string }>;
        canManageAll: boolean;
      }>("/api/tasks");
      setTasks(res.tasks);
      setProjects(res.projects);
      setAssignees(res.assignees);
      setCanManageAll(res.canManageAll);
    } catch (err) {
      pushToast("Unable to load tasks", "error", err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  const openTaskDrawer = async (task: TaskItem) => {
    setSelectedTask(task);
    setComments([]);
    try {
      const detail = await apiRequest<{ task: TaskItem; comments: TaskComment[] }>(
        `/api/tasks/${task.id}`
      );
      setSelectedTask(detail.task);
      setComments(detail.comments);
    } catch {
      // keep summary task visible
    }
  };

  const updateTaskStatus = async (taskId: number, nextStatus: TaskStatus) => {
    const previous = tasks;
    setTasks((prev) =>
      prev.map((t) => (t.id === taskId ? { ...t, status: nextStatus } : t))
    );
    if (selectedTask?.id === taskId) {
      setSelectedTask((prev) => (prev ? { ...prev, status: nextStatus } : null));
    }

    try {
      await apiRequest(`/api/tasks/${taskId}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      pushToast("Task moved", "success", `Status updated to ${nextStatus.replace("_", " ")}.`);
    } catch (err) {
      setTasks(previous);
      pushToast("Action blocked", "error", err instanceof Error ? err.message : undefined);
    }
  };

  const handleDragStart = (e: DragEvent<HTMLDivElement>, task: TaskItem) => {
    if (!task.canEditStatus) {
      e.preventDefault();
      return;
    }
    setDraggingId(task.id);
    e.dataTransfer.setData("text/plain", String(task.id));
    e.dataTransfer.effectAllowed = "move";
  };

  const handleDropOnColumn = (e: DragEvent<HTMLDivElement>, targetStatus: TaskStatus) => {
    e.preventDefault();
    const idStr = e.dataTransfer.getData("text/plain");
    const taskId = Number(idStr || draggingId);
    setDragOverCol(null);
    setDraggingId(null);

    const task = tasks.find((t) => t.id === taskId);
    if (!task || task.status === targetStatus) return;
    void updateTaskStatus(taskId, targetStatus);
  };

  const handlePostComment = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedTask || !commentText.trim()) return;
    setPostingComment(true);
    try {
      await apiRequest(`/api/tasks/${selectedTask.id}/comments`, {
        method: "POST",
        body: JSON.stringify({ body: commentText.trim() }),
      });
      setCommentText("");
      await openTaskDrawer(selectedTask);
      pushToast("Comment added", "success");
    } catch (err) {
      pushToast("Could not post comment", "error", err instanceof Error ? err.message : undefined);
    } finally {
      setPostingComment(false);
    }
  };

  const handleCreateTask = async (e: FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      await apiRequest("/api/tasks", {
        method: "POST",
        body: JSON.stringify({
          title: newTask.title,
          description: newTask.description,
          projectId: newTask.projectId ? Number(newTask.projectId) : null,
          assigneeId: newTask.assigneeId ? Number(newTask.assigneeId) : null,
          priority: newTask.priority,
          dueDate: newTask.dueDate || null,
          aspectRatio: newTask.aspectRatio,
          exportFormat: newTask.exportFormat,
          rawFootageLink: newTask.rawFootageLink,
          referenceVideoLink: newTask.referenceVideoLink,
          scriptLink: newTask.scriptLink,
        }),
      });
      pushToast("Task created", "success", newTask.title);
      setCreateOpen(false);
      setNewTask({
        title: "",
        description: "",
        projectId: "",
        assigneeId: "",
        priority: "medium",
        dueDate: new Date().toISOString().slice(0, 10),
        aspectRatio: "",
        exportFormat: "",
        rawFootageLink: "",
        referenceVideoLink: "",
        scriptLink: "",
      });
      await loadTasks();
    } catch (err) {
      pushToast("Could not create task", "error", err instanceof Error ? err.message : undefined);
    } finally {
      setCreating(false);
    }
  };

  const filteredTasks = useMemo(() => {
    const todayIso = new Date().toISOString().slice(0, 10);
    return tasks.filter((t) => {
      if (overdueOnly && (t.status === "completed" || !t.due_date || t.due_date >= todayIso)) {
        return false;
      }
      if (projectFilter && String(t.project_id) !== projectFilter) return false;
      if (priorityFilter && t.priority !== priorityFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const hay = `${t.title} ${t.project_name || ""} ${t.assignee_name || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [tasks, overdueOnly, projectFilter, priorityFilter, search]);

  // Current month calendar cells
  const calendarDays = useMemo(() => {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth();
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: Array<{ date: string | null; day: number | null }> = [];
    for (let i = 0; i < firstDay; i++) cells.push({ date: null, day: null });
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      cells.push({ date: iso, day: d });
    }
    return {
      monthLabel: now.toLocaleDateString([], { month: "long", year: "numeric" }),
      cells,
    };
  }, []);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[28px] sm:text-[30px] font-semibold tracking-tight text-[var(--gs-text)]">
            Task Board
          </h1>
          <p className="mt-1 text-[14px] text-[var(--gs-muted)]">
            Drag cards across workflow stages or inspect creative production specs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex rounded-xl border border-[var(--gs-border)] bg-black/[0.04] dark:bg-white/[0.07] p-1">
            {[
              { key: "kanban" as const, label: "Board", icon: Kanban },
              { key: "list" as const, label: "List", icon: ListIcon },
              { key: "calendar" as const, label: "Calendar", icon: CalendarIcon },
            ].map((v) => {
              const Icon = v.icon;
              const active = viewMode === v.key;
              return (
                <button
                  key={v.key}
                  type="button"
                  onClick={() => setViewMode(v.key)}
                  className={cn(
                    "relative inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors cursor-pointer",
                    active
                      ? "text-[var(--gs-text)] font-semibold"
                      : "text-[var(--gs-muted)] hover:text-[var(--gs-text)]"
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="gs-task-view-pill"
                      transition={{ duration: 0.18, ease: "easeOut" }}
                      className="absolute inset-0 rounded-lg bg-[var(--gs-card-solid)] shadow-xs"
                    />
                  )}
                  <Icon className={cn("relative z-10 h-3.5 w-3.5", active && "text-[var(--gs-forest)]")} />
                  <span className="relative z-10">{v.label}</span>
                </button>
              );
            })}
          </div>

          {overdueOnly && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                searchParams.delete("filter");
                setSearchParams(searchParams, { replace: true });
              }}
            >
              Overdue Only ×
            </Button>
          )}

          {canManageAll && (
            <Button onClick={() => setCreateOpen(true)} icon={<Plus className="h-4 w-4" />}>
              New Task
            </Button>
          )}
        </div>
      </div>

      {/* Filters */}
      <Card className="p-3.5">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
          <div className="relative md:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--gs-muted)]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter tasks by title, project, or assignee..."
              className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] pl-9.5 pr-3 text-[13.5px] focus:border-[var(--gs-forest)] focus:outline-none"
            />
          </div>
          <select
            aria-label="Filter by project"
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="h-9.5 rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px] focus:border-[var(--gs-forest)] focus:outline-none cursor-pointer"
          >
            <option value="">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={String(p.id)}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by priority"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="h-9.5 rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px] focus:border-[var(--gs-forest)] focus:outline-none cursor-pointer"
          >
            <option value="">All Priorities</option>
            <option value="urgent">Urgent</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </div>
      </Card>

      {/* Content */}
      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3 lg:grid-cols-5">
          {[1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-80 rounded-[14px]" />
          ))}
        </div>
      ) : filteredTasks.length === 0 ? (
        <EmptyState
          icon={<CheckCircle2 className="h-5 w-5" />}
          title="No matching tasks"
          description="Try adjusting your project or priority filter."
        />
      ) : viewMode === "kanban" ? (
        /* KANBAN BOARD */
        <div className="flex gap-3.5 overflow-x-auto pb-2 items-start">
          {COLUMNS.map((col) => {
            const colTasks = filteredTasks.filter((t) => t.status === col.status);
            const isDropTarget = dragOverCol === col.status;

            return (
              <div
                key={col.status}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragOverCol !== col.status) setDragOverCol(col.status);
                }}
                onDragLeave={() => {
                  if (dragOverCol === col.status) setDragOverCol(null);
                }}
                onDrop={(e) => handleDropOnColumn(e, col.status)}
                className={cn(
                  "flex min-h-[340px] min-w-[232px] flex-1 flex-col rounded-2xl border border-[var(--gs-border)] bg-[var(--gs-card)] p-3 transition-all duration-150 ease-out",
                  isDropTarget &&
                    "border-[var(--gs-forest)]/50 bg-[var(--gs-sage-soft)] ring-2 ring-[var(--gs-forest)]/25"
                )}
              >
                <div className="mb-3 flex items-center justify-between px-1">
                  <div className="flex items-center gap-2">
                    <span className={cn("h-2 w-2 rounded-full", col.dot)} />
                    <h2 className="text-[13px] font-semibold text-[var(--gs-text)]">
                      {col.label}
                    </h2>
                  </div>
                  <span className="rounded-md bg-[var(--gs-sage-soft)] px-1.5 py-0.5 text-[11.5px] font-medium text-[var(--gs-muted)] tabular-nums">
                    {colTasks.length}
                  </span>
                </div>

                <div className="flex-1 space-y-2.5">
                  {colTasks.length === 0 ? (
                    <div className="flex h-24 items-center justify-center rounded-xl border border-dashed border-[var(--gs-border)] text-[12px] text-[var(--gs-muted)]">
                      Drop card here
                    </div>
                  ) : (
                    colTasks.map((task) => {
                      const isDragging = draggingId === task.id;
                      return (
                        <div
                          key={task.id}
                          draggable={task.canEditStatus}
                          onDragStart={(e) => handleDragStart(e, task)}
                          onDragEnd={() => {
                            setDraggingId(null);
                            setDragOverCol(null);
                          }}
                          onClick={() => void openTaskDrawer(task)}
                          className={cn(
                            "group rounded-xl border border-[var(--gs-border)] bg-[var(--gs-card-solid)] p-3.5 shadow-xs transition-all duration-150 ease-out cursor-pointer",
                            "hover:-translate-y-[1px] hover:border-[var(--gs-forest)]/40 hover:shadow-md",
                            task.canEditStatus && "active:scale-[0.98]",
                            isDragging && "scale-[1.02] opacity-65 shadow-xl ring-2 ring-[var(--gs-forest)]/40"
                          )}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <Badge tone={PRIORITY_TONE[task.priority]} className="capitalize">
                              {task.priority}
                            </Badge>
                            {!task.canEditStatus && (
                              <span title="View only — assigned to colleague">
                                <Lock className="h-3.5 w-3.5 text-[var(--gs-muted)]" />
                              </span>
                            )}
                          </div>

                          <h3 className="mt-2.5 text-[13.5px] font-semibold leading-snug text-[var(--gs-text)] group-hover:text-[var(--gs-accent-text)]">
                            {task.title}
                          </h3>

                          {task.project_name && (
                            <p className="mt-1 truncate text-[12px] text-[var(--gs-muted)]">
                              {task.project_name}
                            </p>
                          )}

                          {(task.aspect_ratio || task.export_format) && (
                            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                              {task.aspect_ratio && (
                                <span className="inline-flex items-center gap-1 rounded-md bg-[var(--gs-sage-soft)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--gs-accent-text)]">
                                  <Film className="h-3 w-3" />
                                  {task.aspect_ratio}
                                </span>
                              )}
                              {task.export_format && (
                                <span className="rounded-md bg-[var(--gs-bg)] px-1.5 py-0.5 text-[11px] text-[var(--gs-muted)]">
                                  {task.export_format}
                                </span>
                              )}
                            </div>
                          )}

                          <div className="mt-3 flex items-center justify-between border-t border-[var(--gs-border)] pt-2.5 text-[11.5px] text-[var(--gs-muted)]">
                            <div className="flex items-center gap-1.5 min-w-0" title={task.assignee_name || "Unassigned"}>
                              {task.assignee_name ? (
                                <>
                                  <Avatar name={task.assignee_name} size="sm" className="h-5.5 w-5.5 text-[10px]" />
                                  <span className="truncate">{task.assignee_name.split(" ")[0]}</span>
                                </>
                              ) : (
                                <span>Unassigned</span>
                              )}
                            </div>
                            <span>
                              {task.due_date ? formatDateReadable(task.due_date) : "No date"}
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : viewMode === "list" ? (
        /* LIST VIEW */
        <Card className="overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13.5px]">
              <thead>
                <tr className="border-b border-[var(--gs-border)] bg-[var(--gs-bg)] text-[11.5px] uppercase tracking-wider text-[var(--gs-muted)]">
                  <th className="px-5 py-3 font-medium">Task</th>
                  <th className="px-4 py-3 font-medium">Project</th>
                  <th className="px-4 py-3 font-medium">Assignee</th>
                  <th className="px-4 py-3 font-medium">Priority</th>
                  <th className="px-4 py-3 font-medium">Due Date</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--gs-border)]">
                {filteredTasks.map((t) => (
                  <tr
                    key={t.id}
                    onClick={() => void openTaskDrawer(t)}
                    className="hover:bg-[var(--gs-sage-soft)]/40 cursor-pointer"
                  >
                    <td className="px-5 py-3">
                      <p className="font-medium text-[var(--gs-text)]">{t.title}</p>
                      {t.aspect_ratio && (
                        <p className="text-[11.5px] text-[var(--gs-muted)]">
                          {t.aspect_ratio} · {t.export_format}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-[var(--gs-muted)]">{t.project_name || "—"}</td>
                    <td className="px-4 py-3">
                      {t.assignee_name ? (
                        <div className="flex items-center gap-2">
                          <Avatar name={t.assignee_name} size="sm" className="h-6 w-6 text-[10px]" />
                          <span>{t.assignee_name}</span>
                        </div>
                      ) : (
                        <span className="text-[var(--gs-muted)]">Unassigned</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={PRIORITY_TONE[t.priority]} className="capitalize">
                        {t.priority}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-[var(--gs-muted)]">
                      {t.due_date ? formatDateReadable(t.due_date) : "—"}
                    </td>
                    <td
                      className="px-5 py-3"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <select
                        disabled={!t.canEditStatus}
                        value={t.status}
                        onChange={(e) =>
                          void updateTaskStatus(t.id, e.target.value as TaskStatus)
                        }
                        className="h-8 rounded-lg border border-[var(--gs-border)] bg-[var(--gs-card)] px-2 text-[12.5px] disabled:opacity-55 cursor-pointer"
                      >
                        {COLUMNS.map((c) => (
                          <option key={c.status} value={c.status}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        /* CALENDAR VIEW */
        <Card>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-[17px] font-semibold">{calendarDays.monthLabel}</h2>
            <span className="text-[12.5px] text-[var(--gs-muted)]">
              Showing tasks by due date
            </span>
          </div>
          <div className="grid grid-cols-7 gap-2 text-center text-[11.5px] font-semibold uppercase tracking-wider text-[var(--gs-muted)] mb-2">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
              <div key={d}>{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-2">
            {calendarDays.cells.map((cell, idx) => {
              const dayTasks = cell.date
                ? filteredTasks.filter((t) => t.due_date === cell.date)
                : [];
              return (
                <div
                  key={idx}
                  className={cn(
                    "min-h-[92px] rounded-xl border border-[var(--gs-border)] p-2 text-left",
                    cell.date ? "bg-[var(--gs-bg)]/60" : "border-transparent bg-transparent"
                  )}
                >
                  {cell.day && (
                    <>
                      <p className="text-[12px] font-semibold text-[var(--gs-muted)]">{cell.day}</p>
                      <div className="mt-1 space-y-1">
                        {dayTasks.slice(0, 2).map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => void openTaskDrawer(t)}
                            className="block w-full truncate rounded-md bg-[var(--gs-sage)] px-1.5 py-0.5 text-left text-[11px] font-medium text-[var(--gs-accent-text)] cursor-pointer"
                          >
                            {t.title}
                          </button>
                        ))}
                        {dayTasks.length > 2 && (
                          <p className="text-[10.5px] text-[var(--gs-muted)]">
                            +{dayTasks.length - 2} more
                          </p>
                        )}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* Task Detail Slide-Over Drawer */}
      <Drawer
        open={Boolean(selectedTask)}
        onClose={() => setSelectedTask(null)}
        title={selectedTask?.title || ""}
        subtitle={
          selectedTask
            ? `${selectedTask.project_name || "General"} · Assigned to ${
                selectedTask.assignee_name || "Unassigned"
              }`
            : undefined
        }
      >
        {selectedTask && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Badge tone={PRIORITY_TONE[selectedTask.priority]} className="capitalize">
                  {selectedTask.priority} priority
                </Badge>
                {selectedTask.due_date && (
                  <Badge tone="neutral">Due {formatDateReadable(selectedTask.due_date)}</Badge>
                )}
              </div>

              <div className="flex items-center gap-2">
                <Link
                  to={`/tasks/${selectedTask.id}`}
                  className="text-[12.5px] font-medium text-[var(--gs-accent-text)] hover:underline"
                >
                  Full Workspace →
                </Link>
                <select
                disabled={!selectedTask.canEditStatus}
                value={selectedTask.status}
                onChange={(e) =>
                  void updateTaskStatus(selectedTask.id, e.target.value as TaskStatus)
                }
                className="h-9 rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13px] font-medium disabled:opacity-60 cursor-pointer"
              >
                {COLUMNS.map((c) => (
                  <option key={c.status} value={c.status}>
                    {c.label}
                  </option>
                ))}
              </select>
              </div>
            </div>

            <div>
              <h3 className="text-[13px] font-semibold uppercase tracking-wider text-[var(--gs-muted)]">
                Brief & Description
              </h3>
              <p className="mt-2 text-[14px] leading-relaxed text-[var(--gs-text)]">
                {selectedTask.description || "No detailed description provided."}
              </p>
            </div>

            {/* Video Editor Production Specs */}
            <div className="rounded-2xl border border-[var(--gs-border)] bg-[var(--gs-bg)] p-4 space-y-3">
              <div className="flex items-center gap-2">
                <Film className="h-4 w-4 text-[var(--gs-accent-text)]" />
                <h3 className="text-[13.5px] font-semibold">Creative & Video Production Specs</h3>
              </div>
              <div className="grid grid-cols-2 gap-3 text-[13px]">
                <div>
                  <p className="text-[11.5px] text-[var(--gs-muted)]">Aspect Ratio</p>
                  <p className="font-medium">{selectedTask.aspect_ratio || "—"}</p>
                </div>
                <div>
                  <p className="text-[11.5px] text-[var(--gs-muted)]">Export Format</p>
                  <p className="font-medium">{selectedTask.export_format || "—"}</p>
                </div>
                <div>
                  <p className="text-[11.5px] text-[var(--gs-muted)]">Raw Footage</p>
                  <p className="truncate font-medium">
                    {selectedTask.raw_footage_link || "Not attached"}
                  </p>
                </div>
                <div>
                  <p className="text-[11.5px] text-[var(--gs-muted)]">Reference / Script</p>
                  <p className="truncate font-medium">
                    {selectedTask.reference_video_link || selectedTask.script_link || "Not attached"}
                  </p>
                </div>
              </div>
              {selectedTask.client_feedback && (
                <div className="border-t border-[var(--gs-border)] pt-2.5 text-[13px]">
                  <p className="text-[11.5px] text-[var(--gs-muted)]">Client Feedback</p>
                  <p className="mt-0.5">{selectedTask.client_feedback}</p>
                </div>
              )}
            </div>

            {/* Comments */}
            <div className="space-y-3 border-t border-[var(--gs-border)] pt-4">
              <div className="flex items-center gap-2">
                <MessageSquare className="h-4 w-4 text-[var(--gs-muted)]" />
                <h3 className="text-[14px] font-semibold">Comments ({comments.length})</h3>
              </div>

              <div className="space-y-2.5 max-h-56 overflow-y-auto">
                {comments.length === 0 ? (
                  <p className="text-[13px] text-[var(--gs-muted)]">
                    No comments yet. Add production notes below.
                  </p>
                ) : (
                  comments.map((c) => (
                    <div
                      key={c.id}
                      className="rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] p-3"
                    >
                      <div className="flex items-center justify-between text-[12px]">
                        <span className="font-semibold text-[var(--gs-text)]">{c.author_name}</span>
                        <span className="text-[var(--gs-muted)]">
                          {new Date(c.created_at).toLocaleString()}
                        </span>
                      </div>
                      <p className="mt-1 text-[13.5px] text-[var(--gs-text)]">{c.body}</p>
                    </div>
                  ))
                )}
              </div>

              <form onSubmit={handlePostComment} className="flex gap-2">
                <input
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder="Write a note or revision update..."
                  className="h-9.5 flex-1 rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px] focus:border-[var(--gs-forest)] focus:outline-none"
                />
                <Button
                  type="submit"
                  size="md"
                  loading={postingComment}
                  icon={<Send className="h-3.5 w-3.5" />}
                >
                  Send
                </Button>
              </form>
            </div>
          </div>
        )}
      </Drawer>

      {/* New Task Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create New Task"
        subtitle="Assign work across Video Editing, Graphic Design, or Technical Ops."
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleCreateTask} className="space-y-4">
          <div>
            <label className="mb-1 block text-[12.5px] font-medium">Task Title *</label>
            <input
              required
              value={newTask.title}
              onChange={(e) => setNewTask({ ...newTask, title: e.target.value })}
              className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px] focus:border-[var(--gs-forest)] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">Project</label>
              <select
                value={newTask.projectId}
                onChange={(e) => setNewTask({ ...newTask, projectId: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
              >
                <option value="">General</option>
                {projects.map((p) => (
                  <option key={p.id} value={String(p.id)}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">Assignee</label>
              <select
                value={newTask.assigneeId}
                onChange={(e) => setNewTask({ ...newTask, assigneeId: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
              >
                <option value="">Unassigned</option>
                {assignees.map((a) => (
                  <option key={a.id} value={String(a.id)}>
                    {a.full_name} ({a.designation})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">Priority</label>
              <select
                value={newTask.priority}
                onChange={(e) => setNewTask({ ...newTask, priority: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">Due Date</label>
              <input
                type="date"
                value={newTask.dueDate}
                onChange={(e) => setNewTask({ ...newTask, dueDate: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">Aspect Ratio (Video/Design)</label>
              <input
                placeholder="e.g. 16:9 or 9:16"
                value={newTask.aspectRatio}
                onChange={(e) => setNewTask({ ...newTask, aspectRatio: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">Export Format</label>
              <input
                placeholder="e.g. MP4 H.264 4K"
                value={newTask.exportFormat}
                onChange={(e) => setNewTask({ ...newTask, exportFormat: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[12.5px] font-medium">Description</label>
            <textarea
              rows={2}
              value={newTask.description}
              onChange={(e) => setNewTask({ ...newTask, description: e.target.value })}
              className="w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] p-3 text-[13.5px]"
            />
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={creating}>
              Create Task
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
