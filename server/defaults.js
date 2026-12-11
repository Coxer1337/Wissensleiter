// Standardwerte der Wissensleiter. Alles hier ist im Lehrerbereich anpassbar.

/** Punkte, die man nach korrekter Beantwortung der Stufe 1..15 hält. */
export const DEFAULT_LADDER = [12, 24, 36, 48, 60, 64, 68, 72, 76, 80, 84, 88, 92, 96, 100];

/** Sicherheitsstufen (golden markiert). */
export const DEFAULT_SAFETY_STEPS = [5, 10];

/** Blöcke: Stufen 1-5 = A, 6-10 = B, 11-15 = C. */
export const BLOCK_RANGES = { A: [1, 5], B: [6, 10], C: [11, 15] };

/** Zeitlimit pro Block in Sekunden. */
export const DEFAULT_TIME_LIMITS = { A: 40, B: 60, C: 90 };

/**
 * Zeitlimit pro Block im Modus «Herausforderer». Kürzer als im Lernstand, weil
 * alle gleichzeitig dieselbe Frage lösen und die Klasse zusammen wartet.
 */
export const ARENA_TIME_LIMITS = { A: 30, B: 45, C: 60 };

/** Dauer der Arena-Phasen in Millisekunden. */
/**
 * Wie lange eine Phase im Modus «Herausforderer» dauert.
 *
 * Die Runde läuft von selbst weiter: Lichter 5 s, Auflösung mit der richtigen
 * Antwort 5 s, Ankündigung «Es geht weiter mit Frage x» 5 s. Die Lehrperson
 * muss nichts drücken, kann mit «Weiter» aber jederzeit vorspulen oder mit
 * «Pause» anhalten, wenn sie etwas erklären will.
 */
export const ARENA_PHASE_MS = {
  round_intro: 5000,
  locked: 2500,
  reveal_arena: 5000,
  reveal_answer: 5000,
};

/** Notenformel: Note = base + span * punkte / max, gerundet auf halbe Noten. */
export const DEFAULT_GRADE = { base: 1, span: 5, max: 100, min: 1, cap: 6 };

/** Alle Joker. */
export const ALL_JOKERS = ['fifty', 'klasse', 'heft'];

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
    synchron: false,
    needsAvatar: false,
    endlessSeries: false,
    jokerTypes: [...ALL_JOKERS],
  },
  training: {
    key: 'training',
    label: 'Training',
    hint: 'Zum Üben: unbegrenzt Herzen, keine Joker-Abzüge, ausführliche Erklärungen, Serie nach Serie ohne Ende.',
    hearts: null,
    unlimitedHearts: true,
    allowCashOut: false,
    choiceOnLastHeart: false,
    choiceAlways: false,
    jokerCostApplies: false,
    countsForGrade: false,
    longExplanation: true,
    synchron: false,
    needsAvatar: false,
    endlessSeries: true,
    jokerTypes: [...ALL_JOKERS],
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
    synchron: false,
    needsAvatar: false,
    endlessSeries: false,
    jokerTypes: [...ALL_JOKERS],
  },
  herausforderer: {
    key: 'herausforderer',
    label: 'Herausforderer',
    hint: 'Alle lösen gleichzeitig dieselbe Frage. Wer falsch antwortet, scheidet aus. Spiel für die ganze Klasse, ohne Note.',
    hearts: 1,
    unlimitedHearts: false,
    allowCashOut: false,
    choiceOnLastHeart: false,
    choiceAlways: false,
    jokerCostApplies: false,
    countsForGrade: false,
    longExplanation: false,
    synchron: true,
    needsAvatar: true,
    endlessSeries: false,
    jokerTypes: ['fifty'],
  },
};

/** Vollständige Standard-Einstellungen eines Spiels. */
export function defaultSettings(mode = 'lernstand') {
  const m = MODES[mode] ?? MODES.lernstand;
  const basis = {
    mode: m.key,
    ladder: [...DEFAULT_LADDER],
    safetySteps: [...DEFAULT_SAFETY_STEPS],
    hearts: m.hearts,
    unlimitedHearts: m.unlimitedHearts,
    allowCashOut: m.allowCashOut,
    choiceOnLastHeart: m.choiceOnLastHeart,
    choiceAlways: m.choiceAlways,
    jokersEnabled: true,
    jokerTypes: [...m.jokerTypes],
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
    endlessSeries: m.endlessSeries,
  };
  if (!m.synchron) return basis;
  return {
    ...basis,
    timeLimits: { ...ARENA_TIME_LIMITS },
    phaseMs: { ...ARENA_PHASE_MS },
    tempo: 'automatisch',      // «automatisch» oder «manuell» (jede Phase auf Knopfdruck)
    allWrongStays: true,       // alle falsch -> niemand scheidet aus
    showDistribution: true,    // Verteilung A-D bei der Auflösung
    showEliminated: true,      // Ausgeschiedene klein und grau am Rand
  };
}

/** Block einer Stufe. */
export function blockOfStep(step) {
  if (step <= BLOCK_RANGES.A[1]) return 'A';
  if (step <= BLOCK_RANGES.B[1]) return 'B';
  return 'C';
}

export const TOTAL_STEPS = 15;

/**
 * Kuratierte Avatare für den Modus «Herausforderer»: Tiere, Fantasiewesen,
 * freundliche Gesichter und Gegenstände. Nichts mit Gewalt, Alkohol oder
 * zweideutiger Bedeutung.
 */
export const AVATAR_EMOJIS = [
  '🦊', '🐼', '🦁', '🐸', '🐙', '🦄', '🐲', '🤖',
  '👽', '🧙', '🦖', '🐧', '🦉', '🐯', '🐨', '🐵',
  '🦈', '🐝', '🐺', '🐢', '🦓', '🦒', '🐬', '🦔',
  '🦜', '🐘', '🐿️', '🦅', '🐳', '🦩', '🦕', '🐥',
  '🍕', '🌵', '⚽', '🎸', '🚀', '👑', '🎩', '🧩',
];

/** Trikotfarben der Büsten. */
export const AVATAR_COLORS = [
  { key: 'gold', label: 'Gold', hex: '#e8b923' },
  { key: 'rot', label: 'Rot', hex: '#d63b2f' },
  { key: 'blau', label: 'Blau', hex: '#2f6fd6' },
  { key: 'gruen', label: 'Grün', hex: '#19a463' },
  { key: 'violett', label: 'Violett', hex: '#8a4fd6' },
  { key: 'orange', label: 'Orange', hex: '#e07b1e' },
  { key: 'tuerkis', label: 'Türkis', hex: '#19a4a4' },
  { key: 'silber', label: 'Silber', hex: '#aab2d5' },
];

export const DEFAULT_AVATAR_COLOR = AVATAR_COLORS[0].key;

/**
 * Animierte Figuren für den Modus «Herausforderer».
 *
 * Zehn Modelle, zugelost, nicht wählbar – wie die Mii-Figuren auf der Wii.
 * Welche Figur jemand bekommt, hängt am Platz des Avatar-Emoji in der Liste
 * oben: Die ersten zehn Personen bekommen darum zehn verschiedene Figuren,
 * danach wiederholt es sich gleichmässig. Bei 25 Lernenden kommt jede Figur
 * zwei- bis dreimal vor – die Namen stehen darunter.
 *
 * Die Bilder liegen in public/figuren/ und sind freiwillig: Fehlt eines,
 * zeigt die Wissensleiter das Emoji.
 */
export const FIGUREN = [
  'fuchs', 'panda', 'loewe', 'frosch', 'eule',
  'roboter', 'drache', 'pinguin', 'astronaut', 'kaktus',
];

export function figurFuer(emoji) {
  const i = AVATAR_EMOJIS.indexOf(emoji);
  return FIGUREN[(i < 0 ? 0 : i) % FIGUREN.length];
}
