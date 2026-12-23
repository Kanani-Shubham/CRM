import crypto from "node:crypto";
import type { Firestore } from "firebase-admin/firestore";
import nodemailer, { type Transporter } from "nodemailer";
import { COLLECTIONS, serverTimestamp } from "./firestore.js";

export type MailEventType =
  | "invitation"
  | "account_approved"
  | "welcome"
  | "task_assigned"
  | "project_assigned"
  | "leave_approved"
  | "leave_rejected"
  | "announcement";

interface SendMailInput {
  to: string;
  subject: string;
  text: string;
  html?: string;
  eventType: MailEventType;
  idempotencyKey: string;
  recipientUserId?: string;
}

export interface MailResult {
  status: "sent" | "disabled" | "skipped_duplicate" | "skipped_preference" | "failed";
  messageId?: string;
  reason?: string;
}

let transporter: Transporter | null = null;

function getMailMode(): "smtp" | "disabled" {
  const mode = (process.env.MAIL_MODE || "disabled").trim().toLowerCase();
  return mode === "smtp" ? "smtp" : "disabled";
}

function getTransporter(): Transporter | null {
  if (getMailMode() !== "smtp") return null;
  if (transporter) return transporter;
  const host = (process.env.SMTP_HOST || "").trim();
  const port = Number(process.env.SMTP_PORT || 587);
  const secure = process.env.SMTP_SECURE === "true";
  const user = (process.env.SMTP_USER || "").trim();
  const pass = (process.env.SMTP_PASS || "").trim();

  if (!host || !user || !pass) return null;

  transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
  });
  return transporter;
}

export function isMailConfigured(): boolean {
  return Boolean(
    getMailMode() === "smtp" &&
      (process.env.SMTP_HOST || "").trim() &&
      (process.env.SMTP_USER || "").trim() &&
      (process.env.SMTP_PASS || "").trim() &&
      (process.env.SMTP_FROM || process.env.SMTP_USER || "").trim()
  );
}

/**
 * Sends business emails safely with idempotency, preference checks, and honest status reporting.
 * Never claims an email was sent when MAIL_MODE=disabled or SMTP fails.
 */
export async function sendBusinessEmail(db: Firestore, input: SendMailInput): Promise<MailResult> {
  const to = input.to.trim().toLowerCase();
  if (!to || !to.includes("@")) {
    return { status: "failed", reason: "Invalid recipient email" };
  }

  // Respect user notification preferences when sending to an existing user
  if (input.recipientUserId && input.eventType !== "invitation" && input.eventType !== "account_approved") {
    const prefSnap = await db.collection(COLLECTIONS.userPreferences).doc(input.recipientUserId).get();
    if (prefSnap.exists) {
      const prefs = prefSnap.data() || {};
      if (prefs.email_notifications === false) {
        return { status: "skipped_preference", reason: "User disabled email notifications" };
      }
      if (input.eventType === "task_assigned" && prefs.task_alerts === false) {
        return { status: "skipped_preference", reason: "User disabled task alerts" };
      }
      if (
        (input.eventType === "leave_approved" || input.eventType === "leave_rejected") &&
        prefs.leave_alerts === false
      ) {
        return { status: "skipped_preference", reason: "User disabled leave alerts" };
      }
      if (input.eventType === "announcement" && prefs.announcement_alerts === false) {
        return { status: "skipped_preference", reason: "User disabled announcement alerts" };
      }
    }
  }

  // Idempotency key prevents duplicate deliveries across retries
  const queueDocId = crypto
    .createHash("sha256")
    .update(`${input.eventType}:${to}:${input.idempotencyKey}`)
    .digest("hex")
    .slice(0, 40);
  const queueRef = db.collection(COLLECTIONS.mailQueue).doc(queueDocId);

  const existing = await queueRef.get();
  if (existing.exists && existing.data()?.status === "sent") {
    return { status: "skipped_duplicate", messageId: String(existing.data()?.messageId || "") };
  }

  if (getMailMode() !== "smtp") {
    await queueRef.set(
      {
        to,
        subject: input.subject,
        eventType: input.eventType,
        idempotencyKey: input.idempotencyKey,
        status: "disabled",
        reason: "MAIL_MODE is disabled",
        updatedAt: serverTimestamp(),
        createdAt: existing.exists ? existing.data()?.createdAt || serverTimestamp() : serverTimestamp(),
      },
      { merge: true }
    );
    return { status: "disabled", reason: "SMTP business email service is not enabled (MAIL_MODE=disabled)." };
  }

  const smtp = getTransporter();
  const from = (process.env.SMTP_FROM || process.env.SMTP_USER || "").trim();
  if (!smtp || !from) {
    await queueRef.set(
      {
        to,
        subject: input.subject,
        eventType: input.eventType,
        idempotencyKey: input.idempotencyKey,
        status: "failed",
        reason: "SMTP configuration incomplete",
        updatedAt: serverTimestamp(),
        createdAt: existing.exists ? existing.data()?.createdAt || serverTimestamp() : serverTimestamp(),
      },
      { merge: true }
    );
    return { status: "failed", reason: "SMTP configuration incomplete." };
  }

  // Retry up to 2 attempts for transient failures
  let lastError = "";
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const info = await smtp.sendMail({
        from,
        to,
        subject: input.subject,
        text: input.text,
        ...(input.html ? { html: input.html } : {}),
      });
      await queueRef.set(
        {
          to,
          subject: input.subject,
          eventType: input.eventType,
          idempotencyKey: input.idempotencyKey,
          status: "sent",
          messageId: info.messageId || "",
          attempts: attempt,
          sentAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdAt: existing.exists ? existing.data()?.createdAt || serverTimestamp() : serverTimestamp(),
        },
        { merge: true }
      );
      return { status: "sent", messageId: info.messageId };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  await queueRef.set(
    {
      to,
      subject: input.subject,
      eventType: input.eventType,
      idempotencyKey: input.idempotencyKey,
      status: "failed",
      reason: lastError.slice(0, 300),
      updatedAt: serverTimestamp(),
      createdAt: existing.exists ? existing.data()?.createdAt || serverTimestamp() : serverTimestamp(),
    },
    { merge: true }
  );
  return { status: "failed", reason: "Email provider rejected or failed to deliver the message." };
}
