/**
 * Weiche zwischen den beiden Datenbanken.
 *
 * - Ohne DATABASE_URL: SQLite-Datei im Ordner data/ – so läuft die Wissensleiter
 *   im Schulzimmer, ohne Internet und ohne Konto irgendwo.
 * - Mit DATABASE_URL: Postgres – so läuft sie auf Vercel, wo es keine Festplatte
 *   gibt, die eine Anfrage überdauert.
 *
 * Der ganze Rest des Programms ruft nur dieses Modul auf und merkt vom
 * Unterschied nichts.
 */
const nutztPostgres = Boolean(process.env.DATABASE_URL);

const backend = nutztPostgres
  ? await import('./db-postgres.js')
  : await import('./db-sqlite.js');

export const ISTPOSTGRES = nutztPostgres;

export const nowIso = backend.nowIso;
export const DATA_DIR = backend.DATA_DIR;
export const DB_FILE = backend.DB_FILE;

/** Nur Postgres: Zeilen vor der Anfrage laden und danach zurückschreiben. */
export const laden = backend.laden ?? (async () => null);
export const sichern = backend.sichern ?? (async () => 0);
export const schemaSicherstellen = backend.schemaSicherstellen ?? (async () => {});
export const roh = backend.roh ?? (async () => ({ rows: [] }));
export const schliessen = backend.schliessen ?? (async () => {});

// ---------- Fragensaetze ----------
export const createSet = (...a) => backend.createSet(...a);
export const updateSetMeta = (...a) => backend.updateSetMeta(...a);
export const getSetRow = (...a) => backend.getSetRow(...a);
export const listSets = (...a) => backend.listSets(...a);
export const deleteSet = (...a) => backend.deleteSet(...a);
export const replaceQuestions = (...a) => backend.replaceQuestions(...a);
export const getQuestions = (...a) => backend.getQuestions(...a);
export const getFullSet = (...a) => backend.getFullSet(...a);

// ---------- Spiele ----------
export const createGame = (...a) => backend.createGame(...a);
export const getGameRow = (...a) => backend.getGameRow(...a);
export const getGameByCode = (...a) => backend.getGameByCode(...a);
export const hydrateGame = (...a) => backend.hydrateGame(...a);
export const listGames = (...a) => backend.listGames(...a);
export const setGameStatus = (...a) => backend.setGameStatus(...a);
export const updateGameSettings = (...a) => backend.updateGameSettings(...a);
export const saveRoundState = (...a) => backend.saveRoundState(...a);
export const getRoundState = (...a) => backend.getRoundState(...a);
export const deleteGame = (...a) => backend.deleteGame(...a);

// ---------- Spieler ----------
export const createPlayer = (...a) => backend.createPlayer(...a);
export const getPlayerByToken = (...a) => backend.getPlayerByToken(...a);
export const getPlayer = (...a) => backend.getPlayer(...a);
export const hydratePlayer = (...a) => backend.hydratePlayer(...a);
export const listPlayers = (...a) => backend.listPlayers(...a);
export const savePlayerState = (...a) => backend.savePlayerState(...a);
export const savePlayerResult = (...a) => backend.savePlayerResult(...a);
export const setPlayerConnected = (...a) => backend.setPlayerConnected(...a);
export const deletePlayer = (...a) => backend.deletePlayer(...a);
export const resetPlayer = (...a) => backend.resetPlayer(...a);
export const nameTaken = (...a) => backend.nameTaken(...a);
export const savePlayerAvatar = (...a) => backend.savePlayerAvatar(...a);
export const takenAvatars = (...a) => backend.takenAvatars(...a);
export const avatarTaken = (...a) => backend.avatarTaken(...a);

// ---------- Antworten und Ereignisse ----------
export const logAnswer = (...a) => backend.logAnswer(...a);
export const votesForQuestion = (...a) => backend.votesForQuestion(...a);
export const answersForGame = (...a) => backend.answersForGame(...a);
export const answersForPlayer = (...a) => backend.answersForPlayer(...a);
export const logEvent = (...a) => backend.logEvent(...a);
export const eventsForGame = (...a) => backend.eventsForGame(...a);
export const leaveCounts = (...a) => backend.leaveCounts(...a);

// ---------- Dokumente ----------
export const saveDocument = (...a) => backend.saveDocument(...a);
export const listDocuments = (...a) => backend.listDocuments(...a);
export const getDocument = (...a) => backend.getDocument(...a);
export const deleteDocument = (...a) => backend.deleteDocument(...a);

// ---------- Aufraeumen ----------
export const deleteAllGameData = (...a) => backend.deleteAllGameData(...a);
export const deleteEverything = (...a) => backend.deleteEverything(...a);
