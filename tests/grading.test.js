import { describe, it, expect } from 'vitest';
import {
  roundToHalf, pointsForStep, lastSafetyStep, safetyPoints,
  jokerDeduction, finalPoints, gradeFromPoints, evaluatePlayer,
} from '../server/grading.js';
import { defaultSettings } from '../server/defaults.js';

describe('Punkteleiter', () => {
  it('liefert die Standardwerte der Leiter', () => {
    expect(pointsForStep(1)).toBe(12);
    expect(pointsForStep(5)).toBe(60);
    expect(pointsForStep(10)).toBe(80);
    expect(pointsForStep(15)).toBe(100);
  });

  it('gibt 0 Punkte, wenn noch keine Stufe geschafft ist', () => {
    expect(pointsForStep(0)).toBe(0);
    expect(pointsForStep(-3)).toBe(0);
  });

  it('begrenzt auf die letzte Stufe der Leiter', () => {
    expect(pointsForStep(99)).toBe(100);
  });
});

describe('Notenrundung auf halbe Noten', () => {
  it('rundet 4.24 auf 4 und 4.25 auf 4.5', () => {
    expect(roundToHalf(4.24)).toBe(4);
    expect(roundToHalf(4.25)).toBe(4.5);
    expect(roundToHalf(4.74)).toBe(4.5);
    expect(roundToHalf(4.75)).toBe(5);
  });

  it('erfüllt die drei Eckwerte der Notenformel', () => {
    expect(gradeFromPoints(60)).toBe(4);   // Grundwissen komplett
    expect(gradeFromPoints(80)).toBe(5);   // Verstehen komplett
    expect(gradeFromPoints(100)).toBe(6);  // ganze Leiter
  });

  it('bleibt zwischen 1 und 6', () => {
    expect(gradeFromPoints(0)).toBe(1);
    expect(gradeFromPoints(-50)).toBe(1);
    expect(gradeFromPoints(500)).toBe(6);
  });

  it('rundet Zwischenwerte korrekt', () => {
    // 64 Punkte -> 1 + 5*0.64 = 4.2 -> 4
    expect(gradeFromPoints(64)).toBe(4);
    // 66 Punkte -> 4.3 -> 4.5
    expect(gradeFromPoints(66)).toBe(4.5);
    // 70 Punkte -> 4.5
    expect(gradeFromPoints(70)).toBe(4.5);
    // 72 Punkte -> 4.6 -> 4.5
    expect(gradeFromPoints(72)).toBe(4.5);
    // 76 Punkte -> 4.8 -> 5
    expect(gradeFromPoints(76)).toBe(5);
  });
});

describe('Sicherheitsstufen', () => {
  it('findet die letzte erreichte Sicherheitsstufe', () => {
    expect(lastSafetyStep(0)).toBe(0);
    expect(lastSafetyStep(4)).toBe(0);
    expect(lastSafetyStep(5)).toBe(5);
    expect(lastSafetyStep(9)).toBe(5);
    expect(lastSafetyStep(10)).toBe(10);
    expect(lastSafetyStep(14)).toBe(10);
  });

  it('gibt vor Stufe 5 null Punkte, danach 60 bzw. 80', () => {
    expect(safetyPoints(0)).toBe(0);
    expect(safetyPoints(4)).toBe(0);
    expect(safetyPoints(5)).toBe(60);
    expect(safetyPoints(7)).toBe(60);
    expect(safetyPoints(10)).toBe(80);
    expect(safetyPoints(14)).toBe(80);
  });
});

describe('Joker-Abzüge', () => {
  it('zieht pro Joker 2 Punkte ab', () => {
    expect(jokerDeduction(0)).toBe(0);
    expect(jokerDeduction(1)).toBe(2);
    expect(jokerDeduction(3)).toBe(6);
  });

  it('kann auf 0 gestellt werden', () => {
    expect(jokerDeduction(3, 0)).toBe(0);
  });

  it('lässt die Punkte nie unter 0 fallen', () => {
    expect(finalPoints(4, 3, 2)).toBe(0);
  });

  it('eine 6 ohne Joker, mit Joker knapp darunter', () => {
    expect(gradeFromPoints(finalPoints(100, 0))).toBe(6);
    expect(gradeFromPoints(finalPoints(100, 1))).toBe(6);   // 98 -> 5.9 -> 6
    expect(gradeFromPoints(finalPoints(100, 3))).toBe(5.5); // 94 -> 5.7 -> 5.5
  });
});

describe('Gesamtauswertung', () => {
  const settings = defaultSettings('lernstand');

  it('wertet eine abgeschlossene Leiter als Note 6', () => {
    const r = evaluatePlayer({ completedStep: 15, eliminated: false, jokersUsedCount: 0, settings });
    expect(r.finalPoints).toBe(100);
    expect(r.grade).toBe(6);
  });

  it('wertet Ausscheiden nach Stufe 7 mit der Sicherheitsstufe 5', () => {
    const r = evaluatePlayer({ completedStep: 7, eliminated: true, jokersUsedCount: 0, settings });
    expect(r.rawPoints).toBe(60);
    expect(r.grade).toBe(4);
  });

  it('wertet Ausscheiden vor Stufe 5 mit 0 Punkten und Note 1', () => {
    const r = evaluatePlayer({ completedStep: 3, eliminated: true, jokersUsedCount: 0, settings });
    expect(r.rawPoints).toBe(0);
    expect(r.grade).toBe(1);
  });

  it('zieht die Joker vom Rückfallwert ab', () => {
    const r = evaluatePlayer({ completedStep: 12, eliminated: true, jokersUsedCount: 2, settings });
    expect(r.rawPoints).toBe(80);
    expect(r.deduction).toBe(4);
    expect(r.finalPoints).toBe(76);
    expect(r.grade).toBe(5);
  });
});
