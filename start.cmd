@echo off
cd /d "%~dp0"
if not exist node_modules\lucide\dist\umd\lucide.min.js (
  call npm.cmd ci --ignore-scripts
  if errorlevel 1 exit /b 1
)
echo http://127.0.0.1:4317
node server.js
pause
