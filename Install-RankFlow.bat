@echo off
setlocal
title Install RankFlow
rem  The only file a friend needs. It gets everything else by itself.
if not defined RANKFLOW_FROM set "RANKFLOW_FROM=https://github.com/aadi-ninja/rankflow.git"
if not defined RANKFLOW_FOLDER set "RANKFLOW_FOLDER=%USERPROFILE%\RankFlow"

echo.
echo   This installs RankFlow in %RANKFLOW_FOLDER%
echo.
echo   It also installs these free programs if they are missing, and accepts
echo   their licences: Git, Node.js, Python, FFmpeg and Deno.
echo   Windows may ask for permission. Choose Yes.
echo.
echo   Press any key to begin, or close this window to stop.
pause >nul

where winget >nul 2>nul || (
    echo.
    echo   Windows is missing its installer. Open the Microsoft Store, update
    echo   "App Installer", and run this file again.
    echo.
    pause
    exit /b 1
)

git --version >nul 2>nul || call :get Git.Git
node --version >nul 2>nul || call :get OpenJS.NodeJS.LTS
call :python || call :get Python.Python.3.13
ffmpeg -version >nul 2>nul || call :get Gyan.FFmpeg
deno --version >nul 2>nul || call :get DenoLand.Deno

rem  Programs that were just installed are found only after this
for /f "usebackq delims=" %%p in (`powershell -NoProfile -Command "[Environment]::GetEnvironmentVariable('Path','Machine')+';'+[Environment]::GetEnvironmentVariable('Path','User')"`) do set "PATH=%%p;%PATH%"

for %%p in (git node ffmpeg) do where %%p >nul 2>nul || (
    echo.
    echo   %%p could not be installed. Restart the PC and run this file again.
    echo.
    pause
    exit /b 1
)

if exist "%RANKFLOW_FOLDER%\scripts\rankflow.mjs" goto :ready
if exist "%RANKFLOW_FOLDER%" (
    echo.
    echo   The folder %RANKFLOW_FOLDER% already exists and holds something else.
    echo   Rename it, then run this file again.
    echo.
    pause
    exit /b 1
)
echo.
echo   Getting RankFlow
git clone --quiet --depth 1 "%RANKFLOW_FROM%" "%RANKFLOW_FOLDER%" || (
    echo.
    echo   RankFlow could not be downloaded. Check your internet connection.
    echo.
    pause
    exit /b 1
)

:ready
cd /d "%RANKFLOW_FOLDER%"
(node scripts\rankflow.mjs setup || pause) & exit /b

:get
echo.
echo   Installing %1
winget install --exact --id %1 --silent --accept-source-agreements --accept-package-agreements
exit /b 0

:python
for %%v in (3.14 3.13 3.12 3.11) do py -%%v --version >nul 2>nul && exit /b 0
exit /b 1
