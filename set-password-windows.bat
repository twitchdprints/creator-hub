@echo off
cd /d "%~dp0"
where py >nul 2>nul
if %errorlevel% equ 0 (
  py -3 server.py --set-password %*
) else (
  python server.py --set-password %*
)
pause
