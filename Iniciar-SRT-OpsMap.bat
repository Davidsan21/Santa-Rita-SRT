@echo off
chcp 65001 >nul
title SRT OpsMap - Santa Rita Turismo
cd /d "%~dp0"

echo ==================================================
echo   SRT OpsMap - Sistema Operacional Santa Rita
echo ==================================================
echo.
echo Iniciando servidor em http://localhost:8080 ...
echo Mantenha esta janela aberta enquanto usa o mapa.
echo.

start "" /min cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:8080"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1" -Port 8080

if errorlevel 1 (
  echo.
  echo [Aviso] Nao foi possivel iniciar na porta 8080 (pode ja estar em uso).
  pause
)

