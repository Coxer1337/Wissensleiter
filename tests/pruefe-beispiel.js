import fs from 'node:fs';
import { validateSet } from '../server/schema.js';
const raw = fs.readFileSync(new URL('../data/beispiel.json', import.meta.url), 'utf8');
const res = validateSet(raw);
if (!res.ok) { console.error('FEHLER:'); res.errors.forEach((e) => console.error(' -', e)); process.exit(1); }
const perStep = {};
for (const q of res.data.questions) perStep[q.step] = (perStep[q.step] ?? 0) + 1;
console.log('Fragen:', res.data.questions.length);
console.log('pro Stufe:', JSON.stringify(perStep));
console.log('Lernziele:', res.data.learning_goals.map((g) => g.id).join(', '));
console.log('Warnungen:', res.warnings.length ? res.warnings : 'keine');
