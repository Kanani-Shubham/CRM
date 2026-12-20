import { Megaphone, Pin, Plus } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Badge, Button, Card, EmptyState, Modal, Skeleton } from "@/components/ui/Primitives";
import { useToast } from "@/context/ToastContext";
import { apiRequest } from "@/lib/api";

interface Announcement {
  id: number;
  title: string;
  body: string;
  category: string;
  is_pinned: number;
  created_at: string;
  author_name: string | null;
  author_designation: string | null;
}

export function AnnouncementsPage() {
  const { pushToast } = useToast();
  const [items, setItems] = useState<Announcement[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [loading, setLoading] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    title: "",
    body: "",
    category: "company",
    isPinned: false,
  });

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<{ announcements: Announcement[]; canManage: boolean }>(
        "/api/announcements"
      );
      setItems(res.announcements);
      setCanManage(res.canManage);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest("/api/announcements", {
        method: "POST",
        body: JSON.stringify(form),
      });
      pushToast("Announcement published", "success", "All active employees were notified.");
      setCreateOpen(false);
      setForm({ title: "", body: "", category: "company", isPinned: false });
      await load();
    } catch (err) {
      pushToast("Could not post", "error", err instanceof Error ? err.message : undefined);
    }
  };

  const togglePin = async (id: number) => {
    await apiRequest(`/api/announcements/${id}/pin`, { method: "PATCH" });
    await load();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[28px] sm:text-[30px] font-semibold tracking-tight">Announcements</h1>
          <p className="mt-1 text-[14px] text-[var(--gs-muted)]">
            Company-wide updates, studio operations notices, and pinned briefings.
          </p>
        </div>
        {canManage && (
          <Button onClick={() => setCreateOpen(true)} icon={<Plus className="h-4 w-4" />}>
            New Announcement
          </Button>
        )}
      </div>

      {loading ? (
        <div className="space-y-4">
          {[1, 2].map((i) => (
            <Skeleton key={i} className="h-36 rounded-[14px]" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Megaphone className="h-5 w-5" />}
          title="No announcements yet"
          description="Company updates and important meetings will appear here."
        />
      ) : (
        <div className="space-y-4">
          {items.map((a) => (
            <Card key={a.id} variant={a.is_pinned === 1 ? "glass" : "default"}>
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {a.is_pinned === 1 && (
                      <Badge tone="sage">
                        <Pin className="h-3 w-3" />
                        Pinned
                      </Badge>
                    )}
                    <Badge tone="neutral" className="capitalize">
                      {a.category}
                    </Badge>
                    <span className="text-[12px] text-[var(--gs-muted)]">
                      {new Date(a.created_at).toLocaleDateString()}
                    </span>
                  </div>
                  <h2 className="text-[18px] font-semibold">{a.title}</h2>
                  <p className="text-[14px] leading-relaxed text-[var(--gs-muted)]">{a.body}</p>
                  <p className="text-[12px] text-[var(--gs-muted)]">
                    Posted by <span className="font-medium text-[var(--gs-text)]">{a.author_name}</span>
                    {a.author_designation ? ` · ${a.author_designation}` : ""}
                  </p>
                </div>

                {canManage && (
                  <Button size="sm" variant="outline" onClick={() => void togglePin(a.id)}>
                    {a.is_pinned === 1 ? "Unpin" : "Pin"}
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Post Announcement" maxWidth="max-w-lg">
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label className="mb-1 block text-[12.5px] font-medium">Title *</label>
            <input
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">Category</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
              >
                <option value="company">Company</option>
                <option value="operations">Operations</option>
                <option value="hr">HR & Policy</option>
                <option value="event">Event</option>
              </select>
            </div>
            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 text-[13px] font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isPinned}
                  onChange={(e) => setForm({ ...form, isPinned: e.target.checked })}
                  className="h-4 w-4 accent-[var(--gs-forest)]"
                />
                Pin announcement
              </label>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-[12.5px] font-medium">Message *</label>
            <textarea
              required
              rows={4}
              value={form.body}
              onChange={(e) => setForm({ ...form, body: e.target.value })}
              className="w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] p-3 text-[13.5px]"
            />
          </div>
          <div className="flex justify-end gap-2.5">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Publish Announcement</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
