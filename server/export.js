// Resultate als .xlsx und .csv ausgeben.
import ExcelJS from 'exceljs';
import { results, perQuestion, perGoal } from './analysis.js';

const JOKER_NAMES = { fifty: '50:50', klasse: 'Klassen-Joker', heft: 'Heft-Joker' };

function gradeOrDash(row, settings) {
  if (!settings.countsForGrade) return '–';
  return row.grade ?? '–';
}

/** CSV mit Semikolon als Trennzeichen (Excel in der Schweiz) und BOM. */
export function resultsCsv(gameId) {
  const data = results(gameId);
  if (!data) return null;
  const sep = ';';
  const head = ['Name', 'Status', 'Erreichte Stufe', 'Punkte', 'Joker-Abzug', 'Endpunkte', 'Note',
    'Joker benutzt', 'Ersatzfragen', 'Fragen gesehen', 'Davon richtig'];
  const lines = [head.join(sep)];
  for (const r of data.rows) {
    lines.push([
      r.name, r.status, r.step, r.rawPoints, r.deduction, r.finalPoints,
      String(gradeOrDash(r, data.settings)).replace('.', ','),
      r.jokersUsedCount, r.substitutions, r.questionsSeen, r.questionsCorrect,
    ].map(csvCell).join(sep));
  }
  return `﻿${lines.join('\r\n')}\r\n`;
}

function csvCell(value) {
  const s = String(value ?? '');
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Arbeitsmappe mit drei Blättern: Resultate, pro Frage, pro Lernziel. */
export async function resultsXlsx(gameId) {
  const data = results(gameId);
  if (!data) return null;
  const questionData = perQuestion(gameId);
  const goalData = perGoal(gameId);

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Die Wissensleiter';
  wb.created = new Date();

  // --- Blatt 1: Resultate ---
  const ws = wb.addWorksheet('Resultate');
  ws.addRow([`Die Wissensleiter – ${data.game.setTitle ?? ''}`]);
  ws.addRow([`Spielcode ${data.game.code} · Modus ${data.game.mode} · ${new Date(data.game.createdAt).toLocaleString('de-CH')}`]);
  ws.addRow([]);
  ws.getRow(1).font = { bold: true, size: 14 };
  const header = ws.addRow(['Name', 'Status', 'Erreichte Stufe', 'Punkte', 'Joker-Abzug', 'Endpunkte',
    'Note', 'Joker', 'Ersatzfragen', 'Fragen gesehen', 'Davon richtig']);
  header.font = { bold: true };
  header.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B1440' } };
    cell.font = { bold: true, color: { argb: 'FFE8B923' } };
  });
  for (const r of data.rows) {
    ws.addRow([r.name, r.status, r.step, r.rawPoints, r.deduction, r.finalPoints,
      data.settings.countsForGrade ? r.grade : null, r.jokersUsedCount, r.substitutions,
      r.questionsSeen, r.questionsCorrect]);
  }
  ws.columns = [{ width: 24 }, { width: 15 }, { width: 15 }, { width: 10 }, { width: 12 },
    { width: 11 }, { width: 8 }, { width: 8 }, { width: 13 }, { width: 15 }, { width: 13 }];
  if (data.rows.length) {
    const avg = data.rows.reduce((s, r) => s + (r.grade ?? 0), 0) / data.rows.length;
    ws.addRow([]);
    const sum = ws.addRow(['Durchschnitt', '', '', '', '', '',
      data.settings.countsForGrade ? Math.round(avg * 100) / 100 : null]);
    sum.font = { bold: true };
  }

  // --- Blatt 2: pro Frage ---
  const wsQ = wb.addWorksheet('Pro Frage');
  const hq = wsQ.addRow(['Stufe', 'Block', 'Frage', 'Lernziel', 'Gesehen', 'Richtig',
    'Quote %', 'Zeit abgelaufen', 'Häufigste falsche Antwort', 'Anzahl', 'Durchschnitt Sek.', 'Quelle']);
  hq.font = { bold: true };
  for (const r of questionData?.rows ?? []) {
    wsQ.addRow([r.step, r.block, r.question, r.learningGoal, r.seen, r.correct,
      Math.round(r.quote * 100), r.timedOut, r.topWrongAnswer, r.topWrongCount, r.avgSeconds, r.source]);
  }
  wsQ.columns = [{ width: 7 }, { width: 7 }, { width: 60 }, { width: 10 }, { width: 9 }, { width: 9 },
    { width: 9 }, { width: 15 }, { width: 38 }, { width: 8 }, { width: 16 }, { width: 30 }];

  // --- Blatt 3: pro Lernziel ---
  const wsG = wb.addWorksheet('Pro Lernziel');
  const hg = wsG.addRow(['Lernziel', 'Beschreibung', 'Fragen', 'Antworten', 'Richtig', 'Quote %', 'Ampel']);
  hg.font = { bold: true };
  for (const r of goalData?.rows ?? []) {
    const row = wsG.addRow([r.goal, r.text, r.questionCount, r.answers, r.correct,
      Math.round(r.quote * 100), { gruen: 'grün', gelb: 'gelb', rot: 'rot', grau: 'keine Daten' }[r.light]]);
    const colors = { gruen: 'FF2E7D32', gelb: 'FFF9A825', rot: 'FFC62828', grau: 'FF9E9E9E' };
    row.getCell(7).font = { bold: true, color: { argb: colors[r.light] } };
  }
  wsG.columns = [{ width: 10 }, { width: 55 }, { width: 9 }, { width: 11 }, { width: 9 },
    { width: 9 }, { width: 14 }];

  return wb.xlsx.writeBuffer();
}

/** Einzelprotokoll als CSV (für Elterngespräche auch druckbar im Browser). */
export function protocolCsv(protocolData) {
  const sep = ';';
  const lines = [[
    'Nr', 'Stufe', 'Frage', 'Gewählte Antwort', 'Richtige Antwort', 'Bewertung',
    'Sekunden', 'Joker', 'Lernziel', 'Quelle',
  ].join(sep)];
  for (const r of protocolData.rows) {
    lines.push([
      r.nr, r.askedStep, r.question, r.chosen, r.correctAnswer,
      r.correct ? 'richtig' : (r.timedOut ? 'Zeit abgelaufen' : 'falsch'),
      String(r.seconds ?? '').replace('.', ','),
      r.jokers.map((j) => JOKER_NAMES[j] ?? j).join(' + '),
      r.learningGoal ?? '', r.source,
    ].map(csvCell).join(sep));
  }
  return `﻿${lines.join('\r\n')}\r\n`;
}

export { JOKER_NAMES };
