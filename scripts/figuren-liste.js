/**
 * Schreibt public/figuren/figuren.json aus dem, was im Ordner liegt.
 *
 *   npm run figuren
 *
 * Damit muss niemand von Hand eine Liste pflegen: Bild hineinlegen, Befehl
 * laufen lassen, fertig. Der Browser liest die Liste beim Laden der Seite.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../server/paths.js';

const ORDNER = path.join(ROOT, 'public', 'figuren');
const ERLAUBT = new Set(['.webp', '.png', '.gif', '.jpg', '.jpeg', '.avif']);

const FIGUREN = [
  'fuchs', 'panda', 'loewe', 'frosch', 'eule',
  'roboter', 'drache', 'pinguin', 'astronaut', 'kaktus',
];
const ZUSTAENDE = ['ruhe', 'denken', 'jubel', 'enttaeuschung', 'sieg'];

const dateien = fs.readdirSync(ORDNER)
  .filter((f) => ERLAUBT.has(path.extname(f).toLowerCase()))
  .sort();

fs.writeFileSync(path.join(ORDNER, 'figuren.json'), `${JSON.stringify({
  hinweis: 'Von «npm run figuren» geschrieben. Nicht von Hand ändern.',
  dateien,
}, null, 2)}\n`);

console.log(`${dateien.length} Bilder eingetragen.`);

// Kurze Rückmeldung, was fehlt - ohne Jammern, das ist kein Fehler.
const vorhanden = new Set(dateien.map((f) => f.replace(/\.[^.]+$/, '')));
const ohneBild = FIGUREN.filter((f) => !vorhanden.has(f));
if (ohneBild.length) {
  console.log(`Noch als Emoji unterwegs: ${ohneBild.join(', ')}`);
} else {
  console.log('Alle zehn Figuren haben ein Standbild.');
}

const extras = [...vorhanden].filter((n) => n.includes('-'));
if (extras.length) console.log(`Eigene Bilder für einzelne Zustände: ${extras.join(', ')}`);
const unbekannt = [...vorhanden].filter((n) => {
  const [figur, zustand] = n.split('-');
  return !FIGUREN.includes(figur) || (zustand && !ZUSTAENDE.includes(zustand));
});
if (unbekannt.length) {
  console.log(`Diese Namen kennt die Wissensleiter nicht und zeigt sie nie: ${unbekannt.join(', ')}`);
}
