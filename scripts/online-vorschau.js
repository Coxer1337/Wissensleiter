/**
 * Den Internet-Betrieb auf dem eigenen Laptop anschauen.
 *
 *   node scripts/online-vorschau.js
 *
 * Startet dieselbe App wie Vercel: ohne Socket.IO, also ohne Dauerverbindung.
 * Die Geräte fragen stattdessen nach. Die Datenbank bleibt die lokale
 * SQLite-Datei, solange keine DATABASE_URL gesetzt ist – so lässt sich die
 * Bedienung prüfen, ohne eine Datenbank im Internet anzulegen.
 */
import '../server/env.js';
import http from 'node:http';
import { createApp, vorbereiten } from '../server/app.js';

const PORT = Number(process.env.PORT) || 3100;

const app = createApp({ port: PORT });

// Erst die Datenbank startklar machen, dann erst zuhoeren - sonst trifft die
// erste Anfrage auf leere Tabellen.
await vorbereiten();

http.createServer(app).listen(PORT, () => {
  const line = '='.repeat(64);
  console.log(`\n${line}`);
  console.log('   VORSCHAU INTERNET-BETRIEB (ohne Socket.IO)');
  console.log(line);
  console.log(`   Lehrerbereich  http://localhost:${PORT}/teacher/`);
  console.log(`   Zum Üben       http://localhost:${PORT}/play/`);
  console.log(line);
  console.log(`   Klassenpasswort: ${process.env.CLASS_PASSWORD ? 'gesetzt' : 'nicht gesetzt (CLASS_PASSWORD in .env)'}`);
  console.log('   Beenden mit Ctrl+C.\n');
});
