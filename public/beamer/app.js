/* Die Wissensleiter - Beamer-Ansicht. Zeigt nie Namen waehrend des Spiels. */
(() => {
  'use strict';
  const { api, esc, anmeldeFormular, token, STATUS_NAMEN, MODUS_NAMEN, tonGeber } = WL;

  const buehne = document.getElementById('buehne');
  const toene = tonGeber();

  let socket = null;
  let spielId = null;
  let letzterStand = null;
  let info = null;
  let sigAnsicht = null;

  const paramId = () => {
    const p = new URLSearchParams(location.search);
    const id = Number(p.get('spiel'));
    return Number.isFinite(id) && id > 0 ? id : null;
  };

  async function start() {
    if (!token()) {
      anmeldeFormular(buehne, () => start(), 'Beamer-Ansicht');
      return;
    }
    try {
      info = await api('/info');
    } catch (err) {
      if (err.unauth) return start();
      buehne.innerHTML = `<p class="fehler">${esc(err.message)}</p>`;
      return;
    }
    spielId = paramId();
    if (spielId) return verbinde();
    await zeigeSpielwahl();
  }

  async function zeigeSpielwahl() {
    try {
      const { spiele } = await api('/spiele');
      const offen = spiele.filter((s) => s.status !== 'ended');
      if (offen.length === 1) { spielId = offen[0].id; return verbinde(); }
      buehne.innerHTML = `
        <div class="karte spielwahl">
          <h2>Welches Spiel soll der Beamer zeigen?</h2>
          ${spiele.length === 0 ? '<p class="hinweis">Es gibt noch kein Spiel. Erstelle im Lehrerbereich ein Spiel.</p>' : ''}
          <div class="spalten">
            ${spiele.slice(0, 12).map((s) => `<button class="knopf" data-id="${s.id}" type="button">
              Code ${esc(s.code)} · ${esc(s.setTitle ?? '')} · ${esc(MODUS_NAMEN[s.mode] ?? s.mode)}
              · ${esc(STATUS_NAMEN[s.status] ?? s.status)} · ${s.playerCount} Spielende
            </button>`).join('')}
          </div>
          <p class="hinweis" style="margin-top:1rem">Tipp: Im Lehrerbereich öffnet der Knopf
          «Beamer-Ansicht öffnen» direkt das richtige Spiel.</p>
        </div>`;
      buehne.querySelectorAll('button[data-id]').forEach((b) => b.addEventListener('click', () => {
        spielId = Number(b.dataset.id);
        verbinde();
      }));
    } catch (err) {
      if (err.unauth) return start();
      buehne.innerHTML = `<p class="fehler">${esc(err.message)}</p>`;
    }
  }

  function verbinde() {
    socket = io({ transports: ['websocket', 'polling'] });
    socket.on('connect', () => {
      socket.emit('beamer:anmelden', { gameId: spielId, token: token() }, (res) => {
        if (!res?.ok) {
          buehne.innerHTML = `<p class="fehler">${esc(res?.fehler ?? 'Keine Verbindung.')}</p>`;
          return;
        }
        if (res.beamer) neuerStand(res.beamer);
      });
    });
    socket.on('beamer', (b) => neuerStand(b));
  }

  function neuerStand(b) {
    const alt = letzterStand;
    letzterStand = b;
    // Toene nur bei echten Ereignissen
    if (alt && b.settings.soundOnBeamer && toene.istAn()) {
      if (b.game.status === 'lobby' && b.playerCount > alt.playerCount) toene.beitritt();
      if (alt.game.status === 'lobby' && b.game.status === 'playing') toene.start();
      if (b.done > alt.done) toene.fertig();
    }
    zeichne(b);
  }

  function kopf(b) {
    return `<div class="kopf">
      <span class="marke">Die Wissensleiter</span>
      <span class="titel">Code ${esc(b.game.code)} · ${esc(MODUS_NAMEN[b.game.mode] ?? b.game.mode)}
        · ${esc(STATUS_NAMEN[b.game.status] ?? b.game.status)}</span>
      <span class="rechts titel">${b.playerCount} Spielende</span>
    </div>`;
  }

  function fuss(b) {
    return `<div class="fuss">
      <button class="knopf klein still" id="tonKnopf" type="button">${toene.istAn() ? '🔊 Ton aus' : '🔈 Ton ein'}</button>
      <button class="knopf klein still" id="vollbild" type="button">Vollbild</button>
      <span class="rechts">${esc(info?.joinUrl ?? '')}</span>
    </div>`;
  }

  function knoepfeBinden() {
    const t = document.getElementById('tonKnopf');
    if (t) t.addEventListener('click', () => { toene.setAn(!toene.istAn()); zeichne(letzterStand, true); });
    const v = document.getElementById('vollbild');
    if (v) v.addEventListener('click', () => {
      if (document.fullscreenElement) document.exitFullscreen();
      else document.documentElement.requestFullscreen?.();
    });
  }

  function zeichne(b, erzwingen = false) {
    if (!b) return;
    // Nur neu zeichnen, wenn sich etwas geaendert hat - sonst flackert der Beamer.
    const sig = JSON.stringify([b.game.status, b.playerCount, b.names, b.perStep, b.done,
      b.hardest?.qid ?? null, b.settings.showHardestQuestion, toene.istAn()]);
    if (!erzwingen && sig === sigAnsicht) return;
    sigAnsicht = sig;
    if (b.game.status === 'lobby') zeichneLobby(b);
    else zeichneLeiter(b);
    knoepfeBinden();
  }

  function zeichneLobby(b) {
    buehne.innerHTML = `
      ${kopf(b)}
      <div class="inhalt">
        <div class="qr-spalte">
          <img id="qrBild" alt="QR-Code zum Mitspielen" src="">
          <div class="code-label">Spielcode</div>
          <div class="code">${esc(b.game.code)}</div>
          <div class="url">${esc(info?.joinUrl ?? '')}</div>
        </div>
        <div class="namen-spalte">
          <div class="zeile">
            <h2 style="color:var(--gold);margin:0">Schon dabei</h2>
            <span class="zaehler rechts">${b.playerCount}</span>
          </div>
          <div class="namen">${b.names.map((n) => `<span>${esc(n)}</span>`).join('')}</div>
          <p class="hinweis">QR-Code scannen oder die Adresse eintippen, dann den Namen eingeben.</p>
        </div>
      </div>
      ${fuss(b)}`;
    ladeQr();
  }

  let qrGeladen = null;
  async function ladeQr() {
    const bild = document.getElementById('qrBild');
    if (!bild) return;
    if (qrGeladen) { bild.src = qrGeladen; return; }
    try {
      const { qr } = await api(`/spiele/${spielId}/qr`);
      qrGeladen = qr;
      bild.src = qr;
    } catch { /* ohne QR geht es auch, der Code steht gross da */ }
  }

  function zeichneLeiter(b) {
    const ladder = b.settings.ladder ?? [];
    const safety = b.settings.safetySteps ?? [];
    const reihen = [];
    for (let s = 1; s <= ladder.length; s += 1) {
      const anzahl = b.perStep[s - 1] ?? 0;
      const marker = Array.from({ length: Math.min(anzahl, 28) }, () => '<span class="marker"></span>').join('');
      reihen.push(`<div class="lstufe${safety.includes(s) ? ' sicher' : ''}">
        <span class="nr">${s}</span>
        <span class="pkt">${ladder[s - 1]} P</span>
        <span class="marker-feld">${marker}${anzahl > 28 ? `<span>+${anzahl - 28}</span>` : ''}</span>
        <span class="anzahl">${anzahl || ''}</span>
      </div>`);
    }

    buehne.innerHTML = `
      ${kopf(b)}
      <div class="inhalt">
        <div class="leiter-gross">${reihen.join('')}</div>
        <div class="seite">
          <div class="karte block-legende">
            <h2>Blöcke</h2>
            <p>1–5 Grundwissen</p>
            <p>6–10 Verstehen</p>
            <p>11–15 Durchblick</p>
            <p style="color:var(--gold)">★ Sicherheitsstufe</p>
          </div>
          <div class="karte block-legende">
            <h2>Stand</h2>
            <p>Fertig: <strong>${b.done}</strong> von ${b.playerCount}</p>
          </div>
          ${b.hardest ? `<div class="karte schwerste">
            <h2>Schwierigste Frage</h2>
            <p>Stufe ${b.hardest.step} · ${Math.round(b.hardest.quote * 100)} % richtig</p>
            <p class="hinweis">${esc(b.hardest.question)}</p>
          </div>` : ''}
          <p class="hinweis">Jeder Punkt ist eine Person – ohne Namen.</p>
        </div>
      </div>
      ${fuss(b)}`;
  }

  start();
})();
