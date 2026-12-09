// Die Wissensleiter - lokaler Server für das Schulzimmer.
import './env.js';
import http from 'node:http';
import { Server as SocketServer } from 'socket.io';

import * as engine from './engine.js';
import { createApp, seedBeispiel } from './app.js';
import { attach } from './sockets.js';
import { lanIp, allLanIps } from './net.js';
import { teacherPassword } from './auth.js';
import { hasApiKey, DEFAULT_MODEL } from './generate.js';

const PORT = Number(process.env.PORT) || 3000;

const app = createApp({ port: PORT });
const server = http.createServer(app);
const io = new SocketServer(server, { cors: { origin: false } });
attach(io);

const seeded = seedBeispiel();

server.listen(PORT, '0.0.0.0', () => {
  const ip = lanIp();
  const line = '='.repeat(68);
  const pad = (s) => s.padEnd(15);
  console.log(`\n${line}`);
  console.log('   DIE WISSENSLEITER läuft');
  console.log(line);
  console.log(`   ${pad('Lehrerbereich')} http://localhost:${PORT}/teacher/`);
  console.log(`   ${pad('Beamer')} http://localhost:${PORT}/beamer/`);
  console.log(`   ${pad('Für die Handys')} http://${ip}:${PORT}/play/`);
  console.log(line);
  console.log(`   Passwort Lehrerbereich: ${teacherPassword()}  (ändern in .env)`);
  console.log(`   Fragengenerierung: ${hasApiKey() ? `automatisch möglich (${DEFAULT_MODEL})` : 'Weg B – Prompt kopieren (kein API-Schlüssel)'}`);
  if (seeded) console.log(`   Beispiel-Fragensatz geladen: «${seeded.title}» (${seeded.count} Fragen)`);
  if (allLanIps().length > 1) {
    console.log(`   Weitere Netzwerk-Adressen: ${allLanIps().map((a) => a.address).join(', ')}`);
  }
  console.log(`${line}\n`);
  console.log('   Windows: Beim ersten Start «Zugriff zulassen» für private Netzwerke anklicken.');
  console.log('   Beenden mit Ctrl+C.\n');
});

function stop() {
  console.log('\nWissensleiter wird beendet …');
  engine.shutdownTimers();
  io.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500);
}

process.on('SIGINT', stop);
process.on('SIGTERM', stop);
