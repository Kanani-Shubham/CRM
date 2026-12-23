# Production Deployment Guide — Grow Socialee Portal

Recommended architecture:
- **Frontend (Vite React SPA):** Firebase Hosting (`dist/`)
- **Backend (Express 5 + Firebase Admin SDK):** Google Cloud Run (`grow-socialee-api`, region `asia-south1`)
- **Database, Auth & Storage:** Cloud Firestore `(default)`, Firebase Authentication, Firebase Storage (`grow-socialee-portal.firebasestorage.app`)

`firebase.json` is pre-configured to rewrite `/api/**` to Cloud Run service `grow-socialee-api` in `asia-south1` and fall back all other routes to `/index.html` for React Router.

---

## Prerequisites

1. Firebase project **`grow-socialee-portal`** upgraded to the **Blaze** plan.
2. Firebase CLI authenticated (`npx firebase-tools login`) and Google Cloud CLI (`gcloud auth login`).
3. Firestore `(default)` created in `asia-south1`, Storage bucket enabled, Authentication (Email/Password + Google) enabled.
4. Confirm you have **explicit approval** before deploying to production or enabling billable services.

---

## Step 1: Deploy Firestore Rules, Indexes & Storage Rules

```bash
cd portal
npx firebase-tools deploy --only firestore:rules,firestore:indexes,storage --project grow-socialee-portal
```

---

## Step 2: Deploy Express API to Cloud Run

Uses the hardened `Dockerfile` (excludes `.env`, `credentials/`, `data/`, `backups/`, `*.db`). On Cloud Run, the Admin SDK automatically authenticates using **Application Default Credentials (ADC)**—do **not** upload a service account JSON key into the image.

```bash
cd portal
gcloud run deploy grow-socialee-api \
  --source . \
  --region asia-south1 \
  --project grow-socialee-portal \
  --platform managed \
  --allow-unauthenticated \
  --min-instances 0 \
  --max-instances 5 \
  --set-env-vars "NODE_ENV=production,FIREBASE_PROJECT_ID=grow-socialee-portal,FIREBASE_STORAGE_BUCKET=grow-socialee-portal.firebasestorage.app,COMPANY_TIMEZONE=Asia/Kolkata,APP_URL=https://grow-socialee-portal.web.app,CORS_ORIGINS=https://grow-socialee-portal.web.app,https://grow-socialee-portal.firebaseapp.com,MAIL_MODE=disabled"
```

*(Note: `--allow-unauthenticated` on Cloud Run is required so Firebase Hosting can forward browser requests; every private `/api/*` endpoint enforces strict Firebase ID Token verification + RBAC internally.)*

For SMTP business email, store `SMTP_PASS` in **Google Secret Manager** and pass `--set-secrets="SMTP_PASS=smtp-pass:latest"`.

---

## Step 3: Build & Deploy Frontend to Firebase Hosting

Ensure `portal/.env` contains the live `VITE_FIREBASE_*` configuration with `VITE_USE_FIREBASE_EMULATOR=false`, then build and deploy:

```bash
cd portal
npm run build
npx firebase-tools deploy --only hosting --project grow-socialee-portal
```

---

## Step 4: Bootstrap System Taxonomy & First Admin

Run once from a trusted workstation with `GOOGLE_APPLICATION_CREDENTIALS=./credentials/firebase-service-account.json`:

```bash
cd portal
npm run firebase:bootstrap
npm run create-admin -- --email admin@yourcompany.com --name "Your Name"
npm run migrate:verify
```

---

## Step 5: Post-Deploy Verification Checklist

- [ ] `https://grow-socialee-portal.web.app/api/health` returns `{ "ok": true, "backend": "firebase", "emulator": false }`
- [ ] Refreshing deep routes (e.g. `/tasks`, `/employees`, `/settings`) serves the SPA cleanly
- [ ] Add `grow-socialee-portal.web.app` (and any custom domain) to **Firebase Auth → Authorized domains**
- [ ] Test Email Sign Up, Email Verification, Google Sign-In, Admin Approval, Password Reset
- [ ] Confirm Billing Budget Alert is active in Google Cloud Console

---

## Alternative: Single-Container Hosting (Railway / Fly.io / VPS)

Because the Express server also serves `dist/` when `NODE_ENV=production`, you can deploy the `Dockerfile` anywhere with Node 22+ and zero local volumes required (all persistent data and files live in Firebase). Set `FIREBASE_PROJECT_ID`, `FIREBASE_STORAGE_BUCKET`, `APP_URL`, `CORS_ORIGINS`, and service account credentials via the host's secret manager.
