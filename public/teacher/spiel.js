/* Lehrerbereich - Spiel erstellen und Live-Dashboard */
(() => {
  'use strict';
  const { api, esc, token, MODUS_NAMEN, STATUS_NAMEN, JOKER_NAMEN } = WL;
  window.WLT = window.WLT || {};

  let ziel = null;
  let spielId = null;
  let dashboard = null;
  let socket = null;
  let qrBild = null;
  let klassenliste = [];
  let sigKopf = null;
  let sigTabelle = null;

  WLT.spiel = {
    async zeichne(container, uebergabe) {
      ziel = container;
      if (uebergabe?.spielId) spielId = uebergabe.spielId;
      if (spielId) return zeigeDashboard();
      return zeigeUebersicht();
    },
  };

  // ---------------- Übersicht und neues Spiel ----------------

  async function zeigeUebersicht() {
    trenneSocket();
    const [{ spiele }, { saetze }] = await Promise.all([api('/spiele'), api('/saetze')]);
    const modi = WLT.info?.modi ?? {};

    ziel.innerHTML = `
      <div class="spalten">
        <div class="karte">
          <h2>Neues Spiel</h2>
          ${saetze.length === 0 ? '<p class="warnung">Es gibt noch keinen Fragensatz. Erstelle zuerst einen im Bereich «Fragensätze».</p>' : ''}
          <div class="zeile" style="align-items:flex-end">
            <div class="wachsen"><label for="satzWahl">Fragensatz</label>
              <select id="satzWahl">${saetze.map((s) => `<option value="${s.id}">${esc(s.title)} (${s.questionCount} Fragen)</option>`).join('')}</select></div>
            <div style="width:200px"><label for="modusWahl">Modus</label>
              <select id="modusWahl">
                ${Object.values(modi).map((m) => `<option value="${esc(m.key)}">${esc(m.label)}</option>`).join('')}
              </select></div>
          </div>
          <p class="hinweis" id="modusHinweis" style="margin-top:0.4rem"></p>

          <details class="block" style="margin-top:0.8rem">
            <summary>Einstellungen</summary>
            <div class="zeile" style="margin-top:0.6rem; align-items:flex-end">
              <div style="width:120px"><label for="zeitA">Zeit Block A (s)</label>
                <input id="zeitA" type="number" min="5" max="600" value="40"></div>
              <div style="width:120px"><label for="zeitB">Zeit Block B (s)</label>
                <input id="zeitB" type="number" min="5" max="600" value="60"></div>
              <div style="width:120px"><label for="zeitC">Zeit Block C (s)</label>
                <input id="zeitC" type="number" min="5" max="600" value="90"></div>
              <div style="width:130px"><label for="jokerKosten">Joker-Abzug</label>
                <input id="jokerKosten" type="number" min="0" max="20" value="2"></div>
            </div>
            <div class="zeile" style="margin-top:0.7rem">
              <label class="zeile" style="margin:0"><input type="checkbox" id="timerAn" checked> <span>Zeitlimit verwenden</span></label>
              <label class="zeile" style="margin:0"><input type="checkbox" id="jokerAn" checked> <span id="jokerAnLabel">Joker erlauben</span></label>
              <label class="zeile" style="margin:0"><input type="checkbox" id="noteSichtbar"> <span>Note für Lernende sichtbar</span></label>
              <label class="zeile" style="margin:0"><input type="checkbox" id="schwersteAn"> <span>«Schwierigste Frage» auf dem Beamer</span></label>
            </div>
          </details>

          <details class="block" id="arenaBlock" hidden>
            <summary>Einstellungen «Herausforderer»</summary>
            <div class="zeile" style="margin-top:0.6rem; align-items:flex-end">
              <div style="width:200px"><label for="tempoWahl">Tempo</label>
                <select id="tempoWahl">
                  <option value="automatisch" selected>Automatisch – läuft von selbst</option>
                  <option value="manuell">Manuell – ich schalte weiter</option>
                </select></div>
            </div>
            <p class="hinweis" style="margin-top:0.4rem">«Automatisch» heisst: Lichter 5 s,
            Auflösung 5 s, Ankündigung der nächsten Frage 5 s – du musst nichts drücken.
            «Weiter» spult trotzdem vor, «Pause» hält an, wenn du etwas erklären willst.
            Bei «Manuell» wartet jede Phase auf deinen Knopf.</p>
            <div class="zeile" style="margin-top:0.7rem">
              <label class="zeile" style="margin:0"><input type="checkbox" id="alleFalsch" checked>
                <span>Alle falsch – niemand scheidet aus</span></label>
              <label class="zeile" style="margin:0"><input type="checkbox" id="verteilungAn" checked>
                <span>Verteilung A–D bei der Auflösung</span></label>
              <label class="zeile" style="margin:0"><input type="checkbox" id="ausgeschiedenAn" checked>
                <span>Ausgeschiedene klein am Rand zeigen</span></label>
            </div>
            <div class="zeile" style="margin-top:0.7rem">
              <label class="zeile" style="margin:0"><input type="checkbox" id="noteBerechnen">
                <span>Note berechnen</span></label>
              <span class="warnung" style="flex:1 1 320px">Achtung: Ein einziger Fehler beendet das Spiel –
              für Noten eignet sich der Modus «Lernstand» besser.</span>
            </div>
          </details>

          <details class="block">
            <summary>Klassenliste (optional)</summary>
            <p class="hinweis">Mit Klassenliste wählen die Lernenden ihren Namen aus einer Liste,
            und jeder Name kann nur einmal verwendet werden.</p>
            <div class="zeile" style="margin-top:0.5rem">
              <input type="file" id="klassenDatei" accept=".csv,.txt" style="min-height:0;padding:0.3em">
              <button class="knopf klein" id="klassenEinlesen" type="button">Datei einlesen</button>
            </div>
            <label for="klassenText" style="margin-top:0.6rem">Oder Namen eintippen, einer pro Zeile</label>
            <textarea id="klassenText" style="min-height:90px"></textarea>
            <p class="hinweis" id="klassenMeldung"></p>
          </details>

          <div class="zeile" style="margin-top:0.9rem">
            <button class="knopf voll" id="spielErstellen" type="button" ${saetze.length ? '' : 'disabled'}>Spiel erstellen</button>
          </div>
          <div id="erstellMeldung" style="margin-top:0.6rem"></div>
        </div>

        <div class="karte">
          <h2>Bisherige Spiele</h2>
          ${spiele.length === 0 ? '<p class="hinweis">Noch kein Spiel erstellt.</p>' : ''}
          <div class="liste" style="margin-top:0.5rem">
            ${spiele.map((s) => `<div class="liste-eintrag" style="cursor:default">
              <div class="zeile">
                <strong style="font-size:1.1rem;color:var(--gold)">${esc(s.code)}</strong>
                <span class="wachsen">${esc(s.setTitle ?? '')}</span>
                <span class="pille ${s.status === 'playing' ? 'gruen' : s.status === 'ended' ? 'grau' : 'gold'}">${esc(STATUS_NAMEN[s.status] ?? s.status)}</span>
                <span class="hinweis">${esc(MODUS_NAMEN[s.mode] ?? s.mode)} · ${s.playerCount} Spielende</span>
                <button class="knopf klein voll" data-oeffne="${s.id}" type="button">öffnen</button>
                <button class="knopf klein gefahr" data-spielweg="${s.id}" type="button">löschen</button>
              </div>
              <small>${new Date(s.createdAt).toLocaleString('de-CH')}</small>
            </div>`).join('')}
          </div>
        </div>
      </div>`;

    const modusWahl = ziel.querySelector('#modusWahl');
    const zeigeModusHinweis = () => {
      const m = modi[modusWahl.value];
      ziel.querySelector('#modusHinweis').textContent = m?.hint ?? '';
      ziel.querySelector('#jokerKosten').value = m?.jokerCostApplies ? 2 : 0;
      const arena = Boolean(m?.synchron);
      ziel.querySelector('#arenaBlock').hidden = !arena;
      // Im Gleichtakt sind die Zeiten kürzer, weil die ganze Klasse wartet.
      ziel.querySelector('#zeitA').value = arena ? 30 : 40;
      ziel.querySelector('#zeitB').value = arena ? 45 : 60;
      ziel.querySelector('#zeitC').value = arena ? 60 : 90;
      const jokerLabel = ziel.querySelector('#jokerAnLabel');
      if (jokerLabel) jokerLabel.textContent = arena ? '50:50 erlauben' : 'Joker erlauben';
    };
    modusWahl?.addEventListener('change', zeigeModusHinweis);
    zeigeModusHinweis();

    ziel.querySelector('#klassenEinlesen')?.addEventListener('click', async () => {
      const datei = ziel.querySelector('#klassenDatei').files?.[0];
      const m = ziel.querySelector('#klassenMeldung');
      if (!datei) { m.textContent = 'Bitte eine Datei wählen.'; return; }
      const fd = new FormData();
      fd.append('datei', datei);
      try {
        const res = await api('/klassenliste', { method: 'POST', body: fd });
        klassenliste = res.namen;
        ziel.querySelector('#klassenText').value = res.namen.join('\n');
        m.textContent = `${res.namen.length} Namen eingelesen.`;
      } catch (err) {
        m.textContent = err.message;
      }
    });

    ziel.querySelector('#spielErstellen')?.addEventListener('click', erstellen);
    ziel.querySelectorAll('[data-oeffne]').forEach((b) => b.addEventListener('click', () => {
      spielId = Number(b.dataset.oeffne);
      zeigeDashboard();
    }));
    ziel.querySelectorAll('[data-spielweg]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Dieses Spiel mit allen Resultaten löschen?')) return;
      await api(`/spiele/${b.dataset.spielweg}`, { method: 'DELETE' });
      zeigeUebersicht();
    }));
  }

  async function erstellen() {
    const m = ziel.querySelector('#erstellMeldung');
    const namenText = ziel.querySelector('#klassenText').value.trim();
    const namen = namenText ? namenText.split(/\r?\n/).map((n) => n.trim()).filter((n) => n.length >= 2) : [];
    const modus = ziel.querySelector('#modusWahl').value;
    const body = {
      setId: Number(ziel.querySelector('#satzWahl').value),
      modus,
      klassenliste: namen,
      einstellungen: {
        timerEnabled: ziel.querySelector('#timerAn').checked,
        timeLimits: {
          A: Number(ziel.querySelector('#zeitA').value) || 40,
          B: Number(ziel.querySelector('#zeitB').value) || 60,
          C: Number(ziel.querySelector('#zeitC').value) || 90,
        },
        jokersEnabled: ziel.querySelector('#jokerAn').checked,
        jokerCost: Number(ziel.querySelector('#jokerKosten').value) || 0,
        showGrade: ziel.querySelector('#noteSichtbar').checked,
        showHardestQuestion: ziel.querySelector('#schwersteAn').checked,
      },
    };
    if (WLT.info?.modi?.[modus]?.synchron) {
      body.einstellungen.tempo = ziel.querySelector('#tempoWahl').value;
      body.einstellungen.allWrongStays = ziel.querySelector('#alleFalsch').checked;
      body.einstellungen.showDistribution = ziel.querySelector('#verteilungAn').checked;
      body.einstellungen.showEliminated = ziel.querySelector('#ausgeschiedenAn').checked;
      body.einstellungen.countsForGrade = ziel.querySelector('#noteBerechnen').checked;
    }
    m.innerHTML = '<p class="hinweis">Wird erstellt …</p>';
    try {
      const res = await api('/spiele', { method: 'POST', body });
      spielId = res.spiel.id;
      qrBild = null;
      zeigeDashboard();
    } catch (err) {
      m.innerHTML = `<p class="fehler">${esc(err.message)}</p>`;
    }
  }

  // ---------------- Dashboard ----------------

  function trenneSocket() {
    if (socket) { socket.disconnect?.(); socket = null; }
  }

  async function zeigeDashboard() {
    sigKopf = null;
    sigTabelle = null;
    const res = await api(`/spiele/${spielId}`);
    dashboard = res.dashboard;
    await ladeQr();
    maleDashboard();
    verbinde();
  }

  async function ladeQr() {
    if (qrBild) return;
    try {
      const res = await api(`/spiele/${spielId}/qr`);
      qrBild = res;
    } catch { qrBild = null; }
  }

  function verbinde() {
    trenneSocket();
    socket = WLVerbindung.lehrer({
      online: Boolean(window.WL_ONLINE) || Boolean(window.WL_OHNE_SOCKET),
      gameId: spielId,
      token: token(),
    });
    socket.on('connect', () => {
      socket.emit('lehrer:anmelden', { token: token(), gameId: spielId }, (r) => {
        if (r?.dashboard) { dashboard = r.dashboard; maleTabelle(); maleKopf(); }
      });
    });
    socket.on('dashboard', (d) => {
      dashboard = d;
      maleTabelle();
      maleKopf();
    });
    // Im Internet-Betrieb kommen die Daten durch Nachfragen. Fällt eine Antwort
    // aus, soll die Lehrperson sehen, dass die Zahlen gerade alt sind.
    socket.on('verbindung', (da) => {
      const box = ziel.querySelector('#liveHinweis');
      if (!box) return;
      box.hidden = Boolean(da);
      box.textContent = da ? '' : 'Verbindung unterbrochen – es wird alle 2–3 s neu versucht.';
      box.style.color = 'var(--rot, #ff8f8f)';
    });
  }

  function maleDashboard() {
    const g = dashboard.game;
    const s = dashboard.settings;
    ziel.innerHTML = `
      <div class="karte" style="margin-bottom:1rem">
        <div class="zeile">
          <button class="knopf klein still" id="zurueck" type="button">← Übersicht</button>
          <h2 style="margin:0">${esc(g.setTitle ?? '')}</h2>
          <span class="pille gold">${esc(MODUS_NAMEN[g.mode] ?? g.mode)}</span>
          <span class="hinweis" id="liveHinweis" hidden></span>
          <span class="rechts zeile" id="kopfKnoepfe"></span>
        </div>
        <div class="zwei" style="margin-top:0.9rem; grid-template-columns: 240px 1fr">
          <div style="text-align:center">
            ${qrBild ? `<img src="${qrBild.qr}" alt="QR-Code zum Mitspielen" style="width:200px;background:#fff;padding:8px;border-radius:10px">` : ''}
            <div style="font-size:2.2rem;font-weight:800;color:var(--gold);letter-spacing:0.1em">${esc(g.code)}</div>
            <div class="hinweis">${esc(qrBild?.joinUrl ?? WLT.info?.joinUrl ?? '')}</div>
            <button class="knopf klein" id="beamerAuf" type="button" style="margin-top:0.5rem">Beamer-Ansicht öffnen</button>
          </div>
          <div>
            <div class="kacheln" id="kacheln"></div>
            <details class="block" style="margin-top:0.9rem">
              <summary>Einstellungen im laufenden Spiel ändern</summary>
              <div class="zeile" style="margin-top:0.6rem">
                <label class="zeile" style="margin:0"><input type="checkbox" id="setNote" ${s.showGrade ? 'checked' : ''}>
                  <span>Note für Lernende sichtbar</span></label>
                <label class="zeile" style="margin:0"><input type="checkbox" id="setSchwerste" ${s.showHardestQuestion ? 'checked' : ''}>
                  <span>«Schwierigste Frage» auf dem Beamer</span></label>
                <label class="zeile" style="margin:0"><input type="checkbox" id="setTon" ${s.soundOnBeamer ? 'checked' : ''}>
                  <span>Ton auf dem Beamer</span></label>
                <label class="zeile" style="margin:0"><input type="checkbox" id="setJoker" ${s.jokersEnabled ? 'checked' : ''}>
                  <span>Joker erlauben</span></label>
              </div>
              <p class="hinweis" style="margin-top:0.5rem">Punkteleiter: ${s.ladder.join(' · ')} ·
                Sicherheitsstufen ${s.safetySteps.join(' und ')} ·
                Note = 1 + 5 × Punkte / 100 (halbe Noten) ·
                Joker-Abzug ${s.jokerCost} Punkte</p>
            </details>
          </div>
        </div>
      </div>
      ${dashboard.arena ? '<div class="karte" id="arenaLeiste" style="margin-bottom:1rem"></div>' : ''}
      <div class="karte">
        <div class="zeile"><h2 style="margin:0">Spielende live</h2>
          <span class="rechts hinweis">Aktualisiert sich automatisch</span></div>
        <div id="tabellenBereich" style="margin-top:0.6rem"></div>
      </div>`;

    ziel.querySelector('#zurueck').addEventListener('click', () => {
      trenneSocket();
      spielId = null;
      qrBild = null;
      zeigeUebersicht();
    });
    ziel.querySelector('#beamerAuf').addEventListener('click', () => {
      window.open(`/beamer/?spiel=${spielId}`, 'wissensleiter-beamer');
    });
    ziel.querySelector('#setNote').addEventListener('change', (e) => aendere({ showGrade: e.target.checked }));
    ziel.querySelector('#setSchwerste').addEventListener('change', (e) => aendere({ showHardestQuestion: e.target.checked }));
    ziel.querySelector('#setTon').addEventListener('change', (e) => aendere({ soundOnBeamer: e.target.checked }));
    ziel.querySelector('#setJoker').addEventListener('change', (e) => aendere({ jokersEnabled: e.target.checked }));

    maleKopf();
    maleTabelle();
  }

  async function aendere(patch) {
    try {
      await api(`/spiele/${spielId}/einstellungen`, { method: 'PATCH', body: { einstellungen: patch } });
    } catch (err) { alert(err.message); }
  }

  function maleKopf() {
    const box = ziel.querySelector('#kopfKnoepfe');
    const kacheln = ziel.querySelector('#kacheln');
    if (!box || !dashboard) return;
    const g = dashboard.game;
    const c = dashboard.counts;
    // Nur neu zeichnen, wenn sich wirklich etwas geaendert hat. Sonst verliert
    // die Lehrperson bei jedem Live-Update den Klick auf einen Knopf.
    const a = dashboard.arena;
    const sig = JSON.stringify([g.status, c, a?.phase, a?.step, a?.wartetAufLehrperson, a?.tempo,
      a?.aliveCount, a?.lockedCount]);
    if (sig === sigKopf) return;
    sigKopf = sig;

    box.innerHTML = `
      <span class="pille ${g.status === 'playing' ? 'gruen' : g.status === 'ended' ? 'grau' : 'gold'}">${esc(STATUS_NAMEN[g.status] ?? g.status)}</span>
      ${g.status === 'lobby' ? '<button class="knopf voll klein" data-akt="start" type="button">Spiel starten</button>' : ''}
      ${g.status === 'playing' ? '<button class="knopf klein" data-akt="pause" type="button">Pausieren</button>' : ''}
      ${g.status === 'paused' ? '<button class="knopf voll klein" data-akt="fortsetzen" type="button">Fortsetzen</button>' : ''}
      ${g.status !== 'ended' ? '<button class="knopf klein gefahr" data-akt="beenden" type="button">Spiel beenden</button>' : ''}
      ${g.status === 'ended' ? `<button class="knopf klein voll" id="zuResultate" type="button">Zu den Resultaten</button>` : ''}
      ${a && g.status === 'playing' ? `<button class="knopf voll" id="arenaWeiter" type="button"
        style="min-height:52px;font-size:1.05rem" ${a.wartetAufLehrperson ? '' : 'disabled'}>Weiter ▸</button>` : ''}`;

    if (a) maleArenaLeiste(a);
    box.querySelector('#arenaWeiter')?.addEventListener('click', async (e) => {
      e.target.disabled = true;
      try {
        await api(`/spiele/${spielId}/weiter`, { method: 'POST' });
      } catch (err) { alert(err.message); }
    });

    box.querySelectorAll('[data-akt]').forEach((b) => b.addEventListener('click', async () => {
      const akt = b.dataset.akt;
      if (akt === 'beenden' && !confirm('Spiel für alle beenden? Laufende Spiele werden als Ausstieg gewertet.')) return;
      b.disabled = true;
      try {
        await api(`/spiele/${spielId}/${akt}`, { method: 'POST' });
        const res = await api(`/spiele/${spielId}`);
        dashboard = res.dashboard;
        maleKopf();
        maleTabelle();
      } catch (err) { alert(err.message); b.disabled = false; }
    }));
    box.querySelector('#zuResultate')?.addEventListener('click', () => {
      trenneSocket();
      WLT.wechsle('resultate', { spielId });
    });

    if (kacheln && dashboard.arena) {
      const ar = dashboard.arena;
      kacheln.innerHTML = `
        <div class="kachel"><div class="zahl-gross">${ar.step}/${ar.totalSteps}</div><div class="hinweis">Stufe</div></div>
        <div class="kachel"><div class="zahl-gross">${ar.aliveCount}</div><div class="hinweis">im Spiel</div></div>
        <div class="kachel"><div class="zahl-gross">${ar.lockedCount}</div><div class="hinweis">eingeloggt</div></div>
        <div class="kachel"><div class="zahl-gross">${c.connected}</div><div class="hinweis">verbunden</div></div>`;
      return;
    }
    if (kacheln) {
      kacheln.innerHTML = `
        <div class="kachel"><div class="zahl-gross">${c.total}</div><div class="hinweis">angemeldet</div></div>
        <div class="kachel"><div class="zahl-gross">${c.playing}</div><div class="hinweis">spielen</div></div>
        <div class="kachel"><div class="zahl-gross">${c.done}</div><div class="hinweis">fertig</div></div>
        <div class="kachel"><div class="zahl-gross">${c.connected}</div><div class="hinweis">verbunden</div></div>`;
    }
  }

  const PHASEN = {
    lobby: 'Lobby', round_intro: 'Auftritt der Herausforderer', question: 'Frage läuft',
    locked: 'Antworten eingeloggt', reveal_arena: 'Lichtshow', reveal_answer: 'Auflösung',
    finale: 'Finale',
  };

  /** Phase, Tempo und Hinweis für den Modus «Herausforderer». */
  function maleArenaLeiste(a) {
    const box = ziel.querySelector('#arenaLeiste');
    if (!box) return;
    box.innerHTML = `
      <div class="zeile">
        <span class="pille gold">${esc(PHASEN[a.phase] ?? a.phase)}</span>
        <span class="hinweis">Stufe ${a.step} von ${a.totalSteps} · ${a.points} Punkte ·
          ${a.aliveCount} von ${a.totalCount} im Spiel · ${a.lockedCount} eingeloggt</span>
        <span class="rechts zeile">
          <label class="zeile" style="margin:0"><span class="hinweis">Tempo</span>
            <select id="tempoLive" style="width:auto;min-height:34px">
              <option value="manuell" ${a.tempo !== 'automatisch' ? 'selected' : ''}>Manuell</option>
              <option value="automatisch" ${a.tempo === 'automatisch' ? 'selected' : ''}>Automatisch</option>
            </select></label>
        </span>
      </div>
      ${a.counts ? `<p class="hinweis" style="margin-top:0.4rem">Letzte Runde:
        ${a.counts.correct} richtig, ${a.counts.wrong} falsch${a.counts.keepAll ? ' – alle falsch, alle bleiben im Spiel' : ''}.</p>` : ''}
      ${a.wartetAufLehrperson ? '<p class="hinweis">Wartet auf «Weiter ▸».</p>' : ''}`;
    box.querySelector('#tempoLive')?.addEventListener('change', (e) => {
      aendere({ tempo: e.target.value });
    });
  }

  function miniLeiter(step, completed, total) {
    let html = '<span class="mini-leiter">';
    for (let i = 1; i <= total; i += 1) {
      const hoehe = 6 + Math.round((i / total) * 14);
      html += `<span class="${i <= completed ? 'voll' : ''}" style="height:${hoehe}px"></span>`;
    }
    return `${html}</span>`;
  }

  function zeitText(p) {
    return p.remainingMs != null ? `${Math.ceil(p.remainingMs / 1000)} s` : '–';
  }

  function aktualisiereZeiten() {
    if (!dashboard) return;
    for (const p of dashboard.players) {
      const zelle = ziel.querySelector(`[data-zeit="${p.id}"]`);
      if (zelle) zelle.textContent = zeitText(p);
    }
  }

  const ARENA_STATUS = {
    spieler: 'im Spiel', wahl: 'entscheidet', zuschauer: 'zuschauend', training: 'im Training',
  };

  function arenaStatusPille(p) {
    const a = p.arena;
    if (!a) return '<span class="pille grau">–</span>';
    if (a.alive) return '<span class="pille gruen">im Spiel</span>';
    if (a.role === 'training') {
      return `<span class="pille gold">im Training${p.serie?.nummer ? ` (Serie ${p.serie.nummer})` : ''}</span>`;
    }
    if (a.role === 'zuschauer') return '<span class="pille grau">zuschauend</span>';
    if (a.eliminatedAtStep) return `<span class="pille rot">raus auf Stufe ${a.eliminatedAtStep}</span>`;
    return `<span class="pille gold">${esc(ARENA_STATUS[a.role] ?? a.role)}</span>`;
  }

  /** Live-Liste im Modus «Herausforderer»: Avatar, Status, eingeloggt. */
  function maleArenaTabelle(box, spieler) {
    const rang = (p) => (p.arena?.alive ? 0 : (p.arena?.role === 'training' ? 1 : (p.arena?.role === 'zuschauer' ? 2 : 3)));
    const sortiert = [...spieler].sort((a, b) => rang(a) - rang(b)
      || (b.arena?.eliminatedAtStep ?? 0) - (a.arena?.eliminatedAtStep ?? 0)
      || a.name.localeCompare(b.name, 'de'));

    box.innerHTML = `
      <table>
        <thead><tr>
          <th>Avatar</th><th>Name</th><th>Status</th><th>Eingeloggt</th><th>50:50</th>
          <th class="zahl">Punkte</th><th>Verbindung</th><th class="zahl">App verlassen</th><th></th>
        </tr></thead>
        <tbody>
          ${sortiert.map((p) => `<tr>
            <td style="font-size:1.4rem">${esc(p.avatar?.emoji ?? '–')}</td>
            <td><strong>${esc(p.name)}</strong></td>
            <td>${arenaStatusPille(p)}</td>
            <td>${p.arena?.alive
    ? (p.arena.eingeloggt ? '<span class="pille gruen">ja</span>' : '<span class="pille gold">nein</span>')
    : '<span class="hinweis">–</span>'}</td>
            <td class="hinweis">${p.arena?.jokerUsed ? 'benutzt' : '–'}</td>
            <td class="zahl">${p.result?.rawPoints ?? p.points}</td>
            <td>${p.connected ? '<span class="pille gruen">online</span>' : '<span class="pille rot">weg</span>'}</td>
            <td class="zahl">${p.leaves > 0 ? `<span class="pille rot">${p.leaves}×</span>` : '–'}</td>
            <td class="zeile">
              <button class="knopf klein gefahr" data-kick="${p.id}" type="button">entfernen</button>
            </td>
          </tr>`).join('')}
        </tbody>
      </table>
      <p class="hinweis" style="margin-top:0.6rem">«Eingeloggt» zeigt, wer in der laufenden Runde
      geantwortet hat. Wer nicht einloggt, gilt als falsch.</p>`;

    box.querySelectorAll('[data-kick]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Diese Person aus dem Spiel entfernen?')) return;
      await api(`/spiele/${spielId}/spieler/${b.dataset.kick}`, { method: 'DELETE' });
    }));
  }

  function maleTabelle() {
    const box = ziel.querySelector('#tabellenBereich');
    if (!box || !dashboard) return;
    const spieler = dashboard.players;
    // Die Restzeit laeuft bei jedem Update weiter. Sie wird darum einzeln
    // aktualisiert, damit die Tabelle (und damit die Knoepfe) stehen bleibt.
    const sig = JSON.stringify(spieler.map((p) => [p.id, p.name, p.step, p.completedStep,
      p.points, p.hearts, p.jokersUsed, p.status, p.connected, p.leaves,
      p.avatar?.emoji ?? null, p.arena, p.serie?.nummer ?? null]));
    if (sig === sigTabelle) { aktualisiereZeiten(); return; }
    sigTabelle = sig;
    if (spieler.length === 0) {
      box.innerHTML = '<p class="hinweis">Noch niemand beigetreten. Die Lernenden scannen den QR-Code und geben ihren Namen ein.</p>';
      return;
    }
    if (dashboard.arena) return maleArenaTabelle(box, spieler);
    const sortiert = [...spieler].sort((a, b) => b.completedStep - a.completedStep || a.name.localeCompare(b.name, 'de'));

    box.innerHTML = `
      <table>
        <thead><tr>
          <th>Name</th><th>Stufe</th><th class="zahl">Punkte</th><th>Herzen</th><th>Joker</th>
          <th>Status</th><th class="zahl">Zeit</th><th>Verbindung</th><th class="zahl">App verlassen</th><th></th>
        </tr></thead>
        <tbody>
          ${sortiert.map((p) => `<tr>
            <td><strong>${esc(p.name)}</strong></td>
            <td>${miniLeiter(p.step, p.completedStep, 15)} <span class="hinweis">${p.completedStep}/15</span></td>
            <td class="zahl">${p.points}</td>
            <td>${p.hearts == null ? '∞' : '♥'.repeat(Math.max(0, p.hearts)) + '<span style="color:#3d4683">' + '♡'.repeat(Math.max(0, 3 - (p.hearts ?? 0))) + '</span>'}</td>
            <td class="hinweis">${p.jokersUsed.map((j) => esc(JOKER_NAMEN[j] ?? j)).join(', ') || '–'}</td>
            <td><span class="pille ${p.status === 'ausgeschieden' ? 'rot' : ['fertig', 'ausgestiegen'].includes(p.status) ? 'gruen' : 'gold'}">${esc(STATUS_NAMEN[p.status] ?? p.status)}</span></td>
            <td class="zahl" data-zeit="${p.id}">${zeitText(p)}</td>
            <td>${p.connected ? '<span class="pille gruen">online</span>' : '<span class="pille rot">weg</span>'}</td>
            <td class="zahl">${p.leaves > 0 ? `<span class="pille rot">${p.leaves}×</span>` : '–'}</td>
            <td class="zeile">
              <button class="knopf klein still" data-reset="${p.id}" type="button">zurücksetzen</button>
              <button class="knopf klein gefahr" data-kick="${p.id}" type="button">entfernen</button>
            </td>
          </tr>`).join('')}
        </tbody>
      </table>
      <p class="hinweis" style="margin-top:0.6rem">«App verlassen» zählt, wie oft das Handy während einer Frage
      in den Hintergrund ging (Tab gewechselt). Das ist nur ein Hinweis, keine Sperre.</p>`;

    box.querySelectorAll('[data-reset]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Diese Person von vorne beginnen lassen? Alle bisherigen Antworten werden gelöscht.')) return;
      await api(`/spiele/${spielId}/spieler/${b.dataset.reset}/zuruecksetzen`, { method: 'POST' });
    }));
    box.querySelectorAll('[data-kick]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Diese Person aus dem Spiel entfernen?')) return;
      await api(`/spiele/${spielId}/spieler/${b.dataset.kick}`, { method: 'DELETE' });
    }));
  }
})();
