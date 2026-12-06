// Auswertungen nach dem Spiel: Resultate, pro Frage, pro Lernziel, Einzelprotokoll.
import * as db from './db.js';
import { defaultSettings } from './defaults.js';
import { evaluatePlayer, pointsForStep } from './grading.js';
import { STATUS } from './game.js';

const STATUS_TEXT = {
  [STATUS.WARTEN]: 'wartet',
  [STATUS.WAHL]: 'spielt',
  [STATUS.FRAGE]: 'spielt',
  [STATUS.RUECKMELDUNG]: 'spielt',
  [STATUS.AUSGESTIEGEN]: 'ausgestiegen',
  [STATUS.AUSGESCHIEDEN]: 'ausgeschieden',
  [STATUS.FERTIG]: 'fertig',
};

export function statusText(status) {
  return STATUS_TEXT[status] ?? status;
}

function settingsOf(game) {
  return { ...defaultSettings(game.mode), ...game.settings, mode: game.mode };
}

/** Resultattabelle: Name, Stufe, Punkte, Abzug, Endpunkte, Note. */
export function results(gameId) {
  const game = db.hydrateGame(db.getGameRow(gameId));
  if (!game) return null;
  const settings = settingsOf(game);
  const rows = db.listPlayers(gameId).map((p) => {
    const evaluation = p.result ?? evaluatePlayer({
      completedStep: p.state.completedStep,
      eliminated: p.state.status === STATUS.AUSGESCHIEDEN,
      jokersUsedCount: p.state.jokersUsedCount ?? 0,
      settings,
    });
    const answers = db.answersForPlayer(p.id);
    return {
      playerId: p.id,
      name: p.name,
      status: statusText(p.state.status),
      step: evaluation.completedStep ?? p.state.completedStep,
      currentStep: p.state.step,
      rawPoints: evaluation.rawPoints ?? pointsForStep(p.state.completedStep, settings.ladder),
      deduction: evaluation.deduction ?? 0,
      finalPoints: evaluation.finalPoints ?? 0,
      grade: evaluation.grade ?? null,
      jokersUsedCount: p.state.jokersUsedCount ?? 0,
      hearts: p.state.hearts,
      substitutions: p.state.substitutions ?? 0,
      questionsSeen: answers.length,
      questionsCorrect: answers.filter((a) => a.correct).length,
      goalFeedback: evaluation.goalFeedback ?? null,
    };
  });
  rows.sort((a, b) => b.finalPoints - a.finalPoints || a.name.localeCompare(b.name, 'de'));
  return { game, settings, rows };
}

/** Auswertung pro Frage: gesehen, richtig, häufigste falsche Antwort. */
export function perQuestion(gameId) {
  const game = db.hydrateGame(db.getGameRow(gameId));
  if (!game) return null;
  const questions = db.getQuestions(game.setId);
  const byId = new Map(questions.map((q) => [q.id, q]));
  const stats = new Map();

  for (const row of db.answersForGame(gameId)) {
    const cur = stats.get(row.qid) ?? {
      qid: row.qid, seen: 0, correct: 0, timedOut: 0, wrongCounts: new Map(), msSum: 0,
    };
    cur.seen += 1;
    if (row.correct) cur.correct += 1;
    if (row.timed_out) cur.timedOut += 1;
    if (!row.correct && row.chosen_text) {
      cur.wrongCounts.set(row.chosen_text, (cur.wrongCounts.get(row.chosen_text) ?? 0) + 1);
    }
    cur.msSum += row.ms ?? 0;
    stats.set(row.qid, cur);
  }

  const out = [...stats.values()].map((s) => {
    const q = byId.get(s.qid);
    const wrong = [...s.wrongCounts.entries()].sort((a, b) => b[1] - a[1]);
    return {
      qid: s.qid,
      step: q?.step ?? null,
      block: q?.block ?? null,
      question: q?.question ?? '(Frage wurde gelöscht)',
      learningGoal: q?.learning_goal ?? null,
      source: q?.source ?? '',
      seen: s.seen,
      correct: s.correct,
      timedOut: s.timedOut,
      quote: s.seen ? s.correct / s.seen : 0,
      avgSeconds: s.seen ? Math.round(s.msSum / s.seen / 100) / 10 : 0,
      topWrongAnswer: wrong[0]?.[0] ?? null,
      topWrongCount: wrong[0]?.[1] ?? 0,
    };
  });
  out.sort((a, b) => (a.step ?? 0) - (b.step ?? 0) || a.qid.localeCompare(b.qid));
  return { game, rows: out };
}

/** Ampel: über 75 % gruen, 50-75 % gelb, unter 50 % rot. */
export function trafficLight(quote) {
  const pct = quote * 100;
  if (pct > 75) return 'gruen';
  if (pct >= 50) return 'gelb';
  return 'rot';
}

/** Auswertung pro Lernziel mit Ampel. */
export function perGoal(gameId) {
  const game = db.hydrateGame(db.getGameRow(gameId));
  if (!game) return null;
  const setRow = db.getSetRow(game.setId);
  const goals = JSON.parse(setRow?.learning_goals ?? '[]');
  const goalText = new Map(goals.map((g) => [g.id, g.text]));
  const questions = new Map(db.getQuestions(game.setId).map((q) => [q.id, q]));

  const stats = new Map();
  for (const row of db.answersForGame(gameId)) {
    const q = questions.get(row.qid);
    const goal = q?.learning_goal;
    if (!goal) continue;
    const cur = stats.get(goal) ?? { goal, total: 0, correct: 0, questionIds: new Set() };
    cur.total += 1;
    if (row.correct) cur.correct += 1;
    cur.questionIds.add(row.qid);
    stats.set(goal, cur);
  }

  const rows = [...stats.values()].map((s) => ({
    goal: s.goal,
    text: goalText.get(s.goal) ?? '',
    answers: s.total,
    correct: s.correct,
    quote: s.total ? s.correct / s.total : 0,
    light: trafficLight(s.total ? s.correct / s.total : 0),
    questionCount: s.questionIds.size,
  }));
  rows.sort((a, b) => a.goal.localeCompare(b.goal, 'de', { numeric: true }));

  // Lernziele ohne Antworten mit anzeigen, damit nichts fehlt.
  for (const g of goals) {
    if (!rows.some((r) => r.goal === g.id)) {
      rows.push({ goal: g.id, text: g.text, answers: 0, correct: 0, quote: 0, light: 'grau', questionCount: 0 });
    }
  }
  rows.sort((a, b) => a.goal.localeCompare(b.goal, 'de', { numeric: true }));
  return { game, rows };
}

/** Einzelprotokoll einer Schülerin oder eines Schülers, druckbar. */
export function protocol(gameId, playerId) {
  const game = db.hydrateGame(db.getGameRow(gameId));
  const player = db.getPlayer(playerId);
  if (!game || !player) return null;
  const settings = settingsOf(game);
  const questions = new Map(db.getQuestions(game.setId).map((q) => [q.id, q]));
  const leaveEvents = db.eventsForGame(gameId, 'verlassen').filter((e) => e.player_id === playerId);

  const rows = db.answersForPlayer(playerId).map((r, i) => {
    const q = questions.get(r.qid);
    const correctAnswer = q?.answers.find((a) => a.correct)?.text ?? '';
    return {
      nr: i + 1,
      qid: r.qid,
      askedStep: r.asked_step,
      questionStep: r.question_step,
      fromFallback: Boolean(r.from_fallback),
      question: q?.question ?? '(Frage wurde gelöscht)',
      chosen: r.timed_out ? '(Zeit abgelaufen)' : (r.chosen_text ?? '-'),
      correctAnswer,
      correct: Boolean(r.correct),
      timedOut: Boolean(r.timed_out),
      seconds: r.ms != null ? Math.round(r.ms / 100) / 10 : null,
      jokers: JSON.parse(r.jokers ?? '[]'),
      learningGoal: q?.learning_goal ?? null,
      source: q?.source ?? '',
      explanation: q?.explanation ?? '',
    };
  });

  const evaluation = player.result ?? evaluatePlayer({
    completedStep: player.state.completedStep,
    eliminated: player.state.status === STATUS.AUSGESCHIEDEN,
    jokersUsedCount: player.state.jokersUsedCount ?? 0,
    settings,
  });

  return {
    game: { ...game, setTitle: db.getSetRow(game.setId)?.title ?? '' },
    settings,
    player: { id: player.id, name: player.name, status: statusText(player.state.status) },
    evaluation,
    rows,
    leaves: leaveEvents.length,
    totals: {
      seen: rows.length,
      correct: rows.filter((r) => r.correct).length,
      timedOut: rows.filter((r) => r.timedOut).length,
      seconds: rows.reduce((s, r) => s + (r.seconds ?? 0), 0),
      jokers: rows.flatMap((r) => r.jokers),
    },
  };
}
