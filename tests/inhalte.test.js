import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { validateSet, warningsFor, stripCodeFences } from '../server/schema.js';
import {
  parseGoalTable, findGoalsInText, splitIntoSections, chunksToText,
  tablesFromDocumentXml, goalsFromCells, goalsFromSlideLines,
} from '../server/extract.js';
import { redistributeSteps, generationRules, buildCopyPrompt } from '../server/generate.js';

const beispiel = JSON.parse(
  fs.readFileSync(new URL('../data/beispiel.json', import.meta.url), 'utf8')
);

describe('Beispiel-Fragensatz', () => {
  it('ist gültig und hat 3 Fragen pro Stufe', () => {
    const res = validateSet(beispiel, { minPerStep: 3 });
    expect(res.ok).toBe(true);
    expect(res.warnings).toEqual([]);
    expect(res.data.questions).toHaveLength(45);
    for (let s = 1; s <= 15; s += 1) {
      expect(res.data.questions.filter((q) => q.step === s)).toHaveLength(3);
    }
  });

  it('hat überall genau eine richtige Antwort', () => {
    for (const q of beispiel.questions) {
      expect(q.answers).toHaveLength(4);
      expect(q.answers.filter((a) => a.correct)).toHaveLength(1);
    }
  });

  it('ordnet jede Frage einem vorhandenen Lernziel zu', () => {
    const ids = new Set(beispiel.learning_goals.map((g) => g.id));
    for (const q of beispiel.questions) expect(ids.has(q.learning_goal)).toBe(true);
  });

  it('hält die Längenregeln ein', () => {
    for (const q of beispiel.questions) {
      expect(q.question.split(/\s+/).length).toBeLessThanOrEqual(25);
      for (const a of q.answers) expect(a.text.split(/\s+/).length).toBeLessThanOrEqual(12);
    }
  });

  it('verwendet Schweizer Rechtschreibung (kein ß)', () => {
    const text = JSON.stringify(beispiel);
    expect(text.includes('ß')).toBe(false);
  });
});

describe('Prüfung des Fragen-JSON', () => {
  const minimal = {
    set_title: 'Test',
    questions: [{
      step: 1,
      question: 'Eine Testfrage für die Prüfung?',
      answers: [
        { text: 'richtig', correct: true },
        { text: 'falsch a', correct: false },
        { text: 'falsch b', correct: false },
        { text: 'falsch c', correct: false },
      ],
    }],
  };

  it('nimmt gültiges JSON als Text an', () => {
    const res = validateSet(JSON.stringify(minimal));
    expect(res.ok).toBe(true);
    expect(res.data.questions[0].id).toBe('q-001');
    expect(res.data.questions[0].block).toBe('A');
  });

  it('meldet fehlerhaftes JSON verständlich', () => {
    const res = validateSet('{ kein json');
    expect(res.ok).toBe(false);
    expect(res.errors[0]).toContain('kein gültiges JSON');
  });

  it('verlangt genau vier Antworten', () => {
    const kaputt = { ...minimal, questions: [{ ...minimal.questions[0], answers: minimal.questions[0].answers.slice(0, 3) }] };
    const res = validateSet(kaputt);
    expect(res.ok).toBe(false);
    expect(res.errors.join(' ')).toContain('genau 4 Antworten');
  });

  it('verlangt genau eine richtige Antwort', () => {
    const zweiRichtig = JSON.parse(JSON.stringify(minimal));
    zweiRichtig.questions[0].answers[1].correct = true;
    const res = validateSet(zweiRichtig);
    expect(res.ok).toBe(false);
    expect(res.errors.join(' ')).toContain('Genau eine Antwort');
  });

  it('entfernt Code-Fences um die kopierte Antwort', () => {
    const mitFence = '```json\n' + JSON.stringify(minimal) + '\n```';
    expect(validateSet(mitFence).ok).toBe(true);
    expect(stripCodeFences('Hier ist das JSON:\n' + JSON.stringify(minimal))).toContain('set_title');
  });

  it('warnt bei zu wenigen Fragen pro Stufe', () => {
    const w = warningsFor(validateSet(minimal).data, { minPerStep: 3 });
    expect(w.some((x) => x.includes('Stufe 1: nur 1'))).toBe(true);
    expect(w.some((x) => x.includes('Stufe 15: keine Frage'))).toBe(true);
  });

  it('warnt bei doppelt wirkenden Fragen', () => {
    const doppelt = { ...minimal, questions: [minimal.questions[0], { ...minimal.questions[0] }] };
    const w = warningsFor(validateSet(doppelt).data, { minPerStep: 1 });
    expect(w.some((x) => x.includes('doppelt'))).toBe(true);
  });
});

describe('Lernziele aus Unterlagen', () => {
  it('erkennt eine Tabelle mit «Nr.» und «Ich kann …»', () => {
    const html = `<table>
      <tr><th>Nr.</th><th>Ich kann …</th></tr>
      <tr><td>2.1</td><td>Ich kann die Ursachen nennen</td></tr>
      <tr><td>2.3</td><td>Ich kann begründen, warum sich die Deutschen an der Marne zurückzogen</td></tr>
    </table>`;
    const { goals } = parseGoalTable(html);
    expect(goals).toHaveLength(2);
    expect(goals[1]).toEqual({ id: '2.3', text: 'begründen, warum sich die Deutschen an der Marne zurückzogen' });
  });

  it('erkennt eine Tabelle auch ohne Kopfzeile', () => {
    const html = '<table><tr><td>1.1</td><td>Ich kann Kolonien erklären</td></tr></table>';
    expect(parseGoalTable(html).goals[0].id).toBe('1.1');
  });

  it('gibt Tabellen ohne Lernziele als Text zurück', () => {
    const html = '<table><tr><td>Jahr</td><td>Ereignis</td></tr><tr><td>1914</td><td>Kriegsausbruch</td></tr></table>';
    const res = parseGoalTable(html);
    expect(res.goals).toHaveLength(0);
    expect(res.text).toContain('1914');
  });

  it('findet Lernziele auch im Fliesstext', () => {
    const text = '2.1 Ich kann die Gründe für den Imperialismus nennen\n2.2  die Bündnisse erklären\nIrgendein Satz.';
    const goals = findGoalsInText(text);
    expect(goals.map((g) => g.id)).toEqual(['2.1', '2.2']);
  });
});

describe('Lange Unterlagen aufteilen', () => {
  const chunks = Array.from({ length: 30 }, (_, i) => ({
    source: `Folie ${i + 1}`,
    text: 'x'.repeat(1000),
  }));

  it('teilt in Abschnitte unter der Grenze', () => {
    const teile = splitIntoSections(chunks, 5000);
    expect(teile.length).toBeGreaterThan(1);
    for (const t of teile) expect(chunksToText(t).length).toBeLessThan(6500);
  });

  it('verliert kein Textstück', () => {
    const teile = splitIntoSections(chunks, 5000);
    expect(teile.flat()).toHaveLength(30);
  });

  it('schreibt die Quelle in den Text', () => {
    expect(chunksToText([{ source: 'PowerPoint, Folie 14', text: 'Inhalt' }]))
      .toContain('[QUELLE: PowerPoint, Folie 14]');
  });
});

describe('Stufen neu verteilen', () => {
  it('füllt alle Stufen eines Blocks gleichmässig', () => {
    const fragen = Array.from({ length: 45 }, (_, i) => ({
      id: `x${i}`, step: (i % 3) + 1, block: i < 15 ? 'A' : i < 30 ? 'B' : 'C',
      question: 'Frage?', answers: [], explanation: '', hint: '',
    }));
    const neu = redistributeSteps(fragen, 3);
    const proStufe = {};
    for (const q of neu) proStufe[q.step] = (proStufe[q.step] ?? 0) + 1;
    for (let s = 1; s <= 15; s += 1) expect(proStufe[s]).toBe(3);
  });

  it('vergibt eindeutige IDs', () => {
    const fragen = Array.from({ length: 20 }, (_, i) => ({ id: 'gleich', step: 1, block: 'A' }));
    const neu = redistributeSteps(fragen);
    expect(new Set(neu.map((q) => q.id)).size).toBe(20);
  });
});

describe('Generierungsanweisung', () => {
  it('enthält die wichtigsten Regeln', () => {
    const regeln = generationRules({ perStep: 3 });
    expect(regeln).toContain('genau eine davon richtig');
    expect(regeln).toContain('mindestens 45 Fragen');
    expect(regeln).toContain('Schweizer Rechtschreibung');
    expect(regeln).toContain('höchstens 25 Wörter');
  });

  it('baut einen Prompt mit Stoff und Quellen', () => {
    const prompt = buildCopyPrompt({
      chunks: [{ source: 'PowerPoint, Folie 3', text: 'Die Kongo-Konferenz fand 1884/85 statt.' }],
      title: 'Kapitel 1',
      goals: [{ id: '1.1', text: 'Gründe nennen' }],
    });
    expect(prompt).toContain('Kapitel 1');
    expect(prompt).toContain('[QUELLE: PowerPoint, Folie 3]');
    expect(prompt).toContain('1.1: Gründe nennen');
  });

  it('kommt ohne Lernziel-Liste aus', () => {
    expect(generationRules({ goals: [] })).toContain('keine Lernziel-Liste');
  });
});

describe('Lernziele in Word-Tabellen (direkt aus document.xml)', () => {
  const zelle = (text) => `<w:tc><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`;
  const zeile = (...zellen) => `<w:tr>${zellen.map(zelle).join('')}</w:tr>`;
  const tabelle = (...zeilen) => `<w:tbl><w:tblPr/>${zeilen.join('')}</w:tbl>`;

  it('liest Zeilen und Zellen aus dem XML', () => {
    const xml = `<w:document><w:body>${tabelle(
      zeile('Nr.', 'Ich kann …'),
      zeile('1.1', 'Ich kann den Imperialismus erklären'),
      zeile('1.2', 'Ich kann die Ursachen nennen')
    )}</w:body></w:document>`;
    const tabellen = tablesFromDocumentXml(xml);
    expect(tabellen).toHaveLength(1);
    expect(tabellen[0]).toHaveLength(3);
    expect(tabellen[0][1]).toEqual(['1.1', 'Ich kann den Imperialismus erklären']);
  });

  it('erkennt die Lernziele über die Kopfzeile', () => {
    const xml = tabelle(
      zeile('Nr.', 'Ich kann …'),
      zeile('2.1', 'Ich kann den Schlieffen-Plan erklären')
    );
    const goals = goalsFromCells(tablesFromDocumentXml(xml)[0]);
    expect(goals).toEqual([{ id: '2.1', text: 'den Schlieffen-Plan erklären' }]);
  });

  it('erkennt Lernziele auch ohne Kopfzeile', () => {
    const xml = tabelle(zeile('3.4', 'Ich kann die Folgen des Krieges beschreiben'));
    const goals = goalsFromCells(tablesFromDocumentXml(xml)[0]);
    expect(goals[0].id).toBe('3.4');
    expect(goals[0].text).toBe('die Folgen des Krieges beschreiben');
  });

  it('hält Jahreszahlen einer Zeittabelle von den Lernzielen fern', () => {
    const xml = tabelle(zeile('1914', 'Kriegsbeginn'), zeile('1918', 'Waffenstillstand'));
    expect(goalsFromCells(tablesFromDocumentXml(xml)[0])).toEqual([]);
  });

  it('zieht mehrere Absätze einer Zelle zu einer Zeile zusammen', () => {
    const xml = `<w:tbl><w:tr><w:tc><w:p><w:r><w:t>4.1</w:t></w:r></w:p></w:tc>` +
      `<w:tc><w:p><w:r><w:t>Ich kann </w:t></w:r></w:p>` +
      `<w:p><w:r><w:t>Ursache und Folge unterscheiden</w:t></w:r></w:p></w:tc></w:tr></w:tbl>`;
    const goals = goalsFromCells(tablesFromDocumentXml(xml)[0]);
    expect(goals[0].text).toBe('Ursache und Folge unterscheiden');
  });

  it('findet mehrere Tabellen im Dokument', () => {
    const xml = tabelle(zeile('a', 'b')) + tabelle(zeile('c', 'd'));
    expect(tablesFromDocumentXml(xml)).toHaveLength(2);
  });

  it('kommt mit einem Dokument ohne Tabellen zurecht', () => {
    expect(tablesFromDocumentXml('<w:document><w:body/></w:document>')).toEqual([]);
  });
});

describe('Lernziele auf PowerPoint-Folien', () => {
  it('erkennt Nummer und Satz in derselben Zeile', () => {
    const goals = goalsFromSlideLines([
      'Lernziele',
      '2.1 erklären, warum der Schlieffen-Plan scheiterte',
      '2.2 die Rolle der Bündnisse beschreiben',
    ]);
    expect(goals).toEqual([
      { id: '2.1', text: 'erklären, warum der Schlieffen-Plan scheiterte' },
      { id: '2.2', text: 'die Rolle der Bündnisse beschreiben' },
    ]);
  });

  it('erkennt Nummer und Satz auf zwei Zeilen', () => {
    const goals = goalsFromSlideLines(['Lernziele', '3.1', 'die Ursachen des Krieges nennen']);
    expect(goals).toEqual([{ id: '3.1', text: 'die Ursachen des Krieges nennen' }]);
  });

  it('streicht «Ich kann» am Anfang weg', () => {
    const goals = goalsFromSlideLines(['Lernziele', '1.1 Ich kann die Karte lesen']);
    expect(goals[0].text).toBe('die Karte lesen');
  });

  it('ignoriert Folien ohne das Wort «Lernziele»', () => {
    expect(goalsFromSlideLines(['Zeittafel', '1.1 irgendetwas Wichtiges'])).toEqual([]);
  });

  it('nimmt jede Nummer nur einmal', () => {
    const goals = goalsFromSlideLines(['Lernziele', '1.1 erstes Ziel ausformuliert', '1.1 Wiederholung desselben Ziels']);
    expect(goals).toHaveLength(1);
  });

  it('lässt die Überschrift «Lernziele» selbst aus', () => {
    const goals = goalsFromSlideLines(['Lernziele Kapitel 2', '5.1 die Quellen vergleichen']);
    expect(goals.map((g) => g.id)).toEqual(['5.1']);
  });
});
