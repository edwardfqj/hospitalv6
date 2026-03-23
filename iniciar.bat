@echo off
title Hospital - Sistema de Agendamiento
color 0A

echo =====================================================
echo    HOSPITAL GENERAL DOCENTE DE CALDERON
echo    Sistema de Agendamiento de Citas
echo =====================================================
echo.

:: Ir al directorio del script
cd /d "%~dp0"

:: Verificar que Node.js este instalado
node -v >nul 2>&1
if %ERRORLEVEL% neq 0 (
    color 0C
    echo [ERROR] Node.js no esta instalado.
    echo Descargalo de: https://nodejs.org/
    pause
    exit /b 1
)

echo [OK] Node.js encontrado
echo.

:: Instalar dependencias si no existen
if not exist "node_modules" (
    echo [INFO] Instalando dependencias de Node.js...
    echo Esto puede tardar unos minutos...
    echo.
    call npm install
    if %ERRORLEVEL% neq 0 (
        color 0C
        echo [ERROR] Fallo la instalacion de dependencias.
        pause
        exit /b 1
    )
    echo.
    echo [OK] Dependencias instaladas correctamente.
    echo.
) else (
    echo [OK] Dependencias ya instaladas.
    echo.
)

:: Iniciar el servidor backend
echo [INFO] Iniciando servidor backend (puerto 3001)...
start "Backend - Hospital" cmd /k "cd /d "%~dp0" && node server-simple.cjs"
echo [OK] Servidor backend iniciado.
echo.

:: Esperar a que el backend arranque
ping 127.0.0.1 -n 4 >nul

:: Iniciar el frontend Angular
echo [INFO] Iniciando frontend Angular (puerto 4200)...
start "Frontend - Hospital" cmd /k "cd /d "%~dp0" && npm start"
echo [OK] Frontend iniciando...
echo.

echo =====================================================
echo   SISTEMA INICIADO CORRECTAMENTE
echo =====================================================
echo.
echo   Backend:  http://localhost:3001
echo   Frontend: http://localhost:4200
echo.
echo   Espera unos segundos a que Angular compile...
echo =====================================================
echo.

:: Esperar a que Angular compile y abrir navegador
ping 127.0.0.1 -n 16 >nul
start http://localhost:4200

echo Puedes cerrar esta ventana.
pause
