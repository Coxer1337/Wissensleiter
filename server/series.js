// Auswahl der Fragen für eine Trainingsserie. Reine Funktionen, voll testbar.
//
// Vorrang (Anforderung Teil 2):
//   1. Fragen, die diese Person noch nie gesehen hat
//   2. Fragen, die sie früher falsch beantwortet hat
//   3. Fragen, die sie schon richtig beantwortet hat
// Ist der Vorrat einer Stufe erschöpft, wird innerhalb der dritten Gruppe
// gemischt neu begonnen.
import { TOTAL_STEPS } from './defaults.js';

/** Deterministisch mischbar: rng() liefert [0,1). */
function shuffle(array, rng = Math.random) {
  const out = [...array];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Frischer Verlauf einer Person.
 * `seen` sind alle je gesehenen Frage-IDs, `wrong` die je falsch beantworteten.
 */
export function createHistory() {
  return { seen: [], wrong: [] };
}

/** Verlauf nach einer Antwort nachführen. */
export function noteAnswer(history, qid, correct) {
  const seen = history.seen.includes(qid) ? history.seen : [...history.seen, qid];
  let wrong = [...history.wrong];
  if (!correct && !wrong.includes(qid)) wrong.push(qid);
  if (correct) wrong = wrong.filter((id) => id !== qid);
  return { seen, wrong };
}

/**
 * Die drei Vorrang-Gruppen einer Stufe, jede in sich gemischt.
 * @returns {Array} Fragen in der Reihenfolge, in der sie genommen werden sollen
 */
export function rankedForStep({ pool, step, history = createHistory(), excludeIds = [], rng = Math.random }) {
  const gesperrt = new Set(excludeIds);
  const gesehen = new Set(history.seen ?? []);
  const falsch = new Set(history.wrong ?? []);

  const kandidaten = pool.filter((q) => q.step === step && !gesperrt.has(q.id));
  const neu = kandidaten.filter((q) => !gesehen.has(q.id));
  const fehler = kandidaten.filter((q) => gesehen.has(q.id) && falsch.has(q.id));
  const richtig = kandidaten.filter((q) => gesehen.has(q.id) && !falsch.has(q.id));

  return [...shuffle(neu, rng), ...shuffle(fehler, rng), ...shuffle(richtig, rng)];
}

/**
 * Eine Frage für eine Stufe wählen.
 * @returns {{question:object|null, gruppe:'neu'|'falsch'|'wiederholung'|null}}
 */
export function pickForStep({ pool, step, history = createHistory(), excludeIds = [], rng = Math.random }) {
  const sortiert = rankedForStep({ pool, step, history, excludeIds, rng });
  const q = sortiert[0] ?? null;
  if (!q) return { question: null, gruppe: null };
  const gesehen = new Set(history.seen ?? []);
  const falsch = new Set(history.wrong ?? []);
  const gruppe = !gesehen.has(q.id) ? 'neu' : (falsch.has(q.id) ? 'falsch' : 'wiederholung');
  return { question: q, gruppe };
}

/**
 * Plan für eine ganze Serie: eine Frage pro Stufe 1..15.
 * Innerhalb einer Serie kommt keine Frage zweimal.
 * @returns {{plan:Array<string|null>, gruppen:Array<string|null>}}
 */
export function buildSeriesPlan({
  pool, history = createHistory(), excludeIds = [], totalSteps = TOTAL_STEPS, rng = Math.random,
}) {
  const plan = [];
  const gruppen = [];
  const inDieserSerie = new Set(excludeIds);
  for (let step = 1; step <= totalSteps; step += 1) {
    const { question, gruppe } = pickForStep({
      pool, step, history, excludeIds: [...inDieserSerie], rng,
    });
    if (question) inDieserSerie.add(question.id);
    plan.push(question?.id ?? null);
    gruppen.push(gruppe);
  }
  return { plan, gruppen };
}

/** Frischer Serien-Zähler. */
export function createSeriesState() {
  return {
    series: 1,
    plan: [],
    asked: [],          // Frage-IDs dieser Serie
    firstTry: {},       // step -> true/false (erster Versuch richtig?)
    log: [],            // abgeschlossene Serien
    sessionCorrect: 0,  // über alle Serien: beim ersten Versuch richtig
    sessionTotal: 0,    // über alle Serien: Stufen
  };
}

/** Erster Versuch einer Stufe festhalten. Spätere Versuche ändern nichts mehr. */
export function noteFirstTry(seriesState, step, correct) {
  if (Object.prototype.hasOwnProperty.call(seriesState.firstTry ?? {}, String(step))) return seriesState;
  return { ...seriesState, firstTry: { ...(seriesState.firstTry ?? {}), [String(step)]: Boolean(correct) } };
}

/** Beim ersten Versuch richtig beantwortete Stufen der laufenden Serie. */
export function firstTryCorrect(seriesState) {
  return Object.values(seriesState?.firstTry ?? {}).filter(Boolean).length;
}

/**
 * Serie abschliessen: Zusammenfassung bilden und die Zähler nachführen.
 * @returns {{seriesState:object, summary:object}}
 */
export function finishSeries(seriesState, { totalSteps = TOTAL_STEPS } = {}) {
  const richtig = firstTryCorrect(seriesState);
  const summary = {
    series: seriesState.series,
    correct: richtig,
    total: totalSteps,
    asked: (seriesState.asked ?? []).length,
  };
  return {
    seriesState: {
      ...seriesState,
      log: [...(seriesState.log ?? []), summary],
      sessionCorrect: (seriesState.sessionCorrect ?? 0) + richtig,
      sessionTotal: (seriesState.sessionTotal ?? 0) + totalSteps,
    },
    summary,
  };
}

/** Nächste Serie beginnen: Zähler weiter, Plan und erste Versuche zurücksetzen. */
export function startNextSeries(seriesState, plan = []) {
  return {
    ...seriesState,
    series: (seriesState.series ?? 1) + 1,
    plan: [...plan],
    asked: [],
    firstTry: {},
  };
}
