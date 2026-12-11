@echo off
rem For the project owner: publishes the Cloud Functions and the Firestore
rem rules (the firebase folder) to the qareeb-b9a54 project. Run it whenever an
rem update says the functions or the rules changed. The first time it asks
rem to sign in to Firebase.
title Qareeb - Publish functions and rules
cd /d "%~dp0"

rem The update may rewrite this file while it runs, so the steps sit in one
rem block that cmd parses before running any of them.
(
  call scripts\update.cmd
  if errorlevel 1 goto fail
  call scripts\install-libraries.cmd firebase\functions
  if errorlevel 1 goto fail
  cd firebase
  rem The Firebase tool's version is fixed: 15.39.0 (10 Dec 2026) failed to
  rem publish with "An unexpected error"; 15.37.0 is the one that worked.
  rem Signs in to Firebase the first time (opens the browser: use the Google
  rem account that owns the qareeb-b9a54 project); after that it only says who
  rem is signed in.
  call npx -y firebase-tools@15.37.0 login
  if errorlevel 1 goto fail
  echo.
  echo Publishing. If it asks a question, press Enter.
  call npx -y firebase-tools@15.37.0 deploy --only functions,firestore:rules,firestore:indexes --project qareeb-b9a54
  if errorlevel 1 goto fail
  echo.
  echo Done. The Cloud Functions, the Firestore rules and indexes are published.
  pause
  exit /b 0
)

:fail
rem Firebase writes why it failed to firebase-debug.log: show its end.
if exist firebase-debug.log (
  echo.
  echo ---- firebase-debug.log ----
  powershell -NoProfile -Command "Get-Content -Tail 30 firebase-debug.log"
)
echo.
echo Something went wrong. Take a screenshot of this window and send it.
pause
exit /b 1
