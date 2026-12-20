import {
  Activity,
  ArrowLeft,
  CheckSquare,
  Film,
  MessageSquare,
  Plus,
  Save,
  Send,
} from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { Badge, Button, Card, EmptyState, Skeleton, cn } from "@/components/ui/Primitives";
import { useToast } from "@/context/ToastContext";
import { apiRequest, formatDateReadable } from "@/lib/api";
import type { TaskStatus } from "@/types/portal";

interface TaskDetailPayload {
  task: {
    id: number;
    project_id: number | null;
    project_name: string | null;
    title: string;
    description: string;
    assignee_id: number | null;
    assignee_name: string | null;
    assignee_designation: string | null;
    priority: string;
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
    canEditStatus: boolean;
  };
  comments: Array<{
    id: number;
    body: string;
    created_at: string;
    author_name: string;
    author_designation: string;
  }>;
  checklists: Array<{ id: number; label: string; is_done: number }>;
  activity: Array<{ id: number; action: string; details_json: string; created_at: string; actor_name: string | null }>;
}

export function TaskDetailsPage() {
  const { id } = useParams();
  const { pushToast } = useToast();

  const [data, setData] = useState<TaskDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [commentText, setCommentText] = useState("");
  const [checklistText, setChecklistText] = useState("");

  const [specs, setSpecs] = useState({
    description: "",
    rawFootageLink: "",
    referenceVideoLink: "",
    scriptLink: "",
    aspectRatio: "",
    exportFormat: "",
    clientFeedback: "",
    finalDeliveryLink: "",
  });

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const res = await apiRequest<TaskDetailPayload>(`/api/tasks/${id}`);
      setData(res);
      setSpecs({
        description: res.task.description || "",
        rawFootageLink: res.task.raw_footage_link || "",
        referenceVideoLink: res.task.reference_video_link || "",
        scriptLink: res.task.script_link || "",
        aspectRatio: res.task.aspect_ratio || "",
        exportFormat: res.task.export_format || "",
        clientFeedback: res.task.client_feedback || "",
        finalDeliveryLink: res.task.final_delivery_link || "",
      });
    } catch {
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const updateStatus = async (status: TaskStatus) => {
    if (!data) return;
    try {
      await apiRequest(`/api/tasks/${data.task.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      pushToast("Task status updated", "success");
      await load();
    } catch (err) {
      pushToast("Action failed", "error", err instanceof Error ? err.message : undefined);
    }
  };

  const saveSpecs = async (e: FormEvent) => {
    e.preventDefault();
    if (!data) return;
    setSaving(true);
    try {
      await apiRequest(`/api/tasks/${data.task.id}`, {
        method: "PATCH",
        body: JSON.stringify(specs),
      });
      pushToast("Task production details saved", "success");
      await load();
    } catch (err) {
      pushToast("Save failed", "error", err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const addChecklist = async (e: FormEvent) => {
    e.preventDefault();
    if (!data || !checklistText.trim()) return;
    try {
      await apiRequest(`/api/tasks/${data.task.id}/checklists`, {
        method: "POST",
        body: JSON.stringify({ label: checklistText.trim() }),
      });
      setChecklistText("");
      await load();
    } catch (err) {
      pushToast("Could not add item", "error", err instanceof Error ? err.message : undefined);
    }
  };

  const toggleChecklist = async (cid: number) => {
    if (!data) return;
    try {
      await apiRequest(`/api/tasks/${data.task.id}/checklists/${cid}`, { method: "PATCH" });
      await load();
    } catch (err) {
      pushToast("Permission denied", "error", err instanceof Error ? err.message : undefined);
    }
  };

  const addComment = async (e: FormEvent) => {
    e.preventDefault();
    if (!data || !commentText.trim()) return;
    try {
      await apiRequest(`/api/tasks/${data.task.id}/comments`, {
        method: "POST",
        body: JSON.stringify({ body: commentText.trim() }),
      });
      setCommentText("");
      await load();
    } catch (err) {
      pushToast("Could not post comment", "error", err instanceof Error ? err.message : undefined);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-52" />
        <Skeleton className="h-64 rounded-[14px]" />
      </div>
    );
  }

  if (!data) {
    return (
      <EmptyState
        icon={<CheckSquare className="h-5 w-5" />}
        title="Task workspace unavailable"
        description="This task was not found or you do not have access to it."
        action={
          <Link to="/tasks">
            <Button variant="outline">Back to Task Board</Button>
          </Link>
        }
      />
    );
  }

  const t = data.task;

  return (
    <div className="space-y-6">
      <Link
        to="/tasks"
        className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--gs-muted)] hover:text-[var(--gs-text)]"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Task Board
      </Link>

      <Card variant="glass">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="sage">{t.project_name || "General"}</Badge>
              <Badge tone="neutral" className="capitalize">
                {t.priority} priority
              </Badge>
            </div>
            <h1 className="mt-2 text-[26px] font-semibold tracking-tight">{t.title}</h1>
            <p className="mt-1 text-[13.5px] text-[var(--gs-muted)]">
              Assignee: <span className="font-medium text-[var(--gs-text)]">{t.assignee_name || "Unassigned"}</span>{" "}
              · Start {t.start_date ? formatDateReadable(t.start_date) : "—"} · Due{" "}
              {t.due_date ? formatDateReadable(t.due_date) : "Unscheduled"}
            </p>
          </div>

          <select
            disabled={!t.canEditStatus}
            value={t.status}
            onChange={(e) => void updateStatus(e.target.value as TaskStatus)}
            className="h-10 rounded-xl border border-[var(--gs-border)] bg-[var(--gs-card)] px-3.5 text-[13.5px] font-medium disabled:opacity-55 cursor-pointer"
          >
            <option value="todo">To Do</option>
            <option value="in_progress">In Progress</option>
            <option value="under_review">Under Review</option>
            <option value="revision_required">Revision Required</option>
            <option value="completed">Completed</option>
          </select>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Left 2 columns: Specs + Checklist + Comments */}
        <div className="space-y-5 lg:col-span-2">
          <Card>
            <div className="flex items-center gap-2">
              <Film className="h-4.5 w-4.5 text-[var(--gs-accent-text)]" />
              <h2 className="text-[17px] font-semibold">Production Brief & Video Editor Specs</h2>
            </div>
            <form onSubmit={saveSpecs} className="mt-4 space-y-4">
              <div>
                <label className="mb-1 block text-[12.5px] font-medium">Description</label>
                <textarea
                  rows={3}
                  disabled={!t.canEditStatus}
                  value={specs.description}
                  onChange={(e) => setSpecs({ ...specs, description: e.target.value })}
                  className="w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] p-3 text-[13.5px]"
                />
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[12.5px] font-medium">Aspect Ratio</label>
                  <input
                    disabled={!t.canEditStatus}
                    placeholder="16:9 / 9:16"
                    value={specs.aspectRatio}
                    onChange={(e) => setSpecs({ ...specs, aspectRatio: e.target.value })}
                    className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12.5px] font-medium">Export Format</label>
                  <input
                    disabled={!t.canEditStatus}
                    placeholder="MP4 H.264 4K"
                    value={specs.exportFormat}
                    onChange={(e) => setSpecs({ ...specs, exportFormat: e.target.value })}
                    className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12.5px] font-medium">Raw Footage Link</label>
                  <input
                    disabled={!t.canEditStatus}
                    placeholder="https://..."
                    value={specs.rawFootageLink}
                    onChange={(e) => setSpecs({ ...specs, rawFootageLink: e.target.value })}
                    className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12.5px] font-medium">Reference Video</label>
                  <input
                    disabled={!t.canEditStatus}
                    placeholder="https://..."
                    value={specs.referenceVideoLink}
                    onChange={(e) => setSpecs({ ...specs, referenceVideoLink: e.target.value })}
                    className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12.5px] font-medium">Script Link</label>
                  <input
                    disabled={!t.canEditStatus}
                    placeholder="https://..."
                    value={specs.scriptLink}
                    onChange={(e) => setSpecs({ ...specs, scriptLink: e.target.value })}
                    className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12.5px] font-medium">Final Delivery Link</label>
                  <input
                    disabled={!t.canEditStatus}
                    placeholder="https://..."
                    value={specs.finalDeliveryLink}
                    onChange={(e) => setSpecs({ ...specs, finalDeliveryLink: e.target.value })}
                    className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[12.5px] font-medium">Client Feedback</label>
                <textarea
                  rows={2}
                  disabled={!t.canEditStatus}
                  value={specs.clientFeedback}
                  onChange={(e) => setSpecs({ ...specs, clientFeedback: e.target.value })}
                  className="w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] p-3 text-[13.5px]"
                />
              </div>

              {t.canEditStatus && (
                <div className="flex justify-end">
                  <Button type="submit" loading={saving} icon={<Save className="h-4 w-4" />}>
                    Save Specs
                  </Button>
                </div>
              )}
            </form>
          </Card>

          <Card>
            <div className="flex items-center gap-2">
              <CheckSquare className="h-4.5 w-4.5 text-[var(--gs-accent-text)]" />
              <h2 className="text-[17px] font-semibold">Checklist</h2>
            </div>
            <div className="mt-3 space-y-2">
              {data.checklists.map((c) => (
                <label
                  key={c.id}
                  className="flex items-center gap-3 rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3.5 py-2.5 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    disabled={!t.canEditStatus}
                    checked={c.is_done === 1}
                    onChange={() => void toggleChecklist(c.id)}
                    className="h-4 w-4 accent-[var(--gs-forest)]"
                  />
                  <span className={cn("text-[13.5px]", c.is_done === 1 && "line-through text-[var(--gs-muted)]")}>
                    {c.label}
                  </span>
                </label>
              ))}
            </div>
            {t.canEditStatus && (
              <form onSubmit={addChecklist} className="mt-3 flex gap-2">
                <input
                  value={checklistText}
                  onChange={(e) => setChecklistText(e.target.value)}
                  placeholder="Add checklist step..."
                  className="h-9 flex-1 rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13px]"
                />
                <Button type="submit" size="sm" variant="secondary" icon={<Plus className="h-3.5 w-3.5" />}>
                  Add
                </Button>
              </form>
            )}
          </Card>

          <Card>
            <div className="flex items-center gap-2">
              <MessageSquare className="h-4.5 w-4.5 text-[var(--gs-accent-text)]" />
              <h2 className="text-[17px] font-semibold">Discussion ({data.comments.length})</h2>
            </div>
            <div className="mt-3 space-y-2.5">
              {data.comments.map((c) => (
                <div key={c.id} className="rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] p-3">
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="font-semibold">{c.author_name}</span>
                    <span className="text-[var(--gs-muted)]">{new Date(c.created_at).toLocaleString()}</span>
                  </div>
                  <p className="mt-1 text-[13.5px]">{c.body}</p>
                </div>
              ))}
            </div>
            <form onSubmit={addComment} className="mt-3 flex gap-2">
              <input
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder="Write a revision or production comment..."
                className="h-9.5 flex-1 rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
              />
              <Button type="submit" icon={<Send className="h-3.5 w-3.5" />}>
                Send
              </Button>
            </form>
          </Card>
        </div>

        {/* Right column: Revision & Activity Log */}
        <Card className="self-start">
          <div className="flex items-center gap-2">
            <Activity className="h-4.5 w-4.5 text-[var(--gs-accent-text)]" />
            <h2 className="text-[16px] font-semibold">Revision & Activity Log</h2>
          </div>
          <div className="mt-4 space-y-3">
            {data.activity.length === 0 ? (
              <p className="text-[13px] text-[var(--gs-muted)]">No status changes logged yet.</p>
            ) : (
              data.activity.map((a) => (
                <div key={a.id} className="border-l-2 border-[var(--gs-border)] pl-3 text-[12.5px]">
                  <p className="font-medium text-[var(--gs-text)]">
                    {a.actor_name || "System"} · <span className="font-mono text-[11.5px]">{a.action}</span>
                  </p>
                  <p className="text-[11px] text-[var(--gs-muted)]">
                    {new Date(a.created_at).toLocaleString()}
                  </p>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
