@echo off
REM Double-click: checks your SerpApi key with at most 1 search (of your 250 a month).
cd /d "%~dp0.."
where node >nul 2>nul || (echo Node.js is not installed. Install it from https://nodejs.org & pause & exit /b 1)
node scripts\test-serpapi.mjs
pause
