import type { Firestore } from "firebase-admin/firestore";
import { COLLECTIONS, serverTimestamp } from "./firestore.js";

export async function logAudit(
  db: Firestore,
  actorUserId: string | null,
  action: string,
  targetType: string,
  targetId: string = "",
  details: Record<string, unknown> = {}
): Promise<void> {
  await db.collection(COLLECTIONS.auditLogs).add({
    actorUserId: actorUserId || null,
    action,
    targetType,
    targetId: String(targetId),
    details,
    createdAt: serverTimestamp(),
  });
}
