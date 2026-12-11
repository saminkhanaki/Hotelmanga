@echo off
REM Double-click: checks your Sky Scrapper key with at most 2 requests (of your 20 free ones).
cd /d "%~dp0.."
where node >nul 2>nul || (echo Node.js is not installed. Install it from https://nodejs.org & pause & exit /b 1)
node scripts\test-skyscrapper.mjs
pause
