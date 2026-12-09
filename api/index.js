/**
 * Einstiegspunkt für Vercel.
 *
 * Vercel startet keine Programme, die dauernd laufen – es ruft bei jeder
 * Anfrage diese Funktion auf. Sie reicht die Anfrage an dieselbe Express-App
 * weiter, die auch lokal läuft. Socket.IO fehlt hier bewusst: Eine Dauer-
 * verbindung überlebt den Aufruf nicht; die Geräte fragen stattdessen nach
 * (siehe public/shared/verbindung.js).
 */
import { createApp, vorbereiten } from '../server/app.js';

const app = createApp({ port: 443 });

export default async function handler(req, res) {
  try {
    await vorbereiten();
  } catch (err) {
    console.error('Start fehlgeschlagen:', err);
    res.statusCode = 503;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ fehler: 'Datenbank nicht erreichbar. Steht DATABASE_URL richtig?' }));
    return;
  }
  app(req, res);
}
