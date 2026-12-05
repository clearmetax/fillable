@echo off
cd /d "%~dp0"
if not exist .env (echo Run start.bat first. & pause & exit /b 1)
docker compose build api || (pause & exit /b 1)
docker compose run --rm --no-deps -T api node dist/scripts/probe.js > probe-report.txt
type probe-report.txt
echo.
echo Saved to probe-report.txt. It contains no key.
pause
