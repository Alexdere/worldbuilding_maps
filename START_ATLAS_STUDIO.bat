@echo off
title Thrace Situation Studio — One-Click Launcher
cd /d "%~dp0"
echo.
echo ================================================================
echo   THRACE SITUATION STUDIO — WINDOWS ONE-CLICK AUTO-LAUNCHER
echo ================================================================
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\bootstrap-windows.ps1"
if %ERRORLEVEL% NEQ 0 (
  echo.
  echo [RED] Launch encountered an issue. Review the message above.
  pause
)
