@echo off
cd /d "%~dp0"
for %%P in (playwright-core ws @novnc\novnc) do if not exist "node_modules\%%P\package.json" (
  call npm.cmd ci --ignore-scripts
  if errorlevel 1 exit /b 1
)
echo http://127.0.0.1:4317
node --env-file-if-exists=.env server.js
pause
