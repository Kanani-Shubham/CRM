# Firebase Test Report — Grow Socialee Portal

**Date:** 2026-12-23  
**Project ID:** `grow-socialee-portal` (`asia-south1`, database `(default)`)  
**Previous Project:** `grosocialee` (preserved untouched)  
**Runtime Stack:** Node.js + Express 5 + React 19 + Vite 6 + `firebase@13.5.1` + `firebase-admin@13.10.0`  
**Emulator Environment:** Firebase Emulator Suite (`auth`, `firestore`, `storage`) via `firebase-tools@15.37.0` with OpenJDK 25.0.4 (`C:\Program Files\Android\Android Studio\jbr`)

---

## 1. Summary

| Check | Status | Notes |
|---|---|---|
| TypeScript + Production Build (`npm run build`) | **PASS** | `tsc --noEmit && vite build` passed with exit code 0 (2,526 modules) on `firebase@13.5.1`. |
| Dependency Alignment (`@firebase/app` / `@firebase/component`) | **PASS** | Unified single `@firebase/app@0.16.8` and `@firebase/component@0.7.6` across Web and Admin SDKs. |
| Express API + RBAC + Transactions + Storage Tests (`rbac.test.ts`) | **PASS** | Passed inside Firebase Emulators (`5774.45ms`). |
| Firestore & Storage Security Rules Tests (`rules.test.ts`) | **PASS** | Passed against Emulator REST APIs with real emulator ID tokens (`1213.53ms`). |
| Bootstrap / Admin / Migration Verification Scripts | **PASS** | `firebase:bootstrap`, `create-admin`, `migrate:dry-run`, `migrate:verify` all passed in emulators. |
| Legacy SQLite & Demo Code Scan (`src/`, `server/`) | **PASS** | 0 matches for `node:sqlite`, `GrowDemo`, `isDevDemoMode`, `DemoAccount`, `demo-accounts`, `seedDemoData`, `gs_session`, `password_resets`. Legacy `server/db.ts`, `server/auth.ts`, `server/seed.ts` deleted. |
| Visual UI Comparison & Console Error Check (Playwright) | **PASS** | 10 post-migration screenshots captured and compared against 8 baseline screenshots; **0 console/page errors**. |
| Git Hygiene (`git status -sb`) | **PASS** | `.env`, `new.env`, `credentials/`, `data/`, `backups/`, and `*-debug.log` are ignored and untracked. |
| Live Firebase Production Verification | **BLOCKED** | `credentials/firebase-service-account.json` is not present locally; live Google OAuth, email delivery, SMTP, and deployment were **not** claimed or executed. |

---

## 2. Automated Test Suite Results (Emulators)

Command executed on the final `firebase@13.5.1` tree:

```powershell
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
$env:PATH = "$env:JAVA_HOME\bin;$env:PATH"
firebase emulators:exec --project grow-socialee-portal --only auth,firestore,storage "npm run test:firebase"
```

Result:
- `✔ Firebase RBAC, approval lifecycle, transactions, Storage, and taxonomy (5473.2569ms)`
- `✔ Firestore and Storage Security Rules enforce default-deny RBAC with real emulator tokens (1146.2026ms)`
- **Total:** `tests 2 | suites 0 | pass 2 | fail 0 | cancelled 0 | skipped 0 | duration_ms 8221.6315`
- **Exit code:** `0`

### Coverage in `server/tests/rbac.test.ts`
- Unauthenticated, expired/revoked, unverified, pending, rejected, and disabled account enforcement (`401`/`403`).
- Pending signup lifecycle, verified-email invitation auto-claiming, admin approval/rejection, and custom claims sync.
- Role-scoped dashboard, HR confidential-field privacy, self-escalation prevention, and last-active-admin deletion/demotion guard.
- Transactional attendance check-in/break overlap/check-out closing open breaks (`${uid}_${workDate}` in `Asia/Kolkata`).
- Leave overlap detection and transactional approval/rejection (no double approval).
- Project & task CRUD (including delete), channel RBAC, reports & CSV export, and settings core-admin permission lockout guard.
- Firebase Storage upload, MIME allowlist (blocking `image/svg+xml`), authorized download, versioning, and deletion.

### Coverage in `server/tests/rules.test.ts`
- Confirmed neither `firestore.rules` nor `storage.rules` contains `allow read, write: if true`.
- Verified unauthenticated requests denied on Firestore (`companySettings/general`, `employeeProfiles/{uid}`) and Storage (`avatars/...`).
- Verified unverified users denied on approved Firestore collections and Storage uploads.
- Verified pending users can read only their own `users/{uid}` document and are denied everywhere else.
- Verified approved employee reads (`companySettings/general`, own profile, own notification) succeed while cross-user notifications, confidential profiles, `auditLogs`, `invitations`, and restricted project `channelMessages` return `403`.
- Verified direct client privilege escalation (`users/{uid}` role/status patch) and `companySettings` mutation return `403`.
- Verified owner-only `userPreferences/{uid}` write with allowlisted keys succeeds (`200`).
- Verified admin reads confidential profiles, `auditLogs`, and project `channelMessages`, while direct client writes to `auditLogs` are denied (`403`).
- Verified Storage Rules allow approved owner PNG avatar upload/read (`200`), deny cross-user avatar upload (`403`), deny `text/html` avatar upload (`403`), and deny direct client access to `managed-files/` and `hr-documents/` (`403`).

---

## 3. CLI Script & Data Verification Results

| Script | Environment | Result |
|---|---|---|
| `npm run backup:sqlite` | Local SQLite | Created `backups/sqlite-backup-2026-12-21T12-17-34-181Z/` (`grow-socialee.db` 229,376 bytes via `VACUUM INTO`, 1 upload copied, `manifest.json`). Originals untouched. |
| `npm run migrate:dry-run` | Local SQLite backup | `backups/migration-dry-run-report.json`: 0 genuine rows, 1 orphan file (`a338d35a-1b2c-490b-b3e8-526170079d99.txt`), 0 duplicate emails, 100% of old business rows identified as demo and excluded. |
| `npm run firebase:bootstrap` | Firebase Emulators | `[Bootstrap] System taxonomy verified: roles=3, permissions=16, rolePermissions=28, departments=4`. |
| `npm run create-admin` | Firebase Emulators | Idempotent bootstrap created `GS-001` with **no hardcoded password** (prompts Google sign-in or password reset). |
| `npm run migrate:verify` | Firebase Emulators | `passed: true`, `demoEmailsInFirestore: []`, `demoEmailsInAuth: []`, `users: 1`, `employeeProfiles: 1`, `userPreferences: 1`, `counters: 1`, `companySettings: 1`, `auditLogs: 1`, all other business collections `0`. |

---

## 4. Visual Regression & Runtime QA (Playwright)

Captured 8 baseline screenshots before migration and 10 post-migration screenshots inside Firebase Emulators (`wait_until="domcontentloaded"` to accommodate persistent Firestore `onSnapshot` listeners).

### Bug Caught & Fixed During Visual QA
- **Issue:** Initial post-migration `01-login.png` displayed `"Component auth has not been registered yet"`.
- **Root Cause:** `firebase@11.10.0` resolved `@firebase/app@0.13.2` while `firebase-admin@13.10.0` hoisted `@firebase/app@0.16.8`, creating two separate component registries in Vite.
- **Fix:** Upgraded `firebase` to `^13.5.1` (matching `@firebase/app@0.16.8` and `@firebase/component@0.7.6`), removed unused `@firebase/rules-unit-testing`, cleared `node_modules/.vite`, and added `resolve.dedupe` + `optimizeDeps.include` in `vite.config.ts`.
- **Re-verification:** `npm run build`, `npm test`, and full Playwright screenshot run all passed with **`CONSOLE_OR_PAGE_ERRORS: 0`**.

### Screen-by-Screen Comparison

| Screen | Result | Observations |
|---|---|---|
| Login (Desktop & Mobile) | Preserved | Exact split brand + glass card layout; Demo Accounts drawer removed; Sign In / Sign Up pill toggle, password visibility toggle, Remember Me, Forgot Password, and Continue with Google cleanly styled to match design system. |
| Dashboard | Preserved | Exact sidebar/KPI layout with genuine empty states (`0 / 1 present`, `0 pending tasks`, `0 overdue`, `0 active projects`, `0 leave requests`, only real audit events). |
| Employee Directory | Preserved | Displays only the 1 real bootstrap admin (`GS-001`), plus Invite / Add Employee controls matching existing button styling. |
| Tasks Board | Preserved | Exact toolbar/filters with clean empty state (`No matching tasks`). |
| Attendance | Preserved | Exact server-time header and KPI card (`00:00:00`, `No attendance entries yet`, only the 1 active admin). |
| Projects | Preserved | Exact header/button layout with clean empty state (`No projects available`). |
| Settings & Governance | Preserved | Exact configuration form, departments, RBAC matrix (`Admin 16 perms`, `Manager 7 perms`, `Employee 5 perms` with core admin switches locked), and real audit logs (`auth.login`, `admin.bootstrapped`). |
| My Profile | Preserved + Auth Mgmt | Displays `Verified` badge, `Linked: Email`, `Sign Out All Devices`, avatar upload, Personal Information, Notification Preferences, Change Password, Change Email, Personal Activity, and all 16 granted permission badges. |

---

## 5. Known Warnings (Non-Blocking)

- Storage Emulator rules runtime logs a JDK 25 `sun.misc.Unsafe::arrayBaseOffset` deprecation warning from `cloud-storage-rules-runtime-v1.1.3.jar`; all Storage rule assertions passed.
- Local system `java` defaults to OpenJDK 17; `firebase-tools@15.37.0` requires Java 21+ (`JAVA_HOME` set to Android Studio JBR OpenJDK 25.0.4).

---

## 6. Not Yet Verified (Requires Live Firebase Setup)

The following items **cannot** be verified until `portal/credentials/firebase-service-account.json` is supplied and the Firebase Console is configured for `grosocialee`:

- Live Google OAuth popup/redirect flow (consent screen, authorized domains, account linking on real Google accounts).
- Live Firebase Auth email delivery (verification link, password reset email, email change verification).
- Transactional SMTP business email delivery (`MAIL_MODE=smtp` with real provider credentials).
- Live Cloud Firestore `(default)` database in `asia-south1`, composite index builds (`firestore.indexes.json`), and live `firestore.rules` deployment.
- Live Firebase Cloud Storage bucket (`grosocialee.firebasestorage.app`, requires Blaze plan) and `storage.rules` deployment.
- Live Firebase App Check (`ReCaptchaV3Provider`) enforcement.
- Production deployment to Cloud Run (Express API) + Firebase Hosting (Vite frontend) and `/api/*` rewrites.
