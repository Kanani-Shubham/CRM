import { collection, limit, onSnapshot, query, where } from "firebase/firestore";
import { Hash, Link2, MessageSquare, Plus, Send } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Avatar, Badge, Button, Card, Modal, Skeleton, cn } from "@/components/ui/Primitives";
import { useToast } from "@/context/ToastContext";
import { apiRequest } from "@/lib/api";
import { getFirebaseClient } from "@/lib/firebase";

interface Channel {
  id: string;
  slug: string;
  name: string;
  description: string;
  project_name: string | null;
  message_count: number;
}

interface ChannelMsg {
  id: string;
  body: string;
  attachment_label: string;
  attachment_url: string;
  created_at: string;
  author_name: string;
  author_designation: string;
}

export function CommunicationPage() {
  const { pushToast } = useToast();

  const [channels, setChannels] = useState<Channel[]>([]);
  const [staff, setStaff] = useState<Array<{ id: string; full_name: string; designation?: string }>>([]);
  const [canCreate, setCanCreate] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChannelMsg[]>([]);
  const [loading, setLoading] = useState(true);

  const [body, setBody] = useState("");
  const [attachLabel, setAttachLabel] = useState("");
  const [attachUrl, setAttachUrl] = useState("");
  const [showAttach, setShowAttach] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [newCh, setNewCh] = useState({ name: "", description: "" });

  const loadChannels = useCallback(async () => {
    try {
      const res = await apiRequest<{
        channels: Channel[];
        staff: Array<{ id: string; full_name: string; designation?: string }>;
        canCreateChannel: boolean;
      }>("/api/channels");
      setChannels(res.channels);
      setStaff(res.staff);
      setCanCreate(res.canCreateChannel);
      setActiveId((prev) => prev ?? res.channels[0]?.id ?? null);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadMessages = useCallback(async (cid: string) => {
    const res = await apiRequest<{ messages: ChannelMsg[] }>(`/api/channels/${cid}/messages`);
    setMessages(res.messages);
  }, []);

  useEffect(() => {
    void loadChannels();
  }, [loadChannels]);

  useEffect(() => {
    if (!activeId) return;
    void loadMessages(activeId);

    // Real-time Firestore listener refreshes channel messages live when authorized
    let unsub: (() => void) | undefined;
    try {
      const { db } = getFirebaseClient();
      const q = query(
        collection(db, "channelMessages"),
        where("channelId", "==", activeId),
        limit(100)
      );
      let first = true;
      unsub = onSnapshot(
        q,
        () => {
          if (first) {
            first = false;
            return;
          }
          void loadMessages(activeId);
        },
        () => {
          // Graceful fallback: initial API fetch already populated messages
        }
      );
    } catch {
      // Fallback already handled above
    }

    return () => {
      if (unsub) unsub();
    };
  }, [activeId, loadMessages]);

  const sendMessage = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeId || !body.trim()) return;
    try {
      await apiRequest(`/api/channels/${activeId}/messages`, {
        method: "POST",
        body: JSON.stringify({
          body: body.trim(),
          attachmentLabel: attachLabel.trim(),
          attachmentUrl: attachUrl.trim(),
        }),
      });
      setBody("");
      setAttachLabel("");
      setAttachUrl("");
      setShowAttach(false);
      await loadMessages(activeId);
    } catch (err) {
      pushToast("Message failed", "error", err instanceof Error ? err.message : undefined);
    }
  };

  const createChannel = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ id: string }>("/api/channels", {
        method: "POST",
        body: JSON.stringify(newCh),
      });
      setCreateOpen(false);
      setNewCh({ name: "", description: "" });
      await loadChannels();
      setActiveId(res.id);
      pushToast("Channel created", "success");
    } catch (err) {
      pushToast("Could not create channel", "error", err instanceof Error ? err.message : undefined);
    }
  };

  const activeChannel = channels.find((c) => c.id === activeId);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[28px] sm:text-[30px] font-semibold tracking-tight">
            Team Communication
          </h1>
          <p className="mt-1 text-[14px] text-[var(--gs-muted)]">
            Focused team channels and project discussions — use @FirstName to notify teammates.
          </p>
        </div>
        {canCreate && (
          <Button onClick={() => setCreateOpen(true)} icon={<Plus className="h-4 w-4" />}>
            New Channel
          </Button>
        )}
      </div>

      {loading ? (
        <Skeleton className="h-[460px] rounded-[14px]" />
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-4">
          <Card className="p-3 space-y-1.5 self-start">
            <p className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--gs-muted)]">
              Channels
            </p>
            {channels.map((ch) => (
              <button
                key={ch.id}
                type="button"
                onClick={() => setActiveId(ch.id)}
                className={cn(
                  "flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-[13.5px] font-medium transition cursor-pointer",
                  activeId === ch.id
                    ? "bg-[image:var(--gs-primary-gradient)] text-white shadow-[0_3px_10px_rgba(0,122,255,0.22)]"
                    : "text-[var(--gs-text)] hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
                )}
              >
                <span className="truncate">{ch.name}</span>
                <span
                  className={cn(
                    "text-[11px] tabular-nums",
                    activeId === ch.id ? "text-white/80" : "text-[var(--gs-muted)]"
                  )}
                >
                  {ch.message_count}
                </span>
              </button>
            ))}

            <div className="border-t border-[var(--gs-border)] pt-3 px-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--gs-muted)]">
                Quick Mention
              </p>
              <div className="mt-2 flex flex-wrap gap-1">
                {staff.slice(0, 6).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setBody((b) => `${b ? b + " " : ""}@${s.full_name.split(" ")[0]} `)}
                    className="rounded-md bg-[var(--gs-sage-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--gs-accent-text)] hover:opacity-85 cursor-pointer"
                  >
                    @{s.full_name.split(" ")[0]}
                  </button>
                ))}
              </div>
            </div>
          </Card>

          <Card className="lg:col-span-3 flex flex-col min-h-[480px] p-0 overflow-hidden">
            <div className="border-b border-[var(--gs-border)] px-5 py-4">
              <div className="flex items-center gap-2">
                <Hash className="h-4.5 w-4.5 text-[var(--gs-accent-text)]" />
                <h2 className="text-[16.5px] font-semibold">{activeChannel?.name || "Channel"}</h2>
                {activeChannel?.project_name && (
                  <Badge tone="sage">{activeChannel.project_name}</Badge>
                )}
              </div>
              <p className="mt-0.5 text-[12.5px] text-[var(--gs-muted)]">
                {activeChannel?.description}
              </p>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-5 max-h-[380px]">
              {messages.length === 0 ? (
                <div className="py-12 text-center text-[var(--gs-muted)]">
                  <MessageSquare className="mx-auto h-6 w-6 mb-2" />
                  <p className="text-[13.5px]">No messages in this channel yet.</p>
                </div>
              ) : (
                messages.map((m) => (
                  <div key={m.id} className="flex items-start gap-3">
                    <Avatar name={m.author_name} size="sm" />
                    <div className="min-w-0 flex-1 rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                        <span className="font-semibold text-[var(--gs-text)]">
                          {m.author_name}{" "}
                          <span className="font-normal text-[var(--gs-muted)]">
                            · {m.author_designation}
                          </span>
                        </span>
                        <span className="text-[var(--gs-muted)]">
                          {new Date(m.created_at).toLocaleString()}
                        </span>
                      </div>
                      <p className="mt-1 text-[13.5px] leading-relaxed">{m.body}</p>
                      {m.attachment_url && (
                        <a
                          href={m.attachment_url}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-[var(--gs-sage-soft)] px-2.5 py-1 text-[12px] font-medium text-[var(--gs-accent-text)] hover:underline"
                        >
                          <Link2 className="h-3.5 w-3.5" />
                          {m.attachment_label || m.attachment_url}
                        </a>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            <form
              onSubmit={sendMessage}
              className="border-t border-[var(--gs-border)] bg-[var(--gs-bg)]/60 p-4 space-y-2.5"
            >
              {showAttach && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    value={attachLabel}
                    onChange={(e) => setAttachLabel(e.target.value)}
                    placeholder="File label (e.g. Cut v2 Link)"
                    className="h-8.5 rounded-lg border border-[var(--gs-border)] bg-[var(--gs-card)] px-3 text-[12.5px]"
                  />
                  <input
                    value={attachUrl}
                    onChange={(e) => setAttachUrl(e.target.value)}
                    placeholder="Cloud URL (https://...)"
                    className="h-8.5 rounded-lg border border-[var(--gs-border)] bg-[var(--gs-card)] px-3 text-[12.5px]"
                  />
                </div>
              )}
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowAttach((s) => !s)}
                  icon={<Link2 className="h-4 w-4" />}
                  title="Attach file link"
                />
                <input
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder={`Message ${activeChannel?.name || "channel"}...`}
                  className="h-9.5 flex-1 rounded-xl border border-[var(--gs-border)] bg-[var(--gs-card)] px-3.5 text-[13.5px]"
                />
                <Button type="submit" icon={<Send className="h-3.5 w-3.5" />}>
                  Send
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Channel" maxWidth="max-w-md">
        <form onSubmit={createChannel} className="space-y-4">
          <div>
            <label className="mb-1 block text-[12.5px] font-medium">Channel Name *</label>
            <input
              required
              placeholder="e.g. motion-graphics"
              value={newCh.name}
              onChange={(e) => setNewCh({ ...newCh, name: e.target.value })}
              className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[12.5px] font-medium">Description</label>
            <input
              value={newCh.description}
              onChange={(e) => setNewCh({ ...newCh, description: e.target.value })}
              className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
            />
          </div>
          <div className="flex justify-end gap-2.5">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Create</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
