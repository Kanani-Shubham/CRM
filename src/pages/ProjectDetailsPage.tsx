import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, FolderOpen, MessageSquare, Send, Users } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import {
  AnimatedProgress,
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  Skeleton,
  cn,
} from "@/components/ui/Primitives";
import { useToast } from "@/context/ToastContext";
import { apiRequest, downloadAuthorizedFile, formatDateReadable } from "@/lib/api";

type TabKey = "overview" | "tasks" | "team" | "files" | "timeline" | "comments" | "activity";

interface ProjectDetailResponse {
  project: {
    id: string;
    name: string;
    client_name: string;
    is_internal: number;
    status: string;
    start_date: string;
    deadline: string;
    description: string;
    manager_name: string | null;
    totalTasks: number;
    completedTasks: number;
    progressPercent: number;
  };
  members: Array<{
    user_id: string;
    role_in_project: string;
    full_name: string;
    designation: string;
    employee_code: string;
    department_name: string;
  }>;
  tasks: Array<{
    id: string;
    title: string;
    priority: string;
    status: string;
    due_date: string | null;
    assignee_name: string | null;
    aspect_ratio: string;
  }>;
  files: Array<{
    id: string;
    folder: string;
    name: string;
    storage_url: string;
    size_label: string;
    uploaded_by_name: string | null;
  }>;
  comments: Array<{
    id: string;
    body: string;
    created_at: string;
    author_name: string;
    author_designation: string;
  }>;
  activity: Array<{
    id: string;
    action: string;
    target_type: string;
    target_id: string;
    created_at: string;
    actor_name: string | null;
  }>;
  canManage: boolean;
}

export function ProjectDetailsPage() {
  const { id } = useParams();
  const { pushToast } = useToast();

  const [data, setData] = useState<ProjectDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<TabKey>("overview");
  const [commentText, setCommentText] = useState("");

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const res = await apiRequest<ProjectDetailResponse>(`/api/projects/${id}`);
      setData(res);
    } catch {
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const postComment = async (e: FormEvent) => {
    e.preventDefault();
    if (!data || !commentText.trim()) return;
    try {
      await apiRequest(`/api/projects/${data.project.id}/comments`, {
        method: "POST",
        body: JSON.stringify({ body: commentText.trim() }),
      });
      setCommentText("");
      await load();
    } catch (err) {
      pushToast("Comment failed", "error", err instanceof Error ? err.message : undefined);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-44" />
        <Skeleton className="h-44 rounded-[14px]" />
      </div>
    );
  }

  if (!data) {
    return (
      <EmptyState
        icon={<FolderOpen className="h-5 w-5" />}
        title="Project unavailable"
        description="Project not found or access is restricted."
        action={
          <Link to="/projects">
            <Button variant="outline">Back to Projects</Button>
          </Link>
        }
      />
    );
  }

  const p = data.project;
  const tabs: Array<{ key: TabKey; label: string }> = [
    { key: "overview", label: "Overview" },
    { key: "tasks", label: `Task Board (${data.tasks.length})` },
    { key: "team", label: `Team (${data.members.length})` },
    { key: "files", label: `Files (${data.files.length})` },
    { key: "timeline", label: "Timeline" },
    { key: "comments", label: `Comments (${data.comments.length})` },
    { key: "activity", label: "Activity" },
  ];

  return (
    <div className="space-y-6">
      <Link
        to="/projects"
        className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--gs-muted)] hover:text-[var(--gs-text)]"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Projects
      </Link>

      <Card variant="glass">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="sage">{p.is_internal ? "Internal" : p.client_name}</Badge>
              <Badge tone="neutral" className="capitalize">
                {p.status.replace("_", " ")}
              </Badge>
            </div>
            <h1 className="mt-2 text-[26px] font-semibold tracking-tight">{p.name}</h1>
            <p className="mt-1 text-[13.5px] text-[var(--gs-muted)]">
              Manager: <span className="font-medium text-[var(--gs-text)]">{p.manager_name || "—"}</span> ·{" "}
              {formatDateReadable(p.start_date)} → {formatDateReadable(p.deadline)}
            </p>
          </div>
          <div className="w-full max-w-xs">
            <div className="flex items-center justify-between text-[13px]">
              <span className="text-[var(--gs-muted)]">
                {p.completedTasks}/{p.totalTasks} tasks completed
              </span>
              <span className="font-semibold text-[var(--gs-accent-text)]">{p.progressPercent}%</span>
            </div>
            <div className="mt-2">
              <AnimatedProgress percent={p.progressPercent} />
            </div>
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
                  "relative rounded-lg px-3.5 py-1.5 text-[13px] font-medium whitespace-nowrap cursor-pointer",
                  active ? "text-[var(--gs-text)] font-semibold" : "text-[var(--gs-muted)] hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
                )}
              >
                {active && (
                  <motion.span
                    layoutId="gs-project-tab"
                    transition={{ duration: 0.18, ease: "easeOut" }}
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
          transition={{ duration: 0.15 }}
        >
          {tab === "overview" && (
            <Card>
              <h2 className="text-[17px] font-semibold">Project Overview</h2>
              <p className="mt-2 text-[14px] leading-relaxed text-[var(--gs-muted)]">
                {p.description || "No detailed project brief."}
              </p>
            </Card>
          )}

          {tab === "tasks" && (
            <Card>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-[17px] font-semibold">Project Tasks</h2>
                <Link to="/tasks" className="text-[13px] font-medium text-[var(--gs-accent-text)] hover:underline">
                  Open Kanban Board →
                </Link>
              </div>
              <div className="space-y-2.5">
                {data.tasks.map((t) => (
                  <Link
                    key={t.id}
                    to={`/tasks/${t.id}`}
                    className="flex items-center justify-between rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] p-3.5 hover:border-[var(--gs-sky)]/45"
                  >
                    <div>
                      <p className="text-[14px] font-medium">{t.title}</p>
                      <p className="text-[12px] text-[var(--gs-muted)]">
                        {t.assignee_name || "Unassigned"} · Due{" "}
                        {t.due_date ? formatDateReadable(t.due_date) : "Unscheduled"}
                      </p>
                    </div>
                    <Badge tone={t.status === "completed" ? "success" : "sage"} className="capitalize">
                      {t.status.replace("_", " ")}
                    </Badge>
                  </Link>
                ))}
              </div>
            </Card>
          )}

          {tab === "team" && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {data.members.map((m) => (
                <Card key={m.user_id} className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <Avatar name={m.full_name} size="md" />
                    <div>
                      <Link to={`/employees/${m.user_id}`} className="font-semibold hover:underline">
                        {m.full_name}
                      </Link>
                      <p className="text-[12px] text-[var(--gs-muted)]">{m.designation}</p>
                    </div>
                  </div>
                  <Badge tone="neutral" className="capitalize">
                    {m.role_in_project}
                  </Badge>
                </Card>
              ))}
            </div>
          )}

          {tab === "files" && (
            <Card>
              {data.files.length === 0 ? (
                <EmptyState
                  icon={<FolderOpen className="h-5 w-5" />}
                  title="No files linked to this project"
                  description="Add video exports, graphics, or scripts in File Management."
                  action={
                    <Link to="/files">
                      <Button variant="outline">Open File Management</Button>
                    </Link>
                  }
                />
              ) : (
                <div className="space-y-2.5">
                  {data.files.map((f) => (
                    <div
                      key={f.id}
                      className="flex items-center justify-between rounded-xl border border-[var(--gs-border)] p-3.5"
                    >
                      <div>
                        <p className="text-[14px] font-medium">{f.name}</p>
                        <p className="text-[12px] text-[var(--gs-muted)]">
                          {f.folder} · {f.size_label || "Cloud link"} · By {f.uploaded_by_name}
                        </p>
                      </div>
                      {f.storage_url.startsWith("/api/") ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            void downloadAuthorizedFile(f.storage_url, f.name).catch((err) =>
                              pushToast(
                                "Download failed",
                                "error",
                                err instanceof Error ? err.message : undefined
                              )
                            )
                          }
                        >
                          Download ↓
                        </Button>
                      ) : (
                        <a
                          href={f.storage_url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[13px] font-medium text-[var(--gs-accent-text)] hover:underline"
                        >
                          Open Link ↗
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}

          {tab === "timeline" && (
            <Card>
              <h2 className="text-[17px] font-semibold">Project Schedule Timeline</h2>
              <div className="mt-4 space-y-3">
                {data.tasks.map((t) => (
                  <div key={t.id} className="flex items-center justify-between rounded-xl border border-[var(--gs-border)] p-3">
                    <span className="text-[13.5px] font-medium">{t.title}</span>
                    <div className="flex items-center gap-3 text-[12.5px] text-[var(--gs-muted)]">
                      <span>Due {t.due_date ? formatDateReadable(t.due_date) : "TBD"}</span>
                      <Badge tone={t.status === "completed" ? "success" : "neutral"} className="capitalize">
                        {t.status.replace("_", " ")}
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {tab === "comments" && (
            <Card>
              <div className="flex items-center gap-2">
                <MessageSquare className="h-4.5 w-4.5 text-[var(--gs-accent-text)]" />
                <h2 className="text-[17px] font-semibold">Project Discussion</h2>
              </div>
              <div className="mt-4 space-y-2.5">
                {data.comments.map((c) => (
                  <div key={c.id} className="rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] p-3">
                    <div className="flex justify-between text-[12px]">
                      <span className="font-semibold">{c.author_name}</span>
                      <span className="text-[var(--gs-muted)]">{new Date(c.created_at).toLocaleString()}</span>
                    </div>
                    <p className="mt-1 text-[13.5px]">{c.body}</p>
                  </div>
                ))}
              </div>
              <form onSubmit={postComment} className="mt-4 flex gap-2">
                <input
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder="Share a project update..."
                  className="h-9.5 flex-1 rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
                />
                <Button type="submit" icon={<Send className="h-3.5 w-3.5" />}>
                  Post
                </Button>
              </form>
            </Card>
          )}

          {tab === "activity" && (
            <Card>
              <div className="flex items-center gap-2">
                <Users className="h-4.5 w-4.5 text-[var(--gs-accent-text)]" />
                <h2 className="text-[17px] font-semibold">Activity History</h2>
              </div>
              <div className="mt-4 space-y-2.5">
                {data.activity.map((a) => (
                  <div key={a.id} className="border-l-2 border-[var(--gs-border)] pl-3 text-[13px]">
                    <p>
                      <span className="font-medium">{a.actor_name || "System"}</span> ·{" "}
                      <span className="font-mono text-[12px] text-[var(--gs-muted)]">{a.action}</span>
                    </p>
                    <p className="text-[11.5px] text-[var(--gs-muted)]">
                      {new Date(a.created_at).toLocaleString()}
                    </p>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
