@echo off
REM Double-click to try the planner on this computer. Needs Node 18+ (https://nodejs.org).
REM Keys are read from your .env file; they are not copied anywhere.
cd /d "%~dp0.."
if not exist node_modules call npm install
call npm run build
start "" http://localhost:4322/planner/
node scripts\planner-local.mjs "%USERPROFILE%\Downloads\.env"
pause
