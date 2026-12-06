@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Die Wissensleiter
echo.
echo   Die Wissensleiter startet ...
echo   Dieses Fenster offen lassen. Beenden mit Strg+C.
echo.
if not exist node_modules (
  echo   Erster Start: Pakete werden installiert. Das dauert ein paar Minuten.
  call npm install
)
if not exist .env (
  echo   Keine .env gefunden - Vorlage wird kopiert.
  copy ".env.example" ".env" >nul
)
rem Browser erst oeffnen, wenn der Server bereit ist (explorer vermeidet verschachtelte Anfuehrungszeichen).
start "" /min cmd /c "timeout /t 5 >nul & explorer http://localhost:3000/teacher/"
call npm start
echo.
echo   Der Server wurde beendet.
pause
