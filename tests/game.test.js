import { describe, it, expect } from 'vitest';
import * as G from '../server/game.js';
import { defaultSettings } from '../server/defaults.js';
import { evaluatePlayer } from '../server/grading.js';

const lernstand = () => defaultSettings('lernstand');
const training = () => defaultSettings('training');
const klassisch = () => defaultSettings('klassisch');

/** Spielstand auf eine bestimmte Situation bringen. */
function stand(settings, { step = 1, completedStep = 0, hearts, status = G.STATUS.FRAGE } = {}) {
  const s = G.createPlayerState(settings);
  s.step = step;
  s.completedStep = completedStep;
  if (hearts !== undefined) s.hearts = hearts;
  s.status = status;
  return s;
}

describe('Richtige Antwort', () => {
  it('bringt eine Stufe weiter und sichert die Punkte', () => {
    const s = lernstand();
    const { state, outcome } = G.applyAnswer(stand(s), { correct: true }, s);
    expect(outcome.correct).toBe(true);
    expect(state.completedStep).toBe(1);
    expect(state.step).toBe(2);
    expect(outcome.points).toBe(12);
    expect(state.hearts).toBe(3);
  });

  it('meldet das Erreichen einer Sicherheitsstufe', () => {
    const s = lernstand();
    const { outcome } = G.applyAnswer(stand(s, { step: 5, completedStep: 4 }), { correct: true }, s);
    expect(outcome.reachedSafety).toBe(true);
    expect(outcome.points).toBe(60);
  });

  it('beendet das Spiel nach Stufe 15', () => {
    const s = lernstand();
    const { state, outcome } = G.applyAnswer(stand(s, { step: 15, completedStep: 14 }), { correct: true }, s);
    expect(outcome.finished).toBe(true);
    expect(state.status).toBe(G.STATUS.FERTIG);
    expect(outcome.points).toBe(100);
  });
});

describe('Falsche Antwort mit 3, 2 und 1 Herz', () => {
  it('mit 3 Herzen: ein Herz weg, Punkte bleiben, Ersatzfrage derselben Stufe', () => {
    const s = lernstand();
    const { state, outcome } = G.applyAnswer(stand(s, { step: 7, completedStep: 6, hearts: 3 }), { correct: false }, s);
    expect(state.hearts).toBe(2);
    expect(state.step).toBe(7);               // bleibt auf derselben Stufe
    expect(state.completedStep).toBe(6);      // Punkte bleiben erhalten
    expect(outcome.replacement).toBe(true);
    expect(outcome.eliminated).toBe(false);
    expect(outcome.points).toBe(64);   // Stufe 6 geschafft = 64 Punkte
    expect(state.substitutions).toBe(1);
  });

  it('mit 2 Herzen: noch ein Herz weg, weiterhin im Spiel', () => {
    const s = lernstand();
    const { state, outcome } = G.applyAnswer(stand(s, { step: 7, completedStep: 6, hearts: 2 }), { correct: false }, s);
    expect(state.hearts).toBe(1);
    expect(outcome.eliminated).toBe(false);
    expect(state.status).toBe(G.STATUS.RUECKMELDUNG);
  });

  it('mit 1 Herz: ausgeschieden und Rückfall auf die Sicherheitsstufe', () => {
    const s = lernstand();
    const { state, outcome } = G.applyAnswer(stand(s, { step: 7, completedStep: 6, hearts: 1 }), { correct: false }, s);
    expect(state.hearts).toBe(0);
    expect(state.status).toBe(G.STATUS.AUSGESCHIEDEN);
    expect(outcome.eliminated).toBe(true);
    expect(outcome.points).toBe(60);
  });
});

describe('Rückfall auf die Sicherheitsstufe', () => {
  it('vor Stufe 5: null Punkte', () => {
    const s = lernstand();
    const { outcome } = G.applyAnswer(stand(s, { step: 3, completedStep: 2, hearts: 1 }), { correct: false }, s);
    expect(outcome.points).toBe(0);
  });

  it('nach Stufe 5: 60 Punkte', () => {
    const s = lernstand();
    const { outcome } = G.applyAnswer(stand(s, { step: 6, completedStep: 5, hearts: 1 }), { correct: false }, s);
    expect(outcome.points).toBe(60);
  });

  it('nach Stufe 10: 80 Punkte', () => {
    const s = lernstand();
    const { outcome } = G.applyAnswer(stand(s, { step: 13, completedStep: 12, hearts: 1 }), { correct: false }, s);
    expect(outcome.points).toBe(80);
  });

  it('genau auf Stufe 5 ausgeschieden heisst noch keine Sicherheit', () => {
    const s = lernstand();
    const { outcome } = G.applyAnswer(stand(s, { step: 5, completedStep: 4, hearts: 1 }), { correct: false }, s);
    expect(outcome.points).toBe(0);
  });
});

describe('Zeit abgelaufen', () => {
  it('zählt wie eine falsche Antwort', () => {
    const s = lernstand();
    const { state, outcome } = G.applyAnswer(stand(s, { step: 4, completedStep: 3, hearts: 3 }),
      { correct: true, timedOut: true }, s);
    expect(outcome.correct).toBe(false);
    expect(outcome.timedOut).toBe(true);
    expect(state.hearts).toBe(2);
  });

  it('führt mit dem letzten Herz zum Ausscheiden', () => {
    const s = lernstand();
    const { state, outcome } = G.applyAnswer(stand(s, { step: 9, completedStep: 8, hearts: 1 }),
      { timedOut: true }, s);
    expect(state.status).toBe(G.STATUS.AUSGESCHIEDEN);
    expect(outcome.points).toBe(60);
  });

  it('liefert pro Block das richtige Zeitlimit', () => {
    const s = lernstand();
    expect(G.timeLimitFor(3, s)).toBe(40);
    expect(G.timeLimitFor(8, s)).toBe(60);
    expect(G.timeLimitFor(13, s)).toBe(90);
    expect(G.timeLimitFor(3, { ...s, timerEnabled: false })).toBe(null);
  });
});

describe('Aussteigen', () => {
  it('behält die aktuellen Punkte', () => {
    const s = lernstand();
    const { state, outcome } = G.applyCashOut(stand(s, { step: 9, completedStep: 8 }), s);
    expect(state.status).toBe(G.STATUS.AUSGESTIEGEN);
    expect(outcome.points).toBe(72);
  });

  it('ist im Training nicht vorgesehen', () => {
    const s = training();
    const { outcome } = G.applyCashOut(stand(s, { step: 4, completedStep: 3 }), s);
    expect(outcome.ignored).toBe(true);
  });

  it('wird bei einem beendeten Spiel ignoriert', () => {
    const s = lernstand();
    const beendet = stand(s, { step: 9, completedStep: 8, status: G.STATUS.FERTIG });
    const { outcome } = G.applyCashOut(beendet, s);
    expect(outcome.ignored).toBe(true);
  });
});

describe('Wahl «Weiterspielen oder Aussteigen»', () => {
  it('erscheint im Lernstand erst beim letzten Herz', () => {
    const s = lernstand();
    expect(G.needsChoice(stand(s, { hearts: 3 }), s)).toBe(false);
    expect(G.needsChoice(stand(s, { hearts: 2 }), s)).toBe(false);
    expect(G.needsChoice(stand(s, { hearts: 1 }), s)).toBe(true);
  });

  it('erscheint im Modus «Klassisch» vor jeder Frage', () => {
    const s = klassisch();
    expect(G.needsChoice(stand(s, { hearts: 1 }), s)).toBe(true);
  });

  it('erscheint im Training nie', () => {
    const s = training();
    expect(G.needsChoice(stand(s, { hearts: null }), s)).toBe(false);
  });
});

describe('Modus Training', () => {
  it('hat unbegrenzt Herzen und scheidet nie aus', () => {
    const s = training();
    let state = G.createPlayerState(s);
    expect(state.hearts).toBe(null);
    state.status = G.STATUS.FRAGE;
    for (let i = 0; i < 5; i += 1) {
      const res = G.applyAnswer(state, { correct: false }, s);
      state = res.state;
      expect(res.outcome.eliminated).toBe(false);
      expect(state.hearts).toBe(null);
      state.status = G.STATUS.FRAGE;
    }
    expect(state.substitutions).toBe(5);
  });

  it('rechnet ohne Joker-Abzug', () => {
    const s = training();
    const r = evaluatePlayer({ completedStep: 10, eliminated: false, jokersUsedCount: 3, settings: s });
    expect(r.deduction).toBe(0);
    expect(r.finalPoints).toBe(80);
  });
});

describe('Modus Klassisch', () => {
  it('beendet das Spiel bei der ersten falschen Antwort', () => {
    const s = klassisch();
    const { state, outcome } = G.applyAnswer(stand(s, { step: 8, completedStep: 7, hearts: 1 }), { correct: false }, s);
    expect(state.status).toBe(G.STATUS.AUSGESCHIEDEN);
    expect(outcome.points).toBe(60);
  });
});

describe('Joker', () => {
  const frage = {
    id: 'q1', step: 3,
    answers: [
      { text: 'richtig', correct: true },
      { text: 'falsch 1', correct: false },
      { text: 'falsch 2', correct: false },
      { text: 'falsch 3', correct: false },
    ],
    hint: 'Ein Tipp',
  };

  it('kann jeden Joker nur einmal einsetzen', () => {
    const s = lernstand();
    const erst = G.applyJoker(stand(s), 'fifty', s, {});
    expect(erst.ok).toBe(true);
    expect(erst.state.jokersUsedCount).toBe(1);
    const zweit = G.applyJoker({ ...erst.state, status: G.STATUS.FRAGE }, 'fifty', s, {});
    expect(zweit.ok).toBe(false);
    expect(zweit.reason).toBe('joker_schon_benutzt');
  });

  it('verbraucht den Klassen-Joker nicht bei weniger als 3 Stimmen', () => {
    const s = lernstand();
    const res = G.applyJoker(stand(s), 'klasse', s, { voteCount: 2 });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('zu_wenige_stimmen');
    expect(res.state.jokersUsedCount).toBe(0);
    expect(res.state.jokers.klasse).toBe(false);
  });

  it('gibt den Klassen-Joker ab 3 Stimmen frei', () => {
    const s = lernstand();
    const res = G.applyJoker(stand(s), 'klasse', s, { voteCount: 3 });
    expect(res.ok).toBe(true);
  });

  it('verweigert den Heft-Joker ohne Hinweis', () => {
    const s = lernstand();
    expect(G.applyJoker(stand(s), 'heft', s, { hasHint: false }).reason).toBe('kein_hinweis_vorhanden');
    expect(G.applyJoker(stand(s), 'heft', s, { hasHint: true }).ok).toBe(true);
  });

  it('ist abgeschaltet, wenn die Lehrperson das so einstellt', () => {
    const s = { ...lernstand(), jokersEnabled: false };
    expect(G.applyJoker(stand(s), 'fifty', s, {}).reason).toBe('joker_abgeschaltet');
  });

  it('50:50 entfernt genau zwei falsche Antworten', () => {
    const order = [2, 0, 3, 1];
    const hidden = G.fiftyFiftyHidden(frage, order);
    expect(hidden).toHaveLength(2);
    const richtigeAnzeige = G.correctDisplayIndex(frage, order);
    expect(hidden).not.toContain(richtigeAnzeige);
  });

  it('rechnet die Stimmen des Klassen-Jokers auf die eigene Reihenfolge um', () => {
    const order = [2, 0, 3, 1];
    const stimmen = [5, 1, 2, 0]; // nach Original-Index
    expect(G.mapVotesToDisplay(stimmen, order)).toEqual([2, 5, 0, 1]);
  });
});

describe('Fragenauswahl', () => {
  const pool = [
    { id: 'a1', step: 1 }, { id: 'a2', step: 1 }, { id: 'a3', step: 1 },
    { id: 'b1', step: 2 },
    { id: 'c1', step: 3 },
  ];

  it('wählt eine Frage der passenden Stufe', () => {
    const res = G.pickQuestion({ pool, step: 1, seenIds: [] });
    expect(res.question.step).toBe(1);
    expect(res.fallback).toBe(false);
  });

  it('überspringt bereits gesehene Fragen', () => {
    const res = G.pickQuestion({ pool, step: 1, seenIds: ['a1', 'a2'] });
    expect(res.question.id).toBe('a3');
  });

  it('nimmt bei erschöpftem Pool eine Frage der nächstniedrigeren Stufe und vermerkt das', () => {
    const res = G.pickQuestion({ pool, step: 2, seenIds: ['b1'] });
    expect(res.question.step).toBe(1);
    expect(res.fallback).toBe(true);
    expect(res.repeated).toBe(false);
  });

  it('weicht nach oben aus, wenn unten nichts mehr frei ist', () => {
    const res = G.pickQuestion({ pool, step: 2, seenIds: ['b1', 'a1', 'a2', 'a3'] });
    expect(res.question.step).toBe(3);
    expect(res.fallback).toBe(true);
  });

  it('wiederholt erst, wenn gar nichts mehr frei ist', () => {
    const res = G.pickQuestion({ pool, step: 2, seenIds: pool.map((q) => q.id) });
    expect(res.repeated).toBe(true);
    expect(res.question).not.toBe(null);
  });

  it('liefert null bei leerem Pool', () => {
    const res = G.pickQuestion({ pool: [], step: 1, seenIds: [] });
    expect(res.question).toBe(null);
  });
});

describe('Antwortreihenfolge', () => {
  const frage = {
    id: 'q1', step: 1,
    answers: [
      { text: 'A', correct: false },
      { text: 'B', correct: true },
      { text: 'C', correct: false },
      { text: 'D', correct: false },
    ],
  };

  it('enthält jede Antwort genau einmal', () => {
    const order = G.buildAnswerOrder(frage);
    expect([...order].sort()).toEqual([0, 1, 2, 3]);
  });

  it('findet die richtige Antwort in der gemischten Anzeige wieder', () => {
    for (let i = 0; i < 50; i += 1) {
      const order = G.buildAnswerOrder(frage);
      const idx = G.correctDisplayIndex(frage, order);
      expect(frage.answers[order[idx]].correct).toBe(true);
    }
  });
});

describe('Ablaufsteuerung', () => {
  it('geht nach der Rückmeldung zur nächsten Frage', () => {
    const s = lernstand();
    const st = stand(s, { step: 3, completedStep: 2, hearts: 3, status: G.STATUS.RUECKMELDUNG });
    expect(G.toNextPhase(st, s).status).toBe(G.STATUS.FRAGE);
  });

  it('fragt beim letzten Herz zuerst nach der Entscheidung', () => {
    const s = lernstand();
    const st = stand(s, { step: 3, completedStep: 2, hearts: 1, status: G.STATUS.RUECKMELDUNG });
    expect(G.toNextPhase(st, s).status).toBe(G.STATUS.WAHL);
  });

  it('ignoriert Antworten, wenn gerade keine Frage läuft', () => {
    const s = lernstand();
    const st = stand(s, { status: G.STATUS.RUECKMELDUNG });
    const { outcome } = G.applyAnswer(st, { correct: true }, s);
    expect(outcome.ignored).toBe(true);
  });
});
