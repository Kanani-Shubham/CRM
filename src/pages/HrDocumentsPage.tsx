import { CheckCircle2, Download, ExternalLink, FileText, Plus } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Badge, Button, Card, EmptyState, Modal, Skeleton } from "@/components/ui/Primitives";
import { useToast } from "@/context/ToastContext";
import { apiRequest, downloadAuthorizedFile } from "@/lib/api";

interface HrDoc {
  id: string;
  title: string;
  category: string;
  description: string;
  access_level: string;
  file_url: string;
  version: string;
  uploaded_by_name: string | null;
  isAcknowledged: boolean;
  ack_count: number;
}

export function HrDocumentsPage() {
  const { pushToast } = useToast();
  const [docs, setDocs] = useState<HrDoc[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [loading, setLoading] = useState(true);

  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState({
    title: "",
    category: "Policy",
    description: "",
    accessLevel: "all",
    fileUrl: "",
    version: "1.0",
  });

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<{ documents: HrDoc[]; canManage: boolean }>("/api/hr-documents");
      setDocs(res.documents);
      setCanManage(res.canManage);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const acknowledge = async (id: string) => {
    await apiRequest(`/api/hr-documents/${id}/acknowledge`, { method: "POST" });
    pushToast("Document acknowledged", "success");
    await load();
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest("/api/hr-documents", {
        method: "POST",
        body: JSON.stringify(form),
      });
      pushToast("Document published", "success");
      setAddOpen(false);
      setForm({ title: "", category: "Policy", description: "", accessLevel: "all", fileUrl: "", version: "1.0" });
      await load();
    } catch (err) {
      pushToast("Failed to publish", "error", err instanceof Error ? err.message : undefined);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[28px] sm:text-[30px] font-semibold tracking-tight">
            HR Documents & Policies
          </h1>
          <p className="mt-1 text-[14px] text-[var(--gs-muted)]">
            Company guidelines, onboarding templates, and acknowledgement tracking.
          </p>
        </div>
        {canManage && (
          <Button onClick={() => setAddOpen(true)} icon={<Plus className="h-4 w-4" />}>
            Publish Document
          </Button>
        )}
      </div>

      {loading ? (
        <Skeleton className="h-64 rounded-[14px]" />
      ) : docs.length === 0 ? (
        <EmptyState
          icon={<FileText className="h-5 w-5" />}
          title="No documents available"
          description="Published company documents and guidelines will appear here."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {docs.map((doc) => (
            <Card key={doc.id} interactive className="flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <Badge tone="sage">{doc.category}</Badge>
                  <div className="flex items-center gap-1.5">
                    <Badge tone="neutral">v{doc.version}</Badge>
                    {doc.access_level !== "all" && (
                      <Badge tone="warning">{doc.access_level.replace("_", " ")}</Badge>
                    )}
                  </div>
                </div>
                <h2 className="mt-3 text-[16.5px] font-semibold">{doc.title}</h2>
                <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--gs-muted)]">
                  {doc.description}
                </p>
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--gs-border)] pt-3.5">
                <span className="text-[12px] text-[var(--gs-muted)]">
                  {doc.ack_count} team acknowledgement{doc.ack_count === 1 ? "" : "s"}
                </span>
                <div className="flex items-center gap-2">
                  {doc.file_url &&
                    (doc.file_url.startsWith("/api/") ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          void downloadAuthorizedFile(doc.file_url, doc.title).catch((err) =>
                            pushToast(
                              "Download failed",
                              "error",
                              err instanceof Error ? err.message : undefined
                            )
                          )
                        }
                        icon={<Download className="h-3.5 w-3.5" />}
                      >
                        Download
                      </Button>
                    ) : (
                      <a
                        href={doc.file_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[13px] font-medium text-[var(--gs-accent-text)] hover:underline"
                      >
                        View <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    ))}
                  {doc.isAcknowledged ? (
                    <Badge tone="success">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Acknowledged
                    </Badge>
                  ) : (
                    <Button size="sm" variant="secondary" onClick={() => void acknowledge(doc.id)}>
                      Acknowledge
                    </Button>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Publish HR Document" maxWidth="max-w-lg">
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label className="mb-1 block text-[12.5px] font-medium">Document Title *</label>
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
              <input
                required
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">Access Permission</label>
              <select
                value={form.accessLevel}
                onChange={(e) => setForm({ ...form, accessLevel: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
              >
                <option value="all">All Employees</option>
                <option value="manager_only">Managers Only</option>
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-[12.5px] font-medium">Document Link *</label>
            <input
              required
              placeholder="https://..."
              value={form.fileUrl}
              onChange={(e) => setForm({ ...form, fileUrl: e.target.value })}
              className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[12.5px] font-medium">Summary</label>
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] p-3 text-[13.5px]"
            />
          </div>
          <div className="flex justify-end gap-2.5">
            <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Publish</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
