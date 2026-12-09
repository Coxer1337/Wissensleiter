/**
 * Die Express-App – ohne Server, ohne Socket.IO.
 *
 * Zwei Betriebsarten nutzen sie:
 *  - server/index.js  startet sie lokal mit Socket.IO und einem eigenen Port
 *  - api/index.js     reicht sie auf Vercel an die Serverless-Funktion weiter
 *
 * Alles, was beide gemeinsam haben, steht deshalb hier.
 */
import './env.js';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';

import { ROOT, PUBLIC_DIR } from './paths.js';
import * as db from './db.js';
import { createApi } from './routes/api.js';
import { validateSet } from './schema.js';

let vorbereitet = null;

/**
 * Datenbank startklar machen: Tabellen anlegen und - falls noch leer - den
 * Beispielsatz laden. Auf SQLite sind die ersten Schritte wirkungslose
 * Platzhalter, auf Postgres sind sie noetig. Laeuft nur einmal pro Programm.
 */
export function vorbereiten() {
  if (!vorbereitet) {
    vorbereitet = (async () => {
      await db.schemaSicherstellen();
      await db.laden({ uebersicht: true });
      const neu = seedBeispiel();
      if (neu) {
        await db.sichern();
        console.log(`Beispiel-Fragensatz geladen: ${neu.title}`);
      }
      return neu;
    })().catch((err) => {
      vorbereitet = null;        // beim naechsten Aufruf noch einmal versuchen
      throw err;
    });
  }
  return vorbereitet;
}

/**
 * Beim ersten Start den Beispiel-Fragensatz laden, damit man sofort spielen kann.
 * Gibt es schon Fragensätze, passiert nichts.
 */
export function seedBeispiel() {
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

export function createApp({ port }) {
  const app = express();
  app.disable('x-powered-by');

  app.use('/api', createApi({ port }));

  // Statische Dateien, alles aus dem eigenen Ordner, kein CDN.
  app.use(express.static(PUBLIC_DIR, { extensions: ['html'] }));
  app.get('/', (_req, res) => res.redirect('/teacher/'));
  app.get('/play', (_req, res) => res.redirect('/play/'));
  app.get('/teacher', (_req, res) => res.redirect('/teacher/'));
  app.get('/beamer', (_req, res) => res.redirect('/beamer/'));

  app.use((req, res) => {
    if (req.path.startsWith('/api')) res.status(404).json({ fehler: 'Unbekannte Schnittstelle.' });
    else res.status(404).send('Seite nicht gefunden. Zum Lehrerbereich: /teacher/');
  });

  return app;
}
