@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Iniciando Oraculo Invest em http://127.0.0.1:8001
echo Pressione Ctrl+C para encerrar.
echo.
python server.py
pause
