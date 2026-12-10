/* Die Wissensleiter – Verbindung zum Server.
 *
 * Es gibt zwei Betriebsarten, und der Rest der App soll den Unterschied nicht
 * merken:
 *
 *  - Schulzimmer: Socket.IO hält eine Leitung offen. Der Server schiebt neue
 *    Ansichten sofort zu allen Geräten. Das ist für den Modus «Herausforderer»
 *    nötig, wo alle gleichzeitig dieselbe Frage sehen müssen.
 *
 *  - Internet (Vercel): Dort gibt es keine offene Leitung, weil pro Anfrage nur
 *    kurz eine Funktion läuft. Stattdessen schickt das Gerät jedes Ereignis als
 *    normale Anfrage und fragt zwischendurch nach, ob sich etwas geändert hat.
 *
 * Beide liefern dasselbe nach aussen: on(name, fn) und emit(name, payload, ack).
 */
const WLVerbindung = (() => {
  'use strict';

  const SCHNELL_MS = 2000;   // Arena: alle sehen dieselbe Phase
  const RUHIG_MS = 9000;     // Training allein: der Takt kommt vom Gerät selbst

  function ereignisse() {
    const hoerer = new Map();
    return {
      on(name, fn) {
        if (!hoerer.has(name)) hoerer.set(name, []);
        hoerer.get(name).push(fn);
      },
      sende(name, daten) { (hoerer.get(name) ?? []).forEach((fn) => { try { fn(daten); } catch (e) { console.error(e); } }); },
    };
  }

  async function anfrage(pfad, koerper, kopf = {}) {
    const r = await fetch(pfad, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...kopf },
      body: JSON.stringify(koerper),
    });
    if (r.status === 401) return { ok: false, fehler: 'Nicht angemeldet.', code: 'unbekannt' };
    return r.json();
  }

  /** Handy im Internet-Betrieb: Ereignisse als Anfragen, Nachfragen im Takt. */
  function handyUeberHttp({ token, klassenToken }) {
    const ev = ereignisse();
    let laeuft = true;
    let takt = SCHNELL_MS;
    let letzte = '';
    let timer = null;

    const kopf = klassenToken ? { 'x-klassen-token': klassenToken } : {};

    const senden = async (name, payload) => anfrage('/api/handy', { token: token(), name, payload }, kopf);

    function merkeAnsicht(view) {
      if (!view) return;
      const abdruck = JSON.stringify(view);
      if (abdruck === letzte) return;
      letzte = abdruck;
      // Im Herausforderer wechselt die Phase für alle zugleich - da lohnt
      // häufiges Nachfragen. Beim Üben allein genügt ein ruhiger Takt.
      takt = view.arena ? SCHNELL_MS : RUHIG_MS;
      ev.sende('zustand', view);
    }

    async function nachfragen() {
      if (!laeuft) return;
      try {
        const res = await senden('spieler:ansicht', {});
        if (res?.code === 'unbekannt') { ev.sende('entfernt', { grund: 'Nicht mehr angemeldet.' }); laeuft = false; return; }
        merkeAnsicht(res?.view);
        ev.sende('verbindung', true);
      } catch {
        ev.sende('verbindung', false);
      }
      if (laeuft) timer = setTimeout(nachfragen, takt);
    }

    const api = {
      connected: true,
      on: ev.on,
      emit(name, payload, ack) {
        if (name === 'spieler:anmelden') {
          senden('spieler:ansicht', {}).then((res) => {
            if (res?.ok) merkeAnsicht(res.view);
            ack?.(res);
            if (!timer) timer = setTimeout(nachfragen, takt);
          }).catch(() => ack?.({ ok: false, fehler: 'Server nicht erreichbar.' }));
          return;
        }
        senden(name, payload).then((res) => {
          merkeAnsicht(res?.view);
          ack?.(res);
        }).catch(() => ack?.({ ok: false, fehler: 'Server nicht erreichbar.' }));
      },
      stop() { laeuft = false; if (timer) clearTimeout(timer); },
      disconnect() { api.stop(); },
    };
    setTimeout(() => ev.sende('connect'), 0);
    return api;
  }

  /** Socket.IO wie bisher, nur mit demselben Namen nach aussen. */
  function handyUeberSocket() {
    return io({ transports: ['websocket', 'polling'] });
  }

  /** Lehrer-Dashboard oder Beamer im Internet-Betrieb: regelmässig nachfragen. */
  function holerUeberHttp({ pfad, token, feld, takt = 2500 }) {
    const ev = ereignisse();
    let laeuft = true;
    let timer = null;

    async function hole(ack) {
      try {
        const r = await fetch(pfad, { headers: { 'x-lehrer-token': token } });
        if (!r.ok) throw new Error(String(r.status));
        const daten = await r.json();
        const nutz = feld === 'dashboard' ? daten.dashboard : daten.beamer;
        if (nutz) ev.sende(feld, nutz);
        ev.sende('verbindung', true);
        ack?.({ ok: true, [feld]: nutz });
      } catch {
        ev.sende('verbindung', false);
        ack?.({ ok: false, fehler: 'Server nicht erreichbar.' });
      }
      if (laeuft) timer = setTimeout(() => hole(), takt);
    }

    const halt = () => { laeuft = false; if (timer) clearTimeout(timer); timer = null; };

    const api = {
      connected: true,
      on: ev.on,
      emit(name, _payload, ack) {
        if (name.endsWith(':anmelden')) { if (timer) clearTimeout(timer); hole(ack); return; }
        ack?.({ ok: false, fehler: 'Im Internet-Betrieb nicht verfügbar.' });
      },
      stop: halt,
      // Dashboard und Beamer rufen «disconnect», weil sie Socket.IO gewohnt
      // sind. Ohne diesen Namen wirft das Trennen einen Fehler und das
      // Nachfragen startet nie wieder.
      disconnect: halt,
    };
    // Socket.IO meldet sich von selbst mit «connect»; hier gibt es nichts zu
    // verbinden, also melden wir es gleich selbst. Ohne das bliebe das
    // Dashboard stehen, weil es erst in «connect» das Nachfragen startet.
    setTimeout(() => ev.sende('connect'), 0);
    return api;
  }

  return {
    /** @param {object} opt { online, token } */
    handy(opt) {
      return opt.online ? handyUeberHttp(opt) : handyUeberSocket();
    },
    lehrer({ online, gameId, token }) {
      if (!online) return io({ transports: ['websocket', 'polling'] });
      return holerUeberHttp({ pfad: `/api/spiele/${gameId}`, token, feld: 'dashboard' });
    },
    beamer({ online, gameId, token }) {
      if (!online) return io({ transports: ['websocket', 'polling'] });
      return holerUeberHttp({ pfad: `/api/spiele/${gameId}/beamer`, token, feld: 'beamer' });
    },
  };
})();

if (typeof window !== 'undefined') window.WLVerbindung = WLVerbindung;
