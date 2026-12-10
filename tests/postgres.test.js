/**
 * Prüft das Postgres-Backend (Internet-Betrieb) gegen eine Postgres-Attrappe.
 *
 * Wichtig ist nicht SQL-Feinheit, sondern: Überlebt der Spielstand den Weg
 * «laden -> synchrone Logik -> sichern -> neu laden»? Genau das passiert auf
 * Vercel zwischen zwei Anfragen, weil dort kein Programm weiterläuft.
 */
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { newDb } from 'pg-mem';
import * as pgdb from '../server/db-postgres.js';

let mem;

beforeAll(() => {
  mem = newDb();
  const { Pool } = mem.adapters.createPg();
  pgdb._setzePool(new Pool());
});

beforeEach(async () => {
  await pgdb.schemaSicherstellen();
  await pgdb.laden({ uebersicht: true });
  pgdb.deleteEverything();
  await pgdb.sichern();
});

const fragen = (n = 20) => Array.from({ length: n }, (_, i) => ({
  id: `q-${i + 1}`,
  step: (i % 15) + 1,
  question: `Frage ${i + 1}?`,
  answers: [
    { text: 'A', correct: i % 4 === 0 },
    { text: 'B', correct: i % 4 === 1 },
    { text: 'C', correct: i % 4 === 2 },
    { text: 'D', correct: i % 4 === 3 },
  ],
  explanation: 'Weil.',
}));

async function satzAnlegen() {
  await pgdb.laden({ uebersicht: true });
  const setId = pgdb.createSet({ title: 'Testsatz', subject: 'Geschichte', level: '2. Sek' });
  pgdb.replaceQuestions(setId, fragen());
  await pgdb.sichern();
  return setId;
}

describe('Postgres-Backend', () => {
  it('legt einen Fragensatz an und liest ihn nach dem Sichern wieder', async () => {
    const setId = await satzAnlegen();

    await pgdb.laden({ setId });
    const voll = pgdb.getFullSet(setId);
    expect(voll.set_title).toBe('Testsatz');
    expect(voll.questions).toHaveLength(20);
    expect(voll.questions[0].answers).toHaveLength(4);
  });

  it('zählt die Fragen in der Übersicht', async () => {
    await satzAnlegen();
    await pgdb.laden({ uebersicht: true });
    const liste = pgdb.listSets();
    expect(liste).toHaveLength(1);
    expect(liste[0].questionCount).toBe(20);
  });

  it('behält den Spielstand einer Person über mehrere Anfragen', async () => {
    const setId = await satzAnlegen();

    // Anfrage 1: Spiel und Person anlegen
    await pgdb.laden({ setId });
    const gameId = pgdb.createGame({ code: '1234', setId, mode: 'training', settings: { mode: 'training' } });
    const playerId = pgdb.createPlayer({
      gameId, name: 'Lea M.', token: 'tok-1', state: { step: 1, points: 0 },
    });
    pgdb.setGameStatus(gameId, 'playing');
    await pgdb.sichern();

    // Anfrage 2: Spielstand ändern
    await pgdb.laden({ gameId });
    expect(pgdb.getPlayer(playerId).name).toBe('Lea M.');
    pgdb.savePlayerState(playerId, { step: 4, points: 48 });
    pgdb.logAnswer({
      gameId, playerId, qid: 'q-1', askedStep: 1, questionStep: 1,
      chosenIndex: 0, chosenText: 'A', correct: true, ms: 1200, jokers: [],
    });
    await pgdb.sichern();

    // Anfrage 3: alles wieder da?
    await pgdb.laden({ gameId, antworten: true });
    expect(pgdb.getPlayer(playerId).state).toEqual({ step: 4, points: 48 });
    expect(pgdb.getGameRow(gameId).status).toBe('playing');
    expect(pgdb.answersForPlayer(playerId)).toHaveLength(1);
  });

  it('findet das Spiel über den Code und die Person über ihr Token', async () => {
    const setId = await satzAnlegen();
    await pgdb.laden({ setId });
    const gameId = pgdb.createGame({ code: '4321', setId, mode: 'training', settings: {} });
    pgdb.createPlayer({ gameId, name: 'Ben K.', token: 'tok-2', state: {} });
    await pgdb.sichern();

    await pgdb.laden({ code: '4321' });
    expect(pgdb.getGameByCode('4321')?.id).toBe(gameId);

    await pgdb.laden({ token: 'tok-2' });
    expect(pgdb.getPlayerByToken('tok-2')?.name).toBe('Ben K.');
  });

  it('schreibt zwei Personen unabhängig voneinander zurück', async () => {
    const setId = await satzAnlegen();
    await pgdb.laden({ setId });
    const gameId = pgdb.createGame({ code: '5555', setId, mode: 'training', settings: {} });
    const a = pgdb.createPlayer({ gameId, name: 'A', token: 'tok-a', state: { step: 1 } });
    const b = pgdb.createPlayer({ gameId, name: 'B', token: 'tok-b', state: { step: 1 } });
    await pgdb.sichern();

    // Zwei getrennte «Anfragen», wie zwei Handys gleichzeitig
    await pgdb.laden({ gameId });
    pgdb.savePlayerState(a, { step: 7 });
    await pgdb.sichern();

    await pgdb.laden({ gameId });
    pgdb.savePlayerState(b, { step: 3 });
    await pgdb.sichern();

    await pgdb.laden({ gameId });
    expect(pgdb.getPlayer(a).state.step).toBe(7);
    expect(pgdb.getPlayer(b).state.step).toBe(3);
  });

  it('merkt sich Avatare und verhindert doppelte Emojis', async () => {
    const setId = await satzAnlegen();
    await pgdb.laden({ setId });
    const gameId = pgdb.createGame({ code: '6666', setId, mode: 'herausforderer', settings: {} });
    const a = pgdb.createPlayer({ gameId, name: 'A', token: 't-a', state: {} });
    const b = pgdb.createPlayer({ gameId, name: 'B', token: 't-b', state: {} });
    pgdb.savePlayerAvatar(a, { emoji: '🦊', color: 'gold' });
    await pgdb.sichern();

    await pgdb.laden({ gameId });
    expect(pgdb.avatarTaken(gameId, '🦊')).toBe(true);
    expect(pgdb.avatarTaken(gameId, '🦊', a)).toBe(false);
    expect(pgdb.avatarTaken(gameId, '🐼')).toBe(false);
    expect(pgdb.getPlayer(b).avatar).toBeNull();
  });

  it('speichert den Arena-Zustand des Modus «Herausforderer»', async () => {
    const setId = await satzAnlegen();
    await pgdb.laden({ setId });
    const gameId = pgdb.createGame({ code: '7777', setId, mode: 'herausforderer', settings: {} });
    pgdb.saveRoundState(gameId, { phase: 'question', step: 3 });
    await pgdb.sichern();

    await pgdb.laden({ gameId });
    expect(pgdb.getRoundState(gameId)).toEqual({ phase: 'question', step: 3 });
  });

  /**
   * Im Internet-Betrieb können zwei Anfragen im selben Moment merken «die Zeit
   * ist um». Ohne Schutz würde eine Phase doppelt weitergeschaltet. Die
   * Zählnummer im Zustand verhindert das: Nur der neuere Zustand wird genommen.
   */
  it('nimmt keinen Phasenwechsel an, der auf einem alten Stand beruht', async () => {
    const setId = await satzAnlegen();
    await pgdb.laden({ setId });
    const gameId = pgdb.createGame({ code: '6666', setId, mode: 'herausforderer', settings: {} });
    pgdb.saveRoundState(gameId, { phase: 'frage', step: 1, seq: 1 });
    await pgdb.sichern();

    // Anfrage A liest Stand 1 und schaltet auf Stand 2 weiter.
    await pgdb.laden({ gameId });
    pgdb.saveRoundState(gameId, { phase: 'auflösung', step: 1, seq: 2 });
    await pgdb.sichern();

    // Anfrage B hatte denselben Stand 1 gelesen und will ebenfalls auf 2.
    await pgdb.laden({ gameId });
    pgdb.saveRoundState(gameId, { phase: 'frage', step: 2, seq: 2 });
    await pgdb.sichern();

    await pgdb.laden({ gameId });
    expect(pgdb.getRoundState(gameId)).toEqual({ phase: 'auflösung', step: 1, seq: 2 });

    // Ein echter nächster Schritt geht weiterhin durch.
    pgdb.saveRoundState(gameId, { phase: 'frage', step: 2, seq: 3 });
    await pgdb.sichern();
    await pgdb.laden({ gameId });
    expect(pgdb.getRoundState(gameId)).toEqual({ phase: 'frage', step: 2, seq: 3 });
  });

  it('zählt die Stimmen für den Klassen-Joker', async () => {
    const setId = await satzAnlegen();
    await pgdb.laden({ setId });
    const gameId = pgdb.createGame({ code: '8888', setId, mode: 'lernstand', settings: {} });
    const a = pgdb.createPlayer({ gameId, name: 'A', token: 'v-a', state: {} });
    const b = pgdb.createPlayer({ gameId, name: 'B', token: 'v-b', state: {} });
    const c = pgdb.createPlayer({ gameId, name: 'C', token: 'v-c', state: {} });
    for (const [pid, idx] of [[a, 2], [b, 2], [c, 0]]) {
      pgdb.logAnswer({
        gameId, playerId: pid, qid: 'q-5', askedStep: 5, questionStep: 5,
        chosenIndex: idx, chosenText: 'x', correct: false, jokers: [],
      });
    }
    await pgdb.sichern();

    await pgdb.laden({ gameId, antworten: true });
    expect(pgdb.votesForQuestion(gameId, 'q-5')).toEqual({ votes: [1, 0, 2, 0], total: 3 });
    expect(pgdb.votesForQuestion(gameId, 'q-5', c)).toEqual({ votes: [0, 0, 2, 0], total: 2 });
  });

  it('warnt laut, wenn ein Bereich gar nicht geladen wurde', async () => {
    await pgdb.laden({ uebersicht: true });
    // «questions» wurde nicht geladen - das muss auffallen und nicht still leer sein.
    expect(() => pgdb.getQuestions(1)).toThrow(/nicht geladen/);
  });
});
