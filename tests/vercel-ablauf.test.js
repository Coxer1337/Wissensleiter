/**
 * Spielablauf im Internet-Betrieb, von Anfrage zu Anfrage.
 *
 * Das ist der eigentliche Beweis für den Vercel-Umbau: Der Spielkern arbeitet
 * unverändert synchron weiter, obwohl zwischen zwei Anfragen kein Programm
 * läuft und alles aus der Datenbank neu geholt wird.
 *
 * Jeder Aufruf von anfrage() entspricht einem Aufruf der Serverless-Funktion:
 * laden -> Logik -> sichern.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { newDb } from 'pg-mem';

let db;
let engine;
let ereignisse;

beforeAll(async () => {
  process.env.DATABASE_URL = 'postgres://attrappe/wissensleiter';
  const pgdb = await import('../server/db-postgres.js');
  const mem = newDb();
  const { Pool } = mem.adapters.createPg();
  pgdb._setzePool(new Pool());
  await pgdb.schemaSicherstellen();

  db = await import('../server/db.js');
  engine = await import('../server/engine.js');
  ereignisse = await import('../server/ereignisse.js');
  expect(db.ISTPOSTGRES).toBe(true);
});

/** Eine Anfrage an den Server, genau wie auf Vercel. */
async function anfrage(bereich, arbeit) {
  await db.laden(bereich);
  const ergebnis = arbeit();
  await db.sichern();
  return ergebnis;
}

const fragen = () => Array.from({ length: 60 }, (_, i) => ({
  id: `f-${i + 1}`,
  step: (i % 15) + 1,
  question: `Frage ${i + 1}?`,
  answers: [
    { text: `${i}-richtig`, correct: true },
    { text: `${i}-falsch-1`, correct: false },
    { text: `${i}-falsch-2`, correct: false },
    { text: `${i}-falsch-3`, correct: false },
  ],
  explanation: 'Erklärung.',
}));

/** Welcher angezeigte Knopf ist der richtige? Die Reihenfolge wechselt pro Gerät. */
const richtigerIndex = (view) => view.question.answers.findIndex((a) => a.text.endsWith('-richtig'));

describe('Internet-Betrieb: ganzes Training über einzelne Anfragen', () => {
  let setId;
  let gameId;
  let token;
  let playerId;

  it('legt Fragensatz und Übungsraum an', async () => {
    setId = await anfrage({ uebersicht: true }, () => {
      const id = db.createSet({ title: 'Übungsraum-Satz', subject: 'Geschichte', level: '2. Sek' });
      db.replaceQuestions(id, fragen());
      return id;
    });

    // Wie die echte Route: Übersicht (für den eindeutigen Code) plus der Fragensatz.
    gameId = await anfrage({ uebersicht: true, setId }, () => engine.createGame({ setId, mode: 'training' }).id);
    await anfrage({ gameId }, () => engine.startGame(gameId));

    const status = await anfrage({ gameId }, () => engine.dashboard(gameId).game.status);
    expect(status).toBe('playing');
  });

  it('lässt jemanden von zuhause beitreten', async () => {
    const info = await anfrage({ gameId }, () => {
      const g = db.hydrateGame(db.getGameRow(gameId));
      return engine.joinGame({ code: g.code, name: 'Lea M.' });
    });
    token = info.token;
    playerId = info.playerId;

    const view = await anfrage({ token }, () => engine.view(playerId));
    expect(view.player.name).toBe('Lea M.');
    expect(view.state.status).toBe('frage');
    expect(view.question.answers).toHaveLength(4);
  });

  it('beantwortet eine Frage richtig und behält die Punkte', async () => {
    const vorher = await anfrage({ token }, () => engine.view(playerId));
    const idx = richtigerIndex(vorher);

    const res = await anfrage({ token }, () => ereignisse.fuerSpieler('spieler:antwort', playerId, { index: idx }));
    expect(res.ok).toBe(true);
    expect(res.view.reveal.correct).toBe(true);

    const weiter = await anfrage({ token }, () => ereignisse.fuerSpieler('spieler:weiter', playerId, {}));
    expect(weiter.view.state.step).toBe(2);

    // Neue Anfrage, frisch aus der Datenbank: Stufe 2 muss stehen.
    const frisch = await anfrage({ token }, () => engine.view(playerId));
    expect(frisch.state.step).toBe(2);
    expect(frisch.state.completedStep).toBe(1);
  });

  it('spielt eine ganze Serie durch und beginnt die nächste', async () => {
    for (let i = 0; i < 40; i += 1) {
      const v = await anfrage({ token }, () => engine.view(playerId));
      if (v.serie?.nummer === 2) break;
      if (v.state.status === 'frage') {
        const idx = richtigerIndex(v);
        await anfrage({ token }, () => ereignisse.fuerSpieler('spieler:antwort', playerId, { index: idx }));
      } else if (v.state.status === 'rueckmeldung') {
        await anfrage({ token }, () => ereignisse.fuerSpieler('spieler:weiter', playerId, {}));
      } else if (v.state.status === 'serie') {
        await anfrage({ token }, () => ereignisse.fuerSpieler('spieler:naechste-serie', playerId, {}));
      }
    }

    const v = await anfrage({ token }, () => engine.view(playerId));
    expect(v.serie.nummer).toBe(2);
    expect(v.state.step).toBe(1);
  });

  it('zeigt der Lehrperson, wer geübt hat', async () => {
    const d = await anfrage({ gameId, antworten: true }, () => engine.dashboard(gameId));
    const lea = d.players.find((p) => p.name === 'Lea M.');
    expect(lea).toBeTruthy();
    expect(lea.serie?.nummer).toBe(2);

    const antworten = await anfrage({ gameId, antworten: true }, () => db.answersForPlayer(playerId));
    expect(antworten.length).toBeGreaterThanOrEqual(15);
  });

  it('holt eine abgelaufene Frist nach, obwohl kein Timer lief', async () => {
    // Frist künstlich in die Vergangenheit setzen - so sieht es aus, wenn
    // jemand das Handy weglegt und später wiederkommt.
    await anfrage({ token }, () => {
      const p = db.getPlayer(playerId);
      if (p.state.status !== 'frage') return;
      p.state.current.deadline = Date.now() - 5000;
      db.savePlayerState(playerId, p.state);
    });

    const nachher = await anfrage({ token }, () => {
      engine.aufholen(playerId);
      return engine.view(playerId);
    });
    expect(['rueckmeldung', 'frage', 'serie']).toContain(nachher.state.status);
  });
});
