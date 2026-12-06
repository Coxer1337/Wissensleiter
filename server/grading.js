// Punkte -> Note. Reine Funktionen, vollständig testbar.
import { DEFAULT_GRADE, DEFAULT_LADDER, DEFAULT_SAFETY_STEPS } from './defaults.js';

/** Rundet auf halbe Noten. 4.24 -> 4, 4.25 -> 4.5, 4.74 -> 4.5, 4.75 -> 5 */
export function roundToHalf(value) {
  return Math.round(value * 2) / 2;
}

/**
 * Punkte, die man hält, wenn man die Stufe `step` korrekt beantwortet hat.
 * step 0 bedeutet: noch keine Stufe geschafft -> 0 Punkte.
 */
export function pointsForStep(step, ladder = DEFAULT_LADDER) {
  if (!Number.isFinite(step) || step <= 0) return 0;
  const idx = Math.min(Math.round(step), ladder.length) - 1;
  return ladder[idx] ?? 0;
}

/**
 * Höchste Sicherheitsstufe, die mit `completedStep` geschafften Stufen erreicht ist.
 * Gibt 0 zurück, wenn noch keine Sicherheitsstufe erreicht wurde.
 */
export function lastSafetyStep(completedStep, safetySteps = DEFAULT_SAFETY_STEPS) {
  let best = 0;
  for (const s of safetySteps) {
    if (s <= completedStep && s > best) best = s;
  }
  return best;
}

/**
 * Punkte nach dem Ausscheiden: Rückfall auf die letzte Sicherheitsstufe.
 * Vor Stufe 5 sind das 0 Punkte.
 */
export function safetyPoints(completedStep, ladder = DEFAULT_LADDER, safetySteps = DEFAULT_SAFETY_STEPS) {
  return pointsForStep(lastSafetyStep(completedStep, safetySteps), ladder);
}

/** Abzug für benutzte Joker. */
export function jokerDeduction(jokersUsedCount, jokerCost = 2) {
  const count = Math.max(0, Number(jokersUsedCount) || 0);
  const cost = Math.max(0, Number(jokerCost) || 0);
  return count * cost;
}

/** Endpunkte = Rohpunkte minus Joker-Abzug, nie unter 0. */
export function finalPoints(rawPoints, jokersUsedCount = 0, jokerCost = 2) {
  return Math.max(0, (Number(rawPoints) || 0) - jokerDeduction(jokersUsedCount, jokerCost));
}

/** Note = base + span * punkte / max, gerundet auf halbe Noten, begrenzt auf [min, cap]. */
export function gradeFromPoints(points, gradeCfg = DEFAULT_GRADE) {
  const cfg = { ...DEFAULT_GRADE, ...(gradeCfg || {}) };
  const raw = cfg.base + (cfg.span * (Number(points) || 0)) / cfg.max;
  const rounded = roundToHalf(raw);
  return Math.min(cfg.cap, Math.max(cfg.min, rounded));
}

/** Komplette Auswertung eines Spielers. */
export function evaluatePlayer({
  completedStep = 0,
  eliminated = false,
  jokersUsedCount = 0,
  settings = {},
}) {
  const ladder = settings.ladder ?? DEFAULT_LADDER;
  const safetySteps = settings.safetySteps ?? DEFAULT_SAFETY_STEPS;
  const jokerCost = settings.jokerCost ?? 2;
  const raw = eliminated
    ? safetyPoints(completedStep, ladder, safetySteps)
    : pointsForStep(completedStep, ladder);
  const deduction = jokerDeduction(jokersUsedCount, jokerCost);
  const final = Math.max(0, raw - deduction);
  return {
    completedStep,
    rawPoints: raw,
    deduction,
    finalPoints: final,
    grade: gradeFromPoints(final, settings.grade),
  };
}

/** Note als Text mit einer Dezimalstelle, Schweizer Schreibweise. */
export function formatGrade(grade) {
  return Number(grade).toFixed(1).replace('.0', '.0');
}
