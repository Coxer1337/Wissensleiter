// Standardwerte der Wissensleiter. Alles hier ist im Lehrerbereich anpassbar.

/** Punkte, die man nach korrekter Beantwortung der Stufe 1..15 hält. */
export const DEFAULT_LADDER = [12, 24, 36, 48, 60, 64, 68, 72, 76, 80, 84, 88, 92, 96, 100];

/** Sicherheitsstufen (golden markiert). */
export const DEFAULT_SAFETY_STEPS = [5, 10];

/** Blöcke: Stufen 1-5 = A, 6-10 = B, 11-15 = C. */
export const BLOCK_RANGES = { A: [1, 5], B: [6, 10], C: [11, 15] };

/** Zeitlimit pro Block in Sekunden. */
export const DEFAULT_TIME_LIMITS = { A: 40, B: 60, C: 90 };

/** Notenformel: Note = base + span * punkte / max, gerundet auf halbe Noten. */
export const DEFAULT_GRADE = { base: 1, span: 5, max: 100, min: 1, cap: 6 };

export const MODES = {
  lernstand: {
    key: 'lernstand',
    label: 'Lernstand',
    hint: 'Standardmodus für die Note: 3 Herzen, Ersatzfragen, Joker mit Abzug.',
    hearts: 3,
    unlimitedHearts: false,
    allowCashOut: true,
    choiceOnLastHeart: true,
    choiceAlways: false,
    jokerCostApplies: true,
    countsForGrade: true,
    longExplanation: false,
  },
  training: {
    key: 'training',
    label: 'Training',
    hint: 'Zum Üben: unbegrenzt Herzen, keine Joker-Abzüge, ausführliche Erklärungen.',
    hearts: null,
    unlimitedHearts: true,
    allowCashOut: false,
    choiceOnLastHeart: false,
    choiceAlways: false,
    jokerCostApplies: false,
    countsForGrade: false,
    longExplanation: true,
  },
  klassisch: {
    key: 'klassisch',
    label: 'Klassisch',
    hint: 'Zum Spass: eine falsche Antwort beendet das Spiel, Rückfall auf die Sicherheitsstufe. Nicht für Noten gedacht.',
    hearts: 1,
    unlimitedHearts: false,
    allowCashOut: true,
    choiceOnLastHeart: true,
    choiceAlways: true,
    jokerCostApplies: false,
    countsForGrade: false,
    longExplanation: false,
  },
};

/** Vollständige Standard-Einstellungen eines Spiels. */
export function defaultSettings(mode = 'lernstand') {
  const m = MODES[mode] ?? MODES.lernstand;
  return {
    mode: m.key,
    ladder: [...DEFAULT_LADDER],
    safetySteps: [...DEFAULT_SAFETY_STEPS],
    hearts: m.hearts,
    unlimitedHearts: m.unlimitedHearts,
    allowCashOut: m.allowCashOut,
    choiceOnLastHeart: m.choiceOnLastHeart,
    choiceAlways: m.choiceAlways,
    jokersEnabled: true,
    jokerCost: m.jokerCostApplies ? 2 : 0,
    timerEnabled: true,
    timeLimits: { ...DEFAULT_TIME_LIMITS },
    showGrade: false,
    countsForGrade: m.countsForGrade,
    longExplanation: m.longExplanation,
    showHardestQuestion: false,
    soundOnBeamer: true,
    grade: { ...DEFAULT_GRADE },
    minQuestionsPerStep: 3,
  };
}

/** Block einer Stufe. */
export function blockOfStep(step) {
  if (step <= BLOCK_RANGES.A[1]) return 'A';
  if (step <= BLOCK_RANGES.B[1]) return 'B';
  return 'C';
}

export const TOTAL_STEPS = 15;
