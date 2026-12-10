/**
 * Datenbank-Backend für den Betrieb im Internet (Vercel + Postgres).
 *
 * Warum es das braucht: Auf Vercel läuft kein dauerhaftes Programm, sondern pro
 * Anfrage kurz eine Funktion. Eine SQLite-Datei auf der Festplatte wäre danach
 * weg. Die Daten müssen deshalb in einer Datenbank liegen, die ausserhalb lebt.
 *
 * Warum es trotzdem synchron aussieht: Der ganze Spielkern (engine.js, game.js,
 * arena.js …) ruft die Datenbank synchron auf. Postgres kann das nicht. Darum
 * arbeitet dieses Modul in drei Schritten:
 *
 *   1. laden()   – holt vor der Anfrage alle nötigen Zeilen in den Zwischenspeicher
 *   2. (Logik)   – die bestehende Spiellogik liest und schreibt synchron im Speicher
 *   3. sichern() – schreibt die gesammelten Änderungen in einer Transaktion zurück
 *
 * Geschrieben wird immer zeilenweise (UPDATE … WHERE id=…), nie die ganze
 * Datenbank. So überschreiben sich zwei Lernende, die gleichzeitig antworten,
 * nicht gegenseitig.
 */
import pg from 'pg';

const { Pool } = pg;

let pool = null;

function verbindung() {
  if (!pool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error('DATABASE_URL fehlt.');
    pool = new Pool({
      connectionString,
      max: Number(process.env.PGPOOL_MAX) || 3,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000,
      ssl: connectionString.includes('sslmode=disable') ? false : { rejectUnauthorized: false },
    });
  }
  return pool;
}

/** Nur für Tests: eine andere Verbindung unterschieben (z. B. eine Attrappe). */
export function _setzePool(p) {
  pool = p;
  schemaBereit = false;
}

export const nowIso = () => new Date().toISOString();

const J = (v, fallback) => {
  if (v === null || v === undefined) return fallback;
  if (typeof v === 'object') return v;
  try { return JSON.parse(v); } catch { return fallback; }
};

const S = (v) => (v === null || v === undefined ? null : JSON.stringify(v));

/**
 * Neue Id. Postgres könnte selbst zählen, aber dann müsste jedes INSERT auf die
 * Antwort der Datenbank warten – und der Spielkern ruft synchron auf. Eine
 * Zufallszahl löst das: sie steht sofort fest, und bei 9 Billionen möglichen
 * Werten sind Doppel praktisch ausgeschlossen.
 */
let zaehler = 0;
function neueId() {
  zaehler = (zaehler + 1) % 1000;
  return Math.floor(Math.random() * 9_000_000_000) * 1000 + zaehler;
}

// ---------- Schema ----------

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS sets (
  id BIGINT PRIMARY KEY,
  title TEXT NOT NULL,
  subject TEXT,
  level TEXT,
  learning_goals TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS questions (
  id BIGINT PRIMARY KEY,
  set_id BIGINT NOT NULL REFERENCES sets(id) ON DELETE CASCADE,
  qid TEXT NOT NULL,
  step INTEGER NOT NULL,
  block TEXT,
  question TEXT NOT NULL,
  answers TEXT NOT NULL,
  explanation TEXT,
  hint TEXT,
  learning_goal TEXT,
  source TEXT,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_questions_set ON questions(set_id, step);
CREATE TABLE IF NOT EXISTS games (
  id BIGINT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  set_id BIGINT NOT NULL REFERENCES sets(id) ON DELETE CASCADE,
  mode TEXT NOT NULL,
  settings TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'lobby',
  class_list TEXT,
  round_state TEXT,
  round_seq BIGINT NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  started_at TEXT,
  ended_at TEXT
);
CREATE TABLE IF NOT EXISTS players (
  id BIGINT PRIMARY KEY,
  game_id BIGINT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE,
  state TEXT NOT NULL,
  result TEXT,
  avatar TEXT,
  connected INTEGER NOT NULL DEFAULT 0,
  joined_at TEXT NOT NULL,
  ended_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_players_game ON players(game_id);
CREATE TABLE IF NOT EXISTS answers (
  id BIGINT PRIMARY KEY,
  game_id BIGINT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  player_id BIGINT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  qid TEXT NOT NULL,
  asked_step INTEGER NOT NULL,
  question_step INTEGER NOT NULL,
  from_fallback INTEGER NOT NULL DEFAULT 0,
  chosen_index INTEGER,
  chosen_text TEXT,
  correct INTEGER NOT NULL DEFAULT 0,
  timed_out INTEGER NOT NULL DEFAULT 0,
  ms INTEGER,
  jokers TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_answers_game ON answers(game_id);
CREATE INDEX IF NOT EXISTS idx_answers_q ON answers(game_id, qid);
CREATE TABLE IF NOT EXISTS events (
  id BIGINT PRIMARY KEY,
  game_id BIGINT REFERENCES games(id) ON DELETE CASCADE,
  player_id BIGINT REFERENCES players(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  payload TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_game ON events(game_id);
-- Nachtraeglich fuer Datenbanken, die vor der Zaehlnummer angelegt wurden.
ALTER TABLE games ADD COLUMN IF NOT EXISTS round_seq BIGINT NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS documents (
  id BIGINT PRIMARY KEY,
  filename TEXT NOT NULL,
  kind TEXT NOT NULL,
  chunks TEXT NOT NULL,
  learning_goals TEXT NOT NULL DEFAULT '[]',
  chars INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
`;

let schemaBereit = false;

/** Legt die Tabellen an, falls sie noch fehlen. Läuft pro Instanz einmal. */
export async function schemaSicherstellen() {
  if (schemaBereit) return;
  await verbindung().query(SCHEMA);
  schemaBereit = true;
}

// ---------- Zwischenspeicher ----------

const leer = () => ({
  geladen: new Set(),      // welche Bereiche geladen wurden
  sets: new Map(),         // id -> Zeile
  questions: new Map(),    // setId -> [Zeilen]
  games: new Map(),        // id -> Zeile
  players: new Map(),      // id -> Zeile
  answers: [],
  events: [],
  documents: new Map(),
  schreiben: [],           // [{ text, values }]
});

let c = leer();

/** Wirft, wenn die Logik etwas lesen will, das gar nicht geladen wurde. */
function braucht(bereich) {
  if (!c.geladen.has(bereich)) {
    throw new Error(`Bereich «${bereich}» wurde für diese Anfrage nicht geladen.`);
  }
}

function merke(text, values) {
  c.schreiben.push({ text, values });
}

const zahl = (v) => (v === null || v === undefined ? null : Number(v));

/** Zeilen aus Postgres sauber in das Format bringen, das der Rest erwartet. */
function zeileSet(r) { return { ...r, id: zahl(r.id) }; }
function zeileFrage(r) { return { ...r, id: zahl(r.id), set_id: zahl(r.set_id) }; }
function zeileSpiel(r) { return { ...r, id: zahl(r.id), set_id: zahl(r.set_id) }; }
function zeileSpieler(r) { return { ...r, id: zahl(r.id), game_id: zahl(r.game_id) }; }
function zeileAntwort(r) {
  return { ...r, id: zahl(r.id), game_id: zahl(r.game_id), player_id: zahl(r.player_id) };
}

/**
 * Alles laden, was diese Anfrage braucht.
 *
 * @param {object} opt
 *   gameId / code / token  – welches Spiel gemeint ist
 *   setId                  – zusätzlicher Fragensatz
 *   fragen                 – Fragen des Spielsatzes mitladen (für das Spielen nötig)
 *   antworten              – Antworten und Ereignisse des Spiels mitladen (Auswertung, Klassen-Joker)
 *   uebersicht             – alle Fragensätze und Spiele (Lehrer-Startseite)
 *   dokumente              – Liste der hochgeladenen Unterlagen
 */
export async function laden(opt = {}) {
  await schemaSicherstellen();
  c = leer();
  const p = verbindung();

  if (opt.uebersicht) {
    const [sets, games, players] = await Promise.all([
      p.query('SELECT * FROM sets ORDER BY updated_at DESC'),
      p.query('SELECT * FROM games ORDER BY id DESC'),
      p.query('SELECT id, game_id, name, token, state, result, avatar, connected, joined_at, ended_at FROM players'),
    ]);
    sets.rows.forEach((r) => c.sets.set(Number(r.id), zeileSet(r)));
    games.rows.forEach((r) => c.games.set(Number(r.id), zeileSpiel(r)));
    players.rows.forEach((r) => c.players.set(Number(r.id), zeileSpieler(r)));
    const anzahl = await p.query('SELECT set_id, COUNT(*)::int AS n FROM questions GROUP BY set_id');
    c.fragenAnzahl = Object.fromEntries(anzahl.rows.map((r) => [Number(r.set_id), r.n]));
    c.geladen.add('sets').add('games').add('players');
  }

  let spiel = null;
  if (opt.gameId || opt.code || opt.token) {
    let res;
    if (opt.gameId) res = await p.query('SELECT * FROM games WHERE id=$1', [opt.gameId]);
    else if (opt.code) res = await p.query('SELECT * FROM games WHERE code=$1', [String(opt.code).toUpperCase()]);
    else {
      res = await p.query(
        'SELECT g.* FROM games g JOIN players pl ON pl.game_id=g.id WHERE pl.token=$1', [opt.token]
      );
    }
    spiel = res.rows[0] ? zeileSpiel(res.rows[0]) : null;
    if (spiel) c.games.set(spiel.id, spiel);
    c.geladen.add('games');

    if (spiel) {
      const sp = await p.query('SELECT * FROM players WHERE game_id=$1 ORDER BY joined_at', [spiel.id]);
      sp.rows.forEach((r) => c.players.set(Number(r.id), zeileSpieler(r)));
      c.geladen.add('players');
    }
  }

  const setIds = new Set();
  if (opt.setId) setIds.add(Number(opt.setId));
  if (spiel) setIds.add(Number(spiel.set_id));
  if (setIds.size) {
    const liste = [...setIds];
    // Platzhalter statt ANY(...): das versteht jede Postgres-Version gleich.
    const platz = liste.map((_, i) => `$${i + 1}`).join(',');
    const sets = await p.query(`SELECT * FROM sets WHERE id IN (${platz})`, liste);
    sets.rows.forEach((r) => c.sets.set(Number(r.id), zeileSet(r)));
    c.geladen.add('sets');
    if (opt.fragen !== false) {
      const qs = await p.query(
        `SELECT * FROM questions WHERE set_id IN (${platz}) ORDER BY step, sort, id`, liste
      );
      for (const id of liste) c.questions.set(id, []);
      qs.rows.forEach((r) => c.questions.get(Number(r.set_id))?.push(zeileFrage(r)));
      c.geladen.add('questions');
    }
  }

  if (opt.antworten && spiel) {
    const [a, e] = await Promise.all([
      p.query('SELECT * FROM answers WHERE game_id=$1 ORDER BY id', [spiel.id]),
      p.query('SELECT * FROM events WHERE game_id=$1 ORDER BY id', [spiel.id]),
    ]);
    c.answers = a.rows.map(zeileAntwort);
    c.events = e.rows.map((r) => ({ ...r, id: zahl(r.id), game_id: zahl(r.game_id), player_id: zahl(r.player_id) }));
    c.geladen.add('answers').add('events');
  } else if (spiel) {
    // Ohne Auswertung reichen die Antworten zur gerade laufenden Frage
    // (der Klassen-Joker zählt daraus die Stimmen).
    const qids = [...c.players.values()]
      .map((r) => J(r.state, {})?.current?.qid)
      .filter(Boolean);
    if (qids.length) {
      const eindeutig = [...new Set(qids)];
      const qPlatz = eindeutig.map((_, i) => `$${i + 2}`).join(',');
      const a = await p.query(
        `SELECT * FROM answers WHERE game_id=$1 AND qid IN (${qPlatz}) ORDER BY id`,
        [spiel.id, ...eindeutig]
      );
      c.answers = a.rows.map(zeileAntwort);
    }
    c.geladen.add('answers').add('events');
  }

  if (opt.dokumente) {
    const d = await p.query('SELECT * FROM documents ORDER BY id DESC');
    d.rows.forEach((r) => c.documents.set(Number(r.id), { ...r, id: Number(r.id) }));
    c.geladen.add('documents');
  }
  return spiel;
}

/** Gesammelte Änderungen in einer Transaktion zurückschreiben. */
export async function sichern() {
  if (!c.schreiben.length) return 0;
  const client = await verbindung().connect();
  try {
    await client.query('BEGIN');
    for (const { text, values } of c.schreiben) await client.query(text, values);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  const n = c.schreiben.length;
  c.schreiben = [];
  return n;
}

/** Nur für Tests und Wartung: direkte Abfrage. */
export async function roh(text, values = []) {
  await schemaSicherstellen();
  return verbindung().query(text, values);
}

export async function schliessen() {
  if (pool) { await pool.end(); pool = null; schemaBereit = false; }
}

// ---------- Fragensaetze ----------

export function createSet({ title, subject = '', level = '', learningGoals = [] }) {
  const id = neueId();
  const ts = nowIso();
  const row = {
    id, title, subject, level, learning_goals: JSON.stringify(learningGoals), created_at: ts, updated_at: ts,
  };
  c.sets.set(id, row);
  c.geladen.add('sets');
  merke(
    'INSERT INTO sets (id,title,subject,level,learning_goals,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [id, title, subject, level, row.learning_goals, ts, ts]
  );
  return id;
}

export function updateSetMeta(setId, { title, subject, level, learningGoals }) {
  const cur = getSetRow(setId);
  if (!cur) return;
  const ts = nowIso();
  cur.title = title ?? cur.title;
  cur.subject = subject ?? cur.subject;
  cur.level = level ?? cur.level;
  cur.learning_goals = JSON.stringify(learningGoals ?? J(cur.learning_goals, []));
  cur.updated_at = ts;
  merke('UPDATE sets SET title=$1, subject=$2, level=$3, learning_goals=$4, updated_at=$5 WHERE id=$6',
    [cur.title, cur.subject, cur.level, cur.learning_goals, ts, setId]);
}

export function getSetRow(setId) {
  braucht('sets');
  return c.sets.get(Number(setId)) ?? null;
}

export function listSets() {
  braucht('sets');
  return [...c.sets.values()]
    .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))
    .map((r) => ({
      id: r.id,
      title: r.title,
      subject: r.subject,
      level: r.level,
      learningGoals: J(r.learning_goals, []),
      questionCount: c.fragenAnzahl?.[r.id] ?? (c.questions.get(r.id)?.length ?? 0),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
}

export function deleteSet(setId) {
  c.sets.delete(Number(setId));
  merke('DELETE FROM sets WHERE id=$1', [Number(setId)]);
}

export function replaceQuestions(setId, questions) {
  const id = Number(setId);
  const ts = nowIso();
  merke('DELETE FROM questions WHERE set_id=$1', [id]);
  const rows = questions.map((q, i) => ({
    id: neueId(),
    set_id: id,
    qid: q.id,
    step: q.step,
    block: q.block ?? null,
    question: q.question,
    answers: JSON.stringify(q.answers),
    explanation: q.explanation ?? '',
    hint: q.hint ?? '',
    learning_goal: q.learning_goal ?? null,
    source: q.source ?? '',
    sort: i,
  }));
  for (const r of rows) {
    merke(`INSERT INTO questions
      (id,set_id,qid,step,block,question,answers,explanation,hint,learning_goal,source,sort)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [r.id, r.set_id, r.qid, r.step, r.block, r.question, r.answers, r.explanation, r.hint,
      r.learning_goal, r.source, r.sort]);
  }
  c.questions.set(id, rows);
  c.geladen.add('questions');
  const s = c.sets.get(id);
  if (s) s.updated_at = ts;
  merke('UPDATE sets SET updated_at=$1 WHERE id=$2', [ts, id]);
}

export function getQuestions(setId) {
  braucht('questions');
  return (c.questions.get(Number(setId)) ?? []).map((r) => ({
    rowId: r.id,
    id: r.qid,
    step: r.step,
    block: r.block,
    question: r.question,
    answers: J(r.answers, []),
    explanation: r.explanation ?? '',
    hint: r.hint ?? '',
    learning_goal: r.learning_goal ?? null,
    source: r.source ?? '',
  }));
}

export function getFullSet(setId) {
  const row = getSetRow(setId);
  if (!row) return null;
  return {
    id: row.id,
    set_title: row.title,
    subject: row.subject ?? '',
    level: row.level ?? '',
    learning_goals: J(row.learning_goals, []),
    questions: getQuestions(setId),
  };
}

// ---------- Spiele ----------

export function createGame({ code, setId, mode, settings, classList = null }) {
  const id = neueId();
  const ts = nowIso();
  const row = {
    id, code, set_id: Number(setId), mode, settings: JSON.stringify(settings),
    status: 'lobby', class_list: S(classList), round_state: null, created_at: ts,
    started_at: null, ended_at: null,
  };
  c.games.set(id, row);
  c.geladen.add('games');
  merke(`INSERT INTO games (id,code,set_id,mode,settings,status,class_list,created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
  [id, code, row.set_id, mode, row.settings, 'lobby', row.class_list, ts]);
  return id;
}

export function getGameRow(gameId) {
  braucht('games');
  return c.games.get(Number(gameId)) ?? null;
}

export function getGameByCode(code) {
  braucht('games');
  const gesucht = String(code).toUpperCase();
  return [...c.games.values()].find((g) => String(g.code).toUpperCase() === gesucht) ?? null;
}

export function hydrateGame(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    code: row.code,
    setId: Number(row.set_id),
    mode: row.mode,
    settings: J(row.settings, {}),
    roundState: J(row.round_state, null),
    status: row.status,
    classList: J(row.class_list, null),
    createdAt: row.created_at,
    startedAt: row.started_at,
    endedAt: row.ended_at,
  };
}

export function listGames() {
  braucht('games');
  return [...c.games.values()]
    .sort((a, b) => b.id - a.id)
    .map((r) => ({
      ...hydrateGame(r),
      setTitle: c.sets.get(Number(r.set_id))?.title ?? null,
      playerCount: [...c.players.values()].filter((p) => p.game_id === Number(r.id)).length,
    }));
}

export function setGameStatus(gameId, status) {
  const row = getGameRow(gameId);
  const ts = nowIso();
  if (row) {
    row.status = status;
    if (status === 'playing' && !row.started_at) row.started_at = ts;
    if (status === 'ended' && !row.ended_at) row.ended_at = ts;
  }
  const stamps = { playing: 'started_at', ended: 'ended_at' };
  const col = stamps[status];
  if (col) {
    merke(`UPDATE games SET status=$1, ${col}=COALESCE(${col}, $2) WHERE id=$3`, [status, ts, Number(gameId)]);
  } else {
    merke('UPDATE games SET status=$1 WHERE id=$2', [status, Number(gameId)]);
  }
}

export function updateGameSettings(gameId, settings) {
  const row = getGameRow(gameId);
  if (row) row.settings = JSON.stringify(settings);
  merke('UPDATE games SET settings=$1 WHERE id=$2', [JSON.stringify(settings), Number(gameId)]);
}

/**
 * Zustand der Arena speichern.
 *
 * Im Internet-Betrieb kann es passieren, dass zwei Anfragen im selben Moment
 * merken «die Zeit ist um» und beide eine Phase weiterschalten. Dann würde eine
 * Phase übersprungen. Jeder Zustand trägt darum eine Zählnummer, und die
 * Datenbank nimmt den Zustand nur an, wenn er neuer ist als der gespeicherte.
 * Die zweite, gleich alte Anfrage läuft ins Leere – genau so soll es sein.
 */
export function saveRoundState(gameId, roundState) {
  const row = getGameRow(gameId);
  const seq = Number(roundState?.seq ?? 0);
  if (row) { row.round_state = S(roundState); row.round_seq = seq; }
  if (seq > 0) {
    merke('UPDATE games SET round_state=$1, round_seq=$2 WHERE id=$3 AND COALESCE(round_seq, 0) < $2',
      [S(roundState), seq, Number(gameId)]);
  } else {
    merke('UPDATE games SET round_state=$1 WHERE id=$2', [S(roundState), Number(gameId)]);
  }
}

export function getRoundState(gameId) {
  const row = getGameRow(gameId);
  return row ? J(row.round_state, null) : null;
}

export function deleteGame(gameId) {
  c.games.delete(Number(gameId));
  merke('DELETE FROM games WHERE id=$1', [Number(gameId)]);
}

// ---------- Spieler ----------

export function createPlayer({ gameId, name, token, state }) {
  const id = neueId();
  const ts = nowIso();
  const row = {
    id, game_id: Number(gameId), name, token, state: JSON.stringify(state),
    result: null, avatar: null, connected: 1, joined_at: ts, ended_at: null,
  };
  c.players.set(id, row);
  c.geladen.add('players');
  merke('INSERT INTO players (id,game_id,name,token,state,connected,joined_at) VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [id, row.game_id, name, token, row.state, 1, ts]);
  return id;
}

export function getPlayerByToken(token) {
  braucht('players');
  return hydratePlayer([...c.players.values()].find((p) => p.token === token) ?? null);
}

export function getPlayer(playerId) {
  braucht('players');
  return hydratePlayer(c.players.get(Number(playerId)) ?? null);
}

export function hydratePlayer(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    gameId: Number(row.game_id),
    name: row.name,
    token: row.token,
    state: J(row.state, {}),
    avatar: J(row.avatar, null),
    result: J(row.result, null),
    connected: Boolean(Number(row.connected)),
    joinedAt: row.joined_at,
    endedAt: row.ended_at,
  };
}

export function listPlayers(gameId) {
  braucht('players');
  return [...c.players.values()]
    .filter((p) => p.game_id === Number(gameId))
    .sort((a, b) => String(a.joined_at).localeCompare(String(b.joined_at)))
    .map(hydratePlayer);
}

export function savePlayerState(playerId, state) {
  const row = c.players.get(Number(playerId));
  if (row) row.state = JSON.stringify(state);
  merke('UPDATE players SET state=$1 WHERE id=$2', [JSON.stringify(state), Number(playerId)]);
}

export function savePlayerResult(playerId, result) {
  const ts = nowIso();
  const row = c.players.get(Number(playerId));
  if (row) { row.result = JSON.stringify(result); row.ended_at = row.ended_at ?? ts; }
  merke('UPDATE players SET result=$1, ended_at=COALESCE(ended_at,$2) WHERE id=$3',
    [JSON.stringify(result), ts, Number(playerId)]);
}

export function setPlayerConnected(playerId, connected) {
  const row = c.players.get(Number(playerId));
  if (row) row.connected = connected ? 1 : 0;
  merke('UPDATE players SET connected=$1 WHERE id=$2', [connected ? 1 : 0, Number(playerId)]);
}

export function deletePlayer(playerId) {
  c.players.delete(Number(playerId));
  merke('DELETE FROM players WHERE id=$1', [Number(playerId)]);
}

export function resetPlayer(playerId, state) {
  const row = c.players.get(Number(playerId));
  if (row) { row.state = JSON.stringify(state); row.result = null; row.ended_at = null; }
  c.answers = c.answers.filter((a) => a.player_id !== Number(playerId));
  merke('UPDATE players SET state=$1, result=NULL, ended_at=NULL WHERE id=$2',
    [JSON.stringify(state), Number(playerId)]);
  merke('DELETE FROM answers WHERE player_id=$1', [Number(playerId)]);
}

export function nameTaken(gameId, name) {
  braucht('players');
  const gesucht = String(name).toLowerCase();
  return [...c.players.values()]
    .some((p) => p.game_id === Number(gameId) && String(p.name).toLowerCase() === gesucht);
}

export function savePlayerAvatar(playerId, avatar) {
  const row = c.players.get(Number(playerId));
  if (row) row.avatar = S(avatar);
  merke('UPDATE players SET avatar=$1 WHERE id=$2', [S(avatar), Number(playerId)]);
}

export function takenAvatars(gameId, exceptPlayerId = null) {
  braucht('players');
  return [...c.players.values()]
    .filter((p) => p.game_id === Number(gameId) && p.avatar)
    .filter((p) => p.id !== exceptPlayerId)
    .map((p) => J(p.avatar, null)?.emoji)
    .filter(Boolean);
}

export function avatarTaken(gameId, emoji, exceptPlayerId = null) {
  return takenAvatars(gameId, exceptPlayerId).includes(emoji);
}

// ---------- Antworten und Ereignisse ----------

export function logAnswer(entry) {
  const id = neueId();
  const ts = nowIso();
  const row = {
    id,
    game_id: Number(entry.gameId),
    player_id: Number(entry.playerId),
    qid: entry.qid,
    asked_step: entry.askedStep,
    question_step: entry.questionStep,
    from_fallback: entry.fromFallback ? 1 : 0,
    chosen_index: entry.chosenIndex ?? null,
    chosen_text: entry.chosenText ?? null,
    correct: entry.correct ? 1 : 0,
    timed_out: entry.timedOut ? 1 : 0,
    ms: entry.ms ?? null,
    jokers: JSON.stringify(entry.jokers ?? []),
    created_at: ts,
  };
  c.answers.push(row);
  merke(`INSERT INTO answers
    (id,game_id,player_id,qid,asked_step,question_step,from_fallback,chosen_index,chosen_text,
     correct,timed_out,ms,jokers,created_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
  [row.id, row.game_id, row.player_id, row.qid, row.asked_step, row.question_step, row.from_fallback,
    row.chosen_index, row.chosen_text, row.correct, row.timed_out, row.ms, row.jokers, ts]);
}

export function votesForQuestion(gameId, qid, excludePlayerId = null) {
  braucht('answers');
  const votes = [0, 0, 0, 0];
  let total = 0;
  for (const a of c.answers) {
    if (a.game_id !== Number(gameId) || a.qid !== qid) continue;
    if (a.chosen_index === null || a.chosen_index === undefined) continue;
    if (Number(a.timed_out)) continue;
    if (excludePlayerId !== null && a.player_id === Number(excludePlayerId)) continue;
    votes[a.chosen_index] += 1;
    total += 1;
  }
  return { votes, total };
}

export function answersForGame(gameId) {
  braucht('answers');
  return c.answers.filter((a) => a.game_id === Number(gameId)).sort((a, b) => a.id - b.id);
}

export function answersForPlayer(playerId) {
  braucht('answers');
  return c.answers.filter((a) => a.player_id === Number(playerId)).sort((a, b) => a.id - b.id);
}

export function logEvent({ gameId = null, playerId = null, type, payload = null }) {
  const id = neueId();
  const ts = nowIso();
  const row = {
    id,
    game_id: gameId === null ? null : Number(gameId),
    player_id: playerId === null ? null : Number(playerId),
    type,
    payload: S(payload),
    created_at: ts,
  };
  c.events.push(row);
  merke('INSERT INTO events (id,game_id,player_id,type,payload,created_at) VALUES ($1,$2,$3,$4,$5,$6)',
    [row.id, row.game_id, row.player_id, type, row.payload, ts]);
}

export function eventsForGame(gameId, type = null) {
  braucht('events');
  return c.events
    .filter((e) => e.game_id === Number(gameId) && (type === null || e.type === type))
    .sort((a, b) => a.id - b.id);
}

export function leaveCounts(gameId) {
  braucht('events');
  const out = {};
  for (const e of c.events) {
    if (e.game_id !== Number(gameId) || e.type !== 'verlassen') continue;
    out[e.player_id] = (out[e.player_id] ?? 0) + 1;
  }
  return out;
}

// ---------- Dokumente ----------

export function saveDocument({ filename, kind, chunks, learningGoals = [], chars = 0 }) {
  const id = neueId();
  const ts = nowIso();
  const row = {
    id, filename, kind, chunks: JSON.stringify(chunks),
    learning_goals: JSON.stringify(learningGoals), chars, created_at: ts,
  };
  c.documents.set(id, row);
  c.geladen.add('documents');
  merke('INSERT INTO documents (id,filename,kind,chunks,learning_goals,chars,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [id, filename, kind, row.chunks, row.learning_goals, chars, ts]);
  return id;
}

export function listDocuments() {
  braucht('documents');
  return [...c.documents.values()].sort((a, b) => b.id - a.id).map((r) => ({
    id: r.id, filename: r.filename, kind: r.kind, chars: r.chars,
    learningGoals: J(r.learning_goals, []), createdAt: r.created_at,
  }));
}

export function getDocument(id) {
  braucht('documents');
  const r = c.documents.get(Number(id));
  if (!r) return null;
  return {
    id: r.id, filename: r.filename, kind: r.kind, chars: r.chars,
    chunks: J(r.chunks, []), learningGoals: J(r.learning_goals, []), createdAt: r.created_at,
  };
}

export function deleteDocument(id) {
  c.documents.delete(Number(id));
  merke('DELETE FROM documents WHERE id=$1', [Number(id)]);
}

// ---------- Aufraeumen ----------

export function deleteAllGameData() {
  c.games.clear(); c.players.clear(); c.answers = []; c.events = [];
  merke('DELETE FROM events', []);
  merke('DELETE FROM answers', []);
  merke('DELETE FROM players', []);
  merke('DELETE FROM games', []);
}

export function deleteEverything() {
  deleteAllGameData();
  c.sets.clear(); c.questions.clear(); c.documents.clear();
  merke('DELETE FROM questions', []);
  merke('DELETE FROM sets', []);
  merke('DELETE FROM documents', []);
}

export const DATA_DIR = null;
export const DB_FILE = null;
