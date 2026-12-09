// Laufende Spiele: Zustand, Server-Timer, Joker, Protokoll.
// Die eigentlichen Regeln stehen in game.js, die Noten in grading.js.
import crypto from 'node:crypto';
import * as db from './db.js';
import * as G from './game.js';
import * as A from './arena.js';
import * as S from './series.js';
import * as arenaloop from './arenaloop.js';
import { TOTAL_STEPS, blockOfStep, defaultSettings, MODES } from './defaults.js';
import { evaluatePlayer, pointsForStep } from './grading.js';
import {
  bus, pool, invalidatePool, questionById, settingsOf, isSynchron,
  emitPlayer, emitGame, emitArena,
} from './runtime.js';

export { bus, invalidatePool };

const timers = new Map();        // playerId -> Timeout (Frage-Frist)
const seriesTimers = new Map();  // playerId -> Timeout (Pause zwischen zwei Serien)
const questionStart = new Map(); // playerId -> ms (für die Zeitmessung)

// ---------- Hilfen ----------

/** Übt diese Person (eigener Modus «Training» oder Training im Herausforderer-Spiel)? */
function isTrainingPlayer(g, p) {
  return g.mode === 'training' || p?.state?.arena?.role === A.ROLE.TRAINING;
}

/**
 * Einstellungen für eine einzelne Person. Im Herausforderer-Spiel gelten für
 * Übende die Trainingsregeln, aber die Zeiten des Spiels.
 */
function settingsForPlayer(g, p) {
  const basis = settingsOf(g);
  if (!isSynchron(g) || p?.state?.arena?.role !== A.ROLE.TRAINING) return basis;
  return {
    ...defaultSettings('training'),
    mode: 'training',
    ladder: basis.ladder,
    safetySteps: basis.safetySteps,
    timerEnabled: basis.timerEnabled,
    timeLimits: basis.timeLimits,
    grade: basis.grade,
    jokersEnabled: basis.jokersEnabled,
  };
}

function clearSeriesTimer(playerId) {
  const t = seriesTimers.get(playerId);
  if (t) clearTimeout(t);
  seriesTimers.delete(playerId);
}

function newCode() {
  for (let i = 0; i < 500; i += 1) {
    const code = String(1000 + Math.floor(Math.random() * 9000));
    if (!db.getGameByCode(code)) return code;
  }
  throw new Error('Kein freier Spielcode gefunden.');
}

export function game(gameId) {
  return db.hydrateGame(db.getGameRow(gameId));
}

export function gameByCode(code) {
  return db.hydrateGame(db.getGameByCode(code));
}

function clearTimer(playerId) {
  const t = timers.get(playerId);
  if (t) clearTimeout(t);
  timers.delete(playerId);
}

function armTimer(playerId, deadline) {
  clearTimer(playerId);
  if (!deadline) return;
  const delay = Math.max(0, deadline - Date.now());
  timers.set(playerId, setTimeout(() => {
    timers.delete(playerId);
    try { resolveTimeout(playerId); } catch (err) { console.error('Timer-Fehler:', err); }
  }, delay));
}

// ---------- Spiel anlegen und steuern ----------

export function createGame({ setId, mode = 'lernstand', settings = {}, classList = null }) {
  const full = db.getFullSet(setId);
  if (!full) throw new Error('Fragensatz nicht gefunden.');
  const merged = { ...defaultSettings(mode), ...settings, mode };
  const code = newCode();
  const id = db.createGame({ code, setId, mode, settings: merged, classList });
  db.logEvent({ gameId: id, type: 'spiel_erstellt', payload: { setId, mode } });
  return game(id);
}

export function updateSettings(gameId, patch) {
  const g = game(gameId);
  if (!g) throw new Error('Spiel nicht gefunden.');
  const merged = { ...settingsOf(g), ...patch };
  db.updateGameSettings(gameId, merged);
  emitGame(gameId);
  return merged;
}

export function startGame(gameId) {
  const g = game(gameId);
  if (!g) throw new Error('Spiel nicht gefunden.');
  if (isSynchron(g)) {
    arenaloop.start(gameId);
    emitGame(gameId);
    return game(gameId);
  }
  db.setGameStatus(gameId, 'playing');
  db.logEvent({ gameId, type: 'spiel_gestartet' });
  for (const p of db.listPlayers(gameId)) {
    if (p.state.status === G.STATUS.WARTEN) beginPlayer(p.id);
  }
  emitGame(gameId);
  return game(gameId);
}

export function pauseGame(gameId) {
  const g = game(gameId);
  if (!g || g.status !== 'playing') return game(gameId);
  db.setGameStatus(gameId, 'paused');
  if (isSynchron(g)) {
    arenaloop.pause(gameId);
    db.logEvent({ gameId, type: 'spiel_pausiert' });
    emitGame(gameId);
    return game(gameId);
  }
  const now = Date.now();
  for (const p of db.listPlayers(gameId)) {
    clearTimer(p.id);
    const cur = p.state.current;
    if (cur?.deadline) {
      cur.remainingMs = Math.max(0, cur.deadline - now);
      cur.deadline = null;
      db.savePlayerState(p.id, p.state);
      emitPlayer(p.id);
    }
  }
  db.logEvent({ gameId, type: 'spiel_pausiert' });
  emitGame(gameId);
  return game(gameId);
}

export function resumeGame(gameId) {
  const g = game(gameId);
  if (!g || g.status !== 'paused') return game(gameId);
  db.setGameStatus(gameId, 'playing');
  if (isSynchron(g)) {
    arenaloop.resume(gameId);
    db.logEvent({ gameId, type: 'spiel_fortgesetzt' });
    emitGame(gameId);
    return game(gameId);
  }
  const now = Date.now();
  for (const p of db.listPlayers(gameId)) {
    const cur = p.state.current;
    if (cur && cur.remainingMs != null) {
      cur.deadline = now + cur.remainingMs;
      delete cur.remainingMs;
      db.savePlayerState(p.id, p.state);
      armTimer(p.id, cur.deadline);
      emitPlayer(p.id);
    }
  }
  db.logEvent({ gameId, type: 'spiel_fortgesetzt' });
  emitGame(gameId);
  return game(gameId);
}

export function endGame(gameId) {
  const g = game(gameId);
  if (!g) return null;
  if (isSynchron(g)) {
    for (const p of db.listPlayers(gameId)) { clearTimer(p.id); clearSeriesTimer(p.id); }
    arenaloop.end(gameId);
    db.setGameStatus(gameId, 'ended');
    db.logEvent({ gameId, type: 'spiel_beendet' });
    for (const p of db.listPlayers(gameId)) emitPlayer(p.id);
    emitGame(gameId);
    return game(gameId);
  }
  const settings = settingsOf(g);
  for (const p of db.listPlayers(gameId)) {
    clearTimer(p.id);
    clearSeriesTimer(p.id);
    if (!G.isEnded(p.state)) {
      // Laufende Spiele werden als Ausstieg gewertet: die Punkte bleiben erhalten.
      p.state.status = G.STATUS.AUSGESTIEGEN;
      p.state.current = null;
      p.state.reveal = null;
      db.savePlayerState(p.id, p.state);
      finalize(p.id, settings, { reason: 'spiel_beendet' });
    }
    emitPlayer(p.id);
  }
  db.setGameStatus(gameId, 'ended');
  db.logEvent({ gameId, type: 'spiel_beendet' });
  emitGame(gameId);
  return game(gameId);
}

// ---------- Beitreten ----------

export function joinGame({ code, name, token = null }) {
  if (token) {
    const existing = db.getPlayerByToken(token);
    if (existing) return reconnect(token);
  }
  const g = gameByCode(code);
  if (!g) throw Object.assign(new Error('Spielcode unbekannt.'), { code: 'unbekannt' });
  if (g.status === 'ended') throw Object.assign(new Error('Dieses Spiel ist beendet.'), { code: 'beendet' });

  const clean = String(name ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
  if (clean.length < 2) throw Object.assign(new Error('Bitte einen Namen eingeben.'), { code: 'name' });

  if (Array.isArray(g.classList) && g.classList.length > 0) {
    const match = g.classList.find((n) => n.toLowerCase() === clean.toLowerCase());
    if (!match) throw Object.assign(new Error('Dieser Name steht nicht auf der Klassenliste.'), { code: 'nicht_auf_liste' });
    if (db.nameTaken(g.id, match)) throw Object.assign(new Error('Dieser Name ist schon vergeben.'), { code: 'vergeben' });
    return insertPlayer(g, match);
  }
  if (db.nameTaken(g.id, clean)) {
    throw Object.assign(new Error('Dieser Name ist schon vergeben. Bitte etwas ergänzen.'), { code: 'vergeben' });
  }
  return insertPlayer(g, clean);
}

function insertPlayer(g, name) {
  const settings = settingsOf(g);
  const state = G.createPlayerState(settings);
  if (isSynchron(g)) state.arena = A.createArenaPlayer({ role: A.roleForJoin(g.status) });
  const newToken = crypto.randomUUID();
  const playerId = db.createPlayer({ gameId: g.id, name, token: newToken, state });
  db.logEvent({ gameId: g.id, playerId, type: 'beigetreten', payload: { name } });
  if (isSynchron(g)) {
    emitArena(g.id);
    emitGame(g.id);
    return { token: newToken, playerId, gameId: g.id };
  }
  if (g.status === 'playing') beginPlayer(playerId);
  emitGame(g.id);
  return { token: newToken, playerId, gameId: g.id };
}

export function reconnect(token) {
  const p = db.getPlayerByToken(token);
  if (!p) throw Object.assign(new Error('Sitzung unbekannt.'), { code: 'unbekannt' });
  const g = game(p.gameId);
  if (!g) throw Object.assign(new Error('Spiel nicht gefunden.'), { code: 'unbekannt' });
  db.setPlayerConnected(p.id, true);
  if (isSynchron(g) && !isTrainingPlayer(g, p)) {
    arenaloop.rearm(p.gameId);
    emitArena(p.gameId);
    return { token, playerId: p.id, gameId: p.gameId };
  }
  // Timer nach einem Neuladen oder Serverstart wieder scharf machen.
  const cur = p.state.current;
  if (g.status === 'playing' && cur?.deadline) {
    if (cur.deadline <= Date.now()) {
      resolveTimeout(p.id);
      return { token, playerId: p.id, gameId: p.gameId };
    }
    armTimer(p.id, cur.deadline);
  }
  emitGame(p.gameId);
  return { token, playerId: p.id, gameId: p.gameId };
}

export function setConnected(playerId, connected) {
  const p = db.getPlayer(playerId);
  if (!p) return;
  db.setPlayerConnected(playerId, connected);
  emitGame(p.gameId);
}

// ---------- Spielablauf ----------

function beginPlayer(playerId) {
  const p = db.getPlayer(playerId);
  if (!p) return;
  const g = game(p.gameId);
  const settings = settingsForPlayer(g, p);
  p.state.reveal = null;
  ensureSeries(g, p, settings);
  const next = G.toNextPhase({ ...p.state, status: G.STATUS.RUECKMELDUNG }, settings);
  p.state.status = next.status;
  db.savePlayerState(playerId, p.state);
  if (p.state.status === G.STATUS.FRAGE) deliverQuestion(playerId);
  else { emitPlayer(playerId); emitGame(p.gameId); }
}

/** Serienplan anlegen, falls im Training noch keiner da ist. */
function ensureSeries(g, p, settings) {
  if (!settings.endlessSeries) return;
  const serie = p.state.seriesState ?? S.createSeriesState();
  p.state.history = p.state.history ?? S.createHistory();
  if ((serie.plan ?? []).length > 0) { p.state.seriesState = serie; return; }
  const { plan } = S.buildSeriesPlan({
    pool: pool(g.setId),
    history: p.state.history,
    excludeIds: isSynchron(g) ? arenaloop.lockedQuestionIds(g) : [],
  });
  p.state.seriesState = { ...serie, plan };
}

/**
 * Frage für die nächste Stufe wählen. Im Training nach Vorrang (neu, früher
 * falsch, Wiederholung) und ohne die Fragen, die im Herausforderer-Spiel noch
 * kommen. Sonst wie bisher über game.js.
 */
function pickFor(g, p, settings) {
  const questions = pool(g.setId);
  if (!isTrainingPlayer(g, p)) {
    return G.pickQuestion({ pool: questions, step: p.state.step, seenIds: p.state.seenQuestionIds });
  }
  const gesperrt = isSynchron(g) ? arenaloop.lockedQuestionIds(g) : [];
  const serie = p.state.seriesState ?? S.createSeriesState();
  const verlauf = p.state.history ?? S.createHistory();
  const gestellt = new Set(serie.asked ?? []);
  const geplant = (serie.plan ?? [])[p.state.step - 1] ?? null;

  if (geplant && !gestellt.has(geplant) && !gesperrt.includes(geplant)) {
    const q = questions.find((x) => x.id === geplant);
    if (q) return { question: q, fromStep: q.step, fallback: false, repeated: (verlauf.seen ?? []).includes(q.id) };
  }
  const { question, gruppe } = S.pickForStep({
    pool: questions, step: p.state.step, history: verlauf, excludeIds: [...gesperrt, ...gestellt],
  });
  if (question) {
    return { question, fromStep: question.step, fallback: false, repeated: gruppe === 'wiederholung' };
  }
  const frei = gesperrt.length ? questions.filter((q) => !gesperrt.includes(q.id)) : questions;
  return G.pickQuestion({ pool: frei, step: p.state.step, seenIds: p.state.seenQuestionIds });
}

function deliverQuestion(playerId) {
  const p = db.getPlayer(playerId);
  if (!p) return;
  const g = game(p.gameId);
  const settings = settingsForPlayer(g, p);
  ensureSeries(g, p, settings);
  const picked = pickFor(g, p, settings);
  if (!picked.question) {
    // Kein Fragenmaterial: Spieler als fertig markieren statt hängen zu lassen.
    p.state.status = G.STATUS.AUSGESTIEGEN;
    p.state.current = null;
    db.savePlayerState(playerId, p.state);
    finalize(playerId, settings, { reason: 'keine_fragen' });
    emitPlayer(playerId); emitGame(p.gameId);
    return;
  }
  const q = picked.question;
  const order = G.buildAnswerOrder(q);
  const limit = G.timeLimitFor(p.state.step, settings);
  const now = Date.now();
  p.state.current = {
    qid: q.id,
    order,
    askedStep: p.state.step,
    questionStep: picked.fromStep,
    fallback: picked.fallback,
    repeated: picked.repeated,
    hidden: [],
    jokers: [],
    startedAt: now,
    timeLimit: limit,
    deadline: limit ? now + limit * 1000 : null,
  };
  p.state.reveal = null;
  p.state.status = G.STATUS.FRAGE;
  if (!p.state.seenQuestionIds.includes(q.id)) p.state.seenQuestionIds.push(q.id);
  if (settings.endlessSeries) {
    const serie = p.state.seriesState ?? S.createSeriesState();
    if (!(serie.asked ?? []).includes(q.id)) {
      p.state.seriesState = { ...serie, asked: [...(serie.asked ?? []), q.id] };
    }
  }
  if (picked.fallback) p.state.fallbackQuestions = (p.state.fallbackQuestions ?? 0) + 1;
  db.savePlayerState(playerId, p.state);
  questionStart.set(playerId, now);
  if (picked.fallback) {
    db.logEvent({
      gameId: g.id, playerId, type: 'ersatzfrage_andere_stufe',
      payload: { askedStep: p.state.current.askedStep, fromStep: picked.fromStep, qid: q.id, repeated: picked.repeated },
    });
  }
  if (g.status === 'playing') armTimer(playerId, p.state.current.deadline);
  emitPlayer(playerId);
  emitGame(g.id);
}

export function answer(playerId, displayIndex) {
  const p = db.getPlayer(playerId);
  if (!p) return null;
  const g = game(p.gameId);
  if (isSynchron(g) && !isTrainingPlayer(g, p)) return arenaloop.answer(playerId, displayIndex);
  if (g.status !== 'playing') return view(playerId);
  const cur = p.state.current;
  if (p.state.status !== G.STATUS.FRAGE || !cur) return view(playerId);
  const idx = Number(displayIndex);
  if (!Number.isInteger(idx) || idx < 0 || idx >= cur.order.length) return view(playerId);
  if (cur.hidden?.includes(idx)) return view(playerId);
  return resolve(playerId, { displayIndex: idx, timedOut: false });
}

function resolveTimeout(playerId) {
  const p = db.getPlayer(playerId);
  if (!p || p.state.status !== G.STATUS.FRAGE || !p.state.current) return null;
  return resolve(playerId, { displayIndex: null, timedOut: true });
}

function resolve(playerId, { displayIndex, timedOut }) {
  const p = db.getPlayer(playerId);
  const g = game(p.gameId);
  const settings = settingsForPlayer(g, p);
  const cur = p.state.current;
  const q = questionById(g.setId, cur.qid);
  clearTimer(playerId);

  const originalIndex = timedOut ? null : cur.order[displayIndex];
  const correct = !timedOut && Boolean(q.answers[originalIndex]?.correct);
  const started = questionStart.get(playerId) ?? cur.startedAt;
  const ms = Math.max(0, Date.now() - started);

  db.logAnswer({
    gameId: g.id,
    playerId,
    qid: q.id,
    askedStep: cur.askedStep,
    questionStep: cur.questionStep ?? q.step,
    fromFallback: cur.fallback,
    chosenIndex: originalIndex,
    chosenText: originalIndex == null ? null : q.answers[originalIndex]?.text ?? null,
    correct,
    timedOut,
    ms,
    jokers: cur.jokers ?? [],
  });

  const { state, outcome } = G.applyAnswer(p.state, { correct, timedOut }, settings);

  // Training: Verlauf und erster Versuch pro Stufe nachführen.
  if (isTrainingPlayer(g, p)) {
    state.history = S.noteAnswer(p.state.history ?? S.createHistory(), q.id, correct);
    state.seriesState = S.noteFirstTry(state.seriesState ?? S.createSeriesState(), cur.askedStep, correct);
  }

  const correctDisplay = G.correctDisplayIndex(q, cur.order);
  state.reveal = {
    correctIndex: correctDisplay,
    correctText: q.answers.find((a) => a.correct)?.text ?? '',
    chosenIndex: timedOut ? null : displayIndex,
    correct,
    timedOut,
    explanation: q.explanation ?? '',
    source: q.source ?? '',
    hint: q.hint ?? '',
    heartLost: Boolean(outcome.heartLost),
    eliminated: Boolean(outcome.eliminated),
    finished: Boolean(outcome.finished),
    replacement: Boolean(outcome.replacement),
    reachedSafety: Boolean(outcome.reachedSafety),
    points: outcome.points ?? 0,
    askedStep: cur.askedStep,
    longExplanation: Boolean(settings.longExplanation),
  };
  state.current = null;

  // Training ohne Ende: nach Stufe 15 kommt die Zusammenfassung, nicht der Schluss.
  if (outcome.finished && settings.endlessSeries) {
    state.status = G.STATUS.RUECKMELDUNG;
    state.reveal = { ...state.reveal, finished: false, seriesDone: true };
  }

  db.savePlayerState(playerId, state);
  questionStart.delete(playerId);

  if (G.isEnded(state)) finalize(playerId, settings, { reason: state.status });
  emitPlayer(playerId);
  emitGame(g.id);
  return view(playerId);
}

export function cont(playerId) {
  const p = db.getPlayer(playerId);
  if (!p) return null;
  const g = game(p.gameId);
  if (g.status !== 'playing') return view(playerId);
  if (p.state.status === G.STATUS.SERIE) return nextSeries(playerId);
  if (p.state.status !== G.STATUS.RUECKMELDUNG) return view(playerId);
  const settings = settingsForPlayer(g, p);
  if (p.state.reveal?.seriesDone && settings.endlessSeries) return showSeriesSummary(playerId);
  const next = G.toNextPhase(p.state, settings);
  p.state.status = next.status;
  p.state.reveal = null;
  db.savePlayerState(playerId, p.state);
  if (p.state.status === G.STATUS.FRAGE) deliverQuestion(playerId);
  else { emitPlayer(playerId); emitGame(g.id); }
  return view(playerId);
}

export function keepPlaying(playerId) {
  const p = db.getPlayer(playerId);
  if (!p) return null;
  const g = game(p.gameId);
  if (g.status !== 'playing' || p.state.status !== G.STATUS.WAHL) return view(playerId);
  p.state.status = G.STATUS.FRAGE;
  db.savePlayerState(playerId, p.state);
  db.logEvent({ gameId: g.id, playerId, type: 'weitergespielt', payload: { step: p.state.step } });
  deliverQuestion(playerId);
  return view(playerId);
}

export function cashOut(playerId) {
  const p = db.getPlayer(playerId);
  if (!p) return null;
  const g = game(p.gameId);
  const settings = settingsForPlayer(g, p);
  if (G.isEnded(p.state)) return view(playerId);
  clearTimer(playerId);
  const { state, outcome } = G.applyCashOut(p.state, settings);
  if (outcome.ignored) return view(playerId);
  state.current = null;
  state.reveal = null;
  db.savePlayerState(playerId, state);
  db.logEvent({ gameId: g.id, playerId, type: 'ausgestiegen', payload: { step: state.completedStep } });
  finalize(playerId, settings, { reason: 'ausgestiegen' });
  emitPlayer(playerId);
  emitGame(g.id);
  return view(playerId);
}

export function useJoker(playerId, type) {
  const p = db.getPlayer(playerId);
  if (!p) return { ok: false, reason: 'unbekannt' };
  const g = game(p.gameId);
  if (isSynchron(g) && !isTrainingPlayer(g, p)) return arenaloop.useJoker(playerId, type);
  const settings = settingsForPlayer(g, p);
  if (Array.isArray(settings.jokerTypes) && !settings.jokerTypes.includes(type)) {
    return { ok: false, reason: 'joker_in_diesem_modus_nicht', view: view(playerId) };
  }
  const cur = p.state.current;
  if (g.status !== 'playing' || p.state.status !== G.STATUS.FRAGE || !cur) {
    return { ok: false, reason: 'keine_offene_frage', view: view(playerId) };
  }
  const q = questionById(g.setId, cur.qid);
  const voteInfo = type === 'klasse' ? db.votesForQuestion(g.id, cur.qid, playerId) : { votes: [0, 0, 0, 0], total: 0 };
  const res = G.applyJoker(p.state, type, settings, {
    voteCount: voteInfo.total,
    hasHint: Boolean(q.hint && q.hint.trim()),
  });
  if (!res.ok) return { ok: false, reason: res.reason, view: view(playerId) };

  const state = res.state;
  state.current = { ...cur, jokers: [...(cur.jokers ?? []), type] };
  let payload = {};
  if (type === 'fifty') {
    const hidden = G.fiftyFiftyHidden(q, cur.order);
    state.current.hidden = hidden;
    payload = { hidden };
  } else if (type === 'klasse') {
    const display = G.mapVotesToDisplay(voteInfo.votes, cur.order);
    state.current.klasseVotes = display;
    payload = { votes: display, total: voteInfo.total };
  } else if (type === 'heft') {
    state.current.hint = q.hint;
    payload = { hint: q.hint };
  }
  db.savePlayerState(playerId, state);
  db.logEvent({ gameId: g.id, playerId, type: 'joker', payload: { joker: type, qid: cur.qid, step: cur.askedStep } });
  emitPlayer(playerId);
  emitGame(g.id);
  return { ok: true, type, payload, view: view(playerId) };
}

/** Hinweis, dass die App auf dem Handy verlassen wurde. Nur Protokoll, keine Sperre. */
export function logLeave(playerId, info = {}) {
  const p = db.getPlayer(playerId);
  if (!p) return;
  db.logEvent({
    gameId: p.gameId, playerId, type: 'verlassen',
    payload: { qid: p.state.current?.qid ?? null, step: p.state.current?.askedStep ?? p.state.step, ...info },
  });
  emitGame(p.gameId);
}

// ---------- Training ohne Ende ----------

/** Wie lange die Zusammenfassung zwischen zwei Serien stehen bleibt. */
export const SERIE_PAUSE_MS = 5000;

/** Serie abschliessen und die Zusammenfassung zeigen. */
function showSeriesSummary(playerId) {
  const p = db.getPlayer(playerId);
  if (!p) return null;
  const g = game(p.gameId);
  const { seriesState, summary } = S.finishSeries(p.state.seriesState ?? S.createSeriesState());
  p.state.seriesState = seriesState;
  p.state.status = G.STATUS.SERIE;
  p.state.reveal = null;
  p.state.current = null;
  p.state.seriesSummary = {
    ...summary,
    sessionCorrect: seriesState.sessionCorrect,
    sessionTotal: seriesState.sessionTotal,
    startsAt: Date.now() + SERIE_PAUSE_MS,
  };
  db.savePlayerState(playerId, p.state);
  db.logEvent({ gameId: g.id, playerId, type: 'serie_fertig', payload: summary });

  clearSeriesTimer(playerId);
  seriesTimers.set(playerId, setTimeout(() => {
    seriesTimers.delete(playerId);
    try { nextSeries(playerId); } catch (err) { console.error('Serien-Timer:', err); }
  }, SERIE_PAUSE_MS));

  emitPlayer(playerId);
  emitGame(g.id);
  return view(playerId);
}

/** Nächste Serie starten: 15 neue Fragen, wieder von Stufe 1 an. */
export function nextSeries(playerId) {
  const p = db.getPlayer(playerId);
  if (!p) return null;
  const g = game(p.gameId);
  if (!g || g.status !== 'playing') return view(playerId);
  if (p.state.status !== G.STATUS.SERIE) return view(playerId);
  clearSeriesTimer(playerId);
  const settings = settingsForPlayer(g, p);
  const { plan } = S.buildSeriesPlan({
    pool: pool(g.setId),
    history: p.state.history ?? S.createHistory(),
    excludeIds: isSynchron(g) ? arenaloop.lockedQuestionIds(g) : [],
  });
  p.state.seriesState = S.startNextSeries(p.state.seriesState ?? S.createSeriesState(), plan);
  p.state.step = 1;
  p.state.completedStep = 0;
  p.state.hearts = settings.unlimitedHearts ? null : (settings.hearts ?? 3);
  p.state.status = G.STATUS.FRAGE;
  p.state.seriesSummary = null;
  p.state.reveal = null;
  db.savePlayerState(playerId, p.state);
  db.logEvent({ gameId: g.id, playerId, type: 'serie_start', payload: { serie: p.state.seriesState.series } });
  deliverQuestion(playerId);
  return view(playerId);
}

/**
 * Fälliges nachholen, bevor eine Anfrage beantwortet wird.
 *
 * Im Schulzimmer erledigen das Server-Timer: Läuft die Zeit einer Frage ab,
 * meldet sich der Server von selbst. Im Internet-Betrieb (Vercel) gibt es
 * zwischen zwei Anfragen kein laufendes Programm – also schaut der Server bei
 * jeder Anfrage nach, was inzwischen fällig geworden wäre.
 */
export function aufholen(playerId) {
  const p = db.getPlayer(playerId);
  if (!p) return;
  const g = game(p.gameId);
  if (!g || g.status !== 'playing') return;

  if (isSynchron(g)) { arenaloop.rearm(g.id); return; }

  const jetzt = Date.now();
  const cur = p.state.current;
  if (cur?.deadline && cur.deadline <= jetzt) { resolveTimeout(playerId); return; }

  const z = p.state.seriesSummary;
  if (p.state.status === G.STATUS.SERIE && z?.startsAt && z.startsAt <= jetzt) nextSeries(playerId);
}

/** Dasselbe für ein ganzes Spiel (Lehrer-Dashboard und Beamer). */
export function aufholenSpiel(gameId) {
  const g = game(gameId);
  if (!g || g.status !== 'playing') return;
  if (isSynchron(g)) { arenaloop.rearm(gameId); return; }
  for (const p of db.listPlayers(gameId)) {
    try { aufholen(p.id); } catch (err) { console.error('Nachholen fehlgeschlagen:', err); }
  }
}

// ---------- Herausforderer: Rolle, Avatar, Phasen ----------

/** Eine Phase weiter (Knopf «Weiter» der Lehrperson). */
export function advanceArena(gameId) {
  const g = game(gameId);
  if (!g || !isSynchron(g)) return null;
  const state = arenaloop.advance(gameId, { grund: 'lehrperson' });
  emitGame(gameId);
  return state;
}

export function arenaAvatarOptions(gameId, playerId = null) {
  return arenaloop.avatarAuswahl(gameId, playerId);
}

export function setArenaAvatar(playerId, avatar) {
  const res = arenaloop.setAvatar(playerId, avatar);
  if (res.ok) {
    const p = db.getPlayer(playerId);
    if (p) emitGame(p.gameId);
  }
  return { ...res, view: view(playerId) };
}

/** Nach dem Ausscheiden oder bei spätem Beitritt: «zuschauen» oder «training». */
export function chooseArenaRole(playerId, wahl) {
  const p = db.getPlayer(playerId);
  if (!p) return null;
  const g = game(p.gameId);
  if (!g || !isSynchron(g)) return view(playerId);
  if (wahl === 'training') {
    arenaloop.setRole(playerId, A.ROLE.TRAINING);
    return startTrainingFor(playerId);
  }
  arenaloop.setRole(playerId, A.ROLE.ZUSCHAUER);
  emitPlayer(playerId);
  emitGame(p.gameId);
  return view(playerId);
}

/** Im laufenden Herausforderer-Spiel ins Training wechseln, ohne neu beizutreten. */
function startTrainingFor(playerId) {
  const p = db.getPlayer(playerId);
  if (!p) return null;
  const g = game(p.gameId);
  const settings = settingsForPlayer(g, p);
  const frisch = G.createPlayerState(settings);
  p.state = {
    ...frisch,
    arena: p.state.arena,
    history: p.state.history ?? S.createHistory(),
    seriesState: S.createSeriesState(),
    seenQuestionIds: p.state.seenQuestionIds ?? [],
    status: G.STATUS.WARTEN,
  };
  db.savePlayerState(playerId, p.state);
  db.logEvent({ gameId: g.id, playerId, type: 'training_gestartet' });
  beginPlayer(playerId);
  emitGame(g.id);
  return view(playerId);
}

// ---------- Abschluss ----------

function goalFeedback(playerId, setId) {
  const rows = db.answersForPlayer(playerId);
  const byGoal = new Map();
  for (const r of rows) {
    const q = questionById(setId, r.qid);
    const goal = q?.learning_goal;
    if (!goal) continue;
    const cur = byGoal.get(goal) ?? { goal, total: 0, correct: 0 };
    cur.total += 1;
    if (r.correct) cur.correct += 1;
    byGoal.set(goal, cur);
  }
  const list = [...byGoal.values()].map((g) => ({ ...g, quote: g.total ? g.correct / g.total : 0 }));
  const strong = list.filter((g) => g.quote >= 0.75).map((g) => g.goal).sort();
  const mittel = list.filter((g) => g.quote >= 0.5 && g.quote < 0.75).map((g) => g.goal).sort();
  const weak = list.filter((g) => g.quote < 0.5).map((g) => g.goal).sort();
  const und = (arr) => arr.join(' und ');
  let text = '';
  if (list.length === 0) {
    text = '';
  } else if (strong.length && weak.length) {
    text = `Stark bei ${und(strong)} – schau dir ${und(weak)} nochmals an.`;
  } else if (strong.length && mittel.length) {
    text = `Stark bei ${und(strong)}. Bei ${und(mittel)} lohnt sich noch eine Repetition.`;
  } else if (strong.length) {
    text = `Stark bei ${und(strong)}. Weiter so!`;
  } else if (weak.length && mittel.length) {
    text = `Schau dir vor allem ${und(weak)} nochmals an, danach ${und(mittel)}.`;
  } else if (weak.length) {
    text = `Schau dir ${und(weak)} nochmals an.`;
  } else {
    text = `Bei ${und(mittel)} sitzt die Hälfte – mit etwas Repetition sitzt alles.`;
  }
  return { list, strong, mittel, weak, text };
}

function finalize(playerId, settings, meta = {}) {
  const p = db.getPlayer(playerId);
  if (!p) return null;
  const g = game(p.gameId);
  clearTimer(playerId);
  const eliminated = p.state.status === G.STATUS.AUSGESCHIEDEN;
  const evaluation = evaluatePlayer({
    completedStep: p.state.completedStep,
    eliminated,
    jokersUsedCount: p.state.jokersUsedCount,
    settings,
  });
  const result = {
    ...(p.result?.fromArena ? p.result : {}),
    ...evaluation,
    status: p.state.status,
    hearts: p.state.hearts,
    jokersUsedCount: p.state.jokersUsedCount,
    jokers: { ...p.state.jokers },
    substitutions: p.state.substitutions ?? 0,
    fallbackQuestions: p.state.fallbackQuestions ?? 0,
    countsForGrade: Boolean(settings.countsForGrade),
    goalFeedback: goalFeedback(playerId, g.setId),
    reason: meta.reason ?? null,
    finishedAt: new Date().toISOString(),
  };
  if (p.result?.fromArena) {
    // Wer im Herausforderer-Spiel weitergeübt hat, behält sein Spielresultat;
    // das Training kommt als eigener Abschnitt dazu und zählt nicht zur Note.
    const trainingTeil = {
      serien: p.state.seriesState?.log ?? [],
      sessionCorrect: p.state.seriesState?.sessionCorrect ?? 0,
      sessionTotal: p.state.seriesState?.sessionTotal ?? 0,
    };
    db.savePlayerResult(playerId, { ...p.result, training: trainingTeil, countsForGrade: p.result.countsForGrade });
    return { ...p.result, training: trainingTeil };
  }
  if (settings.endlessSeries) {
    result.training = {
      serien: p.state.seriesState?.log ?? [],
      sessionCorrect: p.state.seriesState?.sessionCorrect ?? 0,
      sessionTotal: p.state.seriesState?.sessionTotal ?? 0,
    };
  }
  db.savePlayerResult(playerId, result);
  return result;
}

// ---------- Ansichten ----------

export function view(playerId) {
  const p = db.getPlayer(playerId);
  if (!p) return null;
  const g = game(p.gameId);
  if (isSynchron(g) && !isTrainingPlayer(g, p)) return arenaloop.playerView(playerId);
  const settings = settingsForPlayer(g, p);
  const cur = p.state.current;
  const q = cur ? questionById(g.setId, cur.qid) : null;

  let question = null;
  if (cur && q) {
    const answers = cur.order.map((originalIdx, displayIdx) => ({
      index: displayIdx,
      letter: 'ABCD'[displayIdx],
      text: q.answers[originalIdx].text,
      hidden: (cur.hidden ?? []).includes(displayIdx),
    }));
    question = {
      qid: q.id,
      text: q.question,
      answers,
      step: cur.askedStep,
      block: blockOfStep(cur.askedStep),
      timeLimit: cur.timeLimit,
      deadline: cur.deadline,
      remainingMs: cur.deadline ? Math.max(0, cur.deadline - Date.now()) : (cur.remainingMs ?? null),
      hint: cur.hint ?? null,
      klasseVotes: cur.klasseVotes ?? null,
      jokersOnThis: cur.jokers ?? [],
    };
  }

  return {
    player: { id: p.id, name: p.name },
    game: {
      id: g.id, code: g.code, status: g.status, mode: g.mode,
      modeLabel: g.mode, showGrade: settings.showGrade,
      jokersEnabled: settings.jokersEnabled, jokerCost: settings.jokerCost,
      jokerTypes: settings.jokerTypes ?? ['fifty', 'klasse', 'heft'],
      countsForGrade: settings.countsForGrade,
    },
    state: G.publicPlayerState(p.state, settings),
    question,
    reveal: p.state.reveal ?? null,
    result: p.result ?? null,
    serie: settings.endlessSeries ? {
      nummer: p.state.seriesState?.series ?? 1,
      sessionCorrect: p.state.seriesState?.sessionCorrect ?? 0,
      sessionTotal: p.state.seriesState?.sessionTotal ?? 0,
      log: p.state.seriesState?.log ?? [],
      pauseMs: SERIE_PAUSE_MS,
    } : null,
    seriesSummary: p.state.seriesSummary ?? null,
    imHerausforderer: isSynchron(g),
    serverTime: Date.now(),
  };
}

export function dashboard(gameId) {
  const g = game(gameId);
  if (!g) return null;
  const settings = settingsOf(g);
  const leaves = db.leaveCounts(gameId);
  const set = db.getSetRow(g.setId);
  const players = db.listPlayers(gameId).map((p) => {
    const jokersUsed = Object.entries(p.state.jokers ?? {}).filter(([, v]) => v).map(([k]) => k);
    return {
      id: p.id,
      name: p.name,
      step: p.state.step,
      completedStep: p.state.completedStep,
      points: pointsForStep(p.state.completedStep, settings.ladder),
      hearts: p.state.hearts,
      jokersUsed,
      jokersUsedCount: p.state.jokersUsedCount ?? 0,
      status: p.state.status,
      connected: p.connected,
      leaves: leaves[p.id] ?? 0,
      substitutions: p.state.substitutions ?? 0,
      result: p.result,
      onQuestion: p.state.current?.qid ?? null,
      remainingMs: p.state.current?.deadline ? Math.max(0, p.state.current.deadline - Date.now()) : null,
      avatar: p.avatar ?? null,
      arena: p.state.arena ? {
        role: p.state.arena.role,
        alive: A.isInGame(p.state.arena),
        eliminatedAtStep: p.state.arena.eliminatedAtStep ?? null,
        eingeloggt: p.state.arena.lockedIndex !== null,
        jokerUsed: Boolean(p.state.arena.jokerUsed),
      } : null,
      serie: p.state.seriesState ? {
        nummer: p.state.seriesState.series,
        sessionCorrect: p.state.seriesState.sessionCorrect ?? 0,
        sessionTotal: p.state.seriesState.sessionTotal ?? 0,
      } : null,
    };
  });
  return {
    game: { ...g, setTitle: set?.title ?? '' },
    settings,
    players,
    counts: {
      total: players.length,
      playing: players.filter((p) => !G.ENDED_STATUSES.includes(p.status) && p.status !== G.STATUS.WARTEN).length,
      waiting: players.filter((p) => p.status === G.STATUS.WARTEN).length,
      done: players.filter((p) => G.ENDED_STATUSES.includes(p.status)).length,
      connected: players.filter((p) => p.connected).length,
    },
    arena: isSynchron(g) ? arenaloop.dashboardView(gameId) : null,
    serverTime: Date.now(),
  };
}

/** Beamer: nur Zahlen, keine Namen. */
export function beamer(gameId) {
  const g = game(gameId);
  if (!g) return null;
  const settings = settingsOf(g);
  const players = db.listPlayers(gameId);
  const perStep = Array.from({ length: TOTAL_STEPS }, () => 0);
  let done = 0;
  for (const p of players) {
    if (G.ENDED_STATUSES.includes(p.state.status)) {
      done += 1;
      const s = Math.max(1, p.state.completedStep);
      if (p.state.completedStep > 0) perStep[s - 1] += 1;
    } else {
      perStep[Math.min(TOTAL_STEPS, p.state.step) - 1] += 1;
    }
  }
  return {
    game: { id: g.id, code: g.code, status: g.status, mode: g.mode },
    settings: { ladder: settings.ladder, safetySteps: settings.safetySteps, showHardestQuestion: settings.showHardestQuestion, soundOnBeamer: settings.soundOnBeamer },
    names: players.map((p) => p.name),
    playerCount: players.length,
    perStep,
    done,
    hardest: settings.showHardestQuestion ? hardestQuestion(gameId) : null,
    arena: isSynchron(g) ? arenaloop.beamerView(gameId) : null,
    serverTime: Date.now(),
  };
}

export function hardestQuestion(gameId) {
  const g = game(gameId);
  if (!g) return null;
  const rows = db.answersForGame(gameId);
  const byQ = new Map();
  for (const r of rows) {
    const cur = byQ.get(r.qid) ?? { qid: r.qid, seen: 0, correct: 0 };
    cur.seen += 1;
    if (r.correct) cur.correct += 1;
    byQ.set(r.qid, cur);
  }
  const candidates = [...byQ.values()].filter((q) => q.seen >= 3);
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.correct / a.seen - b.correct / b.seen);
  const worst = candidates[0];
  const q = questionById(g.setId, worst.qid);
  return {
    qid: worst.qid,
    step: q?.step ?? null,
    question: q?.question ?? '',
    seen: worst.seen,
    correct: worst.correct,
    quote: worst.correct / worst.seen,
  };
}

// ---------- Lehrer-Eingriffe ----------

export function resetPlayer(gameId, playerId) {
  const g = game(gameId);
  const alt = db.getPlayer(playerId);
  const settings = settingsForPlayer(g, alt);
  clearTimer(playerId);
  clearSeriesTimer(playerId);
  const state = G.createPlayerState(settings);
  if (isSynchron(g)) {
    state.arena = A.createArenaPlayer({ role: A.roleForJoin(g.status) });
  }
  db.resetPlayer(playerId, state);
  db.logEvent({ gameId, playerId, type: 'zurueckgesetzt' });
  if (isSynchron(g)) {
    emitArena(gameId);
    emitGame(gameId);
    return;
  }
  if (g.status === 'playing') beginPlayer(playerId);
  emitPlayer(playerId);
  emitGame(gameId);
}

export function removePlayer(gameId, playerId) {
  clearTimer(playerId);
  clearSeriesTimer(playerId);
  db.logEvent({ gameId, playerId, type: 'entfernt' });
  bus.emit('kick', playerId);
  db.deletePlayer(playerId);
  emitGame(gameId);
}

export function shutdownTimers() {
  for (const id of [...timers.keys()]) clearTimer(id);
  for (const id of [...seriesTimers.keys()]) clearSeriesTimer(id);
  arenaloop.shutdownTimers();
}
