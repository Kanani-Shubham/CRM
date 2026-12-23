import {
  Download,
  ExternalLink,
  FileText,
  Film,
  FolderOpen,
  History,
  Image as ImageIcon,
  Plus,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { Badge, Button, Card, Drawer, EmptyState, Modal, Skeleton, cn } from "@/components/ui/Primitives";
import { useToast } from "@/context/ToastContext";
import { apiRequest, downloadAuthorizedFile, fetchAuthorizedBlobUrl } from "@/lib/api";

const FOLDERS = [
  "all",
  "Company documents",
  "Project files",
  "Client references",
  "Video exports",
  "Graphics",
  "Scripts",
  "Final deliveries",
];

interface FileVersion {
  id: string;
  version_label: string;
  storage_url: string;
  notes: string;
  uploaded_by_name: string | null;
  created_at: string;
}

interface ManagedFile {
  id: string;
  folder: string;
  name: string;
  file_type: string;
  storage_url: string;
  project_name: string | null;
  access_level: string;
  size_label: string;
  uploaded_by_name: string | null;
  created_at: string;
  versions: FileVersion[];
}

export function FilesPage() {
  const { pushToast } = useToast();
  const [files, setFiles] = useState<ManagedFile[]>([]);
  const [projects, setProjects] = useState<Array<{ id: string; name: string }>>([]);
  const [canManageRestricted, setCanManageRestricted] = useState(false);
  const [folder, setFolder] = useState("all");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);

  const [selectedFile, setSelectedFile] = useState<ManagedFile | null>(null);
  const [previewBlobUrl, setPreviewBlobUrl] = useState("");
  const [newVersion, setNewVersion] = useState({ versionLabel: "", storageUrl: "", notes: "" });

  const [addOpen, setAddOpen] = useState(false);
  const [uploadMode, setUploadMode] = useState<"upload" | "url">("upload");
  const [uploading, setUploading] = useState(false);
  const [pickedFile, setPickedFile] = useState<{
    name: string;
    mimeType: string;
    base64Data: string;
    sizeLabel: string;
  } | null>(null);
  const [form, setForm] = useState({
    folder: "Video exports",
    name: "",
    fileType: "video",
    storageUrl: "",
    projectId: "",
    accessLevel: "all",
    sizeLabel: "",
    notes: "",
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (folder !== "all") qs.set("folder", folder);
      if (query.trim()) qs.set("q", query.trim());
      const res = await apiRequest<{
        files: ManagedFile[];
        projects: Array<{ id: string; name: string }>;
        canManageRestricted: boolean;
      }>(`/api/files?${qs.toString()}`);
      setFiles(res.files);
      setProjects(res.projects);
      setCanManageRestricted(res.canManageRestricted);
    } finally {
      setLoading(false);
    }
  }, [folder, query]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 150);
    return () => clearTimeout(t);
  }, [load]);

  const handleFilePick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
      pushToast("File exceeds 20 MB upload limit", "error", "Use Cloud URL for large raw video files.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const sizeLabel =
        file.size >= 1024 * 1024
          ? `${(file.size / (1024 * 1024)).toFixed(1)} MB`
          : `${Math.max(1, Math.round(file.size / 1024))} KB`;
      setPickedFile({
        name: file.name,
        mimeType: file.type || "application/octet-stream",
        base64Data: String(reader.result || ""),
        sizeLabel,
      });
      setForm((prev) => ({
        ...prev,
        name: prev.name || file.name,
        fileType: file.type.startsWith("image/")
          ? "design"
          : file.type.startsWith("video/")
            ? "video"
            : "document",
      }));
    };
    reader.readAsDataURL(file);
  };

  useEffect(() => {
    let active = true;
    let revokeUrl = "";
    if (!selectedFile || !selectedFile.storage_url.startsWith("/api/")) {
      setPreviewBlobUrl("");
      return;
    }
    if (/\.(png|jpe?g|gif|webp|pdf)$/i.test(selectedFile.name)) {
      fetchAuthorizedBlobUrl(`${selectedFile.storage_url}?inline=1`)
        .then((url) => {
          if (!active) {
            URL.revokeObjectURL(url);
            return;
          }
          revokeUrl = url;
          setPreviewBlobUrl(url);
        })
        .catch(() => {
          if (active) setPreviewBlobUrl("");
        });
    } else {
      setPreviewBlobUrl("");
    }
    return () => {
      active = false;
      if (revokeUrl) URL.revokeObjectURL(revokeUrl);
    };
  }, [selectedFile]);

  const handleDeleteFile = async (fileId: string) => {
    try {
      await apiRequest(`/api/files/${fileId}`, { method: "DELETE" });
      pushToast("File removed", "success");
      setSelectedFile(null);
      await load();
    } catch (err) {
      pushToast("Could not delete file", "error", err instanceof Error ? err.message : undefined);
    }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setUploading(true);
    try {
      if (uploadMode === "upload") {
        if (!pickedFile) {
          pushToast("Please choose a file to upload", "error");
          setUploading(false);
          return;
        }
        await apiRequest("/api/files/upload", {
          method: "POST",
          body: JSON.stringify({
            folder: form.folder,
            name: form.name || pickedFile.name,
            fileType: form.fileType,
            mimeType: pickedFile.mimeType,
            base64Data: pickedFile.base64Data,
            projectId: form.projectId || null,
            accessLevel: form.accessLevel,
            notes: form.notes,
          }),
        });
        pushToast("File uploaded securely to Firebase Storage", "success");
      } else {
        await apiRequest("/api/files", {
          method: "POST",
          body: JSON.stringify({
            ...form,
            projectId: form.projectId || null,
          }),
        });
        pushToast("Cloud asset registered", "success");
      }
      setAddOpen(false);
      setPickedFile(null);
      setForm({
        folder: "Video exports",
        name: "",
        fileType: "video",
        storageUrl: "",
        projectId: "",
        accessLevel: "all",
        sizeLabel: "",
        notes: "",
      });
      await load();
    } catch (err) {
      pushToast("Failed to save file", "error", err instanceof Error ? err.message : undefined);
    } finally {
      setUploading(false);
    }
  };

  const handleAddVersion = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedFile) return;
    try {
      await apiRequest(`/api/files/${selectedFile.id}/version`, {
        method: "POST",
        body: JSON.stringify(newVersion),
      });
      pushToast("New version added", "success");
      setNewVersion({ versionLabel: "", storageUrl: "", notes: "" });
      setSelectedFile(null);
      await load();
    } catch (err) {
      pushToast("Could not add version", "error", err instanceof Error ? err.message : undefined);
    }
  };

  const renderIcon = (type: string) => {
    if (type === "video") return <Film className="h-4.5 w-4.5 text-[var(--gs-accent-text)]" />;
    if (type === "design") return <ImageIcon className="h-4.5 w-4.5 text-[var(--gs-accent-text)]" />;
    return <FileText className="h-4.5 w-4.5 text-[var(--gs-accent-text)]" />;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[28px] sm:text-[30px] font-semibold tracking-tight">File Management</h1>
          <p className="mt-1 text-[14px] text-[var(--gs-muted)]">
            Organized cloud asset links, folder permissions, and version history.
          </p>
        </div>
        <Button onClick={() => setAddOpen(true)} icon={<Plus className="h-4 w-4" />}>
          Upload / Register File
        </Button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {FOLDERS.map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFolder(f)}
            className={cn(
              "rounded-xl px-3.5 py-1.5 text-[12.5px] font-medium transition cursor-pointer",
              folder === f
                ? "bg-[var(--gs-forest)] text-white shadow-xs"
                : "border border-[var(--gs-border)] bg-[var(--gs-card)] text-[var(--gs-muted)] hover:text-[var(--gs-text)]"
            )}
          >
            {f === "all" ? "All Folders" : f}
          </button>
        ))}
      </div>

      <Card className="p-3.5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--gs-muted)]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search files by name, folder, or project..."
            className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] pl-9.5 pr-3 text-[13.5px]"
          />
        </div>
      </Card>

      {loading ? (
        <Skeleton className="h-64 rounded-[14px]" />
      ) : files.length === 0 ? (
        <EmptyState
          icon={<FolderOpen className="h-5 w-5" />}
          title="No files in this folder"
          description="Register cloud storage links for video exports, graphics, scripts, or final deliveries."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {files.map((file) => (
            <Card key={file.id} interactive className="flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--gs-sage-soft)]">
                      {renderIcon(file.file_type)}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-[14.5px] font-semibold">{file.name}</p>
                      <p className="text-[12px] text-[var(--gs-muted)]">{file.folder}</p>
                    </div>
                  </div>
                  {file.access_level === "manager_only" && <Badge tone="warning">Restricted</Badge>}
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5 text-[12px]">
                  {file.project_name && <Badge tone="sage">{file.project_name}</Badge>}
                  {file.size_label && <Badge tone="neutral">{file.size_label}</Badge>}
                  <Badge tone="neutral">{file.versions.length} ver</Badge>
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-[var(--gs-border)] pt-3">
                <button
                  type="button"
                  onClick={() => setSelectedFile(file)}
                  className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[var(--gs-muted)] hover:text-[var(--gs-text)] cursor-pointer"
                >
                  <History className="h-3.5 w-3.5" />
                  Preview & Versions
                </button>
                {file.storage_url.startsWith("/api/") ? (
                  <button
                    type="button"
                    onClick={() =>
                      void downloadAuthorizedFile(file.storage_url, file.name).catch((err) =>
                        pushToast(
                          "Download failed",
                          "error",
                          err instanceof Error ? err.message : undefined
                        )
                      )
                    }
                    className="inline-flex items-center gap-1 text-[13px] font-medium text-[var(--gs-accent-text)] hover:underline cursor-pointer"
                  >
                    Download <Download className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <a
                    href={file.storage_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[13px] font-medium text-[var(--gs-accent-text)] hover:underline"
                  >
                    Open <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Drawer
        open={Boolean(selectedFile)}
        onClose={() => setSelectedFile(null)}
        title={selectedFile?.name || ""}
        subtitle={selectedFile ? `${selectedFile.folder} · ${selectedFile.project_name || "General"}` : undefined}
      >
        {selectedFile && (
          <div className="space-y-6">
            {selectedFile.storage_url.startsWith("/api/") && (
              <div className="overflow-hidden rounded-2xl border border-[var(--gs-border)] bg-[var(--gs-bg)] p-3">
                {/\.(png|jpe?g|gif|webp)$/i.test(selectedFile.name) && previewBlobUrl ? (
                  <img
                    src={previewBlobUrl}
                    alt={selectedFile.name}
                    className="max-h-60 w-full rounded-xl object-contain"
                  />
                ) : /\.pdf$/i.test(selectedFile.name) && previewBlobUrl ? (
                  <iframe
                    src={previewBlobUrl}
                    title={selectedFile.name}
                    className="h-64 w-full rounded-xl border-0"
                  />
                ) : (
                  <p className="py-4 text-center text-[13px] text-[var(--gs-muted)]">
                    Stored securely in Firebase Storage ({selectedFile.size_label}).
                  </p>
                )}
              </div>
            )}

            <div className="rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[12px] text-[var(--gs-muted)]">
                  {selectedFile.storage_url.startsWith("/api/") ? "Protected Storage File" : "Cloud Storage URL"}
                </p>
                {selectedFile.storage_url.startsWith("/api/") ? (
                  <button
                    type="button"
                    onClick={() =>
                      void downloadAuthorizedFile(selectedFile.storage_url, selectedFile.name).catch(
                        (err) =>
                          pushToast(
                            "Download failed",
                            "error",
                            err instanceof Error ? err.message : undefined
                          )
                      )
                    }
                    className="mt-1 inline-flex items-center gap-1.5 text-[13.5px] font-medium text-[var(--gs-accent-text)] hover:underline cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download {selectedFile.name}
                  </button>
                ) : (
                  <a
                    href={selectedFile.storage_url}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1 block break-all text-[13.5px] font-medium text-[var(--gs-accent-text)] hover:underline"
                  >
                    {selectedFile.storage_url}
                  </a>
                )}
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void handleDeleteFile(selectedFile.id)}
                icon={<Trash2 className="h-3.5 w-3.5 text-[var(--gs-error)]" />}
              >
                Delete
              </Button>
            </div>

            <div>
              <h3 className="text-[14px] font-semibold">Version History</h3>
              <div className="mt-3 space-y-2.5">
                {selectedFile.versions.map((v) => (
                  <div key={v.id} className="rounded-xl border border-[var(--gs-border)] p-3">
                    <div className="flex items-center justify-between">
                      <Badge tone="sage">{v.version_label}</Badge>
                      <span className="text-[11.5px] text-[var(--gs-muted)]">
                        {new Date(v.created_at).toLocaleDateString()}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[13px]">{v.notes || "Updated link"}</p>
                    <a
                      href={v.storage_url}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1 inline-block text-[12px] text-[var(--gs-accent-text)] hover:underline"
                    >
                      Open {v.version_label} ↗
                    </a>
                  </div>
                ))}
              </div>
            </div>

            <form onSubmit={handleAddVersion} className="space-y-3 border-t border-[var(--gs-border)] pt-4">
              <h3 className="text-[14px] font-semibold">Upload New Version Link</h3>
              <input
                required
                placeholder="Version (e.g. v3.0)"
                value={newVersion.versionLabel}
                onChange={(e) => setNewVersion({ ...newVersion, versionLabel: e.target.value })}
                className="h-9 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13px]"
              />
              <input
                required
                placeholder="Cloud Storage URL (https://...)"
                value={newVersion.storageUrl}
                onChange={(e) => setNewVersion({ ...newVersion, storageUrl: e.target.value })}
                className="h-9 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13px]"
              />
              <input
                placeholder="Release notes"
                value={newVersion.notes}
                onChange={(e) => setNewVersion({ ...newVersion, notes: e.target.value })}
                className="h-9 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13px]"
              />
              <Button type="submit" className="w-full">
                Add Version
              </Button>
            </form>
          </div>
        )}
      </Drawer>

      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add File to Workspace"
        subtitle="Upload assets directly (≤20 MB) or link large cloud storage files."
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="inline-flex w-full rounded-xl border border-[var(--gs-border)] bg-black/[0.04] dark:bg-white/[0.06] p-1">
            <button
              type="button"
              onClick={() => setUploadMode("upload")}
              className={cn(
                "flex-1 rounded-lg py-1.5 text-[13px] font-medium transition cursor-pointer",
                uploadMode === "upload"
                  ? "bg-[var(--gs-card-solid)] text-[var(--gs-text)] shadow-xs"
                  : "text-[var(--gs-muted)]"
              )}
            >
              Upload File (≤20 MB)
            </button>
            <button
              type="button"
              onClick={() => setUploadMode("url")}
              className={cn(
                "flex-1 rounded-lg py-1.5 text-[13px] font-medium transition cursor-pointer",
                uploadMode === "url"
                  ? "bg-[var(--gs-card-solid)] text-[var(--gs-text)] shadow-xs"
                  : "text-[var(--gs-muted)]"
              )}
            >
              Cloud URL Link
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">Folder</label>
              <select
                value={form.folder}
                onChange={(e) => setForm({ ...form, folder: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13px]"
              >
                {FOLDERS.filter((f) => f !== "all").map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">File Type</label>
              <select
                value={form.fileType}
                onChange={(e) => setForm({ ...form, fileType: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13px]"
              >
                <option value="video">Video</option>
                <option value="design">Graphic / Design</option>
                <option value="document">Document / Script</option>
                <option value="link">Reference Link</option>
              </select>
            </div>
          </div>

          {uploadMode === "upload" ? (
            <label className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--gs-forest)]/40 bg-[var(--gs-sage-soft)] p-5 text-center cursor-pointer hover:bg-[var(--gs-sage)]/60 transition">
              <Upload className="h-5 w-5 text-[var(--gs-accent-text)]" />
              <span className="mt-2 text-[13px] font-medium">
                {pickedFile ? `${pickedFile.name} (${pickedFile.sizeLabel})` : "Click to choose a file from your device"}
              </span>
              <span className="mt-0.5 text-[11.5px] text-[var(--gs-muted)]">
                Images, PDFs, scripts, graphics, or short exports up to 20 MB
              </span>
              <input type="file" onChange={handleFilePick} className="hidden" />
            </label>
          ) : (
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">Cloud Storage URL *</label>
              <input
                required={uploadMode === "url"}
                placeholder="https://..."
                value={form.storageUrl}
                onChange={(e) => setForm({ ...form, storageUrl: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-[12.5px] font-medium">Display Name *</label>
            <input
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13.5px]"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">Project</label>
              <select
                value={form.projectId}
                onChange={(e) => setForm({ ...form, projectId: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13px]"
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
              <label className="mb-1 block text-[12.5px] font-medium">Size Label</label>
              <input
                placeholder="e.g. 240 MB"
                value={form.sizeLabel}
                onChange={(e) => setForm({ ...form, sizeLabel: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13px]"
              />
            </div>
          </div>
          {canManageRestricted && (
            <div>
              <label className="mb-1 block text-[12.5px] font-medium">Folder Access</label>
              <select
                value={form.accessLevel}
                onChange={(e) => setForm({ ...form, accessLevel: e.target.value })}
                className="h-9.5 w-full rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)] px-3 text-[13px]"
              >
                <option value="all">All Employees</option>
                <option value="manager_only">Managers Only</option>
              </select>
            </div>
          )}
          <div className="flex justify-end gap-2.5">
            <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={uploading}>
              {uploadMode === "upload" ? "Upload File" : "Register File"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
