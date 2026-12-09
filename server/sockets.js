// Live-Verbindungen: Handys (play), Lehrer-Dashboard (teacher), Beamer (beamer).
import * as engine from './engine.js';
import * as db from './db.js';
import { isValidToken } from './auth.js';
import * as ereignisse from './ereignisse.js';

const playerSockets = new Map(); // playerId -> Set<socket.id>

function roomTeacher(gameId) { return `lehrer:${gameId}`; }
function roomBeamer(gameId) { return `beamer:${gameId}`; }
function roomPlayer(playerId) { return `spieler:${playerId}`; }

/**
 * Mehrere Ereignisse kurz hintereinander werden zu einer Sendung gebündelt.
 * Loggen 24 Handys gleichzeitig ihre Antwort ein, wird die Arena einmal
 * verschickt und nicht 24-mal - sonst bricht der Gleichtakt auf alten Laptops.
 */
function buendeln(verzug) {
  const offen = new Map(); // id -> Timeout
  return (id, senden) => {
    if (offen.has(id)) return;
    offen.set(id, setTimeout(() => {
      offen.delete(id);
      try { senden(); } catch (err) { console.error('Senden fehlgeschlagen:', err); }
    }, verzug));
  };
}

export function attach(io) {
  const planeArena = buendeln(100);
  const planeDashboard = buendeln(250);

  function sendeDashboard(gameId) {
    const d = engine.dashboard(gameId);
    if (d) io.to(roomTeacher(gameId)).emit('dashboard', d);
    const b = engine.beamer(gameId);
    if (b) io.to(roomBeamer(gameId)).emit('beamer', b);
  }

  function sendeArena(gameId) {
    for (const p of db.listPlayers(gameId)) {
      const v = engine.view(p.id);
      if (v) io.to(roomPlayer(p.id)).emit('zustand', v);
    }
    sendeDashboard(gameId);
  }

  // Engine-Ereignisse an die richtigen Räume weiterleiten.
  // Die eigene Ansicht geht sofort raus - sie ist das, worauf gewartet wird.
  engine.bus.on('player', (playerId) => {
    const v = engine.view(playerId);
    if (v) io.to(roomPlayer(playerId)).emit('zustand', v);
  });

  engine.bus.on('game', (gameId) => planeDashboard(gameId, () => sendeDashboard(gameId)));

  // Im Modus «Herausforderer» ändert sich die Phase für alle gleichzeitig:
  // jedes Handy, der Beamer und das Dashboard bekommen ihre eigene Ansicht.
  engine.bus.on('arena', (gameId) => planeArena(gameId, () => sendeArena(gameId)));

  engine.bus.on('kick', (playerId) => {
    io.to(roomPlayer(playerId)).emit('entfernt', { grund: 'Von der Lehrperson entfernt.' });
  });

  io.on('connection', (socket) => {
    let role = null;
    let playerId = null;
    let gameId = null;

    // ---------- Handy ----------
    socket.on('spieler:anmelden', ({ token } = {}, ack) => {
      try {
        const info = engine.reconnect(token);
        role = 'spieler';
        playerId = info.playerId;
        gameId = info.gameId;
        socket.join(roomPlayer(playerId));
        if (!playerSockets.has(playerId)) playerSockets.set(playerId, new Set());
        playerSockets.get(playerId).add(socket.id);
        engine.setConnected(playerId, true);
        const v = engine.view(playerId);
        ack?.({ ok: true, view: v });
        socket.emit('zustand', v);
      } catch (err) {
        ack?.({ ok: false, fehler: err.message, code: err.code ?? null });
      }
    });

    const needPlayer = (ack) => {
      if (role !== 'spieler' || !playerId) {
        ack?.({ ok: false, fehler: 'Nicht angemeldet.' });
        return false;
      }
      return true;
    };

    // Alle Handy-Ereignisse laufen über dieselbe Tabelle wie der Internet-Betrieb.
    for (const name of ereignisse.ERLAUBT) {
      socket.on(name, (payload, ack) => {
        if (!needPlayer(ack)) return;
        ack?.(ereignisse.fuerSpieler(name, playerId, payload));
      });
    }

    // ---------- Lehrer-Dashboard ----------
    socket.on('lehrer:anmelden', ({ token, gameId: gid } = {}, ack) => {
      if (!isValidToken(token)) {
        ack?.({ ok: false, fehler: 'Nicht angemeldet.' });
        return;
      }
      role = 'lehrer';
      gameId = Number(gid);
      socket.join(roomTeacher(gameId));
      const d = engine.dashboard(gameId);
      ack?.({ ok: true, dashboard: d });
      if (d) socket.emit('dashboard', d);
    });

    // ---------- Beamer ----------
    socket.on('beamer:anmelden', ({ gameId: gid, token } = {}, ack) => {
      if (!isValidToken(token)) {
        ack?.({ ok: false, fehler: 'Nicht angemeldet.' });
        return;
      }
      role = 'beamer';
      gameId = Number(gid);
      socket.join(roomBeamer(gameId));
      const b = engine.beamer(gameId);
      ack?.({ ok: true, beamer: b });
      if (b) socket.emit('beamer', b);
    });

    socket.on('disconnect', () => {
      if (role === 'spieler' && playerId) {
        const set = playerSockets.get(playerId);
        set?.delete(socket.id);
        if (!set || set.size === 0) {
          playerSockets.delete(playerId);
          try { engine.setConnected(playerId, false); } catch { /* Spieler evtl. entfernt */ }
        }
      }
    });
  });

  // Dashboard und Beamer regelmässig auffrischen (Timer-Anzeige, Verbindungsstatus).
  setInterval(() => {
    const rooms = io.sockets.adapter.rooms;
    for (const [name] of rooms) {
      if (name.startsWith('lehrer:')) {
        const id = Number(name.slice(7));
        const d = engine.dashboard(id);
        if (d) io.to(name).emit('dashboard', d);
      } else if (name.startsWith('beamer:')) {
        const id = Number(name.slice(7));
        const b = engine.beamer(id);
        if (b) io.to(name).emit('beamer', b);
      }
    }
  }, 2000).unref?.();
}

export { db };
