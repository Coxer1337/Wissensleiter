// SQLite-Schema und Zugriffe. Alle Daten bleiben lokal in data/wissensleiter.db.
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR as ROOT_DATA, UPLOAD_DIR } from './paths.js';

const DATA_DIR = ROOT_DATA;
const DB_FILE = process.env.DB_FILE
  ? path.resolve(ROOT_DATA, '..', process.env.DB_FILE)
  : path.join(DATA_DIR, 'wissensleiter.db');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

export const db = new Database(DB_FILE);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS sets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  subject TEXT,
  level TEXT,
  learning_goals TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  set_id INTEGER NOT NULL REFERENCES sets(id) ON DELETE CASCADE,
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
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  set_id INTEGER NOT NULL REFERENCES sets(id) ON DELETE CASCADE,
  mode TEXT NOT NULL,
  settings TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'lobby',
  class_list TEXT,
  created_at TEXT NOT NULL,
  started_at TEXT,
  ended_at TEXT
);

CREATE TABLE IF NOT EXISTS players (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE,
  state TEXT NOT NULL,
  result TEXT,
  connected INTEGER NOT NULL DEFAULT 0,
  joined_at TEXT NOT NULL,
  ended_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_players_game ON players(game_id);

CREATE TABLE IF NOT EXISTS answers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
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
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id INTEGER REFERENCES games(id) ON DELETE CASCADE,
  player_id INTEGER REFERENCES players(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  payload TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_game ON events(game_id);

CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  filename TEXT NOT NULL,
  kind TEXT NOT NULL,
  chunks TEXT NOT NULL,
  learning_goals TEXT NOT NULL DEFAULT '[]',
  chars INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
`);

/**
 * Spalte nachrüsten, falls eine ältere Datenbank sie noch nicht hat.
 * So bleibt eine bestehende data/wissensleiter.db nach einem Update brauchbar.
 */
function ensureColumn(table, column, definition) {
  const vorhanden = db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column);
  if (!vorhanden) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

ensureColumn('games', 'round_state', 'TEXT');   // Arena-Zustand im Modus «Herausforderer»
ensureColumn('players', 'avatar', 'TEXT');      // { emoji, color }

export const nowIso = () => new Date().toISOString();

const J = (v, fallback) => {
  if (v === null || v === undefined) return fallback;
  try { return JSON.parse(v); } catch { return fallback; }
};

// ---------- Fragensaetze ----------

export function createSet({ title, subject = '', level = '', learningGoals = [] }) {
  const ts = nowIso();
  const info = db.prepare(
    'INSERT INTO sets (title, subject, level, learning_goals, created_at, updated_at) VALUES (?,?,?,?,?,?)'
  ).run(title, subject, level, JSON.stringify(learningGoals), ts, ts);
  return Number(info.lastInsertRowid);
}

export function updateSetMeta(setId, { title, subject, level, learningGoals }) {
  const cur = getSetRow(setId);
  if (!cur) return;
  db.prepare('UPDATE sets SET title=?, subject=?, level=?, learning_goals=?, updated_at=? WHERE id=?').run(
    title ?? cur.title,
    subject ?? cur.subject,
    level ?? cur.level,
    JSON.stringify(learningGoals ?? J(cur.learning_goals, [])),
    nowIso(),
    setId
  );
}

export function getSetRow(setId) {
  return db.prepare('SELECT * FROM sets WHERE id=?').get(setId);
}

export function listSets() {
  const rows = db.prepare('SELECT * FROM sets ORDER BY updated_at DESC').all();
  const counts = db.prepare('SELECT set_id, COUNT(*) AS n FROM questions GROUP BY set_id').all();
  const byId = Object.fromEntries(counts.map((c) => [c.set_id, c.n]));
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    subject: r.subject,
    level: r.level,
    learningGoals: J(r.learning_goals, []),
    questionCount: byId[r.id] ?? 0,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export function deleteSet(setId) {
  db.prepare('DELETE FROM sets WHERE id=?').run(setId);
}

export function replaceQuestions(setId, questions) {
  const del = db.prepare('DELETE FROM questions WHERE set_id=?');
  const ins = db.prepare(`INSERT INTO questions
    (set_id, qid, step, block, question, answers, explanation, hint, learning_goal, source, sort)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
  const run = db.transaction((qs) => {
    del.run(setId);
    qs.forEach((q, i) => {
      ins.run(setId, q.id, q.step, q.block ?? null, q.question, JSON.stringify(q.answers),
        q.explanation ?? '', q.hint ?? '', q.learning_goal ?? null, q.source ?? '', i);
    });
    db.prepare('UPDATE sets SET updated_at=? WHERE id=?').run(nowIso(), setId);
  });
  run(questions);
}

export function getQuestions(setId) {
  return db.prepare('SELECT * FROM questions WHERE set_id=? ORDER BY step, sort, id').all(setId).map((r) => ({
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
  const info = db.prepare(
    'INSERT INTO games (code, set_id, mode, settings, status, class_list, created_at) VALUES (?,?,?,?,?,?,?)'
  ).run(code, setId, mode, JSON.stringify(settings), 'lobby', classList ? JSON.stringify(classList) : null, nowIso());
  return Number(info.lastInsertRowid);
}

export function getGameRow(gameId) {
  return db.prepare('SELECT * FROM games WHERE id=?').get(gameId);
}

export function getGameByCode(code) {
  return db.prepare('SELECT * FROM games WHERE code=?').get(String(code).toUpperCase());
}

export function hydrateGame(row) {
  if (!row) return null;
  return {
    id: row.id,
    code: row.code,
    setId: row.set_id,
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
  const rows = db.prepare(`SELECT g.*, s.title AS set_title,
      (SELECT COUNT(*) FROM players p WHERE p.game_id=g.id) AS player_count
    FROM games g LEFT JOIN sets s ON s.id=g.set_id ORDER BY g.id DESC`).all();
  return rows.map((r) => ({ ...hydrateGame(r), setTitle: r.set_title, playerCount: r.player_count }));
}

export function setGameStatus(gameId, status) {
  const stamps = { playing: 'started_at', ended: 'ended_at' };
  const col = stamps[status];
  if (col) {
    db.prepare(`UPDATE games SET status=?, ${col}=COALESCE(${col}, ?) WHERE id=?`).run(status, nowIso(), gameId);
  } else {
    db.prepare('UPDATE games SET status=? WHERE id=?').run(status, gameId);
  }
}

export function updateGameSettings(gameId, settings) {
  db.prepare('UPDATE games SET settings=? WHERE id=?').run(JSON.stringify(settings), gameId);
}

/** Arena-Zustand des Modus «Herausforderer» speichern. */
export function saveRoundState(gameId, roundState) {
  db.prepare('UPDATE games SET round_state=? WHERE id=?')
    .run(roundState ? JSON.stringify(roundState) : null, gameId);
}

export function getRoundState(gameId) {
  const row = db.prepare('SELECT round_state FROM games WHERE id=?').get(gameId);
  return row ? J(row.round_state, null) : null;
}

export function deleteGame(gameId) {
  db.prepare('DELETE FROM games WHERE id=?').run(gameId);
}

// ---------- Spieler ----------

export function createPlayer({ gameId, name, token, state }) {
  const info = db.prepare(
    'INSERT INTO players (game_id, name, token, state, connected, joined_at) VALUES (?,?,?,?,?,?)'
  ).run(gameId, name, token, JSON.stringify(state), 1, nowIso());
  return Number(info.lastInsertRowid);
}

export function getPlayerByToken(token) {
  return hydratePlayer(db.prepare('SELECT * FROM players WHERE token=?').get(token));
}

export function getPlayer(playerId) {
  return hydratePlayer(db.prepare('SELECT * FROM players WHERE id=?').get(playerId));
}

export function hydratePlayer(row) {
  if (!row) return null;
  return {
    id: row.id,
    gameId: row.game_id,
    name: row.name,
    token: row.token,
    state: J(row.state, {}),
    avatar: J(row.avatar, null),
    result: J(row.result, null),
    connected: Boolean(row.connected),
    joinedAt: row.joined_at,
    endedAt: row.ended_at,
  };
}

export function listPlayers(gameId) {
  return db.prepare('SELECT * FROM players WHERE game_id=? ORDER BY joined_at').all(gameId).map(hydratePlayer);
}

export function savePlayerState(playerId, state) {
  db.prepare('UPDATE players SET state=? WHERE id=?').run(JSON.stringify(state), playerId);
}

export function savePlayerResult(playerId, result) {
  db.prepare('UPDATE players SET result=?, ended_at=COALESCE(ended_at, ?) WHERE id=?')
    .run(JSON.stringify(result), nowIso(), playerId);
}

export function setPlayerConnected(playerId, connected) {
  db.prepare('UPDATE players SET connected=? WHERE id=?').run(connected ? 1 : 0, playerId);
}

export function deletePlayer(playerId) {
  db.prepare('DELETE FROM players WHERE id=?').run(playerId);
}

export function resetPlayer(playerId, state) {
  db.prepare('UPDATE players SET state=?, result=NULL, ended_at=NULL WHERE id=?').run(JSON.stringify(state), playerId);
  db.prepare('DELETE FROM answers WHERE player_id=?').run(playerId);
}

export function nameTaken(gameId, name) {
  const row = db.prepare('SELECT 1 FROM players WHERE game_id=? AND LOWER(name)=LOWER(?)').get(gameId, name);
  return Boolean(row);
}

/** Avatar einer Person speichern: { emoji, color }. */
export function savePlayerAvatar(playerId, avatar) {
  db.prepare('UPDATE players SET avatar=? WHERE id=?')
    .run(avatar ? JSON.stringify(avatar) : null, playerId);
}

/** Schon gewählte Emojis eines Spiels, damit jedes nur einmal vorkommt. */
export function takenAvatars(gameId, exceptPlayerId = null) {
  return db.prepare('SELECT id, avatar FROM players WHERE game_id=? AND avatar IS NOT NULL')
    .all(gameId)
    .filter((r) => r.id !== exceptPlayerId)
    .map((r) => J(r.avatar, null)?.emoji)
    .filter(Boolean);
}

/** Ist dieses Emoji im Spiel bereits vergeben? */
export function avatarTaken(gameId, emoji, exceptPlayerId = null) {
  return takenAvatars(gameId, exceptPlayerId).includes(emoji);
}

// ---------- Antworten und Ereignisse ----------

export function logAnswer(entry) {
  db.prepare(`INSERT INTO answers
    (game_id, player_id, qid, asked_step, question_step, from_fallback, chosen_index, chosen_text,
     correct, timed_out, ms, jokers, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    entry.gameId, entry.playerId, entry.qid, entry.askedStep, entry.questionStep,
    entry.fromFallback ? 1 : 0, entry.chosenIndex ?? null, entry.chosenText ?? null,
    entry.correct ? 1 : 0, entry.timedOut ? 1 : 0, entry.ms ?? null,
    JSON.stringify(entry.jokers ?? []), nowIso()
  );
}

/** Stimmenverteilung (Original-Indizes) der Mitspielenden für eine Frage. */
export function votesForQuestion(gameId, qid, excludePlayerId = null) {
  const rows = db.prepare(
    `SELECT chosen_index AS idx, COUNT(*) AS n FROM answers
     WHERE game_id=? AND qid=? AND chosen_index IS NOT NULL AND timed_out=0
       AND (? IS NULL OR player_id <> ?)
     GROUP BY chosen_index`
  ).all(gameId, qid, excludePlayerId, excludePlayerId);
  const votes = [0, 0, 0, 0];
  let total = 0;
  for (const r of rows) {
    votes[r.idx] = r.n;
    total += r.n;
  }
  return { votes, total };
}

export function answersForGame(gameId) {
  return db.prepare('SELECT * FROM answers WHERE game_id=? ORDER BY id').all(gameId);
}

export function answersForPlayer(playerId) {
  return db.prepare('SELECT * FROM answers WHERE player_id=? ORDER BY id').all(playerId);
}

export function logEvent({ gameId = null, playerId = null, type, payload = null }) {
  db.prepare('INSERT INTO events (game_id, player_id, type, payload, created_at) VALUES (?,?,?,?,?)')
    .run(gameId, playerId, type, payload ? JSON.stringify(payload) : null, nowIso());
}

export function eventsForGame(gameId, type = null) {
  if (type) return db.prepare('SELECT * FROM events WHERE game_id=? AND type=? ORDER BY id').all(gameId, type);
  return db.prepare('SELECT * FROM events WHERE game_id=? ORDER BY id').all(gameId);
}

export function leaveCounts(gameId) {
  const rows = db.prepare(
    "SELECT player_id, COUNT(*) AS n FROM events WHERE game_id=? AND type='verlassen' GROUP BY player_id"
  ).all(gameId);
  return Object.fromEntries(rows.map((r) => [r.player_id, r.n]));
}

// ---------- Dokumente ----------

export function saveDocument({ filename, kind, chunks, learningGoals = [], chars = 0 }) {
  const info = db.prepare(
    'INSERT INTO documents (filename, kind, chunks, learning_goals, chars, created_at) VALUES (?,?,?,?,?,?)'
  ).run(filename, kind, JSON.stringify(chunks), JSON.stringify(learningGoals), chars, nowIso());
  return Number(info.lastInsertRowid);
}

export function listDocuments() {
  return db.prepare('SELECT id, filename, kind, chars, learning_goals, created_at FROM documents ORDER BY id DESC')
    .all().map((r) => ({
      id: r.id, filename: r.filename, kind: r.kind, chars: r.chars,
      learningGoals: J(r.learning_goals, []), createdAt: r.created_at,
    }));
}

export function getDocument(id) {
  const r = db.prepare('SELECT * FROM documents WHERE id=?').get(id);
  if (!r) return null;
  return {
    id: r.id, filename: r.filename, kind: r.kind, chars: r.chars,
    chunks: J(r.chunks, []), learningGoals: J(r.learning_goals, []), createdAt: r.created_at,
  };
}

export function deleteDocument(id) {
  db.prepare('DELETE FROM documents WHERE id=?').run(id);
}

// ---------- Aufraeumen ----------

/** Löscht alle Spieldaten (Spiele, Spieler, Antworten, Ereignisse). Fragensaetze bleiben. */
export function deleteAllGameData() {
  const run = db.transaction(() => {
    db.prepare('DELETE FROM events').run();
    db.prepare('DELETE FROM answers').run();
    db.prepare('DELETE FROM players').run();
    db.prepare('DELETE FROM games').run();
  });
  run();
}

/** Löscht wirklich alles, inklusive Fragensaetze und Dokumente. */
export function deleteEverything() {
  const run = db.transaction(() => {
    db.prepare('DELETE FROM events').run();
    db.prepare('DELETE FROM answers').run();
    db.prepare('DELETE FROM players').run();
    db.prepare('DELETE FROM games').run();
    db.prepare('DELETE FROM questions').run();
    db.prepare('DELETE FROM sets').run();
    db.prepare('DELETE FROM documents').run();
  });
  run();
}

export { DATA_DIR, DB_FILE };
