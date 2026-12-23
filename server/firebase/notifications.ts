import type { Firestore } from "firebase-admin/firestore";
import { COLLECTIONS, serverTimestamp } from "./firestore.js";
import { sendBusinessEmail, type MailEventType } from "./mail.js";

export interface NotificationInput {
  userId: string;
  type: string;
  title: string;
  body: string;
  link?: string;
  emailEventType?: MailEventType;
  emailIdempotencyKey?: string;
}

export async function createNotification(db: Firestore, input: NotificationInput): Promise<string> {
  const ref = await db.collection(COLLECTIONS.notifications).add({
    userId: input.userId,
    type: input.type,
    title: input.title,
    body: input.body,
    link: input.link || "",
    isRead: false,
    createdAt: serverTimestamp(),
  });

  if (input.emailEventType && input.emailIdempotencyKey) {
    try {
      const userSnap = await db.collection(COLLECTIONS.users).doc(input.userId).get();
      const email = String(userSnap.data()?.email || "");
      if (email) {
        await sendBusinessEmail(db, {
          to: email,
          recipientUserId: input.userId,
          subject: `[Grow Socialee] ${input.title}`,
          text: `${input.title}\n\n${input.body}\n\nOpen portal: ${process.env.APP_URL || "http://localhost:5173"}${input.link || "/"}`,
          eventType: input.emailEventType,
          idempotencyKey: input.emailIdempotencyKey,
        });
      }
    } catch {
      // Never block business mutation if optional email delivery fails
    }
  }

  return ref.id;
}
