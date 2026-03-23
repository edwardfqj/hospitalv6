#!/bin/bash

# =====================================================
#  HOSPITAL GENERAL DOCENTE DE CALDERON
#  Sistema de Agendamiento de Citas
# =====================================================

# =====================================================
# CONFIGURACION 
# =====================================================
SERVER_IP="localhost"
# =====================================================

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

echo "====================================================="
echo "  HOSPITAL GENERAL DOCENTE DE CALDERON"
echo "  Sistema de Agendamiento de Citas"
echo "====================================================="
echo ""

# Verificar Node.js
if ! command -v node &> /dev/null; then
    echo "[ERROR] Node.js no esta instalado."
    echo "Instalalo con: sudo apt install nodejs npm"
    exit 1
fi
echo "[OK] Node.js encontrado: $(node -v)"
echo ""

# Verificar npm
if ! command -v npm &> /dev/null; then
    echo "[ERROR] npm no esta instalado."
    echo "Instalalo con: sudo apt install npm"
    exit 1
fi
echo "[OK] npm encontrado: $(npm -v)"
echo ""

# Instalar dependencias si no existen
if [ ! -d "node_modules" ]; then
    echo "[INFO] Instalando dependencias de Node.js..."
    echo "Esto puede tardar unos minutos..."
    echo ""
    npm install --legacy-peer-deps
    if [ $? -ne 0 ]; then
        echo "[ERROR] Fallo la instalacion de dependencias."
        exit 1
    fi
    echo ""
    echo "[OK] Dependencias instaladas correctamente."
    echo ""
else
    echo "[OK] Dependencias ya instaladas."
    echo ""
fi

# Matar procesos anteriores en los puertos 3001 y 4200
echo "[INFO] Liberando puertos..."
fuser -k 3001/tcp 2>/dev/null
fuser -k 4200/tcp 2>/dev/null
sleep 1

# Iniciar servidor backend
echo "[INFO] Iniciando servidor backend (puerto 3001)..."
node server-simple.cjs &
BACKEND_PID=$!
sleep 3

if kill -0 $BACKEND_PID 2>/dev/null; then
    echo "[OK] Servidor backend iniciado (PID: $BACKEND_PID)"
else
    echo "[ERROR] El servidor backend no pudo iniciar."
    echo "Verifica que MySQL este corriendo y la base de datos 'agendamiento' exista."
    exit 1
fi
echo ""

# Iniciar frontend Angular
echo "[INFO] Iniciando frontend Angular (puerto 4200)..."
npx ng serve --host $SERVER_IP &
FRONTEND_PID=$!
echo "[OK] Frontend iniciando (PID: $FRONTEND_PID)"
echo ""

echo "====================================================="
echo "  SISTEMA INICIADO CORRECTAMENTE"
echo "====================================================="
echo ""
echo "  Backend:  http://$SERVER_IP:3001"
echo "  Frontend: http://$SERVER_IP:4200"
echo ""
echo "  Para detener: kill $BACKEND_PID $FRONTEND_PID"
echo "  O presiona Ctrl+C"
echo "====================================================="
echo ""

# Guardar PIDs para poder detener despues
echo "$BACKEND_PID" > "$SCRIPT_DIR/.pids"
echo "$FRONTEND_PID" >> "$SCRIPT_DIR/.pids"

# Capturar Ctrl+C para cerrar ambos procesos
trap "echo ''; echo 'Deteniendo servidores...'; kill $BACKEND_PID $FRONTEND_PID 2>/dev/null; rm -f $SCRIPT_DIR/.pids; echo 'Listo.'; exit 0" SIGINT SIGTERM

# Mantener el script corriendo
wait
