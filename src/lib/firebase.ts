import { initializeApp, getApps, type FirebaseApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaV3Provider } from "firebase/app-check";
import {
  connectAuthEmulator,
  getAuth,
  GoogleAuthProvider,
  type Auth,
} from "firebase/auth";
import { connectFirestoreEmulator, getFirestore, type Firestore } from "firebase/firestore";
import { connectStorageEmulator, getStorage, type FirebaseStorage } from "firebase/storage";

function requiredEnv(key: string): string {
  const val = (import.meta.env[key] as string | undefined)?.trim() || "";
  if (!val) {
    throw new Error(
      `Missing Firebase Web configuration variable "${key}". Copy .env.example to .env and configure your Firebase project.`
    );
  }
  return val;
}

export interface FirebaseClient {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
  storage: FirebaseStorage;
  googleProvider: GoogleAuthProvider;
  useEmulator: boolean;
}

let client: FirebaseClient | null = null;
let emulatorsConnected = false;

export function getFirebaseClient(): FirebaseClient {
  if (client) return client;

  const projectId = requiredEnv("VITE_FIREBASE_PROJECT_ID");
  const firebaseConfig = {
    apiKey: requiredEnv("VITE_FIREBASE_API_KEY"),
    authDomain: requiredEnv("VITE_FIREBASE_AUTH_DOMAIN"),
    projectId,
    storageBucket: requiredEnv("VITE_FIREBASE_STORAGE_BUCKET"),
    messagingSenderId: requiredEnv("VITE_FIREBASE_MESSAGING_SENDER_ID"),
    appId: requiredEnv("VITE_FIREBASE_APP_ID"),
    ...(import.meta.env.VITE_FIREBASE_MEASUREMENT_ID
      ? { measurementId: String(import.meta.env.VITE_FIREBASE_MEASUREMENT_ID).trim() }
      : {}),
  };

  const useEmulator =
    Boolean(import.meta.env.DEV) &&
    (String(import.meta.env.VITE_USE_FIREBASE_EMULATOR || "").trim().toLowerCase() === "true" ||
      String(import.meta.env.VITE_USE_FIREBASE_EMULATORS || "").trim().toLowerCase() === "true");

  const app = getApps().length > 0 ? getApps()[0]! : initializeApp(firebaseConfig);
  const auth = getAuth(app);
  const db = getFirestore(app);
  const storage = getStorage(app);

  if (useEmulator && !emulatorsConnected) {
    emulatorsConnected = true;
    connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
    connectFirestoreEmulator(db, "127.0.0.1", 8080);
    connectStorageEmulator(storage, "127.0.0.1", 9199);
  }

  // Optional App Check in production / non-emulator environments
  const appCheckSiteKey = String(import.meta.env.VITE_FIREBASE_APP_CHECK_SITE_KEY || "").trim();
  if (!useEmulator && appCheckSiteKey && typeof window !== "undefined") {
    try {
      initializeAppCheck(app, {
        provider: new ReCaptchaV3Provider(appCheckSiteKey),
        isTokenAutoRefreshEnabled: true,
      });
    } catch {
      // Ignore duplicate initialization during HMR
    }
  }

  const googleProvider = new GoogleAuthProvider();
  googleProvider.setCustomParameters({ prompt: "select_account" });

  client = { app, auth, db, storage, googleProvider, useEmulator };
  return client;
}

export function getFirebaseErrorMessage(err: unknown): string {
  const code = (err as { code?: string })?.code || "";
  switch (code) {
    case "auth/invalid-email":
      return "Please enter a valid email address.";
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "Invalid email or password.";
    case "auth/email-already-in-use":
      return "An account with this email already exists. Try signing in instead.";
    case "auth/weak-password":
      return "Password must be at least 6 characters (8+ recommended).";
    case "auth/user-disabled":
      return "This account has been disabled. Contact an administrator.";
    case "auth/too-many-requests":
      return "Too many attempts. Please wait a few minutes and try again.";
    case "auth/popup-closed-by-user":
      return "Google sign-in was cancelled before completing.";
    case "auth/popup-blocked":
      return "Popup was blocked by your browser. Continuing via redirect...";
    case "auth/account-exists-with-different-credential":
      return "An account already exists with this email using a different sign-in method. Sign in with your original method first.";
    case "auth/requires-recent-login":
      return "For your security, please re-enter your current password to continue.";
    case "auth/expired-action-code":
      return "This link has expired. Please request a new verification or reset email.";
    case "auth/invalid-action-code":
      return "This link is invalid or has already been used.";
    case "auth/network-request-failed":
      return "Network connection failed. Check your internet connection and retry.";
    case "auth/operation-not-allowed":
      return "This authentication action is not enabled in Firebase Console for this project.";
    case "auth/unauthorized-continue-uri":
    case "auth/invalid-continue-uri":
    case "auth/missing-continue-uri":
      return "The verification redirect domain is not authorized in Firebase Console.";
    case "auth/quota-exceeded":
      return "Email quota exceeded for this Firebase project. Please wait and try again later.";
    default:
      if (err instanceof Error && err.message) return err.message;
      return "Authentication failed. Please try again.";
  }
}
