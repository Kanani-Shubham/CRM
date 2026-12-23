import crypto from "node:crypto";
import path from "node:path";
import type { Storage } from "firebase-admin/storage";

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
export const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

const ALLOWED_MIME_PREFIXES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
  "text/plain",
  "text/csv",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.",
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "audio/mpeg",
  "audio/wav",
  "application/zip",
];

export function isAllowedMimeType(mimeType: string): boolean {
  const norm = mimeType.trim().toLowerCase();
  if (norm === "image/svg+xml") return false; // Block inline SVG XSS
  return ALLOWED_MIME_PREFIXES.some((p) => (p.endsWith(".") ? norm.startsWith(p) : norm === p));
}

export function sanitizeExtension(filename: string): string {
  const ext = path.extname(filename).replace(/[^a-zA-Z0-9.]/g, "").slice(0, 12).toLowerCase();
  return ext;
}

export function formatByteSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export async function uploadBufferToStorage(
  storage: Storage,
  bucketName: string,
  storagePath: string,
  buffer: Buffer,
  contentType: string,
  metadata: Record<string, string> = {}
): Promise<{ storagePath: string; byteSize: number; contentType: string }> {
  const bucket = storage.bucket(bucketName);
  const file = bucket.file(storagePath);
  await file.save(buffer, {
    resumable: false,
    contentType,
    metadata: {
      cacheControl: "private, max-age=300",
      metadata: {
        ...metadata,
        uploadedId: crypto.randomUUID(),
      },
    },
  });
  return { storagePath, byteSize: buffer.length, contentType };
}

export async function downloadBufferFromStorage(
  storage: Storage,
  bucketName: string,
  storagePath: string
): Promise<{ buffer: Buffer; contentType: string }> {
  const bucket = storage.bucket(bucketName);
  const file = bucket.file(storagePath);
  const [exists] = await file.exists();
  if (!exists) {
    throw new Error("FILE_NOT_FOUND");
  }
  const [meta] = await file.getMetadata();
  const [buffer] = await file.download();
  return {
    buffer,
    contentType: String(meta.contentType || "application/octet-stream"),
  };
}

export async function deleteObjectQuietly(
  storage: Storage,
  bucketName: string,
  storagePath: string
): Promise<void> {
  try {
    await storage.bucket(bucketName).file(storagePath).delete({ ignoreNotFound: true });
  } catch {
    // Cleanup best-effort only
  }
}

export function buildManagedFileStoragePath(fileId: string, versionId: string, originalName: string): string {
  const ext = sanitizeExtension(originalName);
  return `managed-files/${fileId}/versions/${versionId}${ext}`;
}

export function buildHrDocStoragePath(docId: string, fileId: string, originalName: string): string {
  const ext = sanitizeExtension(originalName);
  return `hr-documents/${docId}/${fileId}${ext}`;
}

export function buildAvatarStoragePath(uid: string, fileId: string, originalName: string): string {
  const ext = sanitizeExtension(originalName) || ".jpg";
  return `avatars/${uid}/${fileId}${ext}`;
}
