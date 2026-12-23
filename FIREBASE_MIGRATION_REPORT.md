# Firebase Migration Report — Grow Socialee Portal

**Generated:** 2026-12-21  
**Source Database:** `data/grow-socialee.db` (backed up to `backups/sqlite-backup-2026-12-21T12-17-34-181Z/grow-socialee.db`)  
**Dry-Run Artifact:** `backups/migration-dry-run-report.json`  
**Target Project:** `grow-socialee-portal` (`asia-south1`, database `(default)`)

---

## 1. Consistent Backup Verification

- Executed `scripts/backup-sqlite.ts` using `PRAGMA wal_checkpoint(PASSIVE)` and `VACUUM INTO` to produce a single consistent snapshot including all WAL changes.
- Original `data/grow-socialee.db`, `-wal`, `-shm`, and `data/uploads/` were **not deleted or modified**.
- Backup DB size: **229,376 bytes**.
- Copied files in `uploads/`: **1**.

---

## 2. Source Database Audit & Demo Data Exclusion

Every business row in the local SQLite database was inspected via `scripts/migrate-to-firebase.ts --dry-run` (tracing parent/child relationships even for tables lacking `is_demo`):

| Table | Total Rows | Demo Rows Skipped | Eligible Genuine Rows |
|---|---:|---:|---:|
| `users` | 12 | 12 | **0** |
| `employee_profiles` | 12 | 12 | **0** |
| `attendance_records` | 43 | 43 | **0** |
| `attendance_breaks` | 0 | 0 | **0** |
| `leave_requests` | 3 | 3 | **0** |
| `holidays` | 3 | 3 | **0** |
| `projects` | 3 | 3 | **0** |
| `project_members` | 15 | 15 | **0** |
| `project_comments` | 0 | 0 | **0** |
| `tasks` | 10 | 10 | **0** |
| `task_comments` | 0 | 0 | **0** |
| `task_checklists` | 4 | 4 | **0** |
| `announcements` | 2 | 2 | **0** |
| `notifications` | 4 | 4 | **0** |
| `hr_documents` | 3 | 3 | **0** |
| `hr_document_acknowledgements` | 1 | 1 | **0** |
| `team_events` | 2 | 2 | **0** |
| `channels` | 3 | 3 | **0** |
| `channel_messages` | 3 | 3 | **0** |
| `managed_files` | 4 | 4 | **0** |
| `file_versions` | 4 | 4 | **0** |
| `local_uploads` | 0 | 0 | **0** |
| `user_preferences` | 1 | 1 | **0** |
| `audit_logs` | 3 | 3 | **0** |

### Manual Review Items Flagged
1. **Orphan file on disk (`data/uploads/a338d35a-1b2c-490b-b3e8-526170079d99.txt`):** 27 bytes containing `"Grow Socialee test document"` — leftover from an earlier run of the legacy SQLite RBAC test suite, with zero rows in `local_uploads`. Excluded from migration.
2. **Duplicate emails among genuine users:** None (`0`).
3. **Password hashes / sessions / reset tokens:** Excluded permanently. Firebase Authentication handles credentials and recovery.

---

## 3. Preserved System Configuration (Taxonomy)

| Config Table | Count | Preserved In |
|---|---:|---|
| `roles` | 3 | `roles/{admin,manager,employee}` |
| `permissions` | 16 | `permissions/{key}` |
| `role_permissions` | 28 | `rolePermissions/{roleSlug}__{permissionKey}` |
| `departments` | 4 | `departments/{slug}` |
| `company_settings` | 6 keys | `companySettings/general` |

---

## 4. Live Project Migration Status

- **Blocked pending credentials:** `portal/credentials/firebase-service-account.json` has not been placed locally yet.
- Once credentials are added (see `FIREBASE_SETUP.md`), run:
  ```bash
  npm run firebase:bootstrap
  npm run create-admin -- --email admin@yourcompany.com --name "Your Name"
  npm run migrate:verify
  ```
- Because **0 genuine business records** exist in the uploaded SQLite database, a clean live project starts with genuine empty states (`Employees: 0` except bootstrap admin, `Projects: 0`, `Tasks: 0`, `Attendance: 0`, `Notifications: 0`, `Messages: 0`).
- Zero SQLite dependencies remain in the live application runtime (`server/db.ts`, `server/auth.ts`, and `server/seed.ts` were removed). SQLite is used exclusively in `scripts/backup-sqlite.ts` and `scripts/migrate-to-firebase.ts`.
