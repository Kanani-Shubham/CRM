# Firebase Setup Guide — Grow Socialee Office Portal

This guide covers every step to connect **Grow Socialee — Internal Office Management Portal** to your live Firebase project (`grow-socialee-portal`).

---

## 1. Select / Confirm Firebase Project

- **Project ID:** `grow-socialee-portal`
- **Recommended Firestore / Backend Region:** `asia-south1` (Mumbai)
- **Auth Domain:** `grow-socialee-portal.firebaseapp.com`
- **Storage Bucket:** `grow-socialee-portal.firebasestorage.app`

Confirm these match your Firebase Web config in `.env` (already pre-populated in `.env` and referenced in `.firebaserc`).

---

## 2. Place Your Service Account JSON Key (Local Admin SDK)

1. Open **Firebase Console → Project Settings → Service accounts**.
2. Click **Generate new private key** and download the JSON file.
3. Save it locally at:
   ```text
   portal/credentials/firebase-service-account.json
   ```
4. Never commit this file or put it inside `src/`, `public/`, or `dist/`. Both `.gitignore` and `.dockerignore` exclude `credentials/`, `*service-account*.json`, and `firebase-adminsdk-*.json`.
5. In deployed Google Cloud environments (Cloud Run / Cloud Functions), leave `GOOGLE_APPLICATION_CREDENTIALS` empty so the Admin SDK uses **Application Default Credentials (ADC)**.

---

## 3. Configure Environment Variables

Copy `.env.example` to `portal/.env` and fill in your values:

| Variable | Purpose | Scope |
|---|---|---|
| `VITE_FIREBASE_API_KEY` | Firebase Web SDK API key | Frontend |
| `VITE_FIREBASE_AUTH_DOMAIN` | `grow-socialee-portal.firebaseapp.com` | Frontend |
| `VITE_FIREBASE_PROJECT_ID` | `grow-socialee-portal` | Frontend |
| `VITE_FIREBASE_STORAGE_BUCKET` | `grow-socialee-portal.firebasestorage.app` | Frontend |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Cloud Messaging sender ID | Frontend |
| `VITE_FIREBASE_APP_ID` | Firebase Web App ID | Frontend |
| `VITE_FIREBASE_MEASUREMENT_ID` | Optional Analytics measurement ID | Frontend |
| `VITE_FIREBASE_APP_CHECK_SITE_KEY` | Optional reCAPTCHA v3 site key for App Check | Frontend |
| `VITE_USE_FIREBASE_EMULATOR` | `true` for local Emulator Suite, `false` for live Firebase | Frontend (dev only) |
| `FIREBASE_PROJECT_ID` | Must match `VITE_FIREBASE_PROJECT_ID` | Backend |
| `FIREBASE_STORAGE_BUCKET` | `grow-socialee-portal.firebasestorage.app` | Backend |
| `GOOGLE_APPLICATION_CREDENTIALS` | `./credentials/firebase-service-account.json` (local dev only) | Backend |
| `APP_URL` | Public portal URL (e.g. `http://localhost:5173` or Hosting URL) | Backend |
| `CORS_ORIGINS` | Comma-separated allowed browser origins | Backend |
| `COMPANY_TIMEZONE` | `Asia/Kolkata` | Backend |
| `WORK_START_HOUR` / `WORK_START_MINUTE` / `LATE_GRACE_MINUTES` | Shift start defaults (10:00 + 15m grace) | Backend |
| `ADMIN_EMAIL` | Explicit email used by `npm run create-admin` | Backend CLI |
| `MAIL_MODE` | `disabled` (default) or `smtp` | Backend |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Optional transactional SMTP credentials | Backend |

Startup validation fails clearly if `FIREBASE_PROJECT_ID` and `VITE_FIREBASE_PROJECT_ID` do not match.

---

## 4. Enable Firebase Authentication Providers

In **Firebase Console → Authentication → Sign-in method**:

1. Enable **Email/Password** (leave Email link / passwordless disabled unless specifically desired).
2. Enable **Google**, set a public-facing name (`Grow Socialee Portal`) and support email.
3. Under **Authentication → Settings → Authorized domains**, verify:
   - `localhost` (development)
   - `127.0.0.1` (if testing via IP)
   - `grow-socialee-portal.firebaseapp.com`
   - `grow-socialee-portal.web.app`
   - Any custom company domain you attach later.

---

## 5. Configure Authentication Email Templates

In **Firebase Console → Authentication → Templates**:

- **Email address verification**: Customize sender name (`Grow Socialee Portal`), subject, and set Action URL to `https://<your-domain>/auth/action` (or `http://localhost:5173/auth/action` for local testing).
- **Password reset**: Set Action URL to `https://<your-domain>/auth/action`.
- **Email address change**: Enable and point to the same action handler URL.

Firebase handles verification and reset emails natively—no custom tokens are generated or logged by the portal backend.

---

## 6. Create Cloud Firestore & Enable Firebase Storage

1. **Cloud Firestore**: Create database `(default)` in **Production mode**, region **`asia-south1`** (Mumbai).
2. **Firebase Storage**: Enable default bucket **`grow-socialee-portal.firebasestorage.app`** (requires Blaze plan).
3. Deploy rules and indexes from `portal/`:
   ```bash
   firebase deploy --only firestore:rules,firestore:indexes,storage
   ```

---

## 7. Configure Optional Business Emails (SMTP)

By default, `MAIL_MODE=disabled` and the portal records email events in `mailQueue` with status `"disabled"` without claiming emails were sent.

To send invitation, approval, task, leave, and announcement emails via SMTP (e.g., Google Workspace SMTP Relay, Resend SMTP, Brevo, AWS SES):

1. Set `MAIL_MODE=smtp`.
2. Fill in `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`.
3. Never put SMTP credentials in `VITE_` variables or client code.

---

## 8. Bootstrap System Configuration & First Administrator

1. Initialize required taxonomy (`roles`, `permissions`, `rolePermissions`, `departments`, `companySettings/general`, `counters/employeeCode`) with **zero demo data**:
   ```bash
   cd portal
   npm run firebase:bootstrap
   ```
2. Promote or create the first administrator (no hardcoded passwords):
   ```bash
   npm run create-admin -- --email admin@yourcompany.com --name "Your Name"
   ```
   - If the email has already signed up via Email or Google, it is promoted to `admin` + `approved` and assigned custom claims immediately.
   - If not, the Firebase Auth account is created **without a password**; sign in with Google using that email or click **Forgot password?** on `/login` to set a password and verify email ownership.

---

## 9. Migrating Genuine Existing Data (If Any)

1. Take a consistent SQLite backup (already completed during migration):
   ```bash
   npm run backup:sqlite
   ```
2. Inspect eligible records safely:
   ```bash
   npm run migrate:dry-run
   ```
3. Run migration only if genuine records exist:
   ```bash
   npm run migrate:firebase
   npm run migrate:verify
   ```
See `FIREBASE_MIGRATION_REPORT.md` for full inspection results of the uploaded database (100% demo rows; 0 genuine business records).

---

## 10. Running Locally

### Option A: Against Live Firebase (requires `credentials/firebase-service-account.json`)
```bash
cd portal
npm run dev
```
- Web: `http://localhost:5173`
- API: `http://localhost:3001`

### Option B: Against Local Firebase Emulator Suite (requires Java 21+)
1. Set `VITE_USE_FIREBASE_EMULATOR=true` in `portal/.env`.
2. If your system default Java is 17 (e.g., on Windows with Android Studio installed), set `JAVA_HOME` to JDK 21+ (e.g., `C:\Program Files\Android\Android Studio\jbr`).
3. Or simply run `npm run dev:emulators` (automatically sets emulator env vars and project `grow-socialee-portal`).
   Manual command:
   ```bash
   npx firebase-tools emulators:start --project grow-socialee-portal --only auth,firestore,storage
   ```
4. Run tests or app in a second terminal:
   ```bash
   npm test
   ```

---

## 11. Billing Requirements

| Firebase Service | Plan | Notes |
|---|---|---|
| Firebase Authentication (Email/Google) | Spark (Free tier included) | Generous free quota |
| Cloud Firestore `(default)` | Spark / Blaze | Blaze recommended for production |
| Firebase Storage | **Blaze required** | Needed for new Storage buckets |
| Firebase Hosting | Spark / Blaze | Free tier includes CDN + SSL |
| Cloud Run (Express API) | **Blaze / GCP Billing required** | Scale-to-zero keeps small teams low cost |
| SMTP Provider | Provider plan | Separate from Firebase (or Gmail/Workspace relay) |

Set up a **Google Cloud Billing Budget Alert** right after upgrading to Blaze.
