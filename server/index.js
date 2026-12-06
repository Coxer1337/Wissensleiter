// Die Wissensleiter - lokaler Server für das Schulzimmer.
import './env.js';
import { ROOT, PUBLIC_DIR } from './paths.js';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { Server as SocketServer } from 'socket.io';

import * as db from './db.js';
import * as engine from './engine.js';
import { createApi } from './routes/api.js';
import { attach } from './sockets.js';
import { validateSet } from './schema.js';
import { lanIp, allLanIps } from './net.js';
import { teacherPassword } from './auth.js';
import { hasApiKey, DEFAULT_MODEL } from './generate.js';

const PORT = Number(process.env.PORT) || 3000;

/** Beim ersten Start den Beispiel-Fragensatz laden, damit man sofort spielen kann. */
function seedBeispiel() {
  if (db.listSets().length > 0) return null;
  const file = path.join(ROOT, 'data', 'beispiel.json');
  if (!fs.existsSync(file)) return null;
  const result = validateSet(fs.readFileSync(file, 'utf8'));
  if (!result.ok) {
    console.warn('Beispiel-Fragensatz konnte nicht geladen werden:', result.errors.join('; '));
    return null;
  }
  const setId = db.createSet({
    title: result.data.set_title,
    subject: result.data.subject,
    level: result.data.level,
    learningGoals: result.data.learning_goals,
  });
  db.replaceQuestions(setId, result.data.questions);
  return { setId, title: result.data.set_title, count: result.data.questions.length };
}

const app = express();
app.disable('x-powered-by');

app.use('/api', createApi({ port: PORT }));

// Statische Dateien, alles lokal, kein CDN.
app.use(express.static(PUBLIC_DIR, { extensions: ['html'] }));
app.get('/', (_req, res) => res.redirect('/teacher/'));
app.get('/play', (_req, res) => res.redirect('/play/'));
app.get('/teacher', (_req, res) => res.redirect('/teacher/'));
app.get('/beamer', (_req, res) => res.redirect('/beamer/'));

app.use((req, res) => {
  if (req.path.startsWith('/api')) res.status(404).json({ fehler: 'Unbekannte Schnittstelle.' });
  else res.status(404).send('Seite nicht gefunden. Zum Lehrerbereich: /teacher/');
});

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
