@echo off
setlocal
cd /d "%~dp0"
docker info >nul 2>&1 || (echo Docker Desktop is not running. Start it, then run start.bat again. & pause & exit /b 1)
if not exist .env (
  echo Creating .env with fresh local secrets...
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\init-env.ps1" || (echo Could not create .env & pause & exit /b 1)
)
docker compose up -d --build --wait db api worker || (echo Start failed. Run: docker compose logs api & pause & exit /b 1)
findstr /r /c:"^CLOUDFLARE_TUNNEL_TOKEN=." .env >nul && docker compose --profile tunnel up -d tunnel
set PORT=8787
for /f "tokens=2 delims==" %%a in ('findstr /b "HOST_PORT=" .env') do set PORT=%%a
echo.
echo Fillable is running at http://localhost:%PORT%
start "" http://localhost:%PORT%
pause
