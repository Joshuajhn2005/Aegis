@echo off
title AegisBot Desktop Companion
echo Starting AegisBot Desktop Companion (v0.11.0 Maker Edition)...
if exist ".\server\venv\Scripts\python.exe" (
    .\server\venv\Scripts\python.exe -B desktop_app.py
) else (
    python -B desktop_app.py
)
pause