@echo off
rem Double-click to build an Android APK of the Qareeb app on Expo's servers
rem (EAS Build, the "preview" profile in mobile/eas.json). Gets the latest
rem version from GitHub first. Uses the Expo account signed in on this
rem computer: the team account, project-2026-2027.
title Qareeb - Android APK
cd /d "%~dp0"

rem The update may rewrite this file while it runs, so the steps sit in one
rem block that cmd parses before running any of them.
(
  call scripts\update.cmd
  if errorlevel 1 goto fail
  call scripts\install-libraries.cmd mobile
  if errorlevel 1 goto fail
  cd mobile
  call npx expo whoami >nul 2>&1
  if errorlevel 1 (
    echo.
    echo Sign in to Expo with the team account project-2026-2027.
    call npx expo login
  )
  echo.
  echo Expo account on this computer:
  call npx expo whoami
  echo.
  echo Building the APK on Expo's servers. It can wait in a queue first, and
  echo usually takes 10 to 30 minutes.
  echo When it is done, open the link it shows on the Android phone to install
  echo the app. The build also appears at expo.dev, project qareeb, Builds.
  echo.
  rem No questions asked: it doesn't offer to run the app on an emulator,
  rem which needs Android Studio on this computer.
  call npx -y eas-cli@latest build --platform android --profile preview --non-interactive
  if errorlevel 1 goto fail
  pause
  exit /b 0
)

:fail
echo.
echo Something went wrong. Take a screenshot of this window and send it.
pause
exit /b 1
