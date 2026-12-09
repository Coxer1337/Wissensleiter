/* Gemeinsame Helfer fuer Lehrerbereich und Beamer. */
const WL = (() => {
  'use strict';
  const SPEICHER = 'wissensleiter.lehrer';

  const token = () => localStorage.getItem(SPEICHER);
  const setToken = (t) => localStorage.setItem(SPEICHER, t);
  const loescheToken = () => localStorage.removeItem(SPEICHER);

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  async function api(pfad, optionen = {}) {
    const kopf = { ...(optionen.headers ?? {}) };
    if (token()) kopf['x-lehrer-token'] = token();
    if (optionen.body && !(optionen.body instanceof FormData)) {
      kopf['Content-Type'] = 'application/json';
      optionen = { ...optionen, body: JSON.stringify(optionen.body) };
    }
    const res = await fetch(`/api${pfad}`, { ...optionen, headers: kopf });
    if (res.status === 401) {
      loescheToken();
      throw Object.assign(new Error('Nicht angemeldet.'), { unauth: true });
    }
    const typ = res.headers.get('content-type') ?? '';
    if (!typ.includes('application/json')) {
      if (!res.ok) throw new Error(await res.text());
      return res;
    }
    const daten = await res.json();
    if (!res.ok) throw new Error(daten.fehler ?? 'Fehler');
    // Beim Blick auf /info merken, ob die Wissensleiter im Internet läuft.
    // Danach wissen Lehrerbereich und Beamer, dass sie nachfragen müssen,
    // statt auf eine Dauerverbindung zu warten.
    if (pfad === '/info') window.WL_ONLINE = Boolean(daten.online);
    return daten;
  }

  async function login(passwort) {
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passwort }),
    });
    const daten = await res.json();
    if (!res.ok) throw new Error(daten.fehler ?? 'Anmeldung fehlgeschlagen.');
    setToken(daten.token);
    return daten.token;
  }

  /** Einfaches Anmeldeformular in einen Container zeichnen. */
  function anmeldeFormular(container, fertig, titel = 'Lehrerbereich') {
    container.innerHTML = `
      <div class="karte anmelden">
        <h2>${esc(titel)}</h2>
        <label for="pw">Passwort</label>
        <input id="pw" type="password" autocomplete="current-password">
        <div id="pwFehler"></div>
        <div style="margin-top:0.8rem"><button class="knopf voll" id="pwKnopf" type="button">Anmelden</button></div>
        <p class="hinweis" style="margin-top:0.8rem">Das Passwort steht in der Datei <code>.env</code>
        (Eintrag <code>TEACHER_PASSWORD</code>).</p>
      </div>`;
    const feld = container.querySelector('#pw');
    const senden = async () => {
      try {
        await login(feld.value);
        fertig();
      } catch (err) {
        container.querySelector('#pwFehler').innerHTML = `<p class="fehler">${esc(err.message)}</p>`;
      }
    };
    container.querySelector('#pwKnopf').addEventListener('click', senden);
    feld.addEventListener('keydown', (e) => { if (e.key === 'Enter') senden(); });
    feld.focus();
  }

  /** Datei herunterladen (mit Token im Query, weil der Browser keine Header setzt). */
  function download(pfad) {
    const trenner = pfad.includes('?') ? '&' : '?';
    window.location.href = `/api${pfad}${trenner}token=${encodeURIComponent(token() ?? '')}`;
  }

  const MODUS_NAMEN = { lernstand: 'Lernstand', training: 'Training', klassisch: 'Klassisch' };
  const STATUS_NAMEN = {
    lobby: 'Lobby', playing: 'läuft', paused: 'pausiert', ended: 'beendet',
    warten: 'wartet', wahl: 'entscheidet', frage: 'spielt', rueckmeldung: 'spielt',
    ausgestiegen: 'ausgestiegen', ausgeschieden: 'ausgeschieden', fertig: 'fertig',
  };
  const JOKER_NAMEN = { fifty: '50:50', klasse: 'Klasse', heft: 'Heft' };

  /** Kurze Toene ueber die Web Audio API, keine Original-Jingles. */
  function tonGeber() {
    let ctx = null;
    let an = true;
    const hole = () => {
      if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
      if (ctx.state === 'suspended') ctx.resume();
      return ctx;
    };
    const ton = (frequenzen, dauer = 0.18, typ = 'sine', lautstaerke = 0.14) => {
      if (!an) return;
      try {
        const c = hole();
        frequenzen.forEach((f, i) => {
          const osc = c.createOscillator();
          const gain = c.createGain();
          osc.type = typ;
          osc.frequency.value = f;
          const start = c.currentTime + i * dauer * 0.85;
          gain.gain.setValueAtTime(0, start);
          gain.gain.linearRampToValueAtTime(lautstaerke, start + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.0001, start + dauer);
          osc.connect(gain).connect(c.destination);
          osc.start(start);
          osc.stop(start + dauer + 0.05);
        });
      } catch { /* Ton ist nur Beigabe */ }
    };
    return {
      setAn(wert) { an = wert; },
      istAn() { return an; },
      beitritt() { ton([660], 0.12, 'triangle', 0.1); },
      start() { ton([392, 523, 659], 0.22, 'sine', 0.13); },
      sicherheit() { ton([523, 784], 0.2, 'sine', 0.12); },
      fertig() { ton([523, 659, 784, 1047], 0.2, 'sine', 0.13); },
      aus() { ton([294, 196], 0.26, 'sawtooth', 0.08); },
      // Modus «Herausforderer»
      spannung() { ton([147, 147, 147, 147], 0.14, 'triangle', 0.1); },
      richtig() { ton([784, 1175], 0.16, 'sine', 0.12); },
      falsch() { ton([196, 131], 0.3, 'sawtooth', 0.09); },
      champion() { ton([523, 659, 784, 1047, 1319], 0.18, 'sine', 0.13); },
    };
  }

  return { api, login, token, setToken, loescheToken, esc, anmeldeFormular, download,
    MODUS_NAMEN, STATUS_NAMEN, JOKER_NAMEN, tonGeber };
})();
