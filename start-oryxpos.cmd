@echo off
rem Opens OryxPOS in its own app window. Starts the server first if it is not running.
rem   start-oryxpos.cmd           back office
rem   start-oryxpos.cmd cashier   cashier screen
cd /d "%~dp0"
set PORT=3000
for /f "tokens=1,* delims==" %%a in ('findstr /b /c:"PORT=" .env 2^>nul') do set PORT=%%b
set URL=http://localhost:%PORT%/
if /i "%~1"=="cashier" set URL=http://localhost:%PORT%/cashier

powershell -NoProfile -Command "try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 http://localhost:%PORT%/api/v1/system/health | Out-Null; exit 0 } catch { exit 1 }"
if errorlevel 1 (
  start "OryxPOS server" /min cmd /c "%~dp0start-server.cmd"
  echo Starting OryxPOS...
  powershell -NoProfile -Command "for ($i = 0; $i -lt 90; $i++) { try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 http://localhost:%PORT%/api/v1/system/health | Out-Null; exit 0 } catch { Start-Sleep -Seconds 1 } }; exit 1"
)

rem A separate browser profile for OryxPOS: --kiosk-printing prints receipts straight to the
rem default Windows printer without the print dialog.
set PROFILE=%LOCALAPPDATA%\OryxPOS\browser
set BROWSER=
if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" set BROWSER=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe
if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" set BROWSER=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" set BROWSER=%ProgramFiles%\Google\Chrome\Application\chrome.exe
if exist "%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe" set BROWSER=%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe
if defined BROWSER (
  start "" "%BROWSER%" --app=%URL% --kiosk-printing --user-data-dir="%PROFILE%" --start-maximized
) else (
  start "" %URL%
)
