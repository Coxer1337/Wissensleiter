import { describe, it, expect } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as A from '../server/arena.js';
import {
  defaultSettings, TOTAL_STEPS, AVATAR_EMOJIS, FIGUREN, figurFuer,
} from '../server/defaults.js';

const arena = () => defaultSettings('herausforderer');

/** Fragenpool mit `proStufe` Fragen je Stufe. */
function pool(proStufe = 2, stufen = TOTAL_STEPS) {
  const out = [];
  for (let step = 1; step <= stufen; step += 1) {
    for (let i = 1; i <= proStufe; i += 1) out.push({ id: `s${step}-${i}`, step });
  }
  return out;
}

/** Spielende bauen: 'dabei' sind im Spiel, Zahl oder Liste von Einloggungen. */
function spielende(anzahl, { locked = null, role = A.ROLE.SPIELER } = {}) {
  return Array.from({ length: anzahl }, (_, i) => ({
    id: i + 1,
    arena: {
      ...A.createArenaPlayer({ role }),
      lockedIndex: Array.isArray(locked) ? locked[i] ?? null : locked,
    },
  }));
}

function zustand(ueberschreiben = {}) {
  return { ...A.createArenaState({ plan: pool(1).map((q) => q.id) }), ...ueberschreiben };
}

describe('Fragen festlegen', () => {
  it('nimmt pro Stufe genau eine Frage', () => {
    const plan = A.buildPlan({ pool: pool(3) });
    expect(plan).toHaveLength(TOTAL_STEPS);
    expect(new Set(plan).size).toBe(TOTAL_STEPS);
    plan.forEach((qid, i) => expect(qid.startsWith(`s${i + 1}-`)).toBe(true));
  });

  it('lässt Stufen ohne Frage leer und meldet die letzte spielbare Stufe', () => {
    const plan = A.buildPlan({ pool: pool(1, 7) });
    expect(plan.slice(0, 7).every(Boolean)).toBe(true);
    expect(plan[7]).toBe(null);
    expect(A.lastPlayableStep(plan)).toBe(7);
  });

  it('sperrt die Spielfragen für das Training', () => {
    const state = A.createArenaState({ plan: A.buildPlan({ pool: pool(2) }) });
    expect(A.lockedQuestionIds(state)).toHaveLength(TOTAL_STEPS);
  });
});

describe('Phasenwechsel', () => {
  it('geht von der Lobby in den Auftritt der Stufe 1', () => {
    const s = zustand();
    expect(A.nextPhase(s, { players: spielende(3) })).toEqual({ phase: A.PHASE.ROUND_INTRO, step: 1 });
  });

  it('läuft Auftritt → Frage → eingeloggt → Lichtshow → Auflösung durch', () => {
    const players = spielende(3);
    let s = zustand({ phase: A.PHASE.ROUND_INTRO, step: 4 });
    const kette = [A.PHASE.QUESTION, A.PHASE.LOCKED, A.PHASE.REVEAL_ARENA, A.PHASE.REVEAL_ANSWER];
    for (const erwartet of kette) {
      const next = A.nextPhase(s, { players });
      expect(next).toEqual({ phase: erwartet, step: 4 });
      s = { ...s, ...next };
    }
  });

  it('geht nach der Auflösung eine Stufe weiter', () => {
    const s = zustand({ phase: A.PHASE.REVEAL_ANSWER, step: 4 });
    expect(A.nextPhase(s, { players: spielende(2) })).toEqual({ phase: A.PHASE.ROUND_INTRO, step: 5 });
  });

  it('endet nach Stufe 15 im Finale', () => {
    const s = zustand({ phase: A.PHASE.REVEAL_ANSWER, step: TOTAL_STEPS });
    expect(A.nextPhase(s, { players: spielende(2) }).phase).toBe(A.PHASE.FINALE);
  });

  it('endet im Finale, wenn niemand mehr im Spiel ist', () => {
    const raus = spielende(3).map((p) => ({ ...p, arena: { ...p.arena, alive: false, eliminatedAtStep: 3 } }));
    const s = zustand({ phase: A.PHASE.REVEAL_ANSWER, step: 3 });
    expect(A.nextPhase(s, { players: raus }).phase).toBe(A.PHASE.FINALE);
  });

  it('endet früher, wenn der Fragenvorrat nicht reicht', () => {
    const s = { ...zustand({ phase: A.PHASE.REVEAL_ANSWER, step: 7 }), plan: A.buildPlan({ pool: pool(1, 7) }) };
    expect(A.nextPhase(s, { players: spielende(2) }).phase).toBe(A.PHASE.FINALE);
  });

  it('bleibt im Finale', () => {
    const s = zustand({ phase: A.PHASE.FINALE, step: 9 });
    expect(A.nextPhase(s, { players: spielende(1) })).toEqual({ phase: A.PHASE.FINALE, step: 9 });
  });

  it('setzt beim Eintritt in die Frage eine Frist aus dem Zeitlimit des Blocks', () => {
    const s = A.enterPhase(zustand(), {
      phase: A.PHASE.QUESTION, step: 1, settings: arena(), now: 1000,
    });
    expect(s.timeLimit).toBe(30);           // Block A
    expect(s.deadline).toBe(1000 + 30000);
  });

  it('setzt für Block C das längere Zeitlimit', () => {
    const s = A.enterPhase(zustand(), {
      phase: A.PHASE.QUESTION, step: 13, settings: arena(), now: 0,
    });
    expect(s.timeLimit).toBe(60);
  });

  it('holt beim Auftritt die Frage der Stufe aus dem Plan', () => {
    const plan = A.buildPlan({ pool: pool(2) });
    const s = A.enterPhase({ ...zustand(), plan }, {
      phase: A.PHASE.ROUND_INTRO, step: 6, settings: arena(), now: 0,
    });
    expect(s.qid).toBe(plan[5]);
    expect(s.counts).toBe(null);
  });
});

describe('Tempo', () => {
  it('wartet bei «manuell» auf den Knopf – aber nicht bei Frage und Spannungspause', () => {
    const s = { ...arena(), tempo: 'manuell' };
    expect(A.waitsForTeacher(A.PHASE.ROUND_INTRO, s)).toBe(true);
    expect(A.waitsForTeacher(A.PHASE.REVEAL_ARENA, s)).toBe(true);
    expect(A.waitsForTeacher(A.PHASE.REVEAL_ANSWER, s)).toBe(true);
    expect(A.waitsForTeacher(A.PHASE.QUESTION, s)).toBe(false);
    expect(A.waitsForTeacher(A.PHASE.LOCKED, s)).toBe(false);
  });

  it('wartet bei «automatisch» nie', () => {
    const s = { ...arena(), tempo: 'automatisch' };
    for (const p of Object.values(A.PHASE)) expect(A.waitsForTeacher(p, s)).toBe(false);
  });

  it('gibt bei «automatisch» für jede Phase eine Dauer', () => {
    const s = { ...arena(), tempo: 'automatisch' };
    expect(A.phaseDurationMs(A.PHASE.ROUND_INTRO, { settings: s })).toBe(5000);
    expect(A.phaseDurationMs(A.PHASE.REVEAL_ARENA, { settings: s })).toBe(5000);
    expect(A.phaseDurationMs(A.PHASE.REVEAL_ANSWER, { settings: s })).toBe(5000);
  });

  it('lässt die Spannungspause auch bei «manuell» 2,5 Sekunden dauern', () => {
    expect(A.phaseDurationMs(A.PHASE.LOCKED, { settings: arena() })).toBe(2500);
  });
});

describe('Antwort einloggen', () => {
  it('nimmt eine Antwort während der Frage an', () => {
    const s = zustand({ phase: A.PHASE.QUESTION, deadline: Date.now() + 10000 });
    const res = A.lockAnswer(s, A.createArenaPlayer(), 2, { now: Date.now() });
    expect(res.ok).toBe(true);
    expect(res.arena.lockedIndex).toBe(2);
  });

  it('lässt keine zweite Antwort zu', () => {
    const s = zustand({ phase: A.PHASE.QUESTION, deadline: Date.now() + 10000 });
    const erst = A.lockAnswer(s, A.createArenaPlayer(), 1).arena;
    const nochmals = A.lockAnswer(s, erst, 3);
    expect(nochmals.ok).toBe(false);
    expect(nochmals.reason).toBe('schon_eingeloggt');
    expect(nochmals.arena.lockedIndex).toBe(1);
  });

  it('nimmt nach Ablauf der Frist keine Antwort mehr an', () => {
    const s = zustand({ phase: A.PHASE.QUESTION, deadline: 1000 });
    expect(A.lockAnswer(s, A.createArenaPlayer(), 0, { now: 2000 }).ok).toBe(false);
  });

  it('nimmt ausserhalb der Frage keine Antwort an', () => {
    const s = zustand({ phase: A.PHASE.REVEAL_ARENA });
    expect(A.lockAnswer(s, A.createArenaPlayer(), 0).reason).toBe('keine_offene_frage');
  });

  it('nimmt von Zuschauenden und Ausgeschiedenen keine Antwort an', () => {
    const s = zustand({ phase: A.PHASE.QUESTION, deadline: Date.now() + 5000 });
    const zuschauer = A.createArenaPlayer({ role: A.ROLE.ZUSCHAUER });
    const raus = { ...A.createArenaPlayer(), alive: false, eliminatedAtStep: 2 };
    expect(A.lockAnswer(s, zuschauer, 1).reason).toBe('nicht_im_spiel');
    expect(A.lockAnswer(s, raus, 1).reason).toBe('nicht_im_spiel');
  });

  it('nimmt eine mit 50:50 weggestrichene Antwort nicht an', () => {
    const s = zustand({ phase: A.PHASE.QUESTION, deadline: Date.now() + 5000 });
    const mitJoker = { ...A.createArenaPlayer(), hidden: [1, 3] };
    expect(A.lockAnswer(s, mitJoker, 3).reason).toBe('weggestrichen');
    expect(A.lockAnswer(s, mitJoker, 0).ok).toBe(true);
  });
});

describe('Wiederverbinden während der Frage', () => {
  it('erlaubt die Antwort nach einem Verbindungsabbruch innerhalb der Frist', () => {
    const start = 10000;
    const s = A.enterPhase(zustand(), { phase: A.PHASE.QUESTION, step: 1, settings: arena(), now: start });
    // 20 Sekunden später zurück: Frist (30 s) läuft noch
    const res = A.lockAnswer(s, A.createArenaPlayer(), 1, { now: start + 20000 });
    expect(res.ok).toBe(true);
  });

  it('wertet die Frage als nicht beantwortet, wenn die Zeit abgelaufen ist', () => {
    const start = 10000;
    const s = A.enterPhase(zustand(), { phase: A.PHASE.QUESTION, step: 1, settings: arena(), now: start });
    expect(A.lockAnswer(s, A.createArenaPlayer(), 1, { now: start + 31000 }).reason).toBe('zeit_abgelaufen');
  });
});

describe('Später Beitritt', () => {
  it('kommt in der Lobby normal ins Spiel', () => {
    expect(A.roleForJoin('lobby')).toBe(A.ROLE.SPIELER);
  });

  it('muss nach dem Start zwischen Zuschauen und Training wählen', () => {
    expect(A.roleForJoin('playing')).toBe(A.ROLE.WAHL);
    const ap = A.createArenaPlayer({ role: A.roleForJoin('playing') });
    expect(ap.alive).toBe(false);
    expect(A.isInGame(ap)).toBe(false);
  });
});

describe('Alle eingeloggt', () => {
  it('meldet erst, wenn alle Verbliebenen eingeloggt haben', () => {
    const players = spielende(3, { locked: [0, 1, null] });
    expect(A.allLockedIn(players)).toBe(false);
    expect(A.lockedCount(players)).toBe(2);
    players[2].arena.lockedIndex = 2;
    expect(A.allLockedIn(players)).toBe(true);
  });

  it('zählt Ausgeschiedene nicht mit', () => {
    const players = spielende(3, { locked: [0, 1, null] });
    players[2].arena.alive = false;
    expect(A.allLockedIn(players)).toBe(true);
    expect(A.aliveCount(players)).toBe(2);
  });

  it('meldet ohne Mitspielende nicht «alle eingeloggt»', () => {
    expect(A.allLockedIn([])).toBe(false);
  });
});

describe('Runde auflösen', () => {
  const aufloesen = (locked, settings = arena()) => A.resolveRound({
    players: spielende(locked.length, { locked }),
    correctIndex: 2,
    step: 6,
    settings,
  });

  it('lässt die Richtigen weiter und wirft die Falschen raus', () => {
    const res = aufloesen([2, 2, 0, 1]);
    expect(res.correctCount).toBe(2);
    expect(res.wrongCount).toBe(2);
    expect(res.eliminatedIds).toEqual([3, 4]);
    expect(res.updates.find((u) => u.id === 1).arena.alive).toBe(true);
    expect(res.updates.find((u) => u.id === 3).arena.eliminatedAtStep).toBe(6);
  });

  it('wertet «nicht eingeloggt» als falsch', () => {
    const res = aufloesen([2, null]);
    expect(res.eliminatedIds).toEqual([2]);
    expect(res.updates.find((u) => u.id === 2).arena.lastLocked).toBe(false);
  });

  it('lässt alle im Spiel, wenn alle falsch geantwortet haben', () => {
    const res = aufloesen([0, 1, null, 3]);
    expect(res.allWrong).toBe(true);
    expect(res.keepAll).toBe(true);
    expect(res.eliminatedIds).toEqual([]);
    expect(res.updates.every((u) => u.arena.alive)).toBe(true);
  });

  it('wirft bei abgeschalteter Regel auch dann alle raus', () => {
    const res = aufloesen([0, 1], { ...arena(), allWrongStays: false });
    expect(res.allWrong).toBe(true);
    expect(res.keepAll).toBe(false);
    expect(res.eliminatedIds).toEqual([1, 2]);
  });

  it('merkt sich pro Person, ob sie richtig war', () => {
    const res = aufloesen([2, 0]);
    expect(res.updates.find((u) => u.id === 1).arena.lastCorrect).toBe(true);
    expect(res.updates.find((u) => u.id === 2).arena.lastCorrect).toBe(false);
  });
});

describe('Finale', () => {
  it('kennt die Überlebenden', () => {
    const players = spielende(4);
    players[1].arena = { ...players[1].arena, alive: false, eliminatedAtStep: 5 };
    players[3].arena = { ...players[3].arena, alive: false, eliminatedAtStep: 9 };
    expect(A.survivors(players).map((p) => p.id)).toEqual([1, 3]);
  });

  it('kommt mit null Überlebenden zurecht', () => {
    const players = spielende(2).map((p) => ({ ...p, arena: { ...p.arena, alive: false, eliminatedAtStep: 4 } }));
    expect(A.survivors(players)).toEqual([]);
    expect(A.eliminationsByStep(players).get(4)).toEqual([1, 2]);
  });

  it('gruppiert das Ausscheiden nach Stufe', () => {
    const players = spielende(3);
    players[0].arena = { ...players[0].arena, alive: false, eliminatedAtStep: 3 };
    players[1].arena = { ...players[1].arena, alive: false, eliminatedAtStep: 3 };
    players[2].arena = { ...players[2].arena, alive: false, eliminatedAtStep: 11 };
    const byStep = A.eliminationsByStep(players);
    expect(byStep.get(3)).toEqual([1, 2]);
    expect(byStep.get(11)).toEqual([3]);
  });
});

describe('Punkte im Herausforderer', () => {
  it('gibt den Überlebenden die Punkte der letzten gespielten Stufe', () => {
    const res = A.arenaResult(A.createArenaPlayer(), { finalStep: 15 });
    expect(res.survived).toBe(true);
    expect(res.completedStep).toBe(15);
    expect(res.rawPoints).toBe(100);
  });

  it('gibt Ausgeschiedenen die Punkte der Stufe davor, ohne Sicherheitsstufe', () => {
    const ap = { ...A.createArenaPlayer(), alive: false, eliminatedAtStep: 9 };
    const res = A.arenaResult(ap, { finalStep: 15 });
    expect(res.completedStep).toBe(8);
    expect(res.rawPoints).toBe(72);     // nicht 60 (Sicherheitsstufe 5)
    expect(res.survived).toBe(false);
  });

  it('gibt 0 Punkte, wenn jemand schon an Stufe 1 scheitert', () => {
    const ap = { ...A.createArenaPlayer(), alive: false, eliminatedAtStep: 1 };
    expect(A.arenaResult(ap, { finalStep: 15 }).rawPoints).toBe(0);
  });
});

describe('50:50 im Herausforderer', () => {
  it('streicht zwei Antworten und ist danach verbraucht', () => {
    const s = zustand({ phase: A.PHASE.QUESTION, deadline: Date.now() + 9000 });
    const erst = A.useFifty(s, A.createArenaPlayer(), [1, 3], arena());
    expect(erst.ok).toBe(true);
    expect(erst.arena.hidden).toEqual([1, 3]);
    expect(A.useFifty(s, erst.arena, [0, 2], arena()).reason).toBe('joker_schon_benutzt');
  });

  it('geht nicht mehr, wenn die Antwort schon eingeloggt ist', () => {
    const s = zustand({ phase: A.PHASE.QUESTION, deadline: Date.now() + 9000 });
    const ap = { ...A.createArenaPlayer(), lockedIndex: 1 };
    expect(A.useFifty(s, ap, [0, 2], arena()).reason).toBe('schon_eingeloggt');
  });

  it('geht nicht, wenn die Joker abgeschaltet sind', () => {
    const s = zustand({ phase: A.PHASE.QUESTION, deadline: Date.now() + 9000 });
    const aus = { ...arena(), jokersEnabled: false };
    expect(A.useFifty(s, A.createArenaPlayer(), [0, 2], aus).reason).toBe('joker_abgeschaltet');
  });
});

describe('Einloggungen zurücksetzen', () => {
  it('räumt vor der nächsten Frage auf, behält aber den verbrauchten Joker', () => {
    const ap = { ...A.createArenaPlayer(), lockedIndex: 2, lockedAt: 5, hidden: [0, 1], jokerUsed: true };
    const frisch = A.clearLocks(ap);
    expect(frisch.lockedIndex).toBe(null);
    expect(frisch.hidden).toEqual([]);
    expect(frisch.jokerUsed).toBe(true);
  });
});

describe('Figuren', () => {
  it('gibt den ersten zehn Avataren zehn verschiedene Figuren', () => {
    const zehn = AVATAR_EMOJIS.slice(0, 10).map(figurFuer);
    assert.equal(new Set(zehn).size, 10);
  });

  it('verteilt alle Emoji gleichmässig auf die zehn Figuren', () => {
    const zaehler = new Map();
    for (const e of AVATAR_EMOJIS) zaehler.set(figurFuer(e), (zaehler.get(figurFuer(e)) ?? 0) + 1);
    const werte = [...zaehler.values()];
    assert.equal(zaehler.size, FIGUREN.length);
    assert.ok(Math.max(...werte) - Math.min(...werte) <= 1, `ungleich verteilt: ${werte}`);
  });

  it('kennt nur die zehn Figuren und nimmt auch Unsinn entgegen', () => {
    assert.ok(FIGUREN.includes(figurFuer('kein Emoji')));
    assert.ok(FIGUREN.includes(figurFuer('')));
  });

  it('rechnet im Browser genau gleich wie auf dem Server', () => {
    // public/shared/figuren.js hat eine eigene Kopie der Emoji-Liste. Laufen
    // die beiden auseinander, wechselt mitten im Spiel die Figur - genau das
    // ist schon einmal passiert.
    const quelle = readFileSync(new URL('../public/shared/figuren.js', import.meta.url), 'utf8');
    // eslint-disable-next-line no-new-func
    const browser = new Function(`${quelle}\nreturn WLFiguren;`)();
    assert.deepEqual(browser.AVATAR_EMOJIS, AVATAR_EMOJIS);
    assert.deepEqual(browser.FIGUREN, FIGUREN);
    for (const e of AVATAR_EMOJIS) assert.equal(browser.figurFuer(e), figurFuer(e));
  });
});

describe('Tempo im Herausforderer', () => {
  it('läuft von Haus aus automatisch weiter', () => {
    const s = defaultSettings('herausforderer');
    assert.equal(s.tempo, 'automatisch');
    assert.equal(s.phaseMs.reveal_arena, 5000);
    assert.equal(s.phaseMs.reveal_answer, 5000);
    assert.equal(s.phaseMs.round_intro, 5000);
  });
});
