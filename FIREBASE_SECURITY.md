# Firebase Security Architecture — Grow Socialee Portal

---

## 1. Defense-in-Depth Model

1. **Firebase Authentication** validates identity via short-lived ID tokens (`Authorization: Bearer <token>`).
2. **Verified Email + Admin Approval Gate** (`requireAuth` middleware + Firestore/Storage rules):
   - Every new Email/Password or Google signup defaults to `roleSlug: "employee"` and `accountStatus: "pending"`.
   - Public signups can **never** self-assign `admin` or `manager`, nor auto-approve themselves.
   - Pre-approved invitations in `invitations` are claimed **only** after `email_verified === true`.
3. **Server-Side RBAC (Express + Admin SDK)**:
   - Because the Admin SDK bypasses Firestore Security Rules, every privileged Express route independently calls `requireAuth` or `requirePermission(key)`.
   - Token revocation is checked (`verifyIdToken(token, true)` in production).
   - Last active administrator cannot be demoted or deactivated.
   - Core Admin permissions (`settings.manage`, `employees.manage`, `dashboard.manager`) cannot be disabled.
4. **Strict Firestore & Storage Rules (Default Deny)**:
   - Both `firestore.rules` and `storage.rules` deny all unmatched paths (`if false`).
   - All business mutations (`users`, `employeeProfiles`, `attendanceRecords`, `leaveRequests`, `tasks`, `projects`, `auditLogs`, `managedFiles`, `roles`, `rolePermissions`, `invitations`, `counters`, `mailQueue`) are **Admin SDK write-only** (`allow write: if false`).
   - Direct client reads of `employeeProfiles` are limited to the owner and `employees.view_confidential` admins; directory browsing uses the field-filtered Express API.
   - `hr-documents/` and `managed-files/` in Storage deny direct client access completely and are served through RBAC-verified Express download endpoints.
   - `image/svg+xml` uploads are rejected server-side to prevent stored XSS.
5. **Credential Hygiene**:
   - No service account JSON key is committed or bundled into `src/`, `public/`, `dist/`, or `VITE_*` variables.
   - `.gitignore` and `.dockerignore` exclude `credentials/`, `.env`, `.env.*`, `new.env`, `data/`, `backups/`, and `*.json` key patterns.
6. **HTTP Hardening**:
   - Security headers: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`, `Permissions-Policy`, and `Strict-Transport-Security` in production.
   - Strict CORS allowlist driven by `CORS_ORIGINS`.
   - Production rate limiting via `express-rate-limit` (`/api/auth`: 60 req/15m, `/api`: 600 req/15m).
   - Centralized Express error handler suppresses stack traces.

---

## 2. Role Permission Matrix (Exact Parity with Legacy System)

| Permission Key | Admin | Manager | Employee |
|---|:---:|:---:|:---:|
| `dashboard.manager` | ✅ | ❌ | ❌ |
| `employees.view_directory` | ✅ | ✅ | ✅ |
| `employees.view_confidential` | ✅ | ❌ | ❌ |
| `employees.manage` | ✅ | ❌ | ❌ |
| `attendance.self` | ✅ | ✅ | ✅ |
| `attendance.view_all` | ✅ | ❌ | ❌ |
| `attendance.edit_any` | ✅ | ❌ | ❌ |
| `tasks.view_own` | ✅ | ✅ | ✅ |
| `tasks.manage_all` | ✅ | ✅ | ❌ |
| `projects.view` | ✅ | ✅ | ✅ |
| `projects.manage` | ✅ | ✅ | ❌ |
| `leaves.self` | ✅ | ✅ | ✅ |
| `leaves.approve` | ✅ | ❌ | ❌ |
| `announcements.manage` | ✅ | ❌ | ❌ |
| `settings.manage` | ✅ | ❌ | ❌ |
| `audit.view` | ✅ | ❌ | ❌ |

*(Total: Admin 16, Manager 7, Employee 5 = 28 default mappings in `rolePermissions`.)*

---

## 3. Account Lifecycle & Custom Claims

| `accountStatus` | `emailVerified` | Portal API Access | Firestore Direct Read |
|---|:---:|:---:|:---:|
| `pending` | `false` | Blocked (403 `auth/email-not-verified`) | Own `users/{uid}` only |
| `pending` | `true` | Blocked (403 `account/pending-approval`) | Own `users/{uid}` only |
| `rejected` | any | Blocked (403 `account/rejected`) | Own `users/{uid}` only |
| `disabled` | any | Blocked (403 `account/disabled`, tokens revoked) | Own `users/{uid}` only |
| `approved` | `true` | Role-scoped access | Role-scoped read |

Custom claims (`{ roleSlug, accountStatus }`) are updated immediately on approval, rejection, role change, deactivation, and reactivation; server routes always also verify live Firestore `users/{uid}` state.
