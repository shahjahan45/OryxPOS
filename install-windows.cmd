@echo off
cd /d "%~dp0"
title OryxPOS installer
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\windows\install.ps1"
echo.
pause
