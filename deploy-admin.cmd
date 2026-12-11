@echo off
rem For the project owner: publishes the admin dashboard on Firebase Hosting,
rem at https://qareeb-b9a54.web.app, so it opens from any browser without
rem running anything. Run it again after a change to the dashboard. Needs
rem a Firebase sign-in, asked the first time.
title Qareeb - Publish admin
cd /d "%~dp0"

rem The update may rewrite this file while it runs, so the steps sit in one
rem block that cmd parses before running any of them.
(
  call scripts\update.cmd
  if errorlevel 1 goto fail
  call scripts\install-libraries.cmd admin
  if errorlevel 1 goto fail
  cd admin
  call npm run build
  if errorlevel 1 goto fail
  rem The Firebase tool's version is fixed: 15.39.0 (10 Dec 2026) failed to
  rem publish with "An unexpected error"; 15.37.0 is the one that worked.
  rem Signs in to Firebase the first time (opens the browser: use the Google
  rem account that owns the qareeb-b9a54 project); after that it only says who
  rem is signed in.
  call npx -y firebase-tools@15.37.0 login
  if errorlevel 1 goto fail
  call npx -y firebase-tools@15.37.0 deploy --only hosting --project qareeb-b9a54
  if errorlevel 1 goto fail
  echo.
  echo Done. The dashboard is at https://qareeb-b9a54.web.app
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
