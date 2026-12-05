@echo off
REM Runs the live Gemini evaluation (Report #3, task N4). The backend window must be running.
cd /d "%~dp0"
title LLM evaluation
call npm run eval:llm
echo.
echo Finished. Results: evidence\realworld\llm-eval.json
pause
