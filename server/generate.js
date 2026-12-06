// Fragengenerierung: Weg A über die Claude-API, Weg B als Prompt zum Kopieren.
// An die API geht nur Unterrichtsstoff, nie Schülerdaten.
import { TOTAL_STEPS } from './defaults.js';
import { validateSet, stripCodeFences } from './schema.js';
import { chunksToText, splitIntoSections } from './extract.js';

export const DEFAULT_MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5';

export function hasApiKey() {
  return Boolean(process.env.ANTHROPIC_API_KEY && process.env.ANTHROPIC_API_KEY.trim());
}

/** Die Generierungsanweisung. Gilt für Weg A und Weg B. */
export function generationRules({ perStep = 3, subject = 'Geschichte', level = '2. Sek E', goals = [] } = {}) {
  const goalBlock = goals.length
    ? `\nLERNZIEL-LISTE (jede Frage einem dieser Lernziele zuordnen, möglichst gleichmässig verteilt):\n${goals.map((g) => `- ${g.id}: ${g.text}`).join('\n')}\n`
    : '\nEs gibt keine Lernziel-Liste. Setze «learning_goal» auf null.\n';

  return `Du erstellst Quizfragen für eine Lernstandsüberprüfung im Stil einer Quizshow mit 15 Stufen.
Fach: ${subject}. Klasse: ${level} (etwa 14 Jahre alt), Schweiz, Lehrplan 21.

AUFBAU DER LEITER
- Stufen 1-5 (Block A, Grundansprüche): einfache Fakten wiedererkennen - wer, was, wann, wo.
- Stufen 6-10 (Block B, erweitert): Zusammenhänge, Ursache und Folge, Begriffe anwenden.
- Stufen 11-15 (Block C, hoch): begründen, vergleichen, Quellen deuten, Transfer.
Die Schwierigkeit steigt innerhalb jedes Blocks weiter an. Auch die hohen Stufen bleiben
für diese Klasse fair und eindeutig lösbar.

ANZAHL
- Genau 4 Antworten pro Frage, genau eine davon richtig.
- Pro Stufe 1-${TOTAL_STEPS} mindestens ${perStep} Fragen, also mindestens ${perStep * TOTAL_STEPS} Fragen insgesamt.
  Wenn der Stoff reicht, lieber 4 pro Stufe.

INHALT
- Fragen ausschliesslich aus dem unten gelieferten Stoff. Kein Zusatzwissen von aussen.
- Jede Frage braucht eine Quellenangabe im Feld «source», z. B. «PowerPoint, Folie 14».
  Verwende dafür genau die Angaben, die im Stoff in [QUELLE: ...] stehen.

FALSCHE ANTWORTEN
- Plausibel und etwa gleich lang wie die richtige Antwort.
- Keine offensichtlichen Scherzantworten (höchstens eine humorvolle Antwort im ganzen Block A).
- Niemals «alle oben genannten» oder «keine davon».

FORMULIERUNG
- Keine doppelten Verneinungen, keine Fangfragen.
- Fragen kurz und klar, höchstens 25 Wörter. Antworten höchstens 12 Wörter.
- Schweizer Rechtschreibung: «ss» statt «ß», Anführungszeichen « ».
${goalBlock}
ERKLAERUNG UND TIPP
- «explanation»: 1–2 Sätze, verständlich für Lernende, erklärt warum die Antwort richtig ist.
- «hint»: ein Denkanstoss für den Heft-Joker, der die Lösung NICHT verrät.

AUSGABEFORMAT
Antworte ausschliesslich mit gültigem JSON, ohne Text davor oder danach, ohne Code-Fences,
genau nach diesem Schema:

{
  "set_title": "Titel des Fragensatzes",
  "subject": "${subject}",
  "level": "${level}",
  "learning_goals": [ { "id": "2.3", "text": "..." } ],
  "questions": [
    {
      "id": "q-001",
      "step": 7,
      "block": "B",
      "question": "...",
      "answers": [
        { "text": "...", "correct": true },
        { "text": "...", "correct": false },
        { "text": "...", "correct": false },
        { "text": "...", "correct": false }
      ],
      "explanation": "...",
      "hint": "...",
      "learning_goal": "2.2",
      "source": "PowerPoint, Folie 14"
    }
  ]
}`;
}

/** Vollständiger Prompt für Weg B (Kopieren und in Claude einfügen). */
export function buildCopyPrompt({ chunks, title = 'Fragensatz', subject, level, goals, perStep = 3 }) {
  const stoff = chunksToText(chunks);
  return `${generationRules({ perStep, subject, level, goals })}

Titel des Fragensatzes: ${title}

--- BEGINN DES UNTERRICHTSSTOFFS ---
${stoff}
--- ENDE DES UNTERRICHTSSTOFFS ---

Erstelle jetzt die Fragen und gib nur das JSON zurück.`;
}

/** Prompt für das Neugenerieren einer einzelnen Frage. */
export function buildSingleQuestionPrompt({ question, chunks, subject, level, goals }) {
  const stoff = chunksToText(chunks).slice(0, 20000);
  return `${generationRules({ perStep: 1, subject, level, goals })}

Erstelle GENAU EINE neue Frage für Stufe ${question.step} (Block ${question.block ?? ''}).
Sie soll denselben Inhalt prüfen wie diese bisherige Frage, aber anders formuliert sein:
«${question.question}»

Gib nur das JSON mit genau einer Frage im Feld «questions» zurück.

--- BEGINN DES UNTERRICHTSSTOFFS ---
${stoff}
--- ENDE DES UNTERRICHTSSTOFFS ---`;
}

async function callClaude({ prompt, maxTokens = 16000, model = DEFAULT_MODEL }) {
  if (!hasApiKey()) throw new Error('Kein ANTHROPIC_API_KEY in .env gesetzt. Nutze Weg B (Prompt kopieren).');
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  const res = await client.messages.create({
    model,
    max_tokens: maxTokens,
    messages: [{ role: 'user', content: prompt }],
  });
  return res.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n');
}

/**
 * Weg A: Fragen automatisch erzeugen. Bei ungültigem JSON wird einmal
 * mit Fehlerhinweis neu angefragt.
 */
export async function generateQuestions({
  chunks, title, subject = 'Geschichte', level = '2. Sek E', goals = [], perStep = 3, model = DEFAULT_MODEL,
  onProgress = () => {},
}) {
  const sections = splitIntoSections(chunks);
  const all = [];
  const collectedGoals = new Map(goals.map((g) => [g.id, g.text]));
  let usedTitle = title;

  for (let i = 0; i < sections.length; i += 1) {
    onProgress({ step: i + 1, total: sections.length, phase: 'anfrage' });
    const perSection = sections.length > 1
      ? Math.max(1, Math.ceil(perStep / sections.length) + 1)
      : perStep;
    const prompt = buildCopyPrompt({
      chunks: sections[i], title: usedTitle, subject, level, goals, perStep: perSection,
    });

    let text = await callClaude({ prompt, model });
    let result = validateSet(text, { minPerStep: 1 });
    if (!result.ok) {
      onProgress({ step: i + 1, total: sections.length, phase: 'wiederholung', errors: result.errors });
      const retryPrompt = `${prompt}

Dein vorheriger Versuch war ungültig. Diese Fehler sind aufgetreten:
${result.errors.map((e) => `- ${e}`).join('\n')}
Gib jetzt ausschliesslich gültiges JSON nach dem Schema zurück.`;
      text = await callClaude({ prompt: retryPrompt, model });
      result = validateSet(text, { minPerStep: 1 });
      if (!result.ok) {
        throw new Error(`Die KI-Antwort war auch im zweiten Versuch ungültig:\n${result.errors.join('\n')}`);
      }
    }
    if (!usedTitle) usedTitle = result.data.set_title;
    for (const g of result.data.learning_goals ?? []) {
      if (!collectedGoals.has(g.id)) collectedGoals.set(g.id, g.text);
    }
    all.push(...result.data.questions);
  }

  const merged = {
    set_title: usedTitle || 'Fragensatz',
    subject,
    level,
    learning_goals: [...collectedGoals.entries()].map(([id, text]) => ({ id, text }))
      .sort((a, b) => a.id.localeCompare(b.id, 'de', { numeric: true })),
    questions: redistributeSteps(all, perStep),
  };
  const checked = validateSet(merged, { minPerStep: perStep });
  if (!checked.ok) throw new Error(`Zusammenführen fehlgeschlagen:\n${checked.errors.join('\n')}`);
  return checked;
}

/** Eine einzelne Frage neu generieren (Weg A). */
export async function regenerateQuestion({ question, chunks, subject, level, goals, model = DEFAULT_MODEL }) {
  const prompt = buildSingleQuestionPrompt({ question, chunks, subject, level, goals });
  const text = await callClaude({ prompt, maxTokens: 2000, model });
  const result = validateSet(
    { set_title: 'Einzelfrage', subject: subject ?? '', level: level ?? '', learning_goals: goals ?? [], ...tryParse(text) },
    { minPerStep: 1 }
  );
  if (!result.ok) throw new Error(`Die KI-Antwort war ungültig:\n${result.errors.join('\n')}`);
  const fresh = result.data.questions[0];
  return { ...fresh, id: question.id, step: question.step };
}

function tryParse(text) {
  try { return JSON.parse(stripCodeFences(text)); } catch { return {}; }
}

/**
 * Stufen so verteilen, dass jede Stufe genug Fragen hat.
 * Fragen behalten ihren Block, werden innerhalb des Blocks aber gleichmässig verteilt.
 */
export function redistributeSteps(questions, perStep = 3) {
  const blocks = { A: [1, 5], B: [6, 10], C: [11, 15] };
  const byBlock = { A: [], B: [], C: [] };
  for (const q of questions) {
    const block = q.block && byBlock[q.block] ? q.block : (q.step <= 5 ? 'A' : q.step <= 10 ? 'B' : 'C');
    byBlock[block].push(q);
  }
  const out = [];
  for (const [block, [from, to]] of Object.entries(blocks)) {
    const list = byBlock[block].slice().sort((a, b) => a.step - b.step);
    const steps = to - from + 1;
    if (list.length === 0) continue;
    // Reihum auf die Stufen des Blocks verteilen, damit keine Stufe leer bleibt.
    const buckets = Array.from({ length: steps }, () => []);
    list.forEach((q, i) => buckets[i % steps].push(q));
    buckets.forEach((bucket, i) => {
      for (const q of bucket) out.push({ ...q, step: from + i, block });
    });
  }
  // IDs neu und eindeutig setzen
  return out
    .sort((a, b) => a.step - b.step)
    .map((q, i) => ({ ...q, id: `q-${String(i + 1).padStart(3, '0')}` }));
}
