@echo off
rem Starts the OryxPOS server. Keep this window open (it can be minimised).
cd /d "%~dp0"
title OryxPOS server - keep this window open
set PORT=3000
for /f "tokens=1,* delims==" %%a in ('findstr /b /c:"PORT=" .env 2^>nul') do set PORT=%%b
if not exist ".next\BUILD_ID" (
  echo The app is not built yet. Run install-windows.cmd or upgrade-windows.cmd first.
  pause
  exit /b 1
)
if not exist "logs" mkdir logs
echo OryxPOS is running on http://localhost:%PORT%   (close this window to stop it)
call npx next start -p %PORT%
