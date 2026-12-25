@echo off
setlocal enabledelayedexpansion
title AegisBot — Control Center (v0.11.0 Maker Edition)
color 0B

echo ======================================================================
echo           AEGISBOT — PRIVACY-FIRST INTELLIGENT AUTOMATION
echo                     v0.11.0 — Maker Edition
echo         Your AI. Your Device. Your Privacy. (SIH26171)
echo ======================================================================
echo.

:menu
echo Select an option to launch:
echo.
echo   [1] Start Local Planner Server (FastAPI on 127.0.0.1:8000)
echo   [2] Launch AegisBot Desktop Companion (Voice ^& Safe Actions)
echo   [3] Run All Security ^& Verification Test Suites
echo   [4] Open Interactive Web Sandbox ^& Showcase Website
echo   [5] Build Portable Release Package
echo   [6] Exit
echo.
set /p choice="Enter choice [1-6]: "

if "%choice%"=="1" goto start_server
if "%choice%"=="2" goto start_desktop
if "%choice%"=="3" goto run_tests
if "%choice%"=="4" goto start_web
if "%choice%"=="5" goto package
if "%choice%"=="6" goto end
echo Invalid selection. Please choose 1-6.
echo.
goto menu

:start_server
echo.
echo Starting AegisBot Local Planner on http://127.0.0.1:8000 ...
if exist ".\server\venv\Scripts\python.exe" (
    .\server\venv\Scripts\python.exe -B -m uvicorn server.main:app --host 127.0.0.1 --port 8000
) else (
    python -B -m uvicorn server.main:app --host 127.0.0.1 --port 8000
)
pause
goto menu

:start_desktop
echo.
echo Launching AegisBot Desktop Companion GUI...
if exist ".\server\venv\Scripts\python.exe" (
    start "" .\server\venv\Scripts\python.exe -B desktop_app.py
) else (
    start "" python -B desktop_app.py
)
goto menu

:run_tests
echo.
echo Running comprehensive security, plan hardening, and E2E regression tests...
if exist ".\server\venv\Scripts\python.exe" (
    set PY=.\server\venv\Scripts\python.exe
) else (
    set PY=python
)
%PY% -B scratch\test_p0_server_security.py
%PY% -B scratch\test_step9j_server_plan_hardening.py
%PY% -B scratch\test_server_step9g_regression.py
%PY% -B scratch\test_ai_provider.py
%PY% -m unittest scratch\test_desktop_agent.py
%PY% -B scratch\test_real_computer_use.py
node scratch\test_p0_security_audit.js
node scratch\test_assistant_workflow.js
echo.
echo Test execution complete.
pause
goto menu

:start_web
echo.
echo Opening AegisBot Public Showcase Website and Interactive Sandbox...
start website\index.html
goto menu

:package
echo.
call package_portable.bat
pause
goto menu

:end
echo Exiting AegisBot Control Center.
