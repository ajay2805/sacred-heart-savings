@echo off
title Sacred Heart of Jesus Church - Monthly Kulukal Savings
cd /d "%~dp0"
echo Starting Sacred Heart of Jesus Church (Ilinar Iyakam) Savings Tracker on http://localhost:3456 ...
start "" http://localhost:3456
node --no-warnings src/server.js
pause
