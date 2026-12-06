// Prüfung des Fragen-JSON mit zod. Fehler werden auf Deutsch zurückgegeben.
import { z } from 'zod';
import { TOTAL_STEPS, blockOfStep } from './defaults.js';

const answerSchema = z.object({
  text: z.string().trim().min(1, 'Antworttext fehlt'),
  correct: z.boolean(),
});

const questionSchema = z.object({
  id: z.string().trim().min(1).optional(),
  step: z.number().int().min(1).max(TOTAL_STEPS),
  block: z.enum(['A', 'B', 'C']).optional(),
  question: z.string().trim().min(5, 'Frage ist zu kurz'),
  answers: z.array(answerSchema).length(4, 'Es braucht genau 4 Antworten'),
  explanation: z.string().trim().default(''),
  hint: z.string().trim().default(''),
  learning_goal: z.string().trim().nullable().optional(),
  source: z.string().trim().default(''),
}).refine((q) => q.answers.filter((a) => a.correct).length === 1, {
  message: 'Genau eine Antwort muss richtig sein',
  path: ['answers'],
});

const goalSchema = z.object({
  id: z.string().trim().min(1),
  text: z.string().trim().min(1),
});

export const setSchema = z.object({
  set_title: z.string().trim().min(1, 'Titel fehlt'),
  subject: z.string().trim().default(''),
  level: z.string().trim().default(''),
  learning_goals: z.array(goalSchema).default([]),
  questions: z.array(questionSchema).min(1, 'Es braucht mindestens eine Frage'),
});

/** Zod-Fehler in lesbare deutsche Meldungen umwandeln. */
export function readableIssues(error) {
  return error.issues.map((i) => {
    const path = i.path.join('.');
    const where = path ? `bei «${path}»` : '';
    return `${where} ${i.message}`.trim();
  });
}

/**
 * JSON prüfen und normalisieren.
 * @returns {{ok:true, data:object, warnings:string[]} | {ok:false, errors:string[]}}
 */
export function validateSet(input, { minPerStep = 3 } = {}) {
  let raw = input;
  if (typeof input === 'string') {
    const cleaned = stripCodeFences(input);
    try {
      raw = JSON.parse(cleaned);
    } catch (err) {
      return { ok: false, errors: [`Das ist kein gültiges JSON: ${err.message}`] };
    }
  }
  const parsed = setSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, errors: readableIssues(parsed.error) };
  }
  const data = parsed.data;

  // IDs ergänzen und Blöcke aus der Stufe ableiten.
  const used = new Set();
  data.questions = data.questions.map((q, i) => {
    let id = q.id && !used.has(q.id) ? q.id : `q-${String(i + 1).padStart(3, '0')}`;
    while (used.has(id)) id = `${id}x`;
    used.add(id);
    return { ...q, id, block: q.block ?? blockOfStep(q.step) };
  });

  return { ok: true, data, warnings: warningsFor(data, { minPerStep }) };
}

/** Warnungen für den Fragen-Editor: zu wenige Fragen, Doppelte, fehlende Lernziele. */
export function warningsFor(data, { minPerStep = 3 } = {}) {
  const warnings = [];
  const perStep = new Map();
  for (const q of data.questions) perStep.set(q.step, (perStep.get(q.step) ?? 0) + 1);
  for (let s = 1; s <= TOTAL_STEPS; s += 1) {
    const n = perStep.get(s) ?? 0;
    if (n === 0) warnings.push(`Stufe ${s}: keine Frage vorhanden.`);
    else if (n < minPerStep) warnings.push(`Stufe ${s}: nur ${n} Frage(n), empfohlen sind ${minPerStep}.`);
  }

  // Doppelte Fragen (gleicher Anfang, grob normalisiert)
  const seen = new Map();
  for (const q of data.questions) {
    const key = q.question.toLowerCase().replace(/[^a-zäöüß0-9 ]/g, '').replace(/\s+/g, ' ').slice(0, 60);
    if (seen.has(key)) warnings.push(`Fragen «${seen.get(key)}» und «${q.id}» wirken doppelt.`);
    else seen.set(key, q.id);
  }

  const goalIds = new Set(data.learning_goals.map((g) => g.id));
  if (goalIds.size > 0) {
    for (const q of data.questions) {
      if (q.learning_goal && !goalIds.has(q.learning_goal)) {
        warnings.push(`Frage «${q.id}»: Lernziel «${q.learning_goal}» steht nicht in der Lernziel-Liste.`);
      }
    }
    const without = data.questions.filter((q) => !q.learning_goal).length;
    if (without > 0) warnings.push(`${without} Frage(n) ohne Lernziel.`);
  }

  // Längenregeln aus der Generierungsanweisung
  for (const q of data.questions) {
    if (q.question.split(/\s+/).length > 25) warnings.push(`Frage «${q.id}» ist länger als 25 Wörter.`);
    for (const a of q.answers) {
      if (a.text.split(/\s+/).length > 12) warnings.push(`Frage «${q.id}»: eine Antwort ist länger als 12 Wörter.`);
    }
    if (!q.explanation) warnings.push(`Frage «${q.id}» hat keine Erklärung.`);
    if (!q.hint) warnings.push(`Frage «${q.id}» hat keinen Heft-Joker-Hinweis.`);
  }
  return warnings;
}

/** Entfernt ```json ... ``` um eine kopierte Antwort herum. */
export function stripCodeFences(text) {
  const t = String(text).trim();
  const fence = t.match(/^```[a-zA-Z]*\s*([\s\S]*?)\s*```$/);
  if (fence) return fence[1];
  // Falls Text davor oder danach steht: erstes { bis letztes }
  const first = t.indexOf('{');
  const last = t.lastIndexOf('}');
  if (first > 0 && last > first) return t.slice(first, last + 1);
  return t;
}
