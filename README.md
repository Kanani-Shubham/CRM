# Grow Socialee — Internal Office Management Portal

Internal office management portal powered by **React 19**, **TypeScript**, **Vite**, **Express 5**, and **Firebase** (**Authentication**, **Cloud Firestore**, **Cloud Storage**, and **Firebase Admin SDK**).

## Key Features

- **Firebase Authentication**: Email/Password sign up & sign in, Continue with Google (popup + redirect fallback), real email verification, real password reset emails, reauthentication for password/email changes, Remember Me persistence, and multi-device session revocation.
- **Internal Access Approval**: New self-registrations default to `employee` + `pending` and require verified email + administrator approval before entering the portal. Pre-approved invitations auto-activate on email verification.
- **Role-Based Access Control**: Exact 3-tier permission model (`admin`, `manager`, `employee`) with 16 granular permissions enforced independently on Express routes and in Firestore/Storage Security Rules.
- **Complete Modules**: Dashboard, Employee Directory & Profiles, Pending Approvals & Invitations, Tasks (Kanban/List/Calendar + Video Specs + Checklists), Projects, Attendance (transactional check-in/out & breaks in `Asia/Kolkata`), Attendance History, Leave Management, Unified Calendar, HR Documents & Acknowledgements, Announcements, Real-time Team Communication, File Management (Firebase Storage + versions), Performance, Reports & CSV Export, Real-time Notifications, My Profile, and Settings.
- **Clean Empty States**: Zero demo accounts, zero hardcoded credentials, zero dummy business data, and zero SQLite runtime dependencies.

## Quick Start

1. Copy `.env.example` to `portal/.env` and configure your Firebase project (`grosocialee`).
2. Follow [FIREBASE_SETUP.md](FIREBASE_SETUP.md) for Authentication, Firestore, Storage, service account setup, and admin bootstrap.
3. Install dependencies and verify build:
   ```bash
   cd portal
   npm install
   npm run build
   ```
4. Bootstrap taxonomy and create the first admin:
   ```bash
   npm run firebase:bootstrap
   npm run create-admin -- --email admin@yourcompany.com --name "Your Name"
   ```
5. Start development servers:
   ```bash
   npm run dev
   ```

## Documentation

- [FIREBASE_SETUP.md](FIREBASE_SETUP.md) — Step-by-step Firebase configuration and local run guide
- [FIREBASE_DATABASE_SCHEMA.md](FIREBASE_DATABASE_SCHEMA.md) — Complete SQLite → Firestore collection mapping and Storage paths
- [FIREBASE_MIGRATION_REPORT.md](FIREBASE_MIGRATION_REPORT.md) — SQLite backup, demo exclusion audit, and dry-run results
- [FIREBASE_SECURITY.md](FIREBASE_SECURITY.md) — Security architecture, RBAC matrix, and access lifecycle
- [FIREBASE_TEST_REPORT.md](FIREBASE_TEST_REPORT.md) — Build, emulator RBAC, security rules, and visual comparison results
- [DEPLOYMENT.md](DEPLOYMENT.md) — Production deployment on Firebase Hosting + Cloud Run

## Useful Scripts

| Command | Description |
|---|---|
| `npm run dev` | Run Express API (`:3001`) and Vite frontend (`:5173`) |
| `npm run build` | Type-check (`tsc --noEmit`) and build frontend (`dist/`) |
| `npm test` | Run Firebase RBAC + Security Rules test suites (against emulators) |
| `npm run firebase:bootstrap` | Idempotently initialize required roles, permissions, departments, and settings |
| `npm run create-admin` | Securely bootstrap/promote an admin account (no hardcoded password) |
| `npm run backup:sqlite` | Snapshot local SQLite DB (WAL-consistent) and uploads |
| `npm run migrate:dry-run` | Audit SQLite records without writing to Firebase |
| `npm run migrate:firebase` | Migrate genuine (non-demo) SQLite records and files to Firebase |
| `npm run migrate:verify` | Verify Firestore counts and confirm zero demo accounts exist |
