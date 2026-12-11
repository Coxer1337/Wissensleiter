// Modus «Herausforderer»: Timer, Datenbank und Ansichten.
// Die Regeln stehen in arena.js, die Punkte in grading.js.
import * as db from './db.js';
import * as A from './arena.js';
import * as G from './game.js';
import {
  TOTAL_STEPS, blockOfStep, AVATAR_EMOJIS, AVATAR_COLORS, DEFAULT_AVATAR_COLOR, figurFuer,
} from './defaults.js';
import { gradeFromPoints, jokerDeduction, pointsForStep } from './grading.js';
import { pool, questionById, settingsOf, emitArena } from './runtime.js';

const phaseTimers = new Map(); // gameId -> Timeout

// ---------- Hilfen ----------

function spiel(gameId) {
  return db.hydrateGame(db.getGameRow(gameId));
}

function zustand(game) {
  return game?.roundState ?? A.createArenaState();
}

/** Arena-Teil eines Spielstands, notfalls frisch angelegt. */
function arenaOf(player) {
  return player?.state?.arena ?? A.createArenaPlayer({ role: A.ROLE.ZUSCHAUER });
}

function savePlayerArena(player, arena) {
  const state = { ...player.state, arena };
  db.savePlayerState(player.id, state);
  player.state = state;
}

/** Für die reinen Funktionen in arena.js: nur id und Arena-Teil. */
function alsArena(players) {
  return players.map((p) => ({ id: p.id, arena: arenaOf(p) }));
}

/**
 * Zustand speichern und dabei die Zählnummer erhöhen.
 *
 * Ohne laufenden Server (Vercel) kann es vorkommen, dass zwei Anfragen
 * gleichzeitig dieselbe abgelaufene Frist sehen und beide weiterschalten
 * wollen. Die Zählnummer macht daraus einen einzigen Schritt: Die Datenbank
 * nimmt nur den neueren Zustand an (siehe db-postgres.saveRoundState).
 */
function speichereZustand(gameId, state) {
  state.seq = Number(state.seq ?? 0) + 1;
  db.saveRoundState(gameId, state);
  return state;
}

function restMs(state) {
  if (state.deadline) return Math.max(0, state.deadline - Date.now());
  return state.remainingMs ?? null;
}

// ---------- Timer ----------

function clearPhaseTimer(gameId) {
  const t = phaseTimers.get(gameId);
  if (t) clearTimeout(t);
  phaseTimers.delete(gameId);
}

function armPhaseTimer(gameId, state) {
  clearPhaseTimer(gameId);
  if (!state.deadline) return;
  const delay = Math.max(0, state.deadline - Date.now());
  phaseTimers.set(gameId, setTimeout(() => {
    phaseTimers.delete(gameId);
    try { advance(gameId, { grund: 'zeit' }); } catch (err) { console.error('Arena-Timer:', err); }
  }, delay));
}

export function shutdownTimers() {
  for (const id of [...phaseTimers.keys()]) clearPhaseTimer(id);
}

// ---------- Beitreten und Avatar ----------

/** Beim Beitreten den Arena-Teil anlegen. Nach dem Start gibt es nur die Wahl. */
export function onJoin(game, playerId) {
  const p = db.getPlayer(playerId);
  if (!p) return;
  savePlayerArena(p, A.createArenaPlayer({ role: A.roleForJoin(game.status) }));
  emitArena(game.id);
}

/** Freie Avatare eines Spiels. */
export function avatarAuswahl(gameId, playerId = null) {
  const vergeben = db.takenAvatars(gameId, playerId);
  return {
    emojis: AVATAR_EMOJIS.map((emoji) => ({ emoji, vergeben: vergeben.includes(emoji) })),
    farben: AVATAR_COLORS,
  };
}

/** Avatar wählen. Jedes Emoji gibt es im Spiel nur einmal. */
export function setAvatar(playerId, { emoji, color } = {}) {
  const p = db.getPlayer(playerId);
  if (!p) return { ok: false, reason: 'unbekannt' };
  if (!AVATAR_EMOJIS.includes(emoji)) return { ok: false, reason: 'unbekanntes_emoji' };
  if (db.avatarTaken(p.gameId, emoji, playerId)) return { ok: false, reason: 'emoji_vergeben' };
  const farbe = AVATAR_COLORS.some((f) => f.key === color) ? color : DEFAULT_AVATAR_COLOR;
  db.savePlayerAvatar(playerId, { emoji, color: farbe });
  db.logEvent({ gameId: p.gameId, playerId, type: 'avatar', payload: { emoji, color: farbe } });
  emitArena(p.gameId);
  return { ok: true, avatar: { emoji, color: farbe } };
}

/** Wer beim Start keinen Avatar gewählt hat, bekommt den ersten freien. */
function ensureAvatar(gameId, player) {
  if (player.avatar?.emoji) return player.avatar;
  const vergeben = db.takenAvatars(gameId);
  const frei = AVATAR_EMOJIS.find((e) => !vergeben.includes(e)) ?? AVATAR_EMOJIS[0];
  const avatar = { emoji: frei, color: DEFAULT_AVATAR_COLOR };
  db.savePlayerAvatar(player.id, avatar);
  player.avatar = avatar;
  return avatar;
}

/** Rolle setzen: «zuschauen» oder «training». */
export function setRole(playerId, role) {
  const p = db.getPlayer(playerId);
  if (!p) return null;
  const arena = { ...arenaOf(p), role, alive: false };
  savePlayerArena(p, arena);
  db.logEvent({ gameId: p.gameId, playerId, type: 'arena_rolle', payload: { role } });
  emitArena(p.gameId);
  return arena;
}

// ---------- Spiel steuern ----------

/** Spiel starten: Fragen festlegen, alle in die Arena, erste Runde ankündigen. */
export function start(gameId) {
  const game = spiel(gameId);
  if (!game) throw new Error('Spiel nicht gefunden.');
  const settings = settingsOf(game);
  const plan = A.buildPlan({ pool: pool(game.setId) });
  const state = A.createArenaState({ plan });

  for (const p of db.listPlayers(gameId)) {
    const alt = arenaOf(p);
    const rolle = alt.role === A.ROLE.SPIELER ? A.ROLE.SPIELER : alt.role;
    savePlayerArena(p, { ...A.createArenaPlayer({ role: rolle }), role: rolle, alive: rolle === A.ROLE.SPIELER });
    if (rolle === A.ROLE.SPIELER) ensureAvatar(gameId, p);
  }

  db.setGameStatus(gameId, 'playing');
  speichereZustand(gameId, state);
  db.logEvent({ gameId, type: 'arena_gestartet', payload: { stufen: A.lastPlayableStep(plan) } });

  const next = A.nextPhase(state, { players: alsArena(db.listPlayers(gameId)), settings });
  return applyPhase(gameId, game, state, next, settings);
}

/** Eine Phase weiter. Wird vom Knopf «Weiter», vom Timer und vom Einloggen gerufen. */
export function advance(gameId, { grund = 'lehrperson' } = {}) {
  const game = spiel(gameId);
  if (!game || game.status !== 'playing') return null;
  const settings = settingsOf(game);
  let state = zustand(game);
  if (state.phase === A.PHASE.FINALE) return state;

  // Beim Verlassen der Spannungspause wird die Runde aufgelöst.
  if (state.phase === A.PHASE.LOCKED) state = resolveNow(gameId, game, state, settings);

  const players = alsArena(db.listPlayers(gameId));
  const next = A.nextPhase(state, { players, settings });
  db.logEvent({ gameId, type: 'arena_weiter', payload: { von: state.phase, zu: next.phase, grund } });
  return applyPhase(gameId, game, state, next, settings);
}

function applyPhase(gameId, game, state, next, settings) {
  const now = Date.now();
  const neu = A.enterPhase(state, { phase: next.phase, step: next.step, settings, now });

  if (next.phase === A.PHASE.ROUND_INTRO) {
    // Einloggungen zurücksetzen, Ausgeschiedenen die Wahl anbieten.
    for (const p of db.listPlayers(gameId)) {
      const arena = arenaOf(p);
      if (arena.role !== A.ROLE.SPIELER) continue;
      if (arena.alive) savePlayerArena(p, A.clearLocks(arena));
      else savePlayerArena(p, { ...A.clearLocks(arena), role: A.ROLE.WAHL });
    }
    // Dieselbe Frage mit derselben Antwortreihenfolge für alle.
    const q = neu.qid ? questionById(game.setId, neu.qid) : null;
    neu.order = q ? G.buildAnswerOrder(q) : [];
  }

  if (next.phase === A.PHASE.FINALE) finalizeAll(gameId, game, neu, settings);

  speichereZustand(gameId, neu);
  armPhaseTimer(gameId, neu);
  emitArena(gameId);
  return neu;
}

/** Runde auflösen: Antworten protokollieren, Ausscheiden festhalten. */
function resolveNow(gameId, game, state, settings) {
  const q = state.qid ? questionById(game.setId, state.qid) : null;
  if (!q) return state;
  const correctIndex = G.correctDisplayIndex(q, state.order);
  const players = db.listPlayers(gameId);
  const dabei = players.filter((p) => A.isInGame(arenaOf(p)));

  for (const p of dabei) {
    const arena = arenaOf(p);
    const eingeloggt = arena.lockedIndex !== null;
    const originalIndex = eingeloggt ? state.order[arena.lockedIndex] : null;
    db.logAnswer({
      gameId,
      playerId: p.id,
      qid: q.id,
      askedStep: state.step,
      questionStep: q.step,
      fromFallback: false,
      chosenIndex: originalIndex,
      chosenText: originalIndex == null ? null : q.answers[originalIndex]?.text ?? null,
      correct: eingeloggt && arena.lockedIndex === correctIndex,
      timedOut: !eingeloggt,
      ms: eingeloggt && arena.lockedAt ? Math.max(0, arena.lockedAt - (state.startedAt ?? arena.lockedAt)) : null,
      jokers: (arena.hidden ?? []).length ? ['fifty'] : [],
    });
  }

  const res = A.resolveRound({ players: alsArena(players), correctIndex, step: state.step, settings });
  for (const u of res.updates) {
    const p = players.find((x) => x.id === u.id);
    if (!p) continue;
    savePlayerArena(p, u.arena);
    if (!u.arena.alive) markEliminated(p, u.arena, state, settings);
  }

  db.logEvent({
    gameId, type: 'arena_runde',
    payload: { step: state.step, ...res.counts, ausgeschieden: res.eliminatedIds.length },
  });
  return { ...state, counts: res.counts, allWrong: res.allWrong, keepAll: res.keepAll };
}

// ---------- Abschluss ----------

function resultOf(player, arena, { finalStep, settings }) {
  const basis = A.arenaResult(arena, { finalStep, ladder: settings.ladder });
  const deduction = jokerDeduction(arena.jokerUsed ? 1 : 0, settings.jokerCost ?? 0);
  const finalPoints = Math.max(0, basis.rawPoints - deduction);
  return {
    fromArena: true,
    completedStep: basis.completedStep,
    eliminatedAtStep: basis.eliminatedAtStep,
    survived: basis.survived,
    rawPoints: basis.rawPoints,
    deduction,
    finalPoints,
    grade: settings.countsForGrade ? gradeFromPoints(finalPoints, settings.grade) : null,
    countsForGrade: Boolean(settings.countsForGrade),
    jokersUsedCount: arena.jokerUsed ? 1 : 0,
    role: arena.role,
    finishedAt: new Date().toISOString(),
  };
}

/** Ausscheiden sofort festhalten, damit das Dashboard es live zeigt. */
function markEliminated(player, arena, state, settings) {
  const state2 = { ...player.state, arena, status: G.STATUS.AUSGESCHIEDEN };
  db.savePlayerState(player.id, state2);
  player.state = state2;
  db.savePlayerResult(player.id, {
    ...resultOf(player, arena, { finalStep: state.step, settings }),
    reason: 'ausgeschieden',
  });
  db.logEvent({
    gameId: player.gameId, playerId: player.id, type: 'arena_ausgeschieden',
    payload: { step: state.step },
  });
}

function finalizeAll(gameId, game, state, settings) {
  const finalStep = state.step;
  for (const p of db.listPlayers(gameId)) {
    const arena = arenaOf(p);
    if (A.isInGame(arena)) {
      const neu = { ...p.state, arena, status: G.STATUS.FERTIG };
      db.savePlayerState(p.id, neu);
      db.savePlayerResult(p.id, {
        ...resultOf(p, arena, { finalStep, settings }),
        reason: 'champion',
      });
      continue;
    }
    if (p.result) continue;   // Ausgeschiedene haben ihr Resultat schon
    // Zuschauende, Übende und zu spät Beigetretene
    const neu = { ...p.state, arena, status: G.STATUS.AUSGESTIEGEN };
    db.savePlayerState(p.id, neu);
    db.savePlayerResult(p.id, {
      ...resultOf(p, { ...arena, eliminatedAtStep: null, alive: false }, { finalStep: 0, settings }),
      reason: arena.role === A.ROLE.TRAINING ? 'training' : 'zugeschaut',
    });
  }
  db.logEvent({ gameId, type: 'arena_finale', payload: { step: finalStep } });
}

/** Spiel beenden: notfalls sofort ins Finale. */
export function end(gameId) {
  const game = spiel(gameId);
  if (!game) return null;
  clearPhaseTimer(gameId);
  const settings = settingsOf(game);
  const state = zustand(game);
  if (state.phase !== A.PHASE.FINALE) {
    const neu = A.enterPhase(state, { phase: A.PHASE.FINALE, step: state.step, settings, now: Date.now() });
    finalizeAll(gameId, game, neu, settings);
    speichereZustand(gameId, neu);
  }
  emitArena(gameId);
  return zustand(spiel(gameId));
}

export function pause(gameId) {
  clearPhaseTimer(gameId);
  const game = spiel(gameId);
  if (!game) return;
  const state = zustand(game);
  if (state.deadline) {
    state.remainingMs = Math.max(0, state.deadline - Date.now());
    state.deadline = null;
    speichereZustand(gameId, state);
  }
  emitArena(gameId);
}

export function resume(gameId) {
  const game = spiel(gameId);
  if (!game) return;
  const state = zustand(game);
  if (state.remainingMs != null) {
    state.deadline = Date.now() + state.remainingMs;
    state.remainingMs = null;
    speichereZustand(gameId, state);
    armPhaseTimer(gameId, state);
  }
  emitArena(gameId);
}

/** Nach einem Serverneustart die Frist der laufenden Phase wieder scharf machen. */
export function rearm(gameId) {
  const game = spiel(gameId);
  if (!game || game.status !== 'playing') return;
  let state = zustand(game);
  // Im Internet-Betrieb läuft kein Timer. Lag die Seite länger still, können
  // mehrere Fristen abgelaufen sein - dann holen wir Phase für Phase nach.
  let schritte = 0;
  while (state?.deadline && state.deadline <= Date.now() && schritte < 12) {
    const neu = advance(gameId, { grund: 'nachholen' });
    schritte += 1;
    if (!neu || Number(neu.seq ?? 0) <= Number(state.seq ?? 0)) break;
    state = neu;
  }
  if (state?.deadline && state.deadline > Date.now()) armPhaseTimer(gameId, state);
}

// ---------- Antworten ----------

export function answer(playerId, displayIndex) {
  const p = db.getPlayer(playerId);
  if (!p) return null;
  const game = spiel(p.gameId);
  if (!game || game.status !== 'playing') return playerView(playerId);
  const state = zustand(game);
  const res = A.lockAnswer(state, arenaOf(p), displayIndex);
  if (!res.ok) return playerView(playerId);

  savePlayerArena(p, res.arena);
  emitArena(p.gameId);

  // Haben alle eingeloggt, geht es ohne Warten in die Spannungspause.
  if (A.allLockedIn(alsArena(db.listPlayers(p.gameId)))) advance(p.gameId, { grund: 'alle_eingeloggt' });
  return playerView(playerId);
}

export function useJoker(playerId, typ = 'fifty') {
  const p = db.getPlayer(playerId);
  if (!p) return { ok: false, reason: 'unbekannt' };
  if (typ !== 'fifty') return { ok: false, reason: 'joker_in_diesem_modus_nicht', view: playerView(playerId) };
  const game = spiel(p.gameId);
  const settings = settingsOf(game);
  const state = zustand(game);
  const q = state.qid ? questionById(game.setId, state.qid) : null;
  if (!q) return { ok: false, reason: 'keine_offene_frage', view: playerView(playerId) };

  const hidden = G.fiftyFiftyHidden(q, state.order);
  const res = A.useFifty(state, arenaOf(p), hidden, settings);
  if (!res.ok) return { ok: false, reason: res.reason, view: playerView(playerId) };

  savePlayerArena(p, res.arena);
  db.logEvent({ gameId: p.gameId, playerId, type: 'joker', payload: { joker: 'fifty', qid: q.id, step: state.step } });
  emitArena(p.gameId);
  return { ok: true, type: 'fifty', payload: { hidden }, view: playerView(playerId) };
}

// ---------- Ansichten ----------

/** Liste der Büsten für die Arena. Während der Frage ohne Angaben zu den anderen. */
function avatarListe(players, state, settings) {
  const zeigeLicht = [A.PHASE.REVEAL_ARENA, A.PHASE.REVEAL_ANSWER, A.PHASE.FINALE].includes(state.phase);
  return players
    .filter((p) => {
      const a = arenaOf(p);
      if (a.role === A.ROLE.SPIELER && a.alive) return true;
      // Ausgeschiedene nur, solange sie gezeigt werden sollen
      return Boolean(a.eliminatedAtStep) && settings.showEliminated !== false;
    })
    .map((p) => {
      const a = arenaOf(p);
      const dabei = A.isInGame(a);
      return {
        id: p.id,
        name: p.name,
        emoji: p.avatar?.emoji ?? '🙂',
        // Welche animierte Figur dazugehört, rechnet der Server: So bekommen
        // die ersten zehn Personen zehn verschiedene Figuren.
        figur: figurFuer(p.avatar?.emoji ?? ''),
        color: p.avatar?.color ?? DEFAULT_AVATAR_COLOR,
        alive: dabei,
        eliminatedAtStep: a.eliminatedAtStep ?? null,
        connected: p.connected,
        // Nur «hat eingeloggt», nie was - sonst könnte man vom Beamer abschreiben.
        eingeloggt: a.lockedIndex !== null,
        licht: zeigeLicht && dabei ? (a.lastCorrect ? 'gruen' : (a.lastCorrect === false ? 'rot' : null)) : null,
        raus: zeigeLicht && !dabei && a.eliminatedAtStep === state.step ? 'rot' : null,
      };
    })
    .sort((a, b) => Number(b.alive) - Number(a.alive) || a.name.localeCompare(b.name, 'de'));
}

/** Verteilung A-D der eingeloggten Antworten. */
function verteilung(players, state) {
  const zahlen = [0, 0, 0, 0];
  for (const p of players) {
    const a = arenaOf(p);
    if (a.lockedIndex == null) continue;
    if (a.lockedIndex >= 0 && a.lockedIndex < 4) zahlen[a.lockedIndex] += 1;
  }
  return zahlen;
}

function frageTeil(game, state, { hidden = [] } = {}) {
  const q = state.qid ? questionById(game.setId, state.qid) : null;
  if (!q || !state.order?.length) return null;
  return {
    qid: q.id,
    text: q.question,
    step: state.step,
    block: blockOfStep(state.step),
    answers: state.order.map((originalIdx, displayIdx) => ({
      index: displayIdx,
      letter: 'ABCD'[displayIdx],
      text: q.answers[originalIdx].text,
      hidden: hidden.includes(displayIdx),
    })),
    timeLimit: state.timeLimit,
    deadline: state.deadline,
    remainingMs: restMs(state),
  };
}

function aufloesungsTeil(game, state, players, settings) {
  const q = state.qid ? questionById(game.setId, state.qid) : null;
  if (!q) return null;
  return {
    correctIndex: G.correctDisplayIndex(q, state.order),
    correctText: q.answers.find((a) => a.correct)?.text ?? '',
    explanation: q.explanation ?? '',
    source: q.source ?? '',
    distribution: settings.showDistribution !== false ? verteilung(players, state) : null,
  };
}

function finaleTeil(players, state, settings) {
  const champions = A.survivors(alsArena(players)).map((x) => {
    const p = players.find((y) => y.id === x.id);
    return { id: p.id, name: p.name, emoji: p.avatar?.emoji ?? '🙂', color: p.avatar?.color ?? DEFAULT_AVATAR_COLOR };
  });
  const byStep = A.eliminationsByStep(alsArena(players));
  const raus = [...byStep.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([step, ids]) => ({
      step,
      points: pointsForStep(step - 1, settings.ladder),
      namen: ids.map((id) => players.find((p) => p.id === id)?.name).filter(Boolean).sort((a, b) => a.localeCompare(b, 'de')),
    }));
  return { champions, raus, step: state.step };
}

function arenaKern(game, state, players, settings) {
  const alle = alsArena(players);
  return {
    phase: state.phase,
    step: state.step,
    totalSteps: Math.min(TOTAL_STEPS, A.lastPlayableStep(state.plan ?? []) || TOTAL_STEPS),
    points: pointsForStep(state.step, settings.ladder),
    ladder: settings.ladder,
    counts: state.counts,
    allWrong: state.allWrong,
    keepAll: state.keepAll,
    aliveCount: A.aliveCount(alle),
    lockedCount: A.lockedCount(alle),
    totalCount: alle.filter((x) => x.arena.role === A.ROLE.SPIELER || x.arena.eliminatedAtStep).length,
    tempo: settings.tempo,
    wartetAufLehrperson: A.waitsForTeacher(state.phase, settings),
    timeLimit: state.timeLimit,
    deadline: state.deadline,
    remainingMs: restMs(state),
    paused: game.status === 'paused',
  };
}

/** Handy-Ansicht im Modus «Herausforderer». */
export function playerView(playerId) {
  const p = db.getPlayer(playerId);
  if (!p) return null;
  const game = spiel(p.gameId);
  if (!game) return null;
  const settings = settingsOf(game);
  const state = zustand(game);
  const players = db.listPlayers(p.gameId);
  const arena = arenaOf(p);

  const zeigeFrage = state.phase === A.PHASE.QUESTION;
  const zeigeAufloesung = state.phase === A.PHASE.REVEAL_ANSWER;

  return {
    player: { id: p.id, name: p.name, avatar: p.avatar ?? null },
    game: {
      id: game.id, code: game.code, status: game.status, mode: game.mode,
      modeLabel: 'Herausforderer', showGrade: settings.showGrade,
      jokersEnabled: settings.jokersEnabled, jokerCost: settings.jokerCost,
      countsForGrade: settings.countsForGrade,
    },
    arena: {
      ...arenaKern(game, state, players, settings),
      avatare: avatarListe(players, state, settings),
      mich: {
        role: arena.role,
        alive: A.isInGame(arena),
        lockedIndex: arena.lockedIndex,
        lastCorrect: arena.lastCorrect,
        eliminatedAtStep: arena.eliminatedAtStep ?? null,
        jokerUsed: Boolean(arena.jokerUsed),
        hidden: arena.hidden ?? [],
      },
      finale: state.phase === A.PHASE.FINALE ? finaleTeil(players, state, settings) : null,
    },
    question: (zeigeFrage || zeigeAufloesung) ? frageTeil(game, state, { hidden: arena.hidden ?? [] }) : null,
    reveal: zeigeAufloesung ? aufloesungsTeil(game, state, players, settings) : null,
    result: p.result ?? null,
    serverTime: Date.now(),
  };
}

/** Beamer-Ansicht im Modus «Herausforderer». */
export function beamerView(gameId) {
  const game = spiel(gameId);
  if (!game) return null;
  const settings = settingsOf(game);
  const state = zustand(game);
  const players = db.listPlayers(gameId);
  const zeigeFrage = [A.PHASE.QUESTION, A.PHASE.LOCKED].includes(state.phase);
  const zeigeAufloesung = state.phase === A.PHASE.REVEAL_ANSWER;

  return {
    ...arenaKern(game, state, players, settings),
    avatare: avatarListe(players, state, settings),
    question: (zeigeFrage || zeigeAufloesung)
      ? frageTeil(game, state)
      : null,
    reveal: zeigeAufloesung ? aufloesungsTeil(game, state, players, settings) : null,
    finale: state.phase === A.PHASE.FINALE ? finaleTeil(players, state, settings) : null,
    sound: settings.soundOnBeamer !== false,
  };
}

/** Zusatzangaben für das Lehrer-Dashboard. */
export function dashboardView(gameId) {
  const game = spiel(gameId);
  if (!game) return null;
  const settings = settingsOf(game);
  const state = zustand(game);
  const players = db.listPlayers(gameId);
  return {
    ...arenaKern(game, state, players, settings),
    spieler: players.map((p) => {
      const a = arenaOf(p);
      return {
        id: p.id,
        avatar: p.avatar ?? null,
        role: a.role,
        alive: A.isInGame(a),
        eliminatedAtStep: a.eliminatedAtStep ?? null,
        eingeloggt: a.lockedIndex !== null,
        jokerUsed: Boolean(a.jokerUsed),
      };
    }),
  };
}

/** Frage-IDs, die für das Training gesperrt sind, solange das Spiel läuft. */
export function lockedQuestionIds(game) {
  if (!game || game.status === 'ended') return [];
  return A.lockedQuestionIds(zustand(game));
}
