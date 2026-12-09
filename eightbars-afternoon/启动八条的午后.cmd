@echo off
cd /d "%~dp0"
where py.exe >nul 2>nul
if errorlevel 1 (
    python -B launch.py
) else (
    py -3 -B launch.py
)
pause
