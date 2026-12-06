/* Die Wissensleiter - Handy-Ansicht */
(() => {
  'use strict';

  const SPEICHER = 'wissensleiter.token';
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

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const token = () => localStorage.getItem(SPEICHER);
  const setToken = (t) => localStorage.setItem(SPEICHER, t);
  const loescheToken = () => localStorage.removeItem(SPEICHER);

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
      if (document.visibilityState === 'hidden' && socket?.connected && ansicht?.state?.status === 'frage') {
        socket.emit('spieler:verlassen', { zeit: Date.now() });
      }
    });

    if (token()) verbinde();
    else zeigeBeitreten();
  }

  function verbinde() {
    socket = io({ transports: ['websocket', 'polling'] });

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
        <p class="hinweis" style="margin-top:0.8rem">Dein Name und deine Resultate bleiben auf dem Laptop
        der Lehrperson. Es wird nichts ins Internet geschickt.</p>
      </div>`;

    const codeEl = document.getElementById('code');
    const namensBereich = document.getElementById('namensBereich');
    let klassenliste = null;

    const pruefeCode = async () => {
      const c = codeEl.value.replace(/\D/g, '');
      if (c.length !== 4) { namensBereich.innerHTML = nameFeld(); return; }
      try {
        const r = await fetch(`/api/spiel/${c}`);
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
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: c, name }),
        });
        const data = await r.json();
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
    return `<div class="status-zeile">
        <span class="stufe-info">Frage ${st.step} von ${st.totalSteps}</span>
        <span class="punkte-info">· ${st.nextPoints} Punkte</span>
        <span class="rechts">${herzen}</span>
      </div>`;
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
    const st = ansicht?.state;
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
