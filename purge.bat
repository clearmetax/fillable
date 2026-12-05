@echo off
cd /d "%~dp0"
docker compose run --rm -T api node dist/scripts/purge.js
pause
