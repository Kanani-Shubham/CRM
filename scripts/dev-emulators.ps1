$ErrorActionPreference = "Stop"

# Prefer Java 21+ (Android Studio JBR if installed) for firebase-tools v15+
if (-not $env:JAVA_HOME -or -not (Test-Path "$env:JAVA_HOME\bin\java.exe")) {
  $jbr = "C:\Program Files\Android\Android Studio\jbr"
  if (Test-Path "$jbr\bin\java.exe") {
    $env:JAVA_HOME = $jbr
    $env:PATH = "$jbr\bin;$env:PATH"
  }
}

$env:USE_FIREBASE_EMULATOR = "true"
$env:VITE_USE_FIREBASE_EMULATOR = "true"
$env:FIREBASE_PROJECT_ID = "grow-socialee-portal"
$env:FIREBASE_STORAGE_BUCKET = "grow-socialee-portal.firebasestorage.app"

$fb = Get-Command firebase -ErrorAction SilentlyContinue
if ($fb) {
  $fbCmd = $fb.Source
} else {
  $cached = Get-ChildItem "$env:USERPROFILE\AppData\Local\npm-cache\_npx" -Recurse -Filter "firebase.cmd" -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($cached) {
    $fbCmd = $cached.FullName
  } else {
    $fbCmd = "npx firebase-tools"
  }
}

Write-Host "[dev:emulators] Starting isolated Firebase Emulator Suite for grow-socialee-portal..."
if ($fbCmd -eq "npx firebase-tools") {
  npx firebase-tools emulators:exec --ui --project grow-socialee-portal --only auth,firestore,storage "npm run firebase:bootstrap && npm run dev"
} else {
  & $fbCmd emulators:exec --ui --project grow-socialee-portal --only auth,firestore,storage "powershell.exe -NoProfile -Command `"npm run firebase:bootstrap; if (`$LASTEXITCODE -eq 0) { npm run dev }`""
}
