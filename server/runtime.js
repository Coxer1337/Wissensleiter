// Gemeinsame Grundlagen der laufenden Spiele: Ereignis-Bus, Fragen-Cache und
// Einstellungen. Eigenes Modul, damit engine.js (Spiel pro Person) und
// arenaloop.js (Spiel im Gleichtakt) sich nicht gegenseitig importieren müssen.
import { EventEmitter } from 'node:events';
import * as db from './db.js';
import { defaultSettings, MODES } from './defaults.js';

export const bus = new EventEmitter();

const poolCache = new Map(); // setId -> questions

export function pool(setId) {
  if (!poolCache.has(setId)) poolCache.set(setId, db.getQuestions(setId));
  return poolCache.get(setId);
}

export function invalidatePool(setId) {
  poolCache.delete(setId);
}

export function questionById(setId, qid) {
  return pool(setId).find((q) => q.id === qid) ?? null;
}

/** Einstellungen eines Spiels, mit den Standardwerten des Modus aufgefüllt. */
export function settingsOf(g) {
  return { ...defaultSettings(g.mode), ...g.settings, mode: g.mode };
}

/** Läuft dieses Spiel im Gleichtakt (Modus «Herausforderer»)? */
export function isSynchron(g) {
  return Boolean(MODES[g?.mode]?.synchron);
}

/** Ansicht einer Person hat sich geändert. */
export function emitPlayer(playerId) {
  bus.emit('player', playerId);
}

/** Dashboard und Beamer haben sich geändert. */
export function emitGame(gameId) {
  bus.emit('game', gameId);
}

/** Arena: alle Handys, der Beamer und das Dashboard müssen neu zeichnen. */
export function emitArena(gameId) {
  bus.emit('arena', gameId);
}
