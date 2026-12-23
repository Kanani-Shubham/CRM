# Firebase Database Schema — Grow Socialee Portal

Authoritative database: **Cloud Firestore `(default)`**, region **`asia-south1`**.  
Authentication & password recovery: **Firebase Authentication** (replaces legacy SQLite `sessions` and `password_resets`).  
Binary files & avatars: **Firebase Cloud Storage** (`grow-socialee-portal.firebasestorage.app`).

---

## SQLite → Firestore Collection Mapping

| Legacy SQLite Table | Firestore Collection | Document ID Convention | Notes |
|---|---|---|---|
| `users` | `users` | `{uid}` (Firebase UID) | Identity, `roleSlug`, `accountStatus`, `emailVerified`, `authProviders` — no password hashes |
| `employee_profiles` | `employeeProfiles` | `{uid}` | Profile, org data, confidential HR fields (filtered server-side) |
| `departments` | `departments` | `{slug}` | Default: `management`, `video-editing`, `graphic-design`, `technical-operations` |
| `roles` | `roles` | `{roleSlug}` | `admin`, `manager`, `employee` |
| `permissions` | `permissions` | `{permissionKey}` | 16 granular permission keys |
| `role_permissions` | `rolePermissions` | `{roleSlug}__{permissionKey}` | 28 default mappings (exact parity with SQLite) |
| `attendance_records` | `attendanceRecords` | `{uid}_{YYYY-MM-DD}` | Prevents duplicate daily check-ins transactionally; business date in `Asia/Kolkata` |
| `attendance_breaks` | `attendanceBreaks` | Auto ID | Linked via `attendanceId`, `userId`, `startAt`, `endAt`, `durationMinutes` |
| `leave_requests` | `leaveRequests` | Auto ID | Transactional review guard prevents double approval |
| `holidays` | `holidays` | Auto ID | `holidayDate` (`YYYY-MM-DD`), `title`, `type`, `description` |
| `projects` | `projects` | Auto ID | Client/internal workstream metadata + `managerId` |
| `project_members` | `projectMembers` | `{projectId}__{uid}` | Deterministic membership ID for fast security rule lookups |
| `project_comments` | `projectComments` | Auto ID | Project discussion feed |
| `tasks` | `tasks` | Auto ID | Includes creative specs (`rawFootageLink`, `referenceVideoLink`, `scriptLink`, `aspectRatio`, `exportFormat`, `clientFeedback`, `finalDeliveryLink`) |
| `task_comments` | `taskComments` | Auto ID | Task comments linked via `taskId` |
| `task_checklists` | `taskChecklists` | Auto ID | Checklist steps linked via `taskId` |
| `announcements` | `announcements` | Auto ID | `isPinned`, `category`, `authorId`, `createdAt` |
| `notifications` | `notifications` | Auto ID | Live `onSnapshot` listener scoped to `userId == request.auth.uid` |
| `hr_documents` | `hrDocuments` | Auto ID | `accessLevel`: `all` \| `manager_only` \| `owner_only`, optional `storagePath` |
| `hr_document_acknowledgements` | `hrDocumentAcknowledgements` | `{documentId}__{uid}` | Idempotent acknowledgement record |
| `company_settings` | `companySettings` | `general` | Single config document (`companyName`, `tagline`, `timezone`, `workStartHour`, `workStartMinute`, `lateGraceMinutes`) |
| `audit_logs` | `auditLogs` | Auto ID | Immutable Admin-SDK-written audit log |
| `team_events` | `teamEvents` | Auto ID | Studio meetings, client calls, team events |
| `channels` | `channels` | Auto ID | Optional `projectId` scopes access to project members + managers |
| `channel_messages` | `channelMessages` | Auto ID | Live `onSnapshot` refresh trigger scoped by channel access |
| `managed_files` | `managedFiles` | Auto ID | File metadata, `accessLevel`, `projectId`, `uploadId` |
| `file_versions` | `fileVersions` | Auto ID | Version history entries linked via `fileId` |
| `user_preferences` | `userPreferences` | `{uid}` | Notification preferences + `theme` / `atmosphere` sync |
| `local_uploads` | `uploads` + Storage | `{uploadId}` | Server-only metadata pointing to `storagePath` |
| *(new)* | `invitations` | Auto ID | Pre-approved employee invitations claimed after email verification |
| *(new)* | `counters` | `employeeCode` | Transactional sequence counter generating `GS-001`, `GS-002`, ... |
| *(new)* | `mailQueue` | SHA-256 idempotency ID | Business email delivery log (`disabled`, `sent`, `failed`) |
| `sessions` | **Replaced** | — | Handled by Firebase Authentication ID tokens & revocation |
| `password_resets` | **Replaced** | — | Handled by Firebase Authentication `sendPasswordResetEmail` |

---

## Core Document Shapes

### `users/{uid}`
- `uid`, `email`, `displayName`, `photoURL`
- `roleSlug`: `"admin" | "manager" | "employee"`
- `accountStatus`: `"pending" | "approved" | "rejected" | "disabled"`
- `emailVerified`: `boolean`
- `authProviders`: `string[]` (e.g. `["password"]`, `["google.com"]`)
- `approvedBy`, `approvedAt`, `lastLoginAt`, `createdAt`, `updatedAt` (Firestore `Timestamp`)

### `employeeProfiles/{uid}`
- `userId`, `employeeCode`, `fullName`, `designation`, `departmentId`, `managerId`
- `joiningDate` (`YYYY-MM-DD`), `workEmail`, `phone`, `skills` (`string[]`), `avatarUrl`, `avatarStoragePath`, `bio`
- `employmentStatus`: `"active" | "on_leave" | "inactive"`
- Confidential fields (returned by Express API **only** to owner or `employees.view_confidential`): `personalEmail`, `emergencyContact`, `address`, `dateOfBirth`, `hrNotes` (admin only)

---

## Composite Indexes

Defined in `firestore.indexes.json` (20 composite indexes covering `notifications`, `attendanceRecords`, `attendanceBreaks`, `leaveRequests`, `tasks`, `taskComments`, `taskChecklists`, `projectComments`, `channelMessages`, `announcements`, `fileVersions`, `managedFiles`, `auditLogs`, `users`, and `invitations`).

---

## Firebase Storage Object Paths

| Path | Access | Max Size |
|---|---|---|
| `avatars/{uid}/{fileId}.{ext}` | Approved users read; owner writes (`image/jpeg\|png\|webp\|gif`) | 5 MB |
| `employees/{uid}/documents/{fileId}.{ext}` | Owner or `employees.manage` read; server writes | 20 MB |
| `projects/{projectId}/{fileId}.{ext}` | Project member / manager / admin read; server writes | 20 MB |
| `tasks/{taskId}/{fileId}.{ext}` | Assignee / `tasks.manage_all` read; server writes | 20 MB |
| `hr-documents/{documentId}/{fileId}.{ext}` | Express API RBAC download proxy only | 20 MB |
| `managed-files/{fileId}/versions/{versionId}.{ext}` | Express API RBAC download proxy only | 20 MB |
