import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";

let loaded = false;

export function loadEnv(): void {
  if (loaded) return;
  loaded = true;

  const candidates = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.cwd(), "..", ".env"),
  ];
  for (const envPath of candidates) {
    if (fs.existsSync(envPath)) {
      dotenv.config({ path: envPath, override: false });
      break;
    }
  }
}

function isTruthyFlag(val: string | undefined): boolean {
  return (val || "").trim().toLowerCase() === "true";
}

function hasEmulatorHost(val: string | undefined): boolean {
  const trimmed = (val || "").trim();
  return Boolean(trimmed && trimmed.toLowerCase() !== "false");
}

export function getFirebaseProjectConfig(): {
  projectId: string;
  storageBucket: string;
  useEmulator: boolean;
} {
  loadEnv();

  const useEmulator =
    hasEmulatorHost(process.env.FIREBASE_AUTH_EMULATOR_HOST) ||
    hasEmulatorHost(process.env.FIRESTORE_EMULATOR_HOST) ||
    hasEmulatorHost(process.env.FIREBASE_STORAGE_EMULATOR_HOST) ||
    hasEmulatorHost(process.env.STORAGE_EMULATOR_HOST) ||
    isTruthyFlag(process.env.USE_FIREBASE_EMULATOR) ||
    isTruthyFlag(process.env.USE_FIREBASE_EMULATORS) ||
    isTruthyFlag(process.env.VITE_USE_FIREBASE_EMULATOR) ||
    isTruthyFlag(process.env.VITE_USE_FIREBASE_EMULATORS);

  const serverProjectId = (process.env.FIREBASE_PROJECT_ID || process.env.GCLOUD_PROJECT || "").trim();
  const viteProjectId = (process.env.VITE_FIREBASE_PROJECT_ID || "").trim();

  if (serverProjectId && viteProjectId && serverProjectId !== viteProjectId) {
    throw new Error(
      `Firebase project mismatch: FIREBASE_PROJECT_ID (${serverProjectId}) does not match VITE_FIREBASE_PROJECT_ID (${viteProjectId}).`
    );
  }

  const projectId = serverProjectId || viteProjectId;
  if (!projectId) {
    throw new Error(
      "Missing FIREBASE_PROJECT_ID (or VITE_FIREBASE_PROJECT_ID) environment variable. Configure .env using .env.example."
    );
  }

  const storageBucket = (
    process.env.FIREBASE_STORAGE_BUCKET ||
    process.env.VITE_FIREBASE_STORAGE_BUCKET ||
    `${projectId}.firebasestorage.app`
  ).trim();

  return { projectId, storageBucket, useEmulator };
}

export function getAllowedOrigins(): string[] {
  loadEnv();
  const raw = process.env.CORS_ORIGINS || process.env.APP_URL || "http://localhost:5173";
  return raw
    .split(",")
    .map((o) => o.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}

export function getCompanyTimezone(): string {
  loadEnv();
  return process.env.COMPANY_TIMEZONE || "Asia/Kolkata";
}
