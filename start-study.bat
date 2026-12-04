@echo off
REM One-click setup for the Report #3 real-website study (Windows).
REM Double-click this file in the project folder. Keep the window open while the study runs.
cd /d "%~dp0"
title Cookie and Tracker Translator - backend
where node >nul 2>nul || (echo Node.js is not installed. Install the LTS version from https://nodejs.org and run this file again. & pause & exit /b 1)
where git >nul 2>nul && git pull
if not exist .env copy .env.example .env >nul
findstr /C:"paste-your-key-here" .env >nul && (
  echo.
  echo A Notepad window will open. Replace paste-your-key-here with your Gemini API key,
  echo then press Ctrl+S to save and close Notepad.
  notepad .env
)
echo.
echo === Checking the Gemini connection ===
call npm run llm:check
echo.
echo === Starting the backend (leave this window open) ===
call npm run backend
pause
