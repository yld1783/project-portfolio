@echo off
cd /d "%~dp0"
py -3 -B server.py --port 0 --open
if errorlevel 1 pause
