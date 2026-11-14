@echo off
title Subir Mapa SRT para o GitHub
cd /d "%~dp0"
echo ========================================================
echo  Conectando ao repositorio:
echo  https://github.com/tsr3966a-cmd/MAPA-SRT.git
echo ========================================================
echo.
git push -u origin main
echo.
if %ERRORLEVEL% equ 0 (
    echo ========================================================
    echo  SUCESSO! O codigo foi publicado no GitHub!
    echo  Agora voce ja pode ir no vercel.com e clicar em Deploy.
    echo ========================================================
) else (
    echo ========================================================
    echo  Ocorreu um erro ou autenticacao pendente.
    echo ========================================================
)
echo.
pause

