@echo off
title Ruang Uang - Server
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo ERROR: Node.js belum terpasang atau belum ada di PATH.
  echo Install Node.js 18+ dari https://nodejs.org lalu buka start.bat lagi.
  pause
  exit /b 1
)

echo Menjalankan Ruang Uang...

netstat -ano | findstr /C:":4173" | findstr "LISTENING" >nul
if not errorlevel 1 (
  echo Server sudah berjalan di http://localhost:4173
  echo Buka browser ke alamat tersebut.
  exit /b 0
)

node server.cjs
if errorlevel 1 (
  echo.
  echo Server gagal dijalankan. Periksa pesan error di atas.
  pause
)
