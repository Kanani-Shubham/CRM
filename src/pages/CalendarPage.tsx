import { Calendar as CalendarIcon, Plus } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Badge, Button, Card, Modal, Skeleton, cn } from "@/components/ui/Primitives";
import { useToast } from "@/context/ToastContext";
import { apiRequest, formatDateReadable } from "@/lib/api";

interface CalendarPayload {
  holidays: Array<{ id: string; title: string; holiday_date: string; type: string; description: string }>;
  approvedLeaves: Array<{ id: string; start_date: string; end_date: string; leave_type: string; full_name: string }>;
  projectDeadlines: Array<{ id: string; name: string; client_name: string; deadline: string }>;
  events: Array<{ id: string; title: string; event_date: string; event_time: string; category: string; description: string }>;
  canManage: boolean;
}

export function CalendarPage() {
  const { pushToast } = useToast();
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [data, setData] = useState<CalendarPayload | null>(null);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState<"event" | "holiday" | null>(null);
  const [form, setForm] = useState({
    title: "",
    date: new Date().toISOString().slice(0, 10),
    time: "11:00",
    type: "meeting",
    description: "",
  });

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<CalendarPayload>(`/api/calendar?month=${month}`);
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => {
    void load();
  }, [load]);

  const cells = useMemo(() => {
    const [y, m] = month.split("-").map(Number);
    const first = new Date(y, m - 1, 1).getDay();
    const total = new Date(y, m, 0).getDate();
    const list: Array<{ date: string | null; day: number | null }> = [];
    for (let i = 0; i < first; i++) list.push({ date: null, day: null });
    for (let d = 1; d <= total; d++) {
      list.push({
        date: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
        day: d,
      });
    }
    return list;
  }, [month]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    try {
      if (modalOpen === "holiday") {
        await apiRequest("/api/holidays", {
          method: "POST",
          body: JSON.stringify({
            title: form.title,
            holidayDate: form.date,
            type: "company",
            description: form.description,
          }),
        });
        pushToast("Holiday added", "success");
      } else {
        await apiRequest("/api/events", {
          method: "POST",
          body: JSON.stringify({
            title: form.title,
            eventDate: form.date,
            eventTime: form.time,
            category: form.type,
            description: form.description,
          }),
        });
        pushToast("Team event scheduled", "success");
      }
      setModalOpen(null);
      setForm({ ...form, title: "", description: "" });
      await load();
    } catch (err) {
      pushToast("Could not save", "error", err instanceof Error ? err.message : undefined);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[28px] sm:text-[30px] font-semibold tracking-tight">
            Holidays & Unified Calendar
          </h1>
          <p className="mt-1 text-[14px] text-[var(--gs-muted)]">
            Company holidays, approved leave, project deadlines, and studio meetings in one view.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="h-9.5 rounded-xl border border-[var(--gs-border)] bg-[var(--gs-card)] px-3 text-[13.5px]"
          />
          {data?.canManage && (
            <>
              <Button variant="outline" onClick={() => setModalOpen("holiday")} icon={<Plus className="h-4 w-4" />}>
                Holiday
              </Button>
              <Button onClick={() => setModalOpen("event")} icon={<Plus className="h-4 w-4" />}>
                Team Event
              </Button>
            </>
          )}
        </div>
      </div>

      {loading || !data ? (
        <Skeleton className="h-96 rounded-[14px]" />
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-4">
          <Card className="lg:col-span-3">
            <div className="grid grid-cols-7 gap-2 text-center text-[11.5px] font-semibold uppercase tracking-wider text-[var(--gs-muted)] mb-2">
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                <div key={d}>{d}</div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-2">
              {cells.map((c, idx) => {
                const dayHols = c.date ? data.holidays.filter((h) => h.holiday_date === c.date) : [];
                const dayEvs = c.date ? data.events.filter((e) => e.event_date === c.date) : [];
                const dayDeadlines = c.date
                  ? data.projectDeadlines.filter((p) => p.deadline === c.date)
                  : [];
                const dayLeaves = c.date
                  ? data.approvedLeaves.filter((l) => c.date! >= l.start_date && c.date! <= l.end_date)
                  : [];

                return (
                  <div
                    key={idx}
                    className={cn(
                      "min-h-[96px] rounded-xl border border-[var(--gs-border)] p-1.5",
                      c.date ? "bg-[var(--gs-bg)]/60" : "border-transparent bg-transparent"
                    )}
                  >
                    {c.day && (
                      <>
                        <p className="text-[11.5px] font-semibold text-[var(--gs-muted)]">{c.day}</p>
                        <div className="mt-1 space-y-1">
                          {dayHols.map((h) => (
                            <div
                              key={`h-${h.id}`}
                              className="truncate rounded bg-[var(--gs-success)]/15 px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--gs-success)]"
                            >
                              {h.title}
                            </div>
                          ))}
                          {dayEvs.map((e) => (
                            <div
                              key={`e-${e.id}`}
                              className="truncate rounded bg-[var(--gs-sage)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--gs-accent-text)]"
                            >
                              {e.event_time ? `${e.event_time} ` : ""}
                              {e.title}
                            </div>
                          ))}
                          {dayDeadlines.map((p) => (
                            <div
                              key={`p-${p.id}`}
                              className="truncate rounded bg-[var(--gs-warning)]/18 px-1.5 py-0.5 text-[10.5px] font-medium text-[#A6711B] dark:text-[#F2BE68]"
                            >
                              Due: {p.name}
                            </div>
                          ))}
                          {dayLeaves.map((l) => (
                            <div
                              key={`l-${l.id}`}
                              className="truncate rounded bg-black/[0.06] dark:bg-white/[0.08] px-1.5 py-0.5 text-[10.5px] text-[var(--gs-muted)]"
                            >
                              Leave: {l.full_name.split(" ")[0]}
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </Card>

          <div className="space-y-5">
            <Card>
              <div className="mb-3 flex items-center gap-2">
                <CalendarIcon className="h-4.5 w-4.5 text-[var(--gs-accent-text)]" />
                <h2 className="text-[16px] font-semibold">Upcoming Holidays</h2>
              </div>
              <div className="space-y-2.5">
                {data.holidays.length === 0 ? (
                  <p className="text-[12.5px] text-[var(--gs-muted)] py-2">No holidays scheduled.</p>
                ) : (
                  data.holidays.map((h) => (
                    <div key={h.id} className="rounded-xl border border-[var(--gs-border)] p-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[13px] font-medium">{h.title}</p>
                        <Badge tone="sage">{formatDateReadable(h.holiday_date)}</Badge>
                      </div>
                      {h.description && (
                        <p className="mt-1 text-[12px] text-[var(--gs-muted)]">{h.description}</p>
                      )}
                    </div>
                  ))
                )}
              </div>
            </Card>

            <Card>
              <h2 className="mb-3 text-[16px] font-semibold">Team Events</h2>
              <div className="space-y-2.5">
                {data.events.length === 0 ? (
                  <p className="text-[12.5px] text-[var(--gs-muted)] py-2">No team events scheduled.</p>
                ) : (
                  data.events.map((ev) => (
                    <div key={ev.id} className="rounded-xl border border-[var(--gs-border)] p-3">
                      <p className="text-[13px] font-medium">{ev.title}</p>
                      <p className="mt-0.5 text-[12px] text-[var(--gs-muted)]">
                        {formatDateReadable(ev.event_date)} {ev.event_time && `· ${ev.event_time}`}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </Card>
          </div>
        </div>
      )}

      <Modal
        open={Boolean(modalOpen)}
        onClose={() => setModalOpen(null)}
        title={modalOpen === "holiday" ? "Add Company Holiday" : "Schedule Team Event"}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSave} className="space-y-4">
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
              <label className="mb-1 block text-[12.5px] font-medium">Date *</label>
              <input
                type="date"
                required
                value={form.date}
                onChange={(e) => setForm({ ...form, date: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
              />
            </div>
            {modalOpen === "event" && (
              <div>
                <label className="mb-1 block text-[12.5px] font-medium">Time</label>
                <input
                  type="time"
                  value={form.time}
                  onChange={(e) => setForm({ ...form, time: e.target.value })}
                  className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
                />
              </div>
            )}
          </div>
          <div>
            <label className="mb-1 block text-[12.5px] font-medium">Description</label>
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] p-3 text-[13.5px]"
            />
          </div>
          <div className="flex justify-end gap-2.5">
            <Button type="button" variant="outline" onClick={() => setModalOpen(null)}>
              Cancel
            </Button>
            <Button type="submit">Save</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
