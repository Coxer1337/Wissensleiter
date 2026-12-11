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

describe('Herausforderer im Internet-Betrieb: Figur zugelost, Ablauf von selbst', () => {
  let setId;
  let gameId;
  let code;
  const spieler = [];

  it('legt ein Spiel an und lost jedem Kind beim Beitreten eine Figur zu', async () => {
    setId = await anfrage({ uebersicht: true }, () => {
      const id = db.createSet({ title: 'Arena-Satz', subject: 'Geschichte', level: '2. Sek' });
      db.replaceQuestions(id, fragen());
      return id;
    });
    gameId = await anfrage({ uebersicht: true, setId }, () => engine.createGame({ setId, mode: 'herausforderer' }).id);
    code = await anfrage({ gameId }, () => db.hydrateGame(db.getGameRow(gameId)).code);

    for (const name of ['Ana B.', 'Beat C.', 'Cora D.']) {
      const info = await anfrage({ gameId }, () => engine.joinGame({ code, name }));
      spieler.push(info);
      // Keine Wahl, kein Zwischenschritt: Die Figur steht sofort.
      const v = await anfrage({ token: info.token }, () => engine.view(info.playerId));
      expect(v.player.avatar?.emoji).toBeTruthy();
    }

    const emojis = new Set();
    for (const s of spieler) {
      const v = await anfrage({ token: s.token }, () => engine.view(s.playerId));
      emojis.add(v.player.avatar.emoji);
    }
    expect(emojis.size).toBe(3);
  });

  it('schickt jedem Gerät dieselbe Figur, die auch die Arena zeigt', async () => {
    // Das Kind sieht seine Figur an drei Orten: auf dem eigenen Gerät, in der
    // kleinen Arena darunter und auf dem Beamer. Rechnet eine Stelle selber,
    // sitzt beim Auflösen plötzlich ein anderes Tier da.
    for (const s of spieler) {
      const v = await anfrage({ token: s.token }, () => engine.view(s.playerId));
      const inArena = v.arena.avatare.find((a) => a.id === s.playerId);
      expect(v.player.avatar.figur).toBeTruthy();
      expect(v.player.avatar.figur).toBe(inArena.figur);
    }
  });

  it('kennt keinen Weg mehr, den Avatar selbst zu wählen', () => {
    expect(ereignisse.ERLAUBT).not.toContain('spieler:avatar');
    expect(ereignisse.ERLAUBT).not.toContain('spieler:avatare');
    expect(ereignisse.SPIELER['spieler:avatar']).toBeUndefined();
    expect(engine.setArenaAvatar).toBeUndefined();
  });

  it('läuft ohne Knopfdruck der Lehrperson von Phase zu Phase', async () => {
    await anfrage({ gameId }, () => engine.startGame(gameId));
    const phase = async () => anfrage({ gameId }, () => {
      engine.aufholenSpiel(gameId);
      return engine.dashboard(gameId).arena.phase;
    });

    expect(await phase()).toBe('round_intro');

    // Die Frist der Ankündigung künstlich ablaufen lassen - genau das tut die
    // Zeit, während niemand eine Anfrage schickt.
    const fristAbgelaufen = async () => anfrage({ gameId }, () => {
      const g = db.hydrateGame(db.getGameRow(gameId));
      const zustand = g.roundState;
      if (!zustand?.deadline) return;
      zustand.deadline = Date.now() - 1000;
      // Zählnummer hochsetzen, sonst weist die Datenbank den Stand als
      // veraltet ab - die Sperre gegen doppelte Phasenwechsel.
      zustand.seq = Number(zustand.seq ?? 0) + 1;
      db.saveRoundState(gameId, zustand);
    });

    await fristAbgelaufen();
    expect(await phase()).toBe('question');

    // Alle loggen ein, dann läuft der Rest von allein durch.
    for (const s of spieler) {
      await anfrage({ token: s.token }, () => ereignisse.fuerSpieler('spieler:antwort', s.playerId, { index: 0 }));
    }
    const gesehen = new Set([await phase()]);
    for (let i = 0; i < 8; i += 1) {
      await fristAbgelaufen();
      gesehen.add(await phase());
    }
    expect(gesehen.has('reveal_arena')).toBe(true);
    expect(gesehen.has('reveal_answer')).toBe(true);
    // Ohne einen einzigen Aufruf von engine.arenaWeiter ist die nächste
    // Frage dran - genau das war der Wunsch.
    expect(gesehen.has('round_intro') || gesehen.has('finale')).toBe(true);
  });
});
