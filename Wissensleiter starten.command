#!/bin/bash
# Doppelklick-Starter für macOS. Gleiche Aufgabe wie «Wissensleiter starten.cmd» unter Windows.
cd "$(dirname "$0")" || exit 1

echo
echo "  Die Wissensleiter startet ..."
echo "  Dieses Fenster offen lassen. Beenden mit Ctrl+C."
echo

if ! command -v node >/dev/null 2>&1; then
  echo "  Node.js fehlt. Bitte die LTS-Version von https://nodejs.org installieren."
  echo
  read -r -p "  Mit der Eingabetaste schliessen."
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "  Erster Start: Pakete werden installiert. Das dauert ein paar Minuten."
  npm install || { echo "  npm install ist fehlgeschlagen."; read -r -p "  Mit der Eingabetaste schliessen."; exit 1; }
fi

if [ ! -f .env ]; then
  echo "  Keine .env gefunden - Vorlage wird kopiert."
  cp ".env.example" ".env"
fi

# Browser erst oeffnen, wenn der Server bereit ist.
( sleep 5; open "http://localhost:3000/teacher/" ) &

npm start

echo
echo "  Der Server wurde beendet."
read -r -p "  Mit der Eingabetaste schliessen."
