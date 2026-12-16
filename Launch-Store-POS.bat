@echo off
title Just Spuds EPOS Till Terminal
cls
echo ===================================================
echo   JUST SPUDS AYLESBURY - COUNTER TILL SOFTWARE
echo ===================================================
echo Launching till in standalone dedicated software mode...
echo.
echo Receipts only print without a print window if every Edge window was
echo closed first. If one is open, close it and start this again.
echo.

:: Set Target URL (Primary: Subdomain pos.justspuds.uk; Fallback: Localhost or www)
set "TARGET_URL=https://pos.justspuds.uk"
if "%~1"=="local" set "TARGET_URL=http://localhost:5173/pos"

:: Check for Microsoft Edge or Google Chrome
set "BROWSER="
if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" (
    set "BROWSER=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
) else if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" (
    set "BROWSER=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
) else if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" (
    set "BROWSER=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
) else if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" (
    set "BROWSER=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
) else if exist "%LocalAppData%\Google\Chrome\Application\chrome.exe" (
    set "BROWSER=%LocalAppData%\Google\Chrome\Application\chrome.exe"
)

if "%BROWSER%"=="" (
    echo Opening in default browser...
    start "" "%TARGET_URL%"
    exit /b
)

:: Shop till only (not "local"): customer screen on the second monitor, and no sleep while plugged in.
if not "%~1"=="local" (
    DisplaySwitch.exe /extend
    powercfg /change monitor-timeout-ac 0
    powercfg /change standby-timeout-ac 0
    timeout /t 4 /nobreak >nul
)

:: Launch in Dedicated Standalone Window (Zero Browser UI / No address bar)
:: --kiosk-printing: receipts and kitchen tickets print straight away, no print window.
start "" "%BROWSER%" --app="%TARGET_URL%" --kiosk-printing --use-system-default-printer --disable-popup-blocking --start-maximized --disable-pinch --overscroll-history-navigation=0 --no-first-run
exit /b
