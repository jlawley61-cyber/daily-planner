@echo off
title Daily Planner - Development
cd /d "%~dp0"
node --env-file=.env "%APPDATA%\npm\node_modules\netlify-cli\bin\run.js" dev
pause