@echo off
REM Double-click to try the planner on this computer. Needs Node 18+ (https://nodejs.org).
REM Keys are read from your .env file (Downloads\.env); they are not copied anywhere.
cd /d "%~dp0.."
where node >nul 2>nul || (echo Node.js is not installed. Install it from https://nodejs.org and run this again. & pause & exit /b 1)
if not exist node_modules call npm install || (echo npm install failed & pause & exit /b 1)
call npm run build || (echo build failed & pause & exit /b 1)
REM start the server first, in its own window, then open the browser after it is listening
start "HotelManga planner server (keep open)" cmd /k node scripts\planner-local.mjs "%USERPROFILE%\Downloads\.env"
timeout /t 4 /nobreak >nul
start "" http://localhost:4322/planner/
echo Planner: http://localhost:4322/planner/  (keep the server window open)
pause
