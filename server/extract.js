// Text aus Unterrichtsunterlagen holen: pptx, docx, pdf, txt - jeweils mit Quellenangabe.
import fs from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';
import mammoth from 'mammoth';

/** Ein Textstück mit Quelle, z. B. { source: 'PowerPoint, Folie 14', text: '...' } */

const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decode(s) {
  return s
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&(amp|lt|gt|quot|apos);/g, (_, e) => entities[e]);
}

function stripTags(xml) {
  return decode(xml.replace(/<[^>]+>/g, ''));
}

/** Text aus einer Folien-XML holen: jedes <a:p> wird eine Zeile. */
function textFromSlideXml(xml) {
  const paragraphs = xml.match(/<a:p\b[\s\S]*?<\/a:p>/g) ?? [];
  const lines = [];
  for (const p of paragraphs) {
    const runs = p.match(/<a:t>([\s\S]*?)<\/a:t>/g) ?? [];
    const line = runs.map((r) => decode(r.replace(/<\/?a:t>/g, ''))).join('').trim();
    if (line) lines.push(line);
  }
  return lines;
}

/** .pptx: Folientexte und Sprechernotizen, pro Folie mit Foliennummer. */
export async function extractPptx(buffer, filename) {
  const zip = await JSZip.loadAsync(buffer);
  const slideFiles = Object.keys(zip.files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => slideNum(a) - slideNum(b));

  const chunks = [];
  for (const name of slideFiles) {
    const nr = slideNum(name);
    const xml = await zip.file(name).async('string');
    const lines = textFromSlideXml(xml);

    let notes = [];
    const notesName = `ppt/notesSlides/notesSlide${nr}.xml`;
    if (zip.file(notesName)) {
      const notesXml = await zip.file(notesName).async('string');
      notes = textFromSlideXml(notesXml).filter((l) => !/^\d+$/.test(l));
    }

    const parts = [];
    if (lines.length) parts.push(lines.join('\n'));
    if (notes.length) parts.push(`Sprechernotizen: ${notes.join(' ')}`);
    if (parts.length === 0) continue;
    chunks.push({
      source: `${filename}, Folie ${nr}`,
      slide: nr,
      text: parts.join('\n'),
    });
  }
  return chunks;
}

function slideNum(name) {
  const m = name.match(/(\d+)\.xml$/);
  return m ? Number(m[1]) : 0;
}

/** .docx: Text mit mammoth, zusätzlich Tabellen für Lernziele. */
export async function extractDocx(buffer, filename) {
  const { value: html } = await mammoth.convertToHtml({ buffer });
  const chunks = [];
  const tables = [...html.matchAll(/<table[\s\S]*?<\/table>/g)].map((m) => m[0]);
  const htmlWithoutTables = html.replace(/<table[\s\S]*?<\/table>/g, '\n');

  // Fliesstext in Abschnitte pro Ueberschrift aufteilen.
  const blocks = htmlWithoutTables.split(/(?=<h[1-3][\s>])/);
  let page = 1;
  for (const block of blocks) {
    const heading = block.match(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/);
    const text = stripTags(block).replace(/\n{3,}/g, '\n\n').trim();
    if (!text) continue;
    chunks.push({
      source: heading ? `${filename}, Abschnitt «${stripTags(heading[1]).trim()}»` : `${filename}, Abschnitt ${page}`,
      text,
    });
    page += 1;
  }

  const goals = [];
  for (const table of tables) {
    const parsed = parseGoalTable(table);
    if (parsed.goals.length) goals.push(...parsed.goals);
    else if (parsed.text) chunks.push({ source: `${filename}, Tabelle`, text: parsed.text });
  }
  return { chunks, learningGoals: goals };
}

/** Tabelle mit Spalten «Nr.» und «Ich kann ...» als Lernziel-Liste erkennen. */
export function parseGoalTable(tableHtml) {
  const rows = [...tableHtml.matchAll(/<tr[\s\S]*?<\/tr>/g)].map((m) => m[0]);
  const cells = rows.map((r) => [...r.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)]
    .map((c) => stripTags(c[1]).replace(/\s+/g, ' ').trim()));
  if (cells.length === 0) return { goals: [], text: '' };

  const header = cells[0].map((c) => c.toLowerCase());
  const nrCol = header.findIndex((c) => /^nr\.?$/.test(c) || c.includes('nummer'));
  const goalCol = header.findIndex((c) => c.includes('ich kann') || c.includes('lernziel'));

  const goals = [];
  if (nrCol >= 0 && goalCol >= 0) {
    for (const row of cells.slice(1)) {
      const id = (row[nrCol] ?? '').trim();
      const text = (row[goalCol] ?? '').trim().replace(/^ich kann\s*/i, '');
      if (id && text) goals.push({ id, text });
    }
  } else {
    // Ohne Kopfzeile: Zeilen der Form "2.3 | Ich kann ..."
    for (const row of cells) {
      if (row.length < 2) continue;
      const id = row[0].trim();
      const text = row[1].trim().replace(/^ich kann\s*/i, '');
      // Nur echte Lernziel-Nummern (mit Punkt, z. B. 2.3) oder Zeilen, die mit
      // «Ich kann» beginnen. Sonst wären Jahreszahlen einer Zeittabelle Lernziele.
      const istNummer = /^\d+(\.\d+)+$/.test(id);
      const istIchKann = /^ich kann\b/i.test(row[1].trim());
      if ((istNummer || istIchKann) && text.length > 5) goals.push({ id, text });
    }
  }
  if (goals.length) return { goals, text: '' };
  return { goals: [], text: cells.map((r) => r.join(' | ')).join('\n') };
}

/** Lernziele auch aus Fliesstext erkennen: Zeilen wie "2.3 Ich kann ... begründen". */
export function findGoalsInText(text) {
  const goals = [];
  const lines = String(text).split(/\r?\n/);
  for (const line of lines) {
    const m = line.match(/^\s*(\d+(?:\.\d+)+)\s*[.)\-:\t ]+\s*(?:ich kann\s*)?(.{8,200}?)\s*$/i);
    if (m && /\p{L}/u.test(m[2])) goals.push({ id: m[1], text: m[2].replace(/^ich kann\s*/i, '') });
  }
  // Doppelte entfernen
  const seen = new Set();
  return goals.filter((g) => (seen.has(g.id) ? false : (seen.add(g.id), true)));
}

/** .pdf (optional). Braucht das Paket pdf-parse. */
export async function extractPdf(buffer, filename) {
  let pdfParse;
  try {
    const mod = await import('pdf-parse/lib/pdf-parse.js');
    pdfParse = mod.default ?? mod;
  } catch {
    throw new Error('Für PDF-Dateien fehlt das Paket «pdf-parse». Bitte «npm install pdf-parse» ausführen oder die Datei als .txt speichern.');
  }
  const data = await pdfParse(buffer);
  const pages = String(data.text).split('\f');
  const chunks = [];
  pages.forEach((text, i) => {
    const t = text.replace(/\n{3,}/g, '\n\n').trim();
    if (t) chunks.push({ source: `${filename}, Seite ${i + 1}`, page: i + 1, text: t });
  });
  if (chunks.length === 0 && data.text.trim()) {
    chunks.push({ source: filename, text: data.text.trim() });
  }
  return chunks;
}

/** .txt / .md */
export async function extractText(buffer, filename) {
  const text = buffer.toString('utf8');
  const parts = text.split(/\n(?=#{1,3}\s)/);
  const chunks = [];
  parts.forEach((part, i) => {
    const t = part.trim();
    if (!t) return;
    const heading = t.match(/^#{1,3}\s*(.+)$/m);
    chunks.push({
      source: heading ? `${filename}, Abschnitt «${heading[1].trim()}»` : `${filename}, Teil ${i + 1}`,
      text: t,
    });
  });
  return chunks;
}

/** Hauptfunktion: Datei einlesen und Textstücke plus Lernziele liefern. */
export async function extractFile(filePath, originalName) {
  const buffer = await fs.readFile(filePath);
  const name = originalName ?? path.basename(filePath);
  const ext = path.extname(name).toLowerCase();

  let chunks = [];
  let learningGoals = [];
  let kind = ext.replace('.', '');

  if (ext === '.pptx') {
    chunks = await extractPptx(buffer, name);
    kind = 'pptx';
  } else if (ext === '.docx') {
    const res = await extractDocx(buffer, name);
    chunks = res.chunks;
    learningGoals = res.learningGoals;
    kind = 'docx';
  } else if (ext === '.pdf') {
    chunks = await extractPdf(buffer, name);
    kind = 'pdf';
  } else if (ext === '.txt' || ext === '.md') {
    chunks = await extractText(buffer, name);
    kind = 'txt';
  } else {
    throw new Error(`Dateityp «${ext}» wird nicht unterstützt. Möglich sind .pptx, .docx, .pdf, .txt und .md.`);
  }

  if (learningGoals.length === 0) {
    learningGoals = findGoalsInText(chunks.map((c) => c.text).join('\n'));
  }

  const chars = chunks.reduce((sum, c) => sum + c.text.length, 0);
  return { kind, filename: name, chunks, learningGoals, chars };
}

/** Alle Textstücke zu einem Text mit Quellenmarkierungen zusammenfügen. */
export function chunksToText(chunks) {
  return chunks.map((c) => `[QUELLE: ${c.source}]\n${c.text}`).join('\n\n');
}

/**
 * Lange Unterlagen in Abschnitte teilen, damit die Fragengenerierung sie verarbeiten kann.
 * @param {Array} chunks
 * @param {number} maxChars Zeichen pro Abschnitt
 */
export function splitIntoSections(chunks, maxChars = 18000) {
  const sections = [];
  let current = [];
  let size = 0;
  for (const c of chunks) {
    const piece = `[QUELLE: ${c.source}]\n${c.text}`;
    if (size > 0 && size + piece.length > maxChars) {
      sections.push(current);
      current = [];
      size = 0;
    }
    current.push(c);
    size += piece.length + 2;
  }
  if (current.length) sections.push(current);
  return sections;
}
