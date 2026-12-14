@echo off
setlocal
cd /d "%~dp0"
title OryxPOS upgrade to 1.7.0
echo.
echo  =====================================================
echo   OryxPOS upgrade to version 1.7.0
echo   Your data is kept. A backup is made first.
echo  =====================================================
echo.

if not exist ".env" (
  echo  The .env file is missing in this folder.
  echo  Copy the .env file from your old POS folder into:
  echo    %CD%
  echo  and run this file again.
  echo.
  pause
  exit /b 1
)

where node >nul 2>nul
if errorlevel 1 (
  echo  Node.js was not found. Install Node.js 22 LTS from https://nodejs.org and run this file again.
  echo.
  pause
  exit /b 1
)

rem v1.6: WhatsApp and SMS credentials are stored encrypted with APP_SECRET. Add one if missing.
findstr /b /c:"APP_SECRET=" .env >nul 2>nul
if errorlevel 1 (
  node -e "require('fs').appendFileSync('.env','\r\nAPP_SECRET='+require('crypto').randomBytes(32).toString('hex')+'\r\n')"
  echo  Added a new APP_SECRET to .env ^(keep this file safe^).
  echo.
)

echo  Close the old POS or OryxPOS server window first ^(the one running "npm start" or "npm run dev"^).
echo.
pause

echo.
echo  [1/4] Installing packages ^(a few minutes the first time^)...
call npm ci --no-audit --no-fund
if errorlevel 1 goto fail

echo.
echo  [2/4] Backing up the database...
call npm run db:backup
if errorlevel 1 goto fail

echo.
echo  [3/4] Upgrading the database...
call npm run db:migrate
if errorlevel 1 goto fail

echo.
echo  [4/4] Building the app...
call npm run build
if errorlevel 1 goto fail

echo.
echo  =====================================================
echo   Done. Double-click start-oryxpos.cmd (or the OryxPOS desktop icon).
echo   Cashiers: start-oryxpos.cmd cashier, or http://localhost:3000/cashier
echo  =====================================================
echo.
pause
exit /b 0

:fail
echo.
echo  The upgrade stopped at the step above. Nothing after it was run.
echo  If the database step failed, your data is unchanged ^(the upgrade runs as one transaction^).
echo  Backups are in the "backups" folder. See docs\UPGRADE_WINDOWS.md for help.
echo.
pause
exit /b 1
