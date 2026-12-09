// Spiellogik der Wissensleiter als reine Funktionen. Der Server ist die Wahrheit.
import { TOTAL_STEPS, blockOfStep, defaultSettings } from './defaults.js';
import { pointsForStep, safetyPoints } from './grading.js';

export const STATUS = {
  WARTEN: 'warten',            // im Lobby, Spiel noch nicht gestartet
  WAHL: 'wahl',                // "Weiterspielen oder Aussteigen?"
  FRAGE: 'frage',              // Frage läuft
  RUECKMELDUNG: 'rueckmeldung',// Antwort aufgelöst, wartet auf "Weiter"
  SERIE: 'serie',              // Training: Zusammenfassung zwischen zwei Serien
  AUSGESTIEGEN: 'ausgestiegen',
  AUSGESCHIEDEN: 'ausgeschieden',
  FERTIG: 'fertig',
};

export const JOKER_TYPES = ['fifty', 'klasse', 'heft'];

export const ENDED_STATUSES = [STATUS.AUSGESTIEGEN, STATUS.AUSGESCHIEDEN, STATUS.FERTIG];

export function isEnded(state) {
  return ENDED_STATUSES.includes(state.status);
}

/** Frischer Spielstand. */
export function createPlayerState(settings = defaultSettings()) {
  return {
    step: 1,
    completedStep: 0,
    hearts: settings.unlimitedHearts ? null : (settings.hearts ?? 3),
    jokers: { fifty: false, klasse: false, heft: false },
    jokersUsedCount: 0,
    status: STATUS.WARTEN,
    seenQuestionIds: [],
    substitutions: 0,
    fallbackQuestions: 0,
  };
}

/** Punkte, die aktuell gesichert sind. */
export function heldPoints(state, settings) {
  return pointsForStep(state.completedStep, settings.ladder);
}

/** Muss vor der nächsten Frage die Wahl "Weiterspielen / Aussteigen" erscheinen? */
export function needsChoice(state, settings) {
  if (!settings.allowCashOut) return false;
  if (isEnded(state)) return false;
  if (settings.choiceAlways) return true;
  if (settings.choiceOnLastHeart && state.hearts !== null && state.hearts <= 1) return true;
  return false;
}

/** Zeitlimit der aktuellen Stufe in Sekunden, oder null wenn ohne Timer. */
export function timeLimitFor(step, settings) {
  if (!settings.timerEnabled) return null;
  const limit = settings.timeLimits?.[blockOfStep(step)];
  return Number.isFinite(limit) && limit > 0 ? limit : null;
}

/** Nächster Zustand nach der Wahl "Weiterspielen" bzw. nach einer Rueckmeldung. */
export function toNextPhase(state, settings) {
  if (isEnded(state)) return { ...state };
  if (needsChoice(state, settings)) return { ...state, status: STATUS.WAHL };
  return { ...state, status: STATUS.FRAGE };
}

/** Spieler steigt aus und behält die aktuellen Punkte. */
export function applyCashOut(state, settings) {
  if (isEnded(state)) return { state: { ...state }, outcome: { ignored: true } };
  if (!settings.allowCashOut) return { state: { ...state }, outcome: { ignored: true, reason: 'nicht_erlaubt' } };
  const next = { ...state, status: STATUS.AUSGESTIEGEN };
  return {
    state: next,
    outcome: {
      cashedOut: true,
      completedStep: next.completedStep,
      points: pointsForStep(next.completedStep, settings.ladder),
    },
  };
}

/**
 * Antwort verarbeiten.
 * @param {object} state Spielstand
 * @param {{correct:boolean, timedOut?:boolean}} answer
 * @param {object} settings
 */
export function applyAnswer(state, answer, settings) {
  if (state.status !== STATUS.FRAGE) {
    return { state: { ...state }, outcome: { ignored: true, reason: 'keine_offene_frage' } };
  }
  const timedOut = Boolean(answer?.timedOut);
  const correct = Boolean(answer?.correct) && !timedOut;
  const step = state.step;

  if (correct) {
    const completedStep = step;
    const points = pointsForStep(completedStep, settings.ladder);
    const finished = completedStep >= TOTAL_STEPS;
    const next = {
      ...state,
      completedStep,
      step: finished ? completedStep : completedStep + 1,
      status: finished ? STATUS.FERTIG : STATUS.RUECKMELDUNG,
    };
    return {
      state: next,
      outcome: {
        correct: true,
        timedOut: false,
        advanced: true,
        completedStep,
        points,
        finished,
        reachedSafety: (settings.safetySteps ?? []).includes(completedStep),
        heartLost: false,
        eliminated: false,
      },
    };
  }

  // Falsch oder Zeit abgelaufen
  const unlimited = state.hearts === null;
  const heartsLeft = unlimited ? null : state.hearts - 1;
  const eliminated = !unlimited && heartsLeft <= 0;

  if (eliminated) {
    const next = {
      ...state,
      hearts: 0,
      status: STATUS.AUSGESCHIEDEN,
    };
    return {
      state: next,
      outcome: {
        correct: false,
        timedOut,
        heartLost: true,
        eliminated: true,
        completedStep: state.completedStep,
        points: safetyPoints(state.completedStep, settings.ladder, settings.safetySteps),
        fellBackTo: state.completedStep,
      },
    };
  }

  const next = {
    ...state,
    hearts: heartsLeft,
    substitutions: state.substitutions + 1,
    status: STATUS.RUECKMELDUNG,
  };
  return {
    state: next,
    outcome: {
      correct: false,
      timedOut,
      heartLost: !unlimited,
      eliminated: false,
      replacement: true,
      completedStep: state.completedStep,
      points: pointsForStep(state.completedStep, settings.ladder),
    },
  };
}

/** Joker einsetzen. */
export function applyJoker(state, type, settings, context = {}) {
  if (!JOKER_TYPES.includes(type)) {
    return { state: { ...state }, ok: false, reason: 'unbekannter_joker' };
  }
  if (!settings.jokersEnabled) {
    return { state: { ...state }, ok: false, reason: 'joker_abgeschaltet' };
  }
  if (state.status !== STATUS.FRAGE) {
    return { state: { ...state }, ok: false, reason: 'keine_offene_frage' };
  }
  if (state.jokers[type]) {
    return { state: { ...state }, ok: false, reason: 'joker_schon_benutzt' };
  }
  // Klassen-Joker braucht mindestens 3 Stimmen, sonst wird er nicht verbraucht.
  if (type === 'klasse' && (context.voteCount ?? 0) < 3) {
    return { state: { ...state }, ok: false, reason: 'zu_wenige_stimmen' };
  }
  if (type === 'heft' && !context.hasHint) {
    return { state: { ...state }, ok: false, reason: 'kein_hinweis_vorhanden' };
  }
  const next = {
    ...state,
    jokers: { ...state.jokers, [type]: true },
    jokersUsedCount: state.jokersUsedCount + 1,
  };
  return { state: next, ok: true };
}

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
 * Zufällige Frage der Stufe wählen.
 * Ist der Pool der Stufe erschöpft, wird eine Frage der nächstniedrigeren Stufe genommen
 * und das im Protokoll vermerkt (fallback). Erst wenn gar nichts mehr frei ist, wird
 * eine bereits gesehene Frage wiederholt (repeated).
 */
export function pickQuestion({ pool, step, seenIds = [], rng = Math.random }) {
  const seen = new Set(seenIds);
  const freeAt = (s) => pool.filter((q) => q.step === s && !seen.has(q.id));

  let candidates = freeAt(step);
  if (candidates.length > 0) {
    return { question: shuffle(candidates, rng)[0], fromStep: step, fallback: false, repeated: false };
  }
  for (let s = step - 1; s >= 1; s -= 1) {
    candidates = freeAt(s);
    if (candidates.length > 0) {
      return { question: shuffle(candidates, rng)[0], fromStep: s, fallback: true, repeated: false };
    }
  }
  for (let s = step + 1; s <= TOTAL_STEPS; s += 1) {
    candidates = freeAt(s);
    if (candidates.length > 0) {
      return { question: shuffle(candidates, rng)[0], fromStep: s, fallback: true, repeated: false };
    }
  }
  // Nichts Freies mehr: bereits gesehene Frage der Stufe wiederholen.
  const anyAtStep = pool.filter((q) => q.step === step);
  const any = anyAtStep.length > 0 ? anyAtStep : pool;
  if (any.length === 0) return { question: null, fromStep: null, fallback: false, repeated: false };
  const q = shuffle(any, rng)[0];
  return { question: q, fromStep: q.step, fallback: q.step !== step, repeated: true };
}

/** Reihenfolge der Antworten A-D mischen. Liefert Original-Indizes. */
export function buildAnswerOrder(question, rng = Math.random) {
  return shuffle(question.answers.map((_, i) => i), rng);
}

/** Index der richtigen Antwort in der gemischten Anzeige. */
export function correctDisplayIndex(question, order) {
  const originalCorrect = question.answers.findIndex((a) => a.correct);
  return order.indexOf(originalCorrect);
}

/** 50:50 - zwei falsche Antworten (Anzeige-Indizes) ausblenden. */
export function fiftyFiftyHidden(question, order, rng = Math.random) {
  const correctIdx = correctDisplayIndex(question, order);
  const wrong = order.map((_, displayIdx) => displayIdx).filter((i) => i !== correctIdx);
  return shuffle(wrong, rng).slice(0, 2).sort((a, b) => a - b);
}

/** Stimmenverteilung der Mitspielenden auf die eigene Anzeigereihenfolge umrechnen. */
export function mapVotesToDisplay(votesByOriginalIndex, order) {
  return order.map((originalIdx) => votesByOriginalIndex[originalIdx] ?? 0);
}

/** Was der Spieler sehen darf. Nie die Information, welche Antwort richtig ist. */
export function publicPlayerState(state, settings) {
  return {
    step: state.step,
    completedStep: state.completedStep,
    hearts: state.hearts,
    unlimitedHearts: state.hearts === null,
    jokers: { ...state.jokers },
    jokersUsedCount: state.jokersUsedCount,
    jokersEnabled: settings.jokersEnabled,
    status: state.status,
    points: heldPoints(state, settings),
    nextPoints: pointsForStep(state.step, settings.ladder),
    ladder: settings.ladder,
    safetySteps: settings.safetySteps,
    block: blockOfStep(state.step),
    totalSteps: TOTAL_STEPS,
    allowCashOut: settings.allowCashOut,
  };
}
