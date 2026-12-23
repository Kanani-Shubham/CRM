# Firebase Account & Project Switch Summary

**Date:** 2026-12-23  
**Previous Project:** `grosocialee` (preserved untouched — no cloud data deleted)  
**New Live Project:** `grow-socialee-portal`  
**Service Account:** `firebase-adminsdk-fbsvc@grow-socialee-portal.iam.gserviceaccount.com` (stored in git-ignored `credentials/firebase-service-account.json`)  
**Storage Bucket:** `grow-socialee-portal.firebasestorage.app`  
**Auth Domain:** `grow-socialee-portal.firebaseapp.com`  
**Previous `.env` Backup:** `backups/env-backup-grosocialee.bak` (git-ignored)

---

## Configuration Changes Applied

1. **`portal/.env`** updated with the new `grow-socialee-portal` Web SDK config (sourced from `new_config.txt`), `GOOGLE_APPLICATION_CREDENTIALS=./credentials/firebase-service-account.json`, `ADMIN_EMAIL=umesh@growsocialee.com`, `VITE_USE_FIREBASE_EMULATOR=false`, and `USE_FIREBASE_EMULATOR=false`.
2. **`portal/.firebaserc`** switched default alias to `grow-socialee-portal`.
3. **`portal/.env.example`** updated to `grow-socialee-portal` placeholders.
4. **Strict emulator isolation:**
   - `server/env.ts`, `server/firebase/admin.ts`, and `src/lib/firebase.ts` now use strict boolean parsing (`=== "true"`) and ignore empty or `"false"` emulator host strings.
   - Normal `npm run dev` ALWAYS connects to the live `grow-socialee-portal` Firebase cloud project.
   - Added `npm run dev:emulators` (`scripts/dev-emulators.ps1`) for explicit isolated emulator development.
   - Added `npm run firebase:check` (`scripts/check-firebase.ts`) for non-secret live/emulator diagnostics.
   - Added `npm run test:firebase` alias for isolated emulator test execution.
5. **Authentication behavior preserved:**
   - Direct employee registration (`roleSlug: "employee"`, `accountStatus: "approved"`, `employmentStatus: "active"`, sequential `GS-###` employee code) with **no admin approval wait**.
   - Mandatory Firebase email verification (`email_verified === true`) before accessing protected portal routes.
   - Self-escalation blocked server-side and in `firestore.rules`.
6. **Test files updated:** `server/tests/rbac.test.ts` and `server/tests/rules.test.ts` updated to use `grow-socialee-portal` strictly inside isolated emulators.

---

## Windows Commands

```powershell
# Normal local dev connected to LIVE Firebase cloud (grow-socialee-portal)
cd c:\Users\Public\Shubham\Desktop\portal\portal
npm run dev

# Safe non-secret Firebase connectivity check
npm run firebase:check

# Isolated local Firebase Emulator Suite (never writes to live Firebase)
npm run dev:emulators

# Automated emulator tests (requires Java 21+)
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
$env:PATH = "$env:JAVA_HOME\bin;$env:PATH"
firebase emulators:exec --project grow-socialee-portal --only auth,firestore,storage "npm run test:firebase"

# Idempotent taxonomy bootstrap & admin bootstrap (LIVE)
npm run firebase:bootstrap
npm run create-admin -- --email umesh@growsocialee.com --name "Umesh Baraiya"
```
