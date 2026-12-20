import { CheckCircle2, Palmtree, Plus, XCircle } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Badge, Button, Card, EmptyState, Modal, Skeleton, type BadgeTone } from "@/components/ui/Primitives";
import { useToast } from "@/context/ToastContext";
import { apiRequest, formatDateReadable } from "@/lib/api";

interface LeaveRow {
  id: number;
  user_id: number;
  leave_type: string;
  start_date: string;
  end_date: string;
  days_count: number;
  reason: string;
  status: "pending" | "approved" | "rejected" | "cancelled";
  reviewer_remarks: string;
  reviewer_name: string | null;
  full_name?: string;
  designation?: string;
  department_name?: string;
}

const LEAVE_TONE: Record<string, BadgeTone> = {
  pending: "warning",
  approved: "success",
  rejected: "error",
  cancelled: "neutral",
};

export function LeavesPage() {
  const { pushToast } = useToast();
  const [myRequests, setMyRequests] = useState<LeaveRow[]>([]);
  const [teamRequests, setTeamRequests] = useState<LeaveRow[] | null>(null);
  const [canApprove, setCanApprove] = useState(false);
  const [loading, setLoading] = useState(true);

  const [applyOpen, setApplyOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({
    leaveType: "Casual Leave",
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date().toISOString().slice(0, 10),
    reason: "",
  });

  const [decisionModal, setDecisionModal] = useState<{
    id: number;
    name: string;
    decision: "approved" | "rejected";
  } | null>(null);
  const [remarks, setRemarks] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<{
        myRequests: LeaveRow[];
        teamRequests: LeaveRow[] | null;
        canApprove: boolean;
      }>("/api/leaves");
      setMyRequests(res.myRequests);
      setTeamRequests(res.teamRequests);
      setCanApprove(res.canApprove);
    } catch (err) {
      pushToast("Failed to load leaves", "error", err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleApply = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiRequest("/api/leaves", {
        method: "POST",
        body: JSON.stringify(form),
      });
      pushToast("Leave request submitted", "success");
      setApplyOpen(false);
      setForm({
        leaveType: "Casual Leave",
        startDate: new Date().toISOString().slice(0, 10),
        endDate: new Date().toISOString().slice(0, 10),
        reason: "",
      });
      await load();
    } catch (err) {
      pushToast("Submission failed", "error", err instanceof Error ? err.message : undefined);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDecision = async () => {
    if (!decisionModal) return;
    try {
      await apiRequest(`/api/leaves/${decisionModal.id}/decision`, {
        method: "POST",
        body: JSON.stringify({ decision: decisionModal.decision, remarks }),
      });
      pushToast(`Leave ${decisionModal.decision}`, "success");
      setDecisionModal(null);
      setRemarks("");
      await load();
    } catch (err) {
      pushToast("Action failed", "error", err instanceof Error ? err.message : undefined);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[28px] sm:text-[30px] font-semibold tracking-tight">
            Leave Management
          </h1>
          <p className="mt-1 text-[14px] text-[var(--gs-muted)]">
            Submit leave requests, track approvals, and coordinate studio coverage.
          </p>
        </div>
        <Button onClick={() => setApplyOpen(true)} icon={<Plus className="h-4 w-4" />}>
          Apply for Leave
        </Button>
      </div>

      {loading ? (
        <Skeleton className="h-64 rounded-[14px]" />
      ) : (
        <div className="space-y-6">
          {canApprove && teamRequests && (
            <Card>
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-[17px] font-semibold">Team Leave Queue & History</h2>
                <Badge tone="sage">
                  {teamRequests.filter((r) => r.status === "pending").length} pending
                </Badge>
              </div>
              {teamRequests.length === 0 ? (
                <EmptyState
                  icon={<Palmtree className="h-5 w-5" />}
                  title="No team leave requests"
                  description="Submitted leave requests will appear here for review."
                />
              ) : (
                <div className="space-y-3">
                  {teamRequests.map((lr) => (
                    <div
                      key={lr.id}
                      className="flex flex-col gap-3 rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] p-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[14.5px] font-semibold">{lr.full_name}</span>
                          <Badge tone={LEAVE_TONE[lr.status]} className="capitalize">
                            {lr.status}
                          </Badge>
                          <Badge tone="neutral">{lr.leave_type}</Badge>
                        </div>
                        <p className="mt-1 text-[12.5px] text-[var(--gs-muted)]">
                          {formatDateReadable(lr.start_date)} → {formatDateReadable(lr.end_date)} (
                          {lr.days_count} day{lr.days_count > 1 ? "s" : ""})
                        </p>
                        <p className="mt-1 text-[13px]">{lr.reason}</p>
                        {lr.reviewer_remarks && (
                          <p className="mt-1 text-[12px] text-[var(--gs-muted)]">
                            Remarks: {lr.reviewer_remarks}
                          </p>
                        )}
                      </div>

                      {lr.status === "pending" && (
                        <div className="flex shrink-0 items-center gap-2">
                          <Button
                            size="sm"
                            onClick={() =>
                              setDecisionModal({
                                id: lr.id,
                                name: lr.full_name || "Employee",
                                decision: "approved",
                              })
                            }
                            icon={<CheckCircle2 className="h-3.5 w-3.5" />}
                          >
                            Approve
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              setDecisionModal({
                                id: lr.id,
                                name: lr.full_name || "Employee",
                                decision: "rejected",
                              })
                            }
                            icon={<XCircle className="h-3.5 w-3.5" />}
                          >
                            Reject
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}

          <Card>
            <h2 className="mb-4 text-[17px] font-semibold">My Leave Requests</h2>
            {myRequests.length === 0 ? (
              <EmptyState
                icon={<Palmtree className="h-5 w-5" />}
                title="No leave requests yet"
                description="Use 'Apply for Leave' above whenever you need time off."
              />
            ) : (
              <div className="space-y-3">
                {myRequests.map((lr) => (
                  <div
                    key={lr.id}
                    className="flex flex-col gap-2 rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] p-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-[14px] font-semibold">{lr.leave_type}</span>
                        <Badge tone={LEAVE_TONE[lr.status]} className="capitalize">
                          {lr.status}
                        </Badge>
                      </div>
                      <p className="mt-1 text-[12.5px] text-[var(--gs-muted)]">
                        {formatDateReadable(lr.start_date)} → {formatDateReadable(lr.end_date)} (
                        {lr.days_count} day{lr.days_count > 1 ? "s" : ""})
                      </p>
                      <p className="mt-1 text-[13px]">{lr.reason}</p>
                      {lr.reviewer_remarks && (
                        <p className="mt-1 text-[12px] text-[var(--gs-muted)]">
                          Manager note: {lr.reviewer_remarks}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      <Modal open={applyOpen} onClose={() => setApplyOpen(false)} title="Apply for Leave" maxWidth="max-w-md">
        <form onSubmit={handleApply} className="space-y-4">
          <div>
            <label className="mb-1 block text-[12.5px] font-medium">Leave Type</label>
            <select
              value={form.leaveType}
              onChange={(e) => setForm({ ...form, leaveType: e.target.value })}
              className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
            >
              <option value="Casual Leave">Casual Leave</option>
              <option value="Sick Leave">Sick Leave</option>
              <option value="Planned Leave">Planned Leave</option>
              <option value="Half Day">Half Day</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">Start Date</label>
              <input
                type="date"
                required
                value={form.startDate}
                onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">End Date</label>
              <input
                type="date"
                required
                value={form.endDate}
                onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-[12.5px] font-medium">Reason *</label>
            <textarea
              required
              rows={3}
              value={form.reason}
              onChange={(e) => setForm({ ...form, reason: e.target.value })}
              placeholder="Briefly describe your leave reason..."
              className="w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] p-3 text-[13.5px]"
            />
          </div>
          <div className="flex justify-end gap-2.5">
            <Button type="button" variant="outline" onClick={() => setApplyOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting}>
              Submit Request
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(decisionModal)}
        onClose={() => setDecisionModal(null)}
        title={decisionModal?.decision === "approved" ? "Approve Leave" : "Reject Leave"}
        subtitle={decisionModal?.name}
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <textarea
            rows={3}
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            placeholder="Optional remarks..."
            className="w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] p-3 text-[13.5px]"
          />
          <div className="flex justify-end gap-2.5">
            <Button variant="outline" onClick={() => setDecisionModal(null)}>
              Cancel
            </Button>
            <Button
              variant={decisionModal?.decision === "rejected" ? "danger" : "primary"}
              onClick={handleDecision}
            >
              Confirm
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
