import { Bell, CheckCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Badge, Button, Card, EmptyState, Skeleton, cn } from "@/components/ui/Primitives";
import { useToast } from "@/context/ToastContext";
import { apiRequest } from "@/lib/api";
import type { NotificationItem } from "@/types/portal";

export function NotificationsPage() {
  const { pushToast } = useToast();
  const navigate = useNavigate();

  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<{
        notifications: NotificationItem[];
        unreadCount: number;
      }>("/api/notifications");
      setItems(res.notifications);
      setUnreadCount(res.unreadCount);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const markRead = async (id: number) => {
    await apiRequest(`/api/notifications/${id}/read`, { method: "PATCH" });
    setItems((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
    setUnreadCount((c) => Math.max(0, c - 1));
  };

  const markAllRead = async () => {
    await apiRequest("/api/notifications/read-all", { method: "POST" });
    setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
    setUnreadCount(0);
    pushToast("All notifications marked as read", "success");
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[28px] sm:text-[30px] font-semibold tracking-tight">Notifications</h1>
          <p className="mt-1 text-[14px] text-[var(--gs-muted)]">
            {unreadCount} unread notification{unreadCount === 1 ? "" : "s"}
          </p>
        </div>
        {unreadCount > 0 && (
          <Button
            variant="outline"
            onClick={markAllRead}
            icon={<CheckCheck className="h-4 w-4" />}
          >
            Mark All Read
          </Button>
        )}
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-20 rounded-[14px]" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Bell className="h-5 w-5" />}
          title="No notifications yet"
          description="Task assignments, leave decisions, and company updates will appear here."
        />
      ) : (
        <Card className="divide-y divide-[var(--gs-border)] p-0 overflow-hidden">
          {items.map((n) => (
            <div
              key={n.id}
              className={cn(
                "flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between",
                !n.isRead && "bg-[var(--gs-sage-soft)]/50"
              )}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <p className="text-[14.5px] font-medium text-[var(--gs-text)]">{n.title}</p>
                  {!n.isRead && <Badge tone="sage">New</Badge>}
                </div>
                <p className="mt-1 text-[13px] text-[var(--gs-muted)]">{n.body}</p>
                <p className="mt-1 text-[11.5px] text-[var(--gs-muted)]">
                  {new Date(n.created_at).toLocaleString()}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {!n.isRead && (
                  <Button size="sm" variant="outline" onClick={() => void markRead(n.id)}>
                    Mark Read
                  </Button>
                )}
                {n.link && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      if (!n.isRead) void markRead(n.id);
                      navigate(n.link);
                    }}
                  >
                    Open
                  </Button>
                )}
              </div>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}
