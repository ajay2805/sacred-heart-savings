@echo off
chcp 65001 >nul
title Sacred Heart of Jesus Church - Monthly Draw Savings
cd /d "%~dp0"
echo Starting Sacred Heart of Jesus Church (இளைஞர் இயக்கம்) Savings Tracker on http://localhost:3456 ...
start "" http://localhost:3456
node --no-warnings src/server.js
pause
