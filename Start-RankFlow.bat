@echo off
title RankFlow
cd /d "%~dp0"
where node >nul 2>nul || (
    echo.
    echo   Node.js is missing. Run Install-RankFlow.bat first.
    echo.
    pause
    exit /b 1
)
rem  One line, because an update may change this file while it runs
(node scripts\rankflow.mjs start || pause) & exit /b
