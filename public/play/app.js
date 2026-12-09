/* Die Wissensleiter - Handy-Ansicht */
(() => {
  'use strict';

  const SPEICHER = 'wissensleiter.token';
  const KLASSE = 'wissensleiter.klasse';
  const SPANNUNG_MS = 1500;

  const buehne = document.getElementById('buehne');
  const verbindungEl = document.getElementById('verbindung');
  const nameEl = document.getElementById('spielerName');
  const leiterKnopf = document.getElementById('leiterKnopf');
  const leiterOverlay = document.getElementById('leiterOverlay');
  const leiterListe = document.getElementById('leiterListe');

  let socket = null;
  let ansicht = null;
  let gewaehlt = null;      // angetippt, noch nicht eingeloggt
  let gesperrt = null;      // eingeloggt, warte auf Auflösung
  let spannung = false;
  let timerId = null;
  let jokerInfo = null;     // {typ, payload}
  let letzteQid = null;
  let arenaAuswahl = null;  // Avatar-Auswahl vom Server
  let avatarWahl = { emoji: null, farbe: 'gold' };
  let arenaSig = null;      // damit die Ansicht nicht flackert
  let lichterTimer = null;
  let betrieb = { online: false, brauchtKlassenPasswort: false };

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const token = () => localStorage.getItem(SPEICHER);
  const setToken = (t) => localStorage.setItem(SPEICHER, t);
  const loescheToken = () => localStorage.removeItem(SPEICHER);

  const klassenToken = () => localStorage.getItem(KLASSE);
  const setKlassenToken = (t) => localStorage.setItem(KLASSE, t);
  const loescheKlassenToken = () => localStorage.removeItem(KLASSE);

  /** Kopfzeile für Anfragen: im Internet-Betrieb liegt das Klassenpasswort bei. */
  const kopf = () => {
    const h = { 'Content-Type': 'application/json' };
    if (klassenToken()) h['x-klassen-token'] = klassenToken();
    return h;
  };

  // ---------------- Start ----------------

  function start() {
    leiterKnopf.addEventListener('click', () => {
      zeichneLeiter();
      leiterOverlay.classList.add('offen');
    });
    document.getElementById('leiterZu').addEventListener('click', () => {
      leiterOverlay.classList.remove('offen');
    });
    document.addEventListener('visibilitychange', () => {
      const laeuftFrage = ansicht?.arena
        ? ansicht.arena.phase === 'question'
        : ansicht?.state?.status === 'frage';
      if (document.visibilityState === 'hidden' && socket?.connected && laeuftFrage) {
        socket.emit('spieler:verlassen', { zeit: Date.now() });
      }
    });

    ladeBetrieb().then(() => {
      if (token()) verbinde();
      else if (betrieb.brauchtKlassenPasswort && !klassenToken()) zeigeKlassenTor();
      else zeigeBeitreten();
    });
  }

  /**
   * Läuft die Wissensleiter im Schulzimmer oder im Internet? Davon hängt ab,
   * ob eine Dauerverbindung möglich ist und ob ein Klassenpasswort nötig ist.
   */
  async function ladeBetrieb() {
    try {
      const r = await fetch('/api/info');
      const i = await r.json();
      betrieb = {
        online: Boolean(i.online) || Boolean(window.WL_OHNE_SOCKET),
        brauchtKlassenPasswort: Boolean(i.brauchtKlassenPasswort),
      };
    } catch {
      betrieb = { online: Boolean(window.WL_OHNE_SOCKET), brauchtKlassenPasswort: false };
    }
  }

  /** Tür vor dem Beitreten, wenn die Wissensleiter öffentlich erreichbar ist. */
  function zeigeKlassenTor(fehler) {
    leiterKnopf.hidden = true;
    nameEl.textContent = '';
    buehne.innerHTML = `
      <div class="karte">
        <h2>Passwort der Klasse</h2>
        <p class="hinweis">Damit nur deine Klasse üben kann.</p>
        ${fehler ? `<p class="fehler">${esc(fehler)}</p>` : ''}
        <label for="klassenPasswort">Passwort</label>
        <input id="klassenPasswort" type="password" autocomplete="current-password">
        <div class="aktion"><button class="knopf voll" id="klassenKnopf" type="button">Weiter</button></div>
      </div>`;
    const feld = document.getElementById('klassenPasswort');
    const los = async () => {
      try {
        const r = await fetch('/api/klasse/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ passwort: feld.value }),
        });
        const d = await r.json();
        if (!r.ok) return zeigeKlassenTor(d.fehler ?? 'Falsches Passwort.');
        setKlassenToken(d.token);
        zeigeBeitreten();
      } catch (err) {
        zeigeKlassenTor(`Keine Verbindung zum Server: ${err.message}`);
      }
    };
    document.getElementById('klassenKnopf').addEventListener('click', los);
    feld.addEventListener('keydown', (e) => { if (e.key === 'Enter') los(); });
    feld.focus();
  }

  function verbinde() {
    socket = WLVerbindung.handy({
      online: betrieb.online,
      token,
      klassenToken: klassenToken(),
    });

    // Im Internet-Betrieb meldet die Weiche den Zustand der Nachfragen.
    socket.on('verbindung', (da) => {
      verbindungEl.textContent = da ? '● verbunden' : '○ keine Verbindung';
      verbindungEl.classList.toggle('weg', !da);
    });

    socket.on('connect', () => {
      verbindungEl.textContent = '● verbunden';
      verbindungEl.classList.remove('weg');
      socket.emit('spieler:anmelden', { token: token() }, (res) => {
        if (!res?.ok) {
          loescheToken();
          zeigeBeitreten(res?.fehler);
          return;
        }
        neueAnsicht(res.view);
      });
    });

    socket.on('disconnect', () => {
      verbindungEl.textContent = '○ keine Verbindung';
      verbindungEl.classList.add('weg');
    });

    socket.on('zustand', (v) => neueAnsicht(v));

    socket.on('entfernt', (info) => {
      loescheToken();
      stoppTimer();
      buehne.innerHTML = `<div class="karte mitte"><h2>Spiel verlassen</h2>
        <p class="hinweis">${esc(info?.grund ?? '')}</p></div>`;
      leiterKnopf.hidden = true;
    });
  }

  // ---------------- Beitreten ----------------

  function codeAusUrl() {
    const p = new URLSearchParams(location.search);
    return (p.get('code') ?? '').replace(/\D/g, '').slice(0, 4);
  }

  function zeigeBeitreten(fehler) {
    leiterKnopf.hidden = true;
    nameEl.textContent = '';
    const code = codeAusUrl();
    buehne.innerHTML = `
      <div class="karte einblenden">
        <h2>Mitspielen</h2>
        ${fehler ? `<p class="fehler">${esc(fehler)}</p>` : ''}
        <label for="code">Spielcode</label>
        <input id="code" type="text" inputmode="numeric" maxlength="4" value="${esc(code)}"
               autocomplete="off" placeholder="1234">
        <div id="namensBereich" style="margin-top:0.8rem"></div>
        <div class="aktion">
          <button class="knopf voll" id="losKnopf" type="button">Beitreten</button>
        </div>
        <p class="hinweis" style="margin-top:0.8rem">${betrieb.online
    ? `Dein Name und deine Antworten werden auf dem Server der Wissensleiter gespeichert,
       damit du zuhause weiterüben kannst. Nur deine Lehrperson sieht sie.`
    : `Dein Name und deine Resultate bleiben auf dem Laptop
       der Lehrperson. Es wird nichts ins Internet geschickt.`}</p>
      </div>`;

    const codeEl = document.getElementById('code');
    const namensBereich = document.getElementById('namensBereich');
    let klassenliste = null;

    const pruefeCode = async () => {
      const c = codeEl.value.replace(/\D/g, '');
      if (c.length !== 4) { namensBereich.innerHTML = nameFeld(); return; }
      try {
        const r = await fetch(`/api/spiel/${c}`, { headers: kopf() });
        if (!r.ok) {
          const e = await r.json().catch(() => ({}));
          namensBereich.innerHTML = `<p class="fehler">${esc(e.fehler ?? 'Spielcode unbekannt.')}</p>`;
          klassenliste = null;
          return;
        }
        const data = await r.json();
        klassenliste = data.klassenliste;
        if (Array.isArray(klassenliste)) {
          namensBereich.innerHTML = `
            <label for="nameWahl">Wähle deinen Namen</label>
            <select id="nameWahl">
              <option value="">– bitte wählen –</option>
              ${klassenliste.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join('')}
            </select>
            ${klassenliste.length === 0 ? '<p class="warnung">Alle Namen der Klassenliste sind bereits vergeben.</p>' : ''}`;
        } else {
          namensBereich.innerHTML = nameFeld();
        }
      } catch {
        namensBereich.innerHTML = nameFeld();
      }
    };

    codeEl.addEventListener('input', () => {
      codeEl.value = codeEl.value.replace(/\D/g, '').slice(0, 4);
      if (codeEl.value.length === 4) pruefeCode();
    });
    pruefeCode();

    document.getElementById('losKnopf').addEventListener('click', async () => {
      const c = codeEl.value.replace(/\D/g, '');
      const feld = document.getElementById('nameWahl') || document.getElementById('name');
      const name = feld?.value?.trim() ?? '';
      if (c.length !== 4) { return zeigeBeitreten('Bitte den vierstelligen Spielcode eingeben.'); }
      if (name.length < 2) { return zeigeBeitreten('Bitte den Namen eingeben oder auswählen.'); }
      try {
        const r = await fetch('/api/beitreten', {
          method: 'POST',
          headers: kopf(),
          body: JSON.stringify({ code: c, name }),
        });
        const data = await r.json();
        if (data?.code === 'klassenpasswort') {
          loescheKlassenToken();
          return zeigeKlassenTor('Bitte das Passwort noch einmal eingeben.');
        }
        if (!r.ok) return zeigeBeitreten(data.fehler ?? 'Beitreten nicht möglich.');
        setToken(data.token);
        verbinde();
      } catch (err) {
        zeigeBeitreten(`Keine Verbindung zum Server: ${err.message}`);
      }
    });
  }

  function nameFeld() {
    return `<label for="name">Dein Name (Vorname und erster Buchstabe des Nachnamens)</label>
      <input id="name" type="text" maxlength="40" autocomplete="off" placeholder="z. B. Lea M.">`;
  }

  // ---------------- Ansicht verwalten ----------------

  function neueAnsicht(v) {
    if (!v) return;
    if (v.arena) {
      ansicht = v;
      maleArena(v);
      return;
    }
    const neueFrage = v.question?.qid && v.question.qid !== letzteQid;
    if (neueFrage) {
      letzteQid = v.question.qid;
      gewaehlt = null;
      gesperrt = null;
      jokerInfo = null;
    }
    if (!v.question) letzteQid = v.reveal ? letzteQid : null;

    // Spannungspause nach dem Einloggen
    if (v.reveal && gesperrt !== null && !spannung) {
      spannung = true;
      ansicht = v;
      malen();
      setTimeout(() => {
        spannung = false;
        gesperrt = null;
        gewaehlt = null;
        malen();
      }, SPANNUNG_MS);
      return;
    }
    if (spannung) { ansicht = v; return; }
    ansicht = v;
    malen();
  }

  function malen() {
    const v = ansicht;
    if (!v) return;
    nameEl.textContent = v.player?.name ?? '';
    leiterKnopf.hidden = false;

    const s = v.state.status;
    stoppTimer();

    if (v.result && ['ausgestiegen', 'ausgeschieden', 'fertig'].includes(s)) return zeigeEnde(v);
    if (v.game.status === 'ended') return zeigeEnde(v);
    if (v.game.status === 'paused') return zeigePause(v);
    if (s === 'warten' || v.game.status === 'lobby') return zeigeWarten(v);
    if (s === 'serie') return zeigeSerie(v);
    if (s === 'wahl') return zeigeWahl(v);
    if (s === 'frage') return zeigeFrage(v);
    if (s === 'rueckmeldung') return zeigeAufloesung(v);
    zeigeWarten(v);
  }

  // ---------------- Teilansichten ----------------

  function kopfZeile(v) {
    const st = v.state;
    const herzen = st.unlimitedHearts
      ? '<span class="hinweis">Training: unbegrenzt</span>'
      : `<span class="herzen" aria-label="${st.hearts} Herzen übrig">${
        [0, 1, 2].map((i) => `<span class="herz${i < st.hearts ? '' : ' leer'}">${i < st.hearts ? '♥' : '♡'}</span>`).join('')
      }</span>`;
    const serie = v.serie
      ? `<span class="punkte-info">· Serie ${v.serie.nummer}</span>`
      : `<span class="punkte-info">· ${st.nextPoints} Punkte</span>`;
    return `<div class="status-zeile">
        <span class="stufe-info">Frage ${st.step} von ${st.totalSteps}</span>
        ${serie}
        <span class="rechts">${herzen}</span>
      </div>`;
  }

  /** Zusammenfassung zwischen zwei Trainingsserien. */
  function zeigeSerie(v) {
    const z = v.seriesSummary ?? {};
    const sek = Math.max(0, Math.ceil(((z.startsAt ?? Date.now()) - Date.now()) / 1000));
    buehne.innerHTML = `
      <div class="karte mitte einblenden">
        <h2>Serie ${z.series ?? ''} geschafft</h2>
        <p class="gross">${z.correct ?? 0} von ${z.total ?? 15}</p>
        <p class="hinweis">beim ersten Versuch richtig</p>
        <p class="hinweis" style="margin-top:0.6rem">In dieser Lektion: <strong>${z.sessionCorrect ?? 0}
        von ${z.sessionTotal ?? 0}</strong></p>
        <div class="aktion">
          <button class="knopf voll" id="naechsteSerie" type="button">Nächste Serie</button>
        </div>
        <p class="hinweis" id="serieCountdown" style="margin-top:0.6rem">Startet in ${sek} Sekunden von selbst.</p>
      </div>`;
    document.getElementById('naechsteSerie').addEventListener('click', () => {
      socket.emit('spieler:naechste-serie', {}, (r) => r?.view && neueAnsicht(r.view));
    });
    stoppTimer();
    const feld = document.getElementById('serieCountdown');
    timerId = setInterval(() => {
      const uebrig = Math.max(0, Math.ceil(((z.startsAt ?? Date.now()) - Date.now()) / 1000));
      if (feld) feld.textContent = uebrig > 0 ? `Startet in ${uebrig} Sekunden von selbst.` : 'Es geht weiter …';
      if (uebrig <= 0) stoppTimer();
    }, 250);
  }

  function zeigeWarten(v) {
    buehne.innerHTML = `
      <div class="karte mitte einblenden">
        <h2>Gleich geht’s los …</h2>
        <p class="gross">${esc(v.player.name)}</p>
        <p class="hinweis">Du bist angemeldet. Die Lehrperson startet das Spiel für alle gleichzeitig.</p>
        <p class="hinweis">Spielcode ${esc(v.game.code)}</p>
      </div>`;
  }

  function zeigePause(v) {
    buehne.innerHTML = `
      <div class="karte mitte einblenden">
        <h2>Pause</h2>
        <p class="hinweis">Die Lehrperson hat das Spiel angehalten. Die Zeit läuft nicht weiter.</p>
        <p class="hinweis">Deine Punkte: <strong>${v.state.points}</strong></p>
      </div>`;
  }

  function zeigeWahl(v) {
    const st = v.state;
    buehne.innerHTML = `
      ${kopfZeile(v)}
      <div class="karte mitte einblenden" style="margin-top:0.8rem">
        <h2>Letztes Herz</h2>
        <p>Du hast <strong>${st.points} Punkte</strong> sicher.</p>
        <p class="hinweis">Spielst du weiter auf Stufe ${st.step} (${st.nextPoints} Punkte)?
        Bei einer falschen Antwort fällst du auf die letzte Sicherheitsstufe zurück.</p>
        <div class="aktion">
          <button class="knopf voll" id="weiterspielen" type="button">Weiterspielen</button>
          <button class="knopf" id="aussteigen" type="button">Aussteigen mit ${st.points} Punkten</button>
        </div>
      </div>`;
    document.getElementById('weiterspielen').addEventListener('click', () => {
      socket.emit('spieler:weiterspielen', {}, (r) => r?.view && neueAnsicht(r.view));
    });
    document.getElementById('aussteigen').addEventListener('click', () => {
      socket.emit('spieler:aussteigen', {}, (r) => r?.view && neueAnsicht(r.view));
    });
  }

  function zeigeFrage(v) {
    const q = v.question;
    if (!q) return zeigeWarten(v);
    const st = v.state;
    const jokerAn = st.jokersEnabled;

    buehne.innerHTML = `
      ${kopfZeile(v)}
      ${q.timeLimit ? `<div class="timer-balken" style="margin-top:0.6rem"><div class="timer-fuellung" id="timerFuellung"></div></div>
        <div class="hinweis" id="timerText" style="margin-top:0.2rem"></div>` : ''}
      ${jokerAn ? `<div class="joker-reihe">
        <button class="joker" data-joker="fifty" ${st.jokers.fifty ? 'disabled' : ''}>50:50<small>zwei weg</small></button>
        <button class="joker" data-joker="klasse" ${st.jokers.klasse ? 'disabled' : ''}>Klasse<small>abstimmen</small></button>
        <button class="joker" data-joker="heft" ${st.jokers.heft ? 'disabled' : ''}>Heft<small>Hinweis</small></button>
      </div>` : ''}
      <div id="jokerAnzeige"></div>
      <p class="frage-text einblenden">${esc(q.text)}</p>
      <div class="antworten" id="antworten"></div>
      <div class="aktion" id="aktion"></div>
      ${jokerAn && v.game.jokerCost > 0 ? `<p class="hinweis" style="margin-top:0.8rem">Jeder benutzte Joker kostet am Schluss ${v.game.jokerCost} Punkte.</p>` : ''}`;

    zeichneAntworten(q);
    zeichneJokerAnzeige();
    if (jokerAn) {
      buehne.querySelectorAll('.joker').forEach((b) => b.addEventListener('click', () => nutzeJoker(b.dataset.joker)));
    }
    if (q.timeLimit) starteTimer(q);
  }

  function zeichneAntworten(q) {
    const box = document.getElementById('antworten');
    if (!box) return;
    box.innerHTML = q.answers.map((a) => {
      const klassen = ['hex'];
      if (a.hidden) klassen.push('verborgen');
      if (gesperrt === a.index) klassen.push('gewaehlt', 'puls');
      else if (gewaehlt === a.index) klassen.push('gewaehlt');
      return `<button class="${klassen.join(' ')}" type="button" data-index="${a.index}"
        ${a.hidden || gesperrt !== null ? 'disabled' : ''}>
        <span class="hex-inner"><span class="hex-letter">${a.letter}</span>
        <span class="hex-text">${esc(a.text)}</span></span></button>`;
    }).join('');

    box.querySelectorAll('.hex').forEach((b) => b.addEventListener('click', () => {
      if (gesperrt !== null) return;
      gewaehlt = Number(b.dataset.index);
      zeichneAntworten(q);
      zeichneAktion(q);
    }));
    zeichneAktion(q);
  }

  function zeichneAktion(q) {
    const box = document.getElementById('aktion');
    if (!box) return;
    if (gesperrt !== null) {
      box.innerHTML = '<p class="hinweis mitte">Antwort eingeloggt …</p>';
      return;
    }
    if (gewaehlt === null) {
      box.innerHTML = `<p class="hinweis mitte">Tippe eine Antwort an. Erst der zweite Tipp zählt.</p>`;
      return;
    }
    const buchstabe = q.answers.find((a) => a.index === gewaehlt)?.letter ?? '';
    box.innerHTML = `<button class="knopf voll" id="einloggen" type="button">Antwort ${buchstabe} einloggen?</button>
      <button class="knopf still klein" id="verwerfen" type="button">andere Antwort wählen</button>`;
    document.getElementById('einloggen').addEventListener('click', () => {
      gesperrt = gewaehlt;
      stoppTimer();
      zeichneAntworten(q);
      socket.emit('spieler:antwort', { index: gesperrt }, (r) => r?.view && neueAnsicht(r.view));
    });
    document.getElementById('verwerfen').addEventListener('click', () => {
      gewaehlt = null;
      zeichneAntworten(q);
    });
  }

  function zeichneJokerAnzeige() {
    const box = document.getElementById('jokerAnzeige');
    if (!box) return;
    const q = ansicht?.question;
    if (!q) { box.innerHTML = ''; return; }
    const stuecke = [];
    const hinweis = jokerInfo?.typ === 'heft' ? jokerInfo.payload?.hint : q.hint;
    if (hinweis) {
      stuecke.push(`<div class="warnung"><strong>Heft-Joker:</strong> ${esc(hinweis)}</div>`);
    }
    const votes = jokerInfo?.typ === 'klasse' ? jokerInfo.payload?.votes : q.klasseVotes;
    if (votes) {
      const max = Math.max(1, ...votes);
      const summe = votes.reduce((a, b) => a + b, 0);
      stuecke.push(`<div class="karte" style="margin-bottom:0.6rem">
        <strong style="color:var(--gold)">Klassen-Joker</strong>
        <span class="hinweis"> – ${summe} Stimmen von Mitspielenden</span>
        <div class="balken">${votes.map((n, i) => `<div>
          <span>${n}</span>
          <div class="saeule" style="height:${Math.round((n / max) * 80)}px"></div>
          <span>${'ABCD'[i]}</span></div>`).join('')}</div></div>`);
    }
    if (jokerInfo?.fehler) stuecke.push(`<div class="fehler">${esc(jokerInfo.fehler)}</div>`);
    box.innerHTML = stuecke.join('');
  }

  const JOKER_FEHLER = {
    zu_wenige_stimmen: 'Noch zu wenige Stimmen – der Joker wurde nicht verbraucht.',
    joker_schon_benutzt: 'Diesen Joker hast du bereits benutzt.',
    kein_hinweis_vorhanden: 'Zu dieser Frage gibt es keinen Hinweis.',
    joker_abgeschaltet: 'Die Joker sind in diesem Spiel abgeschaltet.',
    keine_offene_frage: 'Gerade läuft keine Frage.',
  };

  function nutzeJoker(typ) {
    socket.emit('spieler:joker', { typ }, (r) => {
      if (r?.view?.arena) {
        if (!r.ok) {
          const box = document.getElementById('jokerAnzeige');
          if (box) box.innerHTML = `<div class="fehler">${esc(JOKER_FEHLER[r?.reason] ?? 'Joker nicht möglich.')}</div>`;
          return;
        }
        arenaSig = null;
        neueAnsicht(r.view);
        return;
      }
      if (!r?.ok) {
        jokerInfo = { fehler: JOKER_FEHLER[r?.reason] ?? 'Joker nicht möglich.' };
        zeichneJokerAnzeige();
        return;
      }
      jokerInfo = { typ, payload: r.payload };
      if (r.view) { ansicht = r.view; }
      if (typ === 'fifty' && ansicht?.question) {
        const versteckt = r.payload?.hidden ?? [];
        ansicht.question.answers = ansicht.question.answers.map((a) => ({ ...a, hidden: versteckt.includes(a.index) }));
        if (versteckt.includes(gewaehlt)) gewaehlt = null;
        zeichneAntworten(ansicht.question);
      }
      const knopf = buehne.querySelector(`.joker[data-joker="${typ}"]`);
      if (knopf) knopf.disabled = true;
      zeichneJokerAnzeige();
    });
  }

  function zeigeAufloesung(v) {
    const r = v.reveal;
    const q = v.question;
    if (!r) return zeigeWarten(v);
    const titel = r.correct ? '✓ Richtig!' : (r.timedOut ? '✗ Zeit abgelaufen' : '✗ Leider falsch');
    const stufeTxt = r.correct
      ? `Du bist auf <strong>${r.points} Punkten</strong>.${r.reachedSafety ? ' Sicherheitsstufe erreicht!' : ''}`
      : (r.eliminated
        ? (r.points > 0 ? `Du scheidest aus und behältst <strong>${r.points} Punkte</strong> (letzte Sicherheitsstufe).` : 'Du scheidest aus. Die erste Sicherheitsstufe (Stufe 5) hattest du noch nicht erreicht.')
        : `Ein Herz verloren. ${r.points > 0 ? `Deine <strong>${r.points} Punkte</strong> bleiben.` : 'Punkte verlierst du keine.'} Du bekommst eine Ersatzfrage derselben Stufe.`);

    buehne.innerHTML = `
      ${kopfZeile(v)}
      <div class="aufloesung karte einblenden ${r.correct ? 'ok' : 'nok'}" style="margin-top:0.8rem">
        <p class="titel">${titel}</p>
        ${!r.correct ? `<p>Richtig wäre: <strong>${esc(r.correctText)}</strong></p>` : ''}
        ${r.explanation ? `<p>${esc(r.explanation)}</p>` : ''}
        ${r.longExplanation && r.source ? `<p class="hinweis">Quelle: ${esc(r.source)}</p>` : ''}
        ${r.longExplanation && r.hint ? `<p class="hinweis">Merkhilfe: ${esc(r.hint)}</p>` : ''}
        <p class="hinweis">${stufeTxt}</p>
        <div class="aktion">
          <button class="knopf voll" id="weiter" type="button">${r.finished ? 'Abschluss ansehen' : 'Weiter'}</button>
        </div>
      </div>`;
    document.getElementById('weiter').addEventListener('click', () => {
      socket.emit('spieler:weiter', {}, (res) => res?.view && neueAnsicht(res.view));
    });
  }

  function zeigeEnde(v) {
    const res = v.result ?? {};
    const st = v.state;
    const titel = {
      fertig: 'Ganze Leiter geschafft!',
      ausgestiegen: 'Ausgestiegen – Punkte gesichert',
      ausgeschieden: 'Ausgeschieden',
    }[st.status] ?? 'Spiel beendet';

    const noteTeil = (v.game.showGrade && res.grade != null && res.countsForGrade)
      ? `<p>Note: <span class="gross" style="font-size:2rem">${String(res.grade.toFixed(1)).replace('.', ',')}</span></p>`
      : (res.countsForGrade
        ? '<p class="hinweis">Die Note siehst du, sobald die Lehrperson sie freigibt.</p>'
        : '<p class="hinweis">Dieser Modus zählt nicht für die Note.</p>');

    buehne.innerHTML = `
      <div class="karte mitte einblenden">
        <h2>${esc(titel)}</h2>
        <p class="hinweis">Erreichte Stufe</p>
        <p class="gross">${res.completedStep ?? st.completedStep} / ${st.totalSteps}</p>
        <table style="margin:0.8rem 0">
          <tbody>
            <tr><td>Punkte</td><td class="zahl">${res.rawPoints ?? st.points}</td></tr>
            <tr><td>Joker-Abzug (${res.jokersUsedCount ?? 0} Joker)</td><td class="zahl">− ${res.deduction ?? 0}</td></tr>
            <tr><td><strong>Endpunkte</strong></td><td class="zahl"><strong>${res.finalPoints ?? st.points}</strong></td></tr>
          </tbody>
        </table>
        ${noteTeil}
        ${res.goalFeedback?.text ? `<p class="warnung" style="text-align:left">${esc(res.goalFeedback.text)}</p>` : ''}
        <p class="hinweis" style="margin-top:0.8rem">Danke fürs Mitspielen. Du kannst das Handy weglegen.</p>
        <button class="knopf klein" id="neuesSpiel" type="button" style="margin-top:1rem">Bei einem neuen Spiel mitmachen</button>
      </div>`;

    // Nach dem Spiel kann dasselbe Handy einem weiteren Spiel beitreten
    // (z. B. erst Training, danach Lernstand in derselben Lektion).
    document.getElementById('neuesSpiel')?.addEventListener('click', () => {
      loescheToken();
      location.href = '/play/';
    });
  }

  // ---------------- Modus «Herausforderer» ----------------

  function arenaJoker(a) {
    if (!ansicht?.game?.jokersEnabled) return '';
    const aus = a.mich.jokerUsed || a.mich.lockedIndex !== null;
    return `<div class="joker-reihe">
      <button class="joker" data-joker="fifty" ${aus ? 'disabled' : ''}>50:50<small>zwei weg</small></button>
    </div>`;
  }

  function meinAvatar(v, licht) {
    const a = v.arena;
    const eigen = {
      name: v.player.name,
      emoji: v.player.avatar?.emoji ?? '🙂',
      color: v.player.avatar?.color ?? 'gold',
      alive: a.mich.alive,
      licht,
      eliminatedAtStep: a.mich.eliminatedAtStep,
    };
    return `<div class="mein-avatar">${WLArena.buest(eigen, { breite: 150 })}</div>`;
  }

  function arenaKopfZeile(v) {
    const a = v.arena;
    return `<div class="status-zeile">
      <span class="stufe-info">Frage ${a.step} von ${a.totalSteps}</span>
      <span class="punkte-info">· ${a.points} Punkte</span>
      <span class="rechts hinweis">${a.aliveCount} von ${a.totalCount} im Spiel</span>
    </div>`;
  }

  function maleArena(v) {
    const a = v.arena;
    const sig = JSON.stringify([a.phase, a.step, v.question?.qid ?? null, a.mich.role,
      a.mich.lockedIndex, a.mich.alive, a.mich.jokerUsed, a.mich.hidden, v.game.status,
      a.paused, v.player.avatar?.emoji ?? null, arenaAuswahl ? 1 : 0, avatarWahl.emoji, avatarWahl.farbe]);
    const zaehlerNur = sig === arenaSig;
    nameEl.textContent = v.player?.name ?? '';
    leiterKnopf.hidden = false;

    if (zaehlerNur) {
      const z = document.getElementById('einlogInfo');
      if (z) z.textContent = `${a.lockedCount} von ${a.aliveCount} haben eingeloggt`;
      return;
    }
    arenaSig = sig;
    stoppTimer();
    if (lichterTimer) { clearTimeout(lichterTimer); lichterTimer = null; }

    if (v.game.status === 'ended' || a.phase === 'finale') return arenaFinale(v);
    if (v.game.status === 'paused' || a.paused) return zeigePause(v);
    if (!v.player.avatar) return arenaAvatarWahl(v);
    if (v.game.status === 'lobby') return arenaBereit(v);
    if (a.mich.role === 'wahl') return arenaWahlNachAus(v);
    if (a.mich.role === 'zuschauer') return arenaZuschauen(v);
    if (a.phase === 'question') return arenaFrage(v);
    if (a.phase === 'locked') return arenaEingeloggt(v);
    if (a.phase === 'reveal_arena') return arenaLichtshow(v);
    if (a.phase === 'reveal_answer') return arenaAufloesung(v);
    return arenaAuftritt(v);
  }

  // --- Avatar wählen ---

  function arenaAvatarWahl(v) {
    if (!arenaAuswahl) {
      buehne.innerHTML = '<div class="karte mitte"><p class="hinweis">Avatare werden geladen …</p></div>';
      socket.emit('spieler:avatare', {}, (r) => {
        if (!r?.ok) return;
        arenaAuswahl = r.auswahl;
        if (r.eigener) avatarWahl = { emoji: r.eigener.emoji, farbe: r.eigener.color };
        arenaSig = null;
        maleArena(ansicht);
      });
      return;
    }

    const vorschau = {
      name: v.player.name,
      emoji: avatarWahl.emoji ?? '🙂',
      color: avatarWahl.farbe,
      alive: true,
    };

    buehne.innerHTML = `
      <div class="karte einblenden">
        <h2>Wähle deinen Avatar</h2>
        <p class="hinweis">Jedes Emoji gibt es nur einmal. Ausgegraute sind schon vergeben.</p>
        <div class="emoji-raster" id="emojiRaster">
          ${arenaAuswahl.emojis.map((e) => `<button type="button" data-emoji="${esc(e.emoji)}"
            ${e.vergeben && e.emoji !== avatarWahl.emoji ? 'disabled' : ''}
            aria-pressed="${e.emoji === avatarWahl.emoji}"
            aria-label="Avatar ${esc(e.emoji)}${e.vergeben ? ', schon vergeben' : ''}">${esc(e.emoji)}</button>`).join('')}
        </div>
        <label style="margin-top:0.9rem">Farbe deiner Büste</label>
        <div class="farb-reihe" id="farbReihe">
          ${arenaAuswahl.farben.map((f) => `<button type="button" data-farbe="${esc(f.key)}"
            style="background:${esc(f.hex)}" aria-pressed="${f.key === avatarWahl.farbe}"
            aria-label="Farbe ${esc(f.label)}"></button>`).join('')}
        </div>
        <div class="vorschau">${WLArena.buest(vorschau, { breite: 150 })}</div>
        <div id="avatarMeldung"></div>
        <div class="aktion">
          <button class="knopf voll" id="bereitKnopf" type="button" ${avatarWahl.emoji ? '' : 'disabled'}>Bereit!</button>
        </div>
      </div>`;

    buehne.querySelectorAll('#emojiRaster button').forEach((b) => b.addEventListener('click', () => {
      avatarWahl = { ...avatarWahl, emoji: b.dataset.emoji };
      arenaSig = null;
      maleArena(ansicht);
    }));
    buehne.querySelectorAll('#farbReihe button').forEach((b) => b.addEventListener('click', () => {
      avatarWahl = { ...avatarWahl, farbe: b.dataset.farbe };
      arenaSig = null;
      maleArena(ansicht);
    }));
    document.getElementById('bereitKnopf').addEventListener('click', () => {
      socket.emit('spieler:avatar', { emoji: avatarWahl.emoji, farbe: avatarWahl.farbe }, (r) => {
        if (r?.auswahl) arenaAuswahl = r.auswahl;
        if (!r?.ok) {
          const m = document.getElementById('avatarMeldung');
          const texte = {
            emoji_vergeben: 'Dieses Emoji hat gerade jemand anderes genommen. Bitte ein anderes wählen.',
            unbekanntes_emoji: 'Bitte eines der Emojis aus dem Raster wählen.',
          };
          if (m) m.innerHTML = `<p class="fehler">${esc(texte[r?.reason] ?? 'Avatar nicht möglich.')}</p>`;
          arenaSig = null;
          return;
        }
        arenaSig = null;
        if (r.view) neueAnsicht(r.view);
      });
    });
  }

  function arenaBereit(v) {
    buehne.innerHTML = `
      <div class="karte mitte einblenden">
        <h2>Bereit</h2>
        ${meinAvatar(v, null)}
        <p class="hinweis">Alle lösen gleichzeitig dieselbe Frage. Wer falsch antwortet, scheidet aus.</p>
        <p class="hinweis">Die Lehrperson startet das Spiel. Spielcode ${esc(v.game.code)}</p>
        <button class="knopf klein" id="avatarAendern" type="button" style="margin-top:0.8rem">Avatar ändern</button>
      </div>`;
    document.getElementById('avatarAendern').addEventListener('click', () => {
      arenaAuswahl = null;
      ansicht = { ...ansicht, player: { ...ansicht.player, avatar: null } };
      arenaSig = null;
      maleArena(ansicht);
    });
  }

  // --- Runde ---

  function arenaAuftritt(v) {
    const a = v.arena;
    buehne.innerHTML = `
      ${arenaKopfZeile(v)}
      <div class="karte mitte einblenden" style="margin-top:0.8rem">
        ${meinAvatar(v, null)}
        <h2>Gleich kommt Frage ${a.step}</h2>
        <p class="hinweis">${a.points} Punkte stehen auf dieser Stufe.</p>
        ${a.wartetAufLehrperson ? '<p class="hinweis">Die Lehrperson erklärt noch etwas.</p>' : ''}
      </div>`;
  }

  function arenaFrage(v) {
    const a = v.arena;
    const q = v.question;
    if (!q) return arenaAuftritt(v);
    gesperrt = a.mich.lockedIndex;
    if (gesperrt !== null) gewaehlt = null;

    buehne.innerHTML = `
      ${arenaKopfZeile(v)}
      ${q.timeLimit ? `<div class="timer-balken" style="margin-top:0.6rem"><div class="timer-fuellung" id="timerFuellung"></div></div>
        <div class="hinweis" id="timerText" style="margin-top:0.2rem"></div>` : ''}
      ${arenaJoker(a)}
      <p class="frage-text einblenden">${esc(q.text)}</p>
      <div class="antworten" id="antworten"></div>
      <div class="aktion" id="aktion"></div>
      <p class="einlog-info" id="einlogInfo" style="margin-top:0.8rem">${a.lockedCount} von ${a.aliveCount} haben eingeloggt</p>`;

    zeichneArenaAntworten(q, a);
    buehne.querySelectorAll('.joker').forEach((b) => b.addEventListener('click', () => nutzeJoker(b.dataset.joker)));
    if (q.timeLimit) starteTimer(q);
  }

  function zeichneArenaAntworten(q, a) {
    const box = document.getElementById('antworten');
    if (!box) return;
    box.innerHTML = q.answers.map((x) => {
      const klassen = ['hex'];
      if (x.hidden) klassen.push('verborgen');
      if (gesperrt === x.index) klassen.push('gewaehlt', 'puls');
      else if (gewaehlt === x.index) klassen.push('gewaehlt');
      return `<button class="${klassen.join(' ')}" type="button" data-index="${x.index}"
        ${x.hidden || gesperrt !== null ? 'disabled' : ''}>
        <span class="hex-inner"><span class="hex-letter">${x.letter}</span>
        <span class="hex-text">${esc(x.text)}</span></span></button>`;
    }).join('');

    box.querySelectorAll('.hex').forEach((b) => b.addEventListener('click', () => {
      if (gesperrt !== null) return;
      gewaehlt = Number(b.dataset.index);
      zeichneArenaAntworten(q, a);
    }));
    zeichneArenaAktion(q, a);
  }

  function zeichneArenaAktion(q, a) {
    const box = document.getElementById('aktion');
    if (!box) return;
    if (gesperrt !== null) {
      const buchstabe = q.answers.find((x) => x.index === gesperrt)?.letter ?? '';
      box.innerHTML = `<p class="hinweis mitte">Antwort ${buchstabe} eingeloggt – warte auf die anderen …</p>`;
      return;
    }
    if (gewaehlt === null) {
      box.innerHTML = '<p class="hinweis mitte">Tippe eine Antwort an. Erst der zweite Tipp zählt.</p>';
      return;
    }
    const buchstabe = q.answers.find((x) => x.index === gewaehlt)?.letter ?? '';
    box.innerHTML = `<button class="knopf voll" id="einloggen" type="button">Antwort ${buchstabe} einloggen?</button>
      <button class="knopf still klein" id="verwerfen" type="button">andere Antwort wählen</button>`;
    document.getElementById('einloggen').addEventListener('click', () => {
      gesperrt = gewaehlt;
      stoppTimer();
      zeichneArenaAntworten(q, a);
      socket.emit('spieler:antwort', { index: gesperrt }, (r) => r?.view && neueAnsicht(r.view));
    });
    document.getElementById('verwerfen').addEventListener('click', () => {
      gewaehlt = null;
      zeichneArenaAntworten(q, a);
    });
  }

  function arenaEingeloggt(v) {
    const a = v.arena;
    const eigene = a.mich.lockedIndex;
    buehne.innerHTML = `
      ${arenaKopfZeile(v)}
      <div class="karte mitte einblenden" style="margin-top:0.8rem">
        <h2>Die Antworten sind eingeloggt …</h2>
        ${meinAvatar(v, null)}
        <p class="hinweis">${eigene === null
    ? 'Du hast nichts eingeloggt – das gilt als falsch.'
    : `Du hast <strong>${'ABCD'[eigene]}</strong> eingeloggt.`}</p>
      </div>`;
  }

  function arenaLichtshow(v) {
    const a = v.arena;
    const licht = a.mich.lastCorrect ? 'gruen' : 'rot';
    const titel = a.mich.lastCorrect
      ? 'Richtig – du bist weiter!'
      : (a.keepAll ? 'Alle falsch – alle bleiben im Spiel!' : 'Leider falsch – du bist raus.');
    buehne.innerHTML = `
      ${arenaKopfZeile(v)}
      <div class="karte mitte einblenden ${a.mich.lastCorrect ? 'ok' : 'nok'}" style="margin-top:0.8rem">
        <div class="mein-avatar" id="meinLicht">${WLArena.buest({
    name: v.player.name,
    emoji: v.player.avatar?.emoji ?? '🙂',
    color: v.player.avatar?.color ?? 'gold',
    alive: true,
    licht,
  }, { breite: 170 })}</div>
        <p class="gross" style="font-size:1.5rem;color:${a.mich.lastCorrect ? '#4ee29b' : '#ff8f84'}">
          ${a.mich.lastCorrect ? '✓' : '✗'} ${esc(titel)}</p>
        <p class="hinweis">${a.counts?.correct ?? 0} richtig · ${a.counts?.wrong ?? 0} falsch</p>
      </div>
      ${WLArena.arena(a.avatare, { zeigeName: false, reihen: 2, breite: 56, lichterAn: false })}`;

    // Erst der Suchscheinwerfer-Moment, dann gehen die Lichter an.
    const felder = buehne.querySelectorAll('.arena, #meinLicht');
    lichterTimer = setTimeout(() => {
      felder.forEach((el) => el.classList.add('lichter-an'));
    }, 600);
  }

  function arenaAufloesung(v) {
    const a = v.arena;
    const q = v.question;
    const r = v.reveal ?? {};
    const eigene = a.mich.lockedIndex;
    buehne.innerHTML = `
      ${arenaKopfZeile(v)}
      <p class="frage-text" style="font-size:1.1rem">${esc(q?.text ?? '')}</p>
      <div class="antworten">
        ${(q?.answers ?? []).map((x) => {
    const klassen = ['hex'];
    if (x.index === r.correctIndex) klassen.push('richtig');
    else if (x.index === eigene) klassen.push('falsch');
    return `<button class="${klassen.join(' ')}" type="button" disabled>
      <span class="hex-inner"><span class="hex-letter">${x.letter}</span>
      <span class="hex-text">${esc(x.text)}</span>
      ${x.index === r.correctIndex ? '<span class="hex-zeichen">✓</span>'
    : (x.index === eigene ? '<span class="hex-zeichen">✗</span>' : '')}</span></button>`;
  }).join('')}
      </div>
      ${r.explanation ? `<div class="karte" style="margin-top:0.8rem"><p>${esc(r.explanation)}</p></div>` : ''}
      <p class="hinweis mitte" style="margin-top:0.8rem">${a.mich.alive
    ? 'Du bist weiter. Gleich kommt die nächste Frage.'
    : 'Du bist raus – gleich kannst du wählen, wie es für dich weitergeht.'}</p>`;
  }

  // --- Nach dem Ausscheiden oder bei spätem Beitritt ---

  function arenaWahlNachAus(v) {
    const a = v.arena;
    const spaet = !a.mich.eliminatedAtStep;
    buehne.innerHTML = `
      <div class="karte mitte einblenden">
        <h2>${spaet ? 'Das Spiel läuft schon' : 'Du bist ausgeschieden'}</h2>
        ${meinAvatar(v, spaet ? null : 'rot')}
        <p class="hinweis">${spaet
    ? 'In ein laufendes Herausforderer-Spiel kann man nicht mehr einsteigen.'
    : `Ausgeschieden auf Stufe ${a.mich.eliminatedAtStep}. Erreicht: <strong>${v.result?.rawPoints ?? 0} Punkte</strong>.`}</p>
        <p class="hinweis">Wie möchtest du weitermachen?</p>
        <div class="aktion">
          <button class="knopf voll" id="zuTraining" type="button">Weiter üben im Trainingsmodus</button>
          <button class="knopf" id="zuZuschauen" type="button">Zuschauen</button>
        </div>
        <p class="hinweis" style="margin-top:0.8rem">Im Training bekommst du Serie für Serie neue Fragen –
        und keine, die in der Arena noch kommt.</p>
      </div>`;
    document.getElementById('zuTraining').addEventListener('click', () => {
      socket.emit('spieler:rolle', { wahl: 'training' }, (r) => r?.view && neueAnsicht(r.view));
    });
    document.getElementById('zuZuschauen').addEventListener('click', () => {
      socket.emit('spieler:rolle', { wahl: 'zuschauen' }, (r) => r?.view && neueAnsicht(r.view));
    });
  }

  function arenaZuschauen(v) {
    const a = v.arena;
    const q = v.question;
    const r = v.reveal;
    buehne.innerHTML = `
      ${arenaKopfZeile(v)}
      <p class="hinweis mitte" style="margin-top:0.6rem">Du schaust zu.
      ${a.mich.eliminatedAtStep ? `Ausgeschieden auf Stufe ${a.mich.eliminatedAtStep}.` : ''}</p>
      ${q ? `<p class="frage-text" style="font-size:1.05rem">${esc(q.text)}</p>
        <div class="antworten">
          ${q.answers.map((x) => `<button class="hex${r && x.index === r.correctIndex ? ' richtig' : ''}" type="button" disabled>
            <span class="hex-inner"><span class="hex-letter">${x.letter}</span>
            <span class="hex-text">${esc(x.text)}</span></span></button>`).join('')}
        </div>` : ''}
      ${a.phase === 'question' ? `<p class="einlog-info" id="einlogInfo" style="margin-top:0.8rem">${a.lockedCount} von ${a.aliveCount} haben eingeloggt</p>` : ''}
      ${WLArena.arena(a.avatare, { zeigeName: false, reihen: 2, breite: 56, lichterAn: ['reveal_arena', 'reveal_answer'].includes(a.phase) })}
      <div class="aktion">
        <button class="knopf klein" id="dochTraining" type="button">Doch im Training weiterüben</button>
      </div>`;
    document.getElementById('dochTraining').addEventListener('click', () => {
      socket.emit('spieler:rolle', { wahl: 'training' }, (r) => r?.view && neueAnsicht(r.view));
    });
  }

  function arenaFinale(v) {
    const a = v.arena;
    const f = a.finale ?? { champions: [], raus: [] };
    const bin = f.champions.some((c) => c.id === v.player.id);
    const res = v.result ?? {};
    buehne.innerHTML = `
      <div class="karte mitte einblenden">
        <h2>${bin ? 'Champion!' : 'Spiel beendet'}</h2>
        ${meinAvatar(v, bin ? 'gold' : (a.mich.eliminatedAtStep ? 'rot' : null))}
        ${bin
    ? '<p class="hinweis">Du hast die ganze Wissensleiter überstanden.</p>'
    : (a.mich.eliminatedAtStep
      ? `<p class="hinweis">Ausgeschieden auf Stufe ${a.mich.eliminatedAtStep}.</p>`
      : '<p class="hinweis">Du hast zugeschaut.</p>')}
        <table style="margin:0.8rem 0">
          <tbody>
            <tr><td>Erreichte Stufe</td><td class="zahl">${res.completedStep ?? 0} / ${a.totalSteps}</td></tr>
            <tr><td>Punkte</td><td class="zahl">${res.rawPoints ?? 0}</td></tr>
            ${res.deduction ? `<tr><td>Joker-Abzug</td><td class="zahl">− ${res.deduction}</td></tr>` : ''}
          </tbody>
        </table>
        ${v.game.showGrade && res.grade != null && res.countsForGrade
    ? `<p>Note: <span class="gross" style="font-size:2rem">${String(res.grade.toFixed(1)).replace('.', ',')}</span></p>`
    : '<p class="hinweis">Dieser Modus zählt nicht für die Note.</p>'}
        <p class="hinweis" style="margin-top:0.6rem">${f.champions.length === 0
    ? 'Niemand hat die Leiter geschafft.'
    : `${f.champions.length === 1 ? 'Champion' : 'Champions'}: ${esc(f.champions.map((c) => `${c.emoji} ${c.name}`).join(', '))}`}</p>
        <button class="knopf klein" id="neuesSpiel" type="button" style="margin-top:1rem">Bei einem neuen Spiel mitmachen</button>
      </div>`;
    document.getElementById('neuesSpiel')?.addEventListener('click', () => {
      loescheToken();
      location.href = '/play/';
    });
  }

  // ---------------- Timer ----------------

  function starteTimer(q) {
    const fuellung = document.getElementById('timerFuellung');
    const text = document.getElementById('timerText');
    if (!fuellung) return;
    const limit = q.timeLimit * 1000;
    const ende = Date.now() + (q.remainingMs ?? limit);
    const tick = () => {
      const uebrig = Math.max(0, ende - Date.now());
      const anteil = Math.max(0, Math.min(1, uebrig / limit));
      fuellung.style.width = `${anteil * 100}%`;
      fuellung.classList.toggle('knapp', anteil < 0.25);
      if (text) text.textContent = `${Math.ceil(uebrig / 1000)} Sekunden`;
      if (uebrig <= 0) stoppTimer();
    };
    tick();
    timerId = setInterval(tick, 250);
  }

  function stoppTimer() {
    if (timerId) clearInterval(timerId);
    timerId = null;
  }

  // ---------------- Leiter ----------------

  function zeichneLeiter() {
    const a = ansicht?.arena;
    const st = a
      ? {
        totalSteps: a.totalSteps, step: a.step, completedStep: Math.max(0, a.step - 1),
        ladder: a.ladder, safetySteps: [], status: a.mich.alive ? 'frage' : 'ausgeschieden',
      }
      : ansicht?.state;
    if (!st) { leiterListe.innerHTML = '<p class="hinweis">Noch keine Daten.</p>'; return; }
    const reihen = [];
    for (let s = 1; s <= st.totalSteps; s += 1) {
      const klassen = ['leiter-stufe'];
      if (st.safetySteps.includes(s)) klassen.push('sicher');
      if (s <= st.completedStep) klassen.push('geschafft');
      if (s === st.step && !['ausgestiegen', 'ausgeschieden', 'fertig'].includes(st.status)) klassen.push('aktuell');
      reihen.push(`<div class="${klassen.join(' ')}">
        <span class="nr">${s}</span>
        <span>${st.safetySteps.includes(s) ? '★ Sicherheitsstufe' : ''}</span>
        <span class="pkt">${st.ladder[s - 1]} P</span></div>`);
    }
    leiterListe.innerHTML = reihen.join('');
  }

  start();
})();
