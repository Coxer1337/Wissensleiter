/**
 * Was ein Handy dem Server sagen kann – an einem Ort.
 *
 * Im Schulzimmer kommen diese Ereignisse über Socket.IO, im Internet über
 * normale HTTP-Anfragen. Die Logik darf deswegen nicht zweimal dastehen, sonst
 * läuft sie irgendwann auseinander. Beide Wege rufen dieselbe Tabelle hier auf.
 */
import * as engine from './engine.js';
import * as db from './db.js';

/** name -> (playerId, payload) => Antwort für das Handy */
export const SPIELER = {
  'spieler:antwort': (playerId, { index } = {}) => ({ ok: true, view: engine.answer(playerId, index) }),

  'spieler:weiter': (playerId) => ({ ok: true, view: engine.cont(playerId) }),

  'spieler:weiterspielen': (playerId) => ({ ok: true, view: engine.keepPlaying(playerId) }),

  'spieler:aussteigen': (playerId) => ({ ok: true, view: engine.cashOut(playerId) }),

  'spieler:joker': (playerId, { typ } = {}) => {
    const res = engine.useJoker(playerId, typ);
    return {
      ok: res.ok,
      reason: res.reason ?? null,
      payload: res.payload ?? null,
      view: res.view ?? engine.view(playerId),
    };
  },

  'spieler:avatare': (playerId) => {
    const p = db.getPlayer(playerId);
    return {
      ok: true,
      auswahl: engine.arenaAvatarOptions(p.gameId, playerId),
      eigener: p.avatar ?? null,
    };
  },

  'spieler:avatar': (playerId, { emoji, farbe } = {}) => {
    const res = engine.setArenaAvatar(playerId, { emoji, color: farbe });
    const p = db.getPlayer(playerId);
    return {
      ok: res.ok,
      reason: res.reason ?? null,
      avatar: res.avatar ?? null,
      auswahl: engine.arenaAvatarOptions(p?.gameId, playerId),
      view: res.view ?? engine.view(playerId),
    };
  },

  'spieler:rolle': (playerId, { wahl } = {}) => ({
    ok: true,
    view: engine.chooseArenaRole(playerId, wahl === 'training' ? 'training' : 'zuschauen'),
  }),

  'spieler:naechste-serie': (playerId) => ({ ok: true, view: engine.nextSeries(playerId) }),

  'spieler:verlassen': (playerId, info = {}) => {
    engine.logLeave(playerId, info);
    return { ok: true };
  },

  // Nur im Internet-Betrieb: Das Handy fragt nach, statt dass der Server schiebt.
  'spieler:ansicht': (playerId) => ({ ok: true, view: engine.view(playerId) }),
};

export const ERLAUBT = Object.keys(SPIELER);

/** Ein Ereignis ausführen. Wirft nicht – Fehler kommen als { ok:false } zurück. */
export function fuerSpieler(name, playerId, payload) {
  const fn = SPIELER[name];
  if (!fn) return { ok: false, fehler: `Unbekanntes Ereignis «${name}».` };
  try {
    return fn(playerId, payload ?? {});
  } catch (err) {
    console.error(`Ereignis ${name} fehlgeschlagen:`, err);
    return { ok: false, fehler: err.message || 'Unbekannter Fehler' };
  }
}
