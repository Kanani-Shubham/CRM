import fs from "node:fs";
import path from "node:path";
import { applicationDefault, cert, getApps, initializeApp, type App, type ServiceAccount } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { getStorage, type Storage } from "firebase-admin/storage";
import { getFirebaseProjectConfig, loadEnv } from "../env.js";

export interface FirebaseAdminServices {
  app: App;
  auth: Auth;
  db: Firestore;
  storage: Storage;
  projectId: string;
  storageBucket: string;
  useEmulator: boolean;
}

let cached: FirebaseAdminServices | null = null;

function hasEmulatorHostVal(val: string | undefined): boolean {
  const trimmed = (val || "").trim();
  return Boolean(trimmed && trimmed.toLowerCase() !== "false");
}

function isEmulatorConfigured(): boolean {
  return (
    hasEmulatorHostVal(process.env.FIRESTORE_EMULATOR_HOST) ||
    hasEmulatorHostVal(process.env.FIREBASE_AUTH_EMULATOR_HOST) ||
    hasEmulatorHostVal(process.env.FIREBASE_STORAGE_EMULATOR_HOST) ||
    hasEmulatorHostVal(process.env.STORAGE_EMULATOR_HOST)
  );
}

function loadServiceAccountFromFile(credPath: string): ServiceAccount {
  const resolved = path.resolve(process.cwd(), credPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(
      `Firebase service account file not found at "${resolved}". ` +
        `Place your Firebase Admin SDK JSON key at credentials/firebase-service-account.json ` +
        `(see FIREBASE_SETUP.md), run against the Firebase Emulator Suite, or use Google Cloud ADC.`
    );
  }
  const raw = JSON.parse(fs.readFileSync(resolved, "utf8")) as Record<string, unknown>;
  if (
    raw.type !== "service_account" ||
    typeof raw.project_id !== "string" ||
    typeof raw.client_email !== "string" ||
    typeof raw.private_key !== "string"
  ) {
    throw new Error(
      `File "${resolved}" is not a valid Firebase Admin service account JSON key. ` +
        `Download a service account private key from Firebase Console -> Project settings -> Service accounts.`
    );
  }
  return raw as unknown as ServiceAccount;
}

export function getFirebaseAdmin(): FirebaseAdminServices {
  if (cached) return cached;

  loadEnv();
  const { projectId, storageBucket, useEmulator } = getFirebaseProjectConfig();

  const existingApps = getApps();
  let app: App;

  if (existingApps.length > 0) {
    app = existingApps[0]!;
  } else if (useEmulator || isEmulatorConfigured()) {
    // Allow local emulator tests & development without a production service account key.
    if (!process.env.FIREBASE_AUTH_EMULATOR_HOST) {
      process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
    }
    if (!process.env.FIRESTORE_EMULATOR_HOST) {
      process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
    }
    if (!process.env.FIREBASE_STORAGE_EMULATOR_HOST) {
      process.env.FIREBASE_STORAGE_EMULATOR_HOST = "127.0.0.1:9199";
    }
    app = initializeApp({ projectId, storageBucket });
  } else {
    const credPath = (process.env.GOOGLE_APPLICATION_CREDENTIALS || "").trim();
    if (credPath) {
      const sa = loadServiceAccountFromFile(credPath);
      const saProjectId = (sa as { project_id?: string }).project_id;
      if (saProjectId && saProjectId !== projectId) {
        throw new Error(
          `Service account project_id (${saProjectId}) does not match FIREBASE_PROJECT_ID (${projectId}).`
        );
      }
      app = initializeApp({
        credential: cert(sa),
        projectId,
        storageBucket,
      });
    } else if (process.env.K_SERVICE || process.env.GOOGLE_CLOUD_PROJECT || process.env.FIREBASE_CONFIG) {
      // Deployed Google Cloud environment (Cloud Run / Cloud Functions) using ADC
      app = initializeApp({
        credential: applicationDefault(),
        projectId,
        storageBucket,
      });
    } else {
      throw new Error(
        "Firebase Admin credentials are missing. Set GOOGLE_APPLICATION_CREDENTIALS=./credentials/firebase-service-account.json " +
          "for local production access, deploy on Google Cloud with ADC, or start the Firebase Emulator Suite."
      );
    }
  }

  const db = getFirestore(app);
  try {
    db.settings({ ignoreUndefinedProperties: true });
  } catch {
    // settings() may only be invoked once before first use; safe to ignore on HMR reload.
  }

  cached = {
    app,
    auth: getAuth(app),
    db,
    storage: getStorage(app),
    projectId,
    storageBucket,
    useEmulator: useEmulator || isEmulatorConfigured(),
  };

  return cached;
}

export function resetFirebaseAdminForTests(): void {
  cached = null;
}
