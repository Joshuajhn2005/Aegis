@echo off
title AegisBot Local Planner Server
echo Starting AegisBot Local Planner on http://127.0.0.1:8000 ...
if exist ".\server\venv\Scripts\python.exe" (
    .\server\venv\Scripts\python.exe -B -m uvicorn server.main:app --host 127.0.0.1 --port 8000
) else (
    python -B -m uvicorn server.main:app --host 127.0.0.1 --port 8000
)
pause