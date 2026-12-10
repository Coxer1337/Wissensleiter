// Regeln des Modus «Herausforderer» als reine Funktionen, ohne Timer und ohne
// Datenbank. Die Timer, das Speichern und das Verteilen an die Räume stehen in
// arenaloop.js - gleiche Trennung wie game.js und engine.js.
import { TOTAL_STEPS, blockOfStep, ARENA_PHASE_MS, ARENA_TIME_LIMITS } from './defaults.js';
import { pointsForStep } from './grading.js';

/** Die Phasen einer Runde. */
export const PHASE = {
  LOBBY: 'lobby',
  ROUND_INTRO: 'round_intro',
  QUESTION: 'question',
  LOCKED: 'locked',
  REVEAL_ARENA: 'reveal_arena',
  REVEAL_ANSWER: 'reveal_answer',
  FINALE: 'finale',
};

/** Rolle einer Person im Herausforderer-Spiel. */
export const ROLE = {
  SPIELER: 'spieler',      // im Spiel oder ausgeschieden
  WAHL: 'wahl',            // zu spät beigetreten oder ausgeschieden: muss wählen
  ZUSCHAUER: 'zuschauer',  // schaut zu, kann nicht antworten
  TRAINING: 'training',    // übt im selben Raum weiter
};

/** Phasen, die auch bei Tempo «manuell» von selbst weiterlaufen. */
export const AUTO_PHASES = [PHASE.QUESTION, PHASE.LOCKED];

const PHASE_ORDER = [
  PHASE.ROUND_INTRO,
  PHASE.QUESTION,
  PHASE.LOCKED,
  PHASE.REVEAL_ARENA,
  PHASE.REVEAL_ANSWER,
];

// ---------- Zustand ----------

/** Frischer Arena-Zustand. `plan` sind die 15 Frage-IDs, eine pro Stufe. */
export function createArenaState({ plan = [] } = {}) {
  return {
    phase: PHASE.LOBBY,
    step: 0,
    seq: 0,            // Zählnummer gegen doppelte Phasenwechsel (arenaloop.js)
    plan: [...plan],
    qid: null,
    order: [],
    startedAt: null,
    deadline: null,
    remainingMs: null,
    timeLimit: null,
    counts: null,
    allWrong: false,
    keepAll: false,
    finishedAt: null,
  };
}

/** Frischer Arena-Teil eines Spielstands. */
export function createArenaPlayer({ role = ROLE.SPIELER } = {}) {
  return {
    role,
    alive: role === ROLE.SPIELER,
    lockedIndex: null,
    lockedAt: null,
    lastCorrect: null,
    lastLocked: null,
    eliminatedAtStep: null,
    hidden: [],
    jokerUsed: false,
  };
}

/** Rolle für jemanden, der jetzt beitritt. Nach dem Start gibt es nur noch die Wahl. */
export function roleForJoin(gameStatus) {
  return gameStatus === 'lobby' ? ROLE.SPIELER : ROLE.WAHL;
}

// ---------- Abfragen ----------

/** Ist diese Person in der laufenden Runde dabei? */
export function isInGame(ap) {
  return Boolean(ap) && ap.role === ROLE.SPIELER && ap.alive === true;
}

/** Darf diese Person eine Antwort einloggen? */
export function mayLock(ap) {
  return isInGame(ap) && ap.lockedIndex === null;
}

export function inGamePlayers(players) {
  return players.filter((p) => isInGame(p.arena));
}

export function aliveCount(players) {
  return inGamePlayers(players).length;
}

export function lockedCount(players) {
  return inGamePlayers(players).filter((p) => p.arena.lockedIndex !== null).length;
}

/** Haben alle, die noch im Spiel sind, eingeloggt? Ohne Mitspielende: nein. */
export function allLockedIn(players) {
  const dabei = inGamePlayers(players);
  return dabei.length > 0 && dabei.every((p) => p.arena.lockedIndex !== null);
}

/** Alle, die das Spiel überlebt haben. */
export function survivors(players) {
  return inGamePlayers(players);
}

/** Wer in dieser Runde ausgeschieden ist, nach Stufe gruppiert. */
export function eliminationsByStep(players) {
  const byStep = new Map();
  for (const p of players) {
    const step = p.arena?.eliminatedAtStep;
    if (!step) continue;
    if (!byStep.has(step)) byStep.set(step, []);
    byStep.get(step).push(p.id);
  }
  return byStep;
}

// ---------- Fragen festlegen ----------

/**
 * Die Fragen des Spiels festlegen: pro Stufe eine, zufällig aus dem Pool.
 * Fehlt für eine Stufe eine Frage, steht an dieser Position `null` - das Spiel
 * endet dann nach der letzten vorhandenen Stufe (Entscheid 32).
 */
export function buildPlan({ pool = [], totalSteps = TOTAL_STEPS, rng = Math.random } = {}) {
  const plan = [];
  const used = new Set();
  for (let step = 1; step <= totalSteps; step += 1) {
    const frei = pool.filter((q) => q.step === step && !used.has(q.id));
    if (frei.length === 0) { plan.push(null); continue; }
    const q = frei[Math.floor(rng() * frei.length)];
    used.add(q.id);
    plan.push(q.id);
  }
  return plan;
}

/** Letzte Stufe, für die eine Frage vorhanden ist. */
export function lastPlayableStep(plan = []) {
  let last = 0;
  for (let i = 0; i < plan.length; i += 1) {
    if (!plan[i]) break;
    last = i + 1;
  }
  return last;
}

/** Frage-IDs, die für das Training gesperrt sind, solange das Spiel läuft. */
export function lockedQuestionIds(state) {
  return (state?.plan ?? []).filter(Boolean);
}

// ---------- Zeit ----------

/** Zeitlimit der Stufe in Sekunden, oder null ohne Timer. */
export function timeLimitFor(step, settings = {}) {
  if (settings.timerEnabled === false) return null;
  const limits = settings.timeLimits ?? ARENA_TIME_LIMITS;
  const limit = limits[blockOfStep(step)];
  return Number.isFinite(limit) && limit > 0 ? limit : null;
}

/** Dauer einer Phase in Millisekunden, oder null wenn sie auf den Knopf wartet. */
export function phaseDurationMs(phase, { settings = {}, step = 1 } = {}) {
  const ms = { ...ARENA_PHASE_MS, ...(settings.phaseMs ?? {}) };
  if (phase === PHASE.QUESTION) {
    const limit = timeLimitFor(step, settings);
    return limit ? limit * 1000 : null;
  }
  if (phase === PHASE.LOCKED) return ms.locked;
  if (settings.tempo === 'automatisch') {
    if (phase === PHASE.ROUND_INTRO) return ms.round_intro;
    if (phase === PHASE.REVEAL_ARENA) return ms.reveal_arena;
    if (phase === PHASE.REVEAL_ANSWER) return ms.reveal_answer;
  }
  return null;
}

// ---------- Phasenwechsel ----------

/**
 * Nächste Phase bestimmen. Reine Rechnung: gleiche Eingabe, gleiche Ausgabe.
 * @returns {{phase:string, step:number}}
 */
export function nextPhase(state, { players = [], settings = {} } = {}) {
  const plan = state.plan ?? [];
  const letzte = lastPlayableStep(plan);

  if (state.phase === PHASE.FINALE) return { phase: PHASE.FINALE, step: state.step };

  if (state.phase === PHASE.LOBBY) {
    if (letzte < 1) return { phase: PHASE.FINALE, step: 0 };
    return { phase: PHASE.ROUND_INTRO, step: 1 };
  }

  if (state.phase === PHASE.REVEAL_ANSWER) {
    // Niemand mehr im Spiel oder letzte Stufe gespielt: Finale.
    if (aliveCount(players) === 0) return { phase: PHASE.FINALE, step: state.step };
    if (state.step >= Math.min(letzte, TOTAL_STEPS)) return { phase: PHASE.FINALE, step: state.step };
    return { phase: PHASE.ROUND_INTRO, step: state.step + 1 };
  }

  const i = PHASE_ORDER.indexOf(state.phase);
  if (i < 0) return { phase: PHASE.ROUND_INTRO, step: Math.max(1, state.step) };
  return { phase: PHASE_ORDER[i + 1], step: state.step };
}

/**
 * Phase wirklich setzen. Füllt Frage, Frist und Zähler passend zur neuen Phase.
 */
export function enterPhase(state, { phase, step, players = [], settings = {}, now = Date.now() }) {
  const next = {
    ...state,
    phase,
    step,
    remainingMs: null,
    startedAt: now,
    deadline: null,
    timeLimit: null,
  };

  if (phase === PHASE.ROUND_INTRO) {
    next.qid = (state.plan ?? [])[step - 1] ?? null;
    next.order = [];
    next.counts = null;
    next.allWrong = false;
    next.keepAll = false;
  }
  if (phase === PHASE.QUESTION) {
    const limit = timeLimitFor(step, settings);
    next.timeLimit = limit;
    next.deadline = limit ? now + limit * 1000 : null;
  }
  if (phase === PHASE.FINALE) {
    next.qid = null;
    next.finishedAt = now;
  }

  const dauer = phaseDurationMs(phase, { settings, step });
  if (phase !== PHASE.QUESTION && dauer) next.deadline = now + dauer;
  return next;
}

/** Wartet diese Phase auf den Knopf «Weiter» der Lehrperson? */
export function waitsForTeacher(phase, settings = {}) {
  if (phase === PHASE.FINALE || phase === PHASE.LOBBY) return false;
  if (AUTO_PHASES.includes(phase)) return false;
  return settings.tempo !== 'automatisch';
}

// ---------- Antworten ----------

/** Antwort einloggen. Danach ist keine Änderung mehr möglich. */
export function lockAnswer(state, arenaPlayer, displayIndex, { now = Date.now() } = {}) {
  if (state.phase !== PHASE.QUESTION) {
    return { ok: false, reason: 'keine_offene_frage', arena: { ...arenaPlayer } };
  }
  if (!isInGame(arenaPlayer)) {
    return { ok: false, reason: 'nicht_im_spiel', arena: { ...arenaPlayer } };
  }
  if (arenaPlayer.lockedIndex !== null) {
    return { ok: false, reason: 'schon_eingeloggt', arena: { ...arenaPlayer } };
  }
  const idx = Number(displayIndex);
  if (!Number.isInteger(idx) || idx < 0 || idx > 3) {
    return { ok: false, reason: 'ungueltig', arena: { ...arenaPlayer } };
  }
  if ((arenaPlayer.hidden ?? []).includes(idx)) {
    return { ok: false, reason: 'weggestrichen', arena: { ...arenaPlayer } };
  }
  if (state.deadline && now > state.deadline) {
    return { ok: false, reason: 'zeit_abgelaufen', arena: { ...arenaPlayer } };
  }
  return { ok: true, arena: { ...arenaPlayer, lockedIndex: idx, lockedAt: now } };
}

/**
 * Runde auflösen: wer richtig hat, bleibt; wer falsch hat oder nicht eingeloggt
 * hat, scheidet aus. Haben alle falsch, bleiben alle im Spiel (einstellbar).
 */
export function resolveRound({ players = [], correctIndex, step, settings = {} }) {
  const allWrongStays = settings.allWrongStays !== false;
  const dabei = inGamePlayers(players);

  const bewertet = dabei.map((p) => ({
    id: p.id,
    locked: p.arena.lockedIndex !== null,
    correct: p.arena.lockedIndex === correctIndex,
  }));

  const correctCount = bewertet.filter((b) => b.correct).length;
  const wrongCount = bewertet.length - correctCount;
  const allWrong = bewertet.length > 0 && correctCount === 0;
  const keepAll = allWrong && allWrongStays;

  const updates = bewertet.map((b) => {
    const alt = dabei.find((p) => p.id === b.id).arena;
    const bleibt = b.correct || keepAll;
    return {
      id: b.id,
      arena: {
        ...alt,
        lastCorrect: b.correct,
        lastLocked: b.locked,
        alive: bleibt,
        eliminatedAtStep: bleibt ? null : step,
      },
    };
  });

  return {
    updates,
    correctCount,
    wrongCount,
    allWrong,
    keepAll,
    eliminatedIds: updates.filter((u) => !u.arena.alive).map((u) => u.id),
    counts: { correct: correctCount, wrong: wrongCount, total: bewertet.length, allWrong, keepAll },
  };
}

/** Vor jeder neuen Frage: Einloggung und Joker-Striche zurücksetzen. */
export function clearLocks(arenaPlayer) {
  return { ...arenaPlayer, lockedIndex: null, lockedAt: null, hidden: [] };
}

/** 50:50 im Herausforderer: einmal pro Spiel. */
export function useFifty(state, arenaPlayer, hidden, settings = {}) {
  if (settings.jokersEnabled === false) {
    return { ok: false, reason: 'joker_abgeschaltet', arena: { ...arenaPlayer } };
  }
  if (state.phase !== PHASE.QUESTION) {
    return { ok: false, reason: 'keine_offene_frage', arena: { ...arenaPlayer } };
  }
  if (!isInGame(arenaPlayer)) {
    return { ok: false, reason: 'nicht_im_spiel', arena: { ...arenaPlayer } };
  }
  if (arenaPlayer.jokerUsed) {
    return { ok: false, reason: 'joker_schon_benutzt', arena: { ...arenaPlayer } };
  }
  if (arenaPlayer.lockedIndex !== null) {
    return { ok: false, reason: 'schon_eingeloggt', arena: { ...arenaPlayer } };
  }
  return { ok: true, arena: { ...arenaPlayer, jokerUsed: true, hidden: [...hidden] } };
}

// ---------- Auswertung ----------

/**
 * Punkte im Herausforderer: die Punkte der letzten bestandenen Stufe, ohne
 * Rückfall auf Sicherheitsstufen (Entscheid 31).
 */
export function arenaResult(arenaPlayer, { finalStep = 0, ladder } = {}) {
  const ausgeschieden = Number.isFinite(arenaPlayer?.eliminatedAtStep) && arenaPlayer.eliminatedAtStep > 0;
  const completedStep = ausgeschieden ? arenaPlayer.eliminatedAtStep - 1 : finalStep;
  const geschafft = Math.max(0, completedStep);
  return {
    completedStep: geschafft,
    eliminatedAtStep: ausgeschieden ? arenaPlayer.eliminatedAtStep : null,
    survived: !ausgeschieden && arenaPlayer?.role === ROLE.SPIELER && arenaPlayer?.alive === true,
    rawPoints: pointsForStep(geschafft, ladder),
  };
}
