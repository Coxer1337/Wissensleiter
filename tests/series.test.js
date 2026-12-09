import { describe, it, expect } from 'vitest';
import * as S from '../server/series.js';
import { TOTAL_STEPS } from '../server/defaults.js';

function pool(proStufe = 3, stufen = TOTAL_STEPS) {
  const out = [];
  for (let step = 1; step <= stufen; step += 1) {
    for (let i = 1; i <= proStufe; i += 1) out.push({ id: `s${step}-${i}`, step });
  }
  return out;
}

/** Fester Zufall, damit die Reihenfolge innerhalb einer Gruppe prüfbar ist. */
const immerErster = () => 0;

describe('Vorrang-Reihenfolge', () => {
  const p = pool(3, 1); // nur Stufe 1: s1-1, s1-2, s1-3

  it('nimmt zuerst eine nie gesehene Frage', () => {
    const history = { seen: ['s1-1', 's1-2'], wrong: ['s1-1'] };
    const res = S.pickForStep({ pool: p, step: 1, history, rng: immerErster });
    expect(res.question.id).toBe('s1-3');
    expect(res.gruppe).toBe('neu');
  });

  it('nimmt danach eine früher falsch beantwortete Frage', () => {
    const history = { seen: ['s1-1', 's1-2', 's1-3'], wrong: ['s1-2'] };
    const res = S.pickForStep({ pool: p, step: 1, history, rng: immerErster });
    expect(res.question.id).toBe('s1-2');
    expect(res.gruppe).toBe('falsch');
  });

  it('nimmt zuletzt eine schon richtig beantwortete Frage', () => {
    const history = { seen: ['s1-1', 's1-2', 's1-3'], wrong: [] };
    const res = S.pickForStep({ pool: p, step: 1, history, rng: immerErster });
    expect(res.gruppe).toBe('wiederholung');
    expect(['s1-1', 's1-2', 's1-3']).toContain(res.question.id);
  });

  it('hält die drei Gruppen in der richtigen Ordnung', () => {
    const history = { seen: ['s1-1', 's1-2'], wrong: ['s1-1'] };
    const sortiert = S.rankedForStep({ pool: p, step: 1, history, rng: immerErster });
    expect(sortiert.map((q) => q.id)).toEqual(['s1-3', 's1-1', 's1-2']);
  });

  it('meldet null, wenn die Stufe keine Frage hat', () => {
    expect(S.pickForStep({ pool: pool(2, 3), step: 9 }).question).toBe(null);
  });
});

describe('Pool erschöpft', () => {
  it('beginnt gemischt neu, statt nichts zu liefern', () => {
    const p = pool(2, 1);
    const history = { seen: ['s1-1', 's1-2'], wrong: [] };
    const res = S.pickForStep({ pool: p, step: 1, history });
    expect(res.question).not.toBe(null);
    expect(res.gruppe).toBe('wiederholung');
  });

  it('nimmt bei nur einer Frage pro Stufe immer dieselbe', () => {
    const p = pool(1, 2);
    const { plan } = S.buildSeriesPlan({ pool: p, totalSteps: 2 });
    const zweite = S.buildSeriesPlan({ pool: p, history: { seen: plan, wrong: [] }, totalSteps: 2 });
    expect(zweite.plan).toEqual(plan);
  });
});

describe('Serienplan', () => {
  it('belegt alle 15 Stufen ohne Doppelte', () => {
    const { plan } = S.buildSeriesPlan({ pool: pool(3) });
    expect(plan).toHaveLength(TOTAL_STEPS);
    expect(plan.every(Boolean)).toBe(true);
    expect(new Set(plan).size).toBe(TOTAL_STEPS);
  });

  it('nimmt in der zweiten Serie neue Fragen, solange es sie gibt', () => {
    const p = pool(2);
    const erste = S.buildSeriesPlan({ pool: p }).plan;
    const zweite = S.buildSeriesPlan({ pool: p, history: { seen: erste, wrong: [] } }).plan;
    expect(zweite.some((qid) => erste.includes(qid))).toBe(false);
  });

  it('lässt gesperrte Fragen aus – die Spielfragen des Herausforderers', () => {
    const p = pool(2);
    const gesperrt = p.filter((q) => q.id.endsWith('-1')).map((q) => q.id);
    const { plan } = S.buildSeriesPlan({ pool: p, excludeIds: gesperrt });
    expect(plan.some((qid) => gesperrt.includes(qid))).toBe(false);
    expect(plan.every(Boolean)).toBe(true);
  });

  it('lässt eine Stufe leer, wenn nur gesperrte Fragen da sind', () => {
    const p = pool(1, 3);
    const { plan } = S.buildSeriesPlan({ pool: p, excludeIds: ['s2-1'], totalSteps: 3 });
    expect(plan[1]).toBe(null);
  });
});

describe('Verlauf nachführen', () => {
  it('merkt sich gesehene und falsche Fragen', () => {
    let h = S.createHistory();
    h = S.noteAnswer(h, 'a', false);
    h = S.noteAnswer(h, 'b', true);
    expect(h.seen).toEqual(['a', 'b']);
    expect(h.wrong).toEqual(['a']);
  });

  it('streicht eine Frage aus den Fehlern, sobald sie richtig beantwortet wird', () => {
    let h = S.noteAnswer(S.createHistory(), 'a', false);
    h = S.noteAnswer(h, 'a', true);
    expect(h.wrong).toEqual([]);
    expect(h.seen).toEqual(['a']);
  });
});

describe('Serien zählen', () => {
  it('zählt nur den ersten Versuch pro Stufe', () => {
    let s = S.createSeriesState();
    s = S.noteFirstTry(s, 3, false);
    s = S.noteFirstTry(s, 3, true);     // zweiter Versuch zählt nicht mehr
    s = S.noteFirstTry(s, 4, true);
    expect(S.firstTryCorrect(s)).toBe(1);
  });

  it('bildet die Zusammenfassung einer Serie', () => {
    let s = S.createSeriesState();
    for (let step = 1; step <= 12; step += 1) s = S.noteFirstTry(s, step, true);
    for (let step = 13; step <= 15; step += 1) s = S.noteFirstTry(s, step, false);
    s = { ...s, asked: Array.from({ length: 18 }, (_, i) => `q${i}`) };
    const { seriesState, summary } = S.finishSeries(s);
    expect(summary).toEqual({ series: 1, correct: 12, total: 15, asked: 18 });
    expect(seriesState.sessionCorrect).toBe(12);
    expect(seriesState.sessionTotal).toBe(15);
    expect(seriesState.log).toHaveLength(1);
  });

  it('summiert über mehrere Serien', () => {
    let s = S.createSeriesState();
    for (let step = 1; step <= 10; step += 1) s = S.noteFirstTry(s, step, true);
    s = S.finishSeries(s).seriesState;
    s = S.startNextSeries(s, ['x']);
    expect(s.series).toBe(2);
    expect(s.firstTry).toEqual({});
    for (let step = 1; step <= 14; step += 1) s = S.noteFirstTry(s, step, true);
    s = S.finishSeries(s).seriesState;
    expect(s.sessionCorrect).toBe(24);
    expect(s.sessionTotal).toBe(30);
    expect(s.log.map((e) => e.correct)).toEqual([10, 14]);
  });

  it('setzt beim Serienwechsel den Plan neu und leert die gestellten Fragen', () => {
    let s = { ...S.createSeriesState(), asked: ['a', 'b'] };
    s = S.startNextSeries(s, ['neu-1', 'neu-2']);
    expect(s.asked).toEqual([]);
    expect(s.plan).toEqual(['neu-1', 'neu-2']);
  });
});
