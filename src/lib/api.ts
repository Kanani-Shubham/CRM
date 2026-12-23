export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

type TokenGetter = (forceRefresh?: boolean) => Promise<string | null>;

let tokenGetter: TokenGetter | null = null;

export function setAuthTokenGetter(getter: TokenGetter | null): void {
  tokenGetter = getter;
}

async function buildAuthHeaders(
  extraHeaders: HeadersInit | undefined,
  forceRefresh = false,
  includeJsonContentType = true
): Promise<Headers> {
  const headers = new Headers(extraHeaders || {});
  if (includeJsonContentType && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (tokenGetter) {
    const token = await tokenGetter(forceRefresh);
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
  }
  return headers;
}

export async function apiRequest<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = await buildAuthHeaders(options.headers, false, options.body !== undefined);
  let res = await fetch(url, {
    ...options,
    headers,
  });

  // Transparently retry once with a refreshed Firebase ID token if expired
  if (res.status === 401 && tokenGetter) {
    const retryHeaders = await buildAuthHeaders(options.headers, true, options.body !== undefined);
    res = await fetch(url, {
      ...options,
      headers: retryHeaders,
    });
  }

  const contentType = res.headers.get("content-type") || "";
  const data = contentType.includes("application/json") ? await res.json() : null;

  if (!res.ok) {
    throw new ApiError(
      res.status,
      data?.error || `Request failed (${res.status})`,
      data?.code
    );
  }

  return data as T;
}

/**
 * Downloads a protected file or CSV export with Firebase ID token authorization.
 */
export async function downloadAuthorizedFile(url: string, fallbackName: string): Promise<void> {
  const headers = await buildAuthHeaders(undefined, false, false);
  let res = await fetch(url, { headers });
  if (res.status === 401 && tokenGetter) {
    const retryHeaders = await buildAuthHeaders(undefined, true, false);
    res = await fetch(url, { headers: retryHeaders });
  }
  if (!res.ok) {
    const contentType = res.headers.get("content-type") || "";
    const errJson = contentType.includes("application/json") ? await res.json() : null;
    throw new ApiError(res.status, errJson?.error || `Download failed (${res.status})`);
  }

  const blob = await res.blob();
  const disposition = res.headers.get("content-disposition") || "";
  const match = disposition.match(/filename="?([^"]+)"?/i);
  const filename = match?.[1] || fallbackName;

  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

/**
 * Fetches a protected binary (image/PDF/avatar) as a temporary Object URL for inline preview.
 */
export async function fetchAuthorizedBlobUrl(url: string): Promise<string> {
  const headers = await buildAuthHeaders(undefined, false, false);
  const res = await fetch(url, { headers });
  if (!res.ok) {
    throw new ApiError(res.status, `Preview failed (${res.status})`);
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export function formatMinutesAsHours(totalMinutes: number): string {
  const hrs = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return `${hrs}h ${String(mins).padStart(2, "0")}m`;
}

export function formatTimeShort(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function formatDateReadable(dateStr: string): string {
  if (!dateStr) return "—";
  const d = new Date(dateStr.length === 10 ? `${dateStr}T00:00:00` : dateStr);
  return d.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
}

export function getInitials(name: string): string {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || "")
    .join("");
}
