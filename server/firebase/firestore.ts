import { FieldValue, Timestamp, type Firestore } from "firebase-admin/firestore";
import { getCompanyTimezone } from "../env.js";

export const COLLECTIONS = {
  users: "users",
  employeeProfiles: "employeeProfiles",
  departments: "departments",
  roles: "roles",
  permissions: "permissions",
  rolePermissions: "rolePermissions",
  attendanceRecords: "attendanceRecords",
  attendanceBreaks: "attendanceBreaks",
  leaveRequests: "leaveRequests",
  holidays: "holidays",
  projects: "projects",
  projectMembers: "projectMembers",
  projectComments: "projectComments",
  tasks: "tasks",
  taskComments: "taskComments",
  taskChecklists: "taskChecklists",
  announcements: "announcements",
  notifications: "notifications",
  hrDocuments: "hrDocuments",
  hrDocumentAcknowledgements: "hrDocumentAcknowledgements",
  companySettings: "companySettings",
  auditLogs: "auditLogs",
  teamEvents: "teamEvents",
  channels: "channels",
  channelMessages: "channelMessages",
  managedFiles: "managedFiles",
  fileVersions: "fileVersions",
  userPreferences: "userPreferences",
  uploads: "uploads",
  invitations: "invitations",
  counters: "counters",
  mailQueue: "mailQueue",
} as const;

export function serverTimestamp() {
  return FieldValue.serverTimestamp();
}

export function toIsoString(val: unknown): string {
  if (!val) return new Date(0).toISOString();
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (val instanceof Date) return val.toISOString();
  if (typeof val === "object" && val !== null && "toDate" in val && typeof (val as { toDate: unknown }).toDate === "function") {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === "string") return val;
  return new Date(0).toISOString();
}

export function toIsoOrNull(val: unknown): string | null {
  if (val === null || val === undefined || val === "") return null;
  return toIsoString(val);
}

/**
 * Returns the YYYY-MM-DD business date in company timezone (default Asia/Kolkata).
 */
export function getBusinessDate(now = new Date(), timezone = getCompanyTimezone()): string {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return formatter.format(now);
}

/**
 * Returns the current hour and minute in company timezone (default Asia/Kolkata).
 */
export function getBusinessHourMinute(
  now = new Date(),
  timezone = getCompanyTimezone()
): { hour: number; minute: number } {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const parts = formatter.formatToParts(now);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0) % 24;
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return { hour, minute };
}

/**
 * Returns minutes elapsed since the configured shift start (e.g. 10:00 Asia/Kolkata) on the same business day.
 */
export function computeLateMinutes(
  now: Date,
  startHour: number,
  startMinute: number,
  graceMinutes: number,
  timezone = getCompanyTimezone()
): { lateMinutes: number; status: "present" | "late" } {
  const { hour, minute } = getBusinessHourMinute(now, timezone);
  const nowMinutes = hour * 60 + minute;
  const startMinutes = startHour * 60 + startMinute;
  const diffMinutes = nowMinutes - startMinutes;
  if (diffMinutes > graceMinutes) {
    return { lateMinutes: diffMinutes, status: "late" };
  }
  return { lateMinutes: 0, status: "present" };
}

export async function nextEmployeeCode(db: Firestore): Promise<string> {
  const counterRef = db.collection(COLLECTIONS.counters).doc("employeeCode");
  const seq = await db.runTransaction(async (tx) => {
    const snap = await tx.get(counterRef);
    const current = snap.exists ? Number(snap.data()?.value || 0) : 0;
    const next = current + 1;
    tx.set(
      counterRef,
      {
        value: next,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    return next;
  });
  return `GS-${String(seq).padStart(3, "0")}`;
}

export async function getCompanySettings(db: Firestore): Promise<Record<string, string>> {
  const snap = await db.collection(COLLECTIONS.companySettings).doc("general").get();
  const data = snap.exists ? snap.data() || {} : {};
  return {
    company_name: String(data.companyName ?? "Grow Socialee"),
    tagline: String(data.tagline ?? "One workspace. Every workflow."),
    timezone: String(data.timezone ?? getCompanyTimezone()),
    work_start_hour: String(data.workStartHour ?? process.env.WORK_START_HOUR ?? "10"),
    work_start_minute: String(data.workStartMinute ?? process.env.WORK_START_MINUTE ?? "0"),
    late_grace_minutes: String(data.lateGraceMinutes ?? process.env.LATE_GRACE_MINUTES ?? "15"),
  };
}

export async function getSettingInt(db: Firestore, key: string, fallback: number): Promise<number> {
  const settings = await getCompanySettings(db);
  const parsed = Number(settings[key]);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function diffDaysInclusive(startDate: string, endDate: string): number {
  const start = new Date(`${startDate}T00:00:00Z`).getTime();
  const end = new Date(`${endDate}T00:00:00Z`).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return -1;
  return Math.floor((end - start) / 86400000) + 1;
}

/**
 * Fetches documents in chunks of 30 (Firestore `in` limit) using doc IDs.
 */
export async function getDocsByIds(
  db: Firestore,
  collectionName: string,
  ids: string[]
): Promise<Map<string, Record<string, unknown>>> {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  const result = new Map<string, Record<string, unknown>>();
  if (unique.length === 0) return result;
  const refs = unique.map((id) => db.collection(collectionName).doc(id));
  const snaps = await db.getAll(...refs);
  for (const snap of snaps) {
    if (snap.exists) {
      result.set(snap.id, { id: snap.id, ...(snap.data() || {}) });
    }
  }
  return result;
}
