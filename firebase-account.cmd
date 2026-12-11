@echo off
rem Signs this computer's Firebase tool out and in again with the project's
rem Google account (after its address changed, the old one stays shown until
rem then). The browser opens: choose the account that owns qareeb-b9a54.
title Qareeb - Firebase sign-in
cd /d "%~dp0"
echo Signing out of Firebase on this computer...
call npx -y firebase-tools@15.37.0 logout
echo.
echo Signing in. The browser opens: choose the project's Google account.
call npx -y firebase-tools@15.37.0 login
if errorlevel 1 goto fail
echo.
echo Checking the account can reach the project:
call npx -y firebase-tools@15.37.0 projects:list
if errorlevel 1 goto fail
echo.
echo Done. If qareeb-b9a54 is in the list above, publishing works with this account.
pause
exit /b 0

:fail
echo.
echo Something went wrong. Take a screenshot of this window and send it.
pause
exit /b 1
