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
  let arenaPhase = null;       // letzte gezeichnete Phase
  let lichterTimer = null;
  let arenaTimer = null;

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
    // Nachschauen, welche Figurenbilder im Ordner liegen. Gibt es keine,
    // bleiben die Emoji stehen - das Spiel läuft in beiden Fällen.
    await window.WLFiguren?.laden();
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
    // Alte Leitung zuerst schliessen, sonst fragen zwei Holer parallel nach.
    if (socket) { socket.disconnect?.(); socket = null; }
    socket = WLVerbindung.beamer({
      online: Boolean(window.WL_ONLINE) || Boolean(window.WL_OHNE_SOCKET),
      gameId: spielId,
      token: token(),
    });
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
      if (b.arena) {
        const neu = b.arena.phase;
        const vorher = alt.arena?.phase;
        if (neu !== vorher) {
          if (neu === 'locked') toene.spannung();
          if (neu === 'reveal_arena') {
            const c = b.arena.counts ?? {};
            if (c.correct > 0) toene.richtig();
            if (c.wrong > 0) setTimeout(() => toene.falsch(), c.correct > 0 ? 450 : 0);
          }
          if (neu === 'finale') toene.champion();
        }
      } else {
        if (b.game.status === 'lobby' && b.playerCount > alt.playerCount) toene.beitritt();
        if (alt.game.status === 'lobby' && b.game.status === 'playing') toene.start();
        if (b.done > alt.done) toene.fertig();
      }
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
    if (b.arena) return zeichneArena(b, erzwingen);
    // Nur neu zeichnen, wenn sich etwas geaendert hat - sonst flackert der Beamer.
    const sig = JSON.stringify([b.game.status, b.playerCount, b.names, b.perStep, b.done,
      b.hardest?.qid ?? null, b.settings.showHardestQuestion, toene.istAn()]);
    if (!erzwingen && sig === sigAnsicht) return;
    sigAnsicht = sig;
    if (b.game.status === 'lobby') zeichneLobby(b);
    else zeichneLeiter(b);
    knoepfeBinden();
  }

  // ================= Modus «Herausforderer» =================

  function stoppArenaTimer() {
    if (arenaTimer) clearInterval(arenaTimer);
    arenaTimer = null;
  }

  function arenaKopf(a) {
    const raus = a.totalCount - a.aliveCount;
    return `<div class="arena-kopf">
      <span class="marke">Die Wissensleiter</span>
      <span class="stufe">Frage ${a.step} von ${a.totalSteps}</span>
      <span>· <span class="gross">${a.points}</span> Punkte</span>
      <span>· noch <span class="gross">${a.aliveCount}</span> von ${a.totalCount} im Spiel</span>
      ${raus > 0 ? `<span class="hinweis">· ${raus} ausgeschieden</span>` : ''}
      <span class="rechts titel">${WLArena.esc(WLArena.PHASEN_TITEL[a.phase] ?? '')}</span>
    </div>`;
  }

  /** Zähler und Zeitbalken laufen weiter, ohne die Ansicht neu zu bauen. */
  function arenaAuffrischen(a) {
    const z = document.getElementById('einlogZaehler');
    if (z) z.textContent = `${a.lockedCount} / ${a.aliveCount}`;
    const kopf = document.getElementById('arenaKopf');
    if (kopf) kopf.innerHTML = arenaKopf(a);
    // Wer gerade eingeloggt hat, bekommt den goldenen Ring - ohne die ganze
    // Ansicht neu zu bauen, sonst würde der Beamer bei jeder Antwort flackern.
    for (const av of a.avatare ?? []) {
      const el = buehne.querySelector(`.buest[data-id="${av.id}"]`);
      if (!el) continue;
      el.classList.toggle('eingeloggt', Boolean(av.eingeloggt));
      // Gibt es Bilder, wechselt auch der Clip: vom Denken ins Stillhalten.
      const bild = el.querySelector('img.figur');
      if (bild && window.WLFiguren) {
        const neu = WLFiguren.bild(av.figur ?? WLFiguren.figurFuer(av.emoji), WLFiguren.zustandFuer(a.phase, av));
        if (neu && !bild.src.endsWith(neu)) bild.src = neu;
      }
    }
  }

  function arenaZeitBalken(a) {
    if (!a.timeLimit) return '';
    return `<div class="timer-balken" style="height:14px"><div class="timer-fuellung" id="arenaFuellung"></div></div>`;
  }

  function starteArenaTimer(a) {
    stoppArenaTimer();
    const fuellung = document.getElementById('arenaFuellung');
    if (!fuellung || !a.timeLimit) return;
    const limit = a.timeLimit * 1000;
    const ende = Date.now() + (a.remainingMs ?? limit);
    const tick = () => {
      const uebrig = Math.max(0, ende - Date.now());
      const anteil = Math.max(0, Math.min(1, uebrig / limit));
      fuellung.style.width = `${anteil * 100}%`;
      fuellung.classList.toggle('knapp', anteil < 0.25);
      if (uebrig <= 0) stoppArenaTimer();
    };
    tick();
    arenaTimer = setInterval(tick, 200);
  }

  function zeichneArena(b, erzwingen) {
    const a = b.arena;
    const sig = JSON.stringify([a.phase, a.step, a.question?.qid ?? null, a.avatare.length,
      a.counts, a.paused, toene.istAn(), b.game.status]);
    if (!erzwingen && sig === sigAnsicht) { arenaAuffrischen(a); return; }
    sigAnsicht = sig;
    stoppArenaTimer();
    if (lichterTimer) { clearTimeout(lichterTimer); lichterTimer = null; }

    if (b.game.status === 'lobby') zeichneArenaLobby(b, a);
    else if (a.phase === 'question' || a.phase === 'locked') zeichneArenaFrage(b, a);
    else if (a.phase === 'reveal_answer') zeichneArenaAufloesung(b, a);
    else if (a.phase === 'finale' || b.game.status === 'ended') zeichneArenaFinale(b, a);
    else zeichneArenaTribuene(b, a);

    arenaPhase = a.phase;
    knoepfeBinden();
    if (a.phase === 'question') starteArenaTimer(a);
  }

  function zeichneArenaLobby(b, a) {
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
            <h2 style="color:var(--gold);margin:0">Die Herausforderer</h2>
            <span class="zaehler rechts">${a.avatare.length}</span>
          </div>
          ${WLArena.arena(a.avatare, { auftritt: true, maxBreite: 150, phase: 'lobby' })}
          <p class="hinweis">QR-Code scannen, Namen eingeben – die Figur wird zugelost.</p>
        </div>
      </div>
      ${fuss(b)}`;
    ladeQr();
  }

  function zeichneArenaTribuene(b, a) {
    const auftritt = a.phase === 'round_intro';
    const lichtshow = a.phase === 'reveal_arena';
    const meldung = lichtshow
      ? (a.keepAll
        ? '<div class="arena-meldung">Alle falsch – alle bleiben im Spiel!</div>'
        : `<div class="arena-meldung"><span style="color:#4ee29b">${a.counts?.correct ?? 0} richtig</span>
             · <span style="color:#ff8f84">${a.counts?.wrong ?? 0} raus</span></div>`)
      // Überleitung zur nächsten Runde: Die Nummer gross, damit alle wissen,
      // wo sie stehen - das ist der «nächste Frage»-Moment.
      : (auftritt ? `<div class="arena-meldung naechste-frage">
          <span class="nf-klein">Es geht weiter mit</span>
          <span class="nf-gross">Frage ${a.step} von ${a.totalSteps}</span>
          <span class="nf-klein">${a.points} Punkte</span>
        </div>` : '');

    buehne.innerHTML = `
      <div id="arenaKopf">${arenaKopf(a)}</div>
      <div class="inhalt" style="margin-top:1vh">
        ${WLArena.arena(a.avatare, {
    auftritt,
    scheinwerfer: lichtshow,
    lichterAn: false,
    kopf: meldung,
    phase: a.phase,
  })}
      </div>
      ${fuss(b)}`;

    // Erst der Suchscheinwerfer, dann gehen die Lichter an.
    if (lichtshow) {
      const feld = buehne.querySelector('.arena');
      lichterTimer = setTimeout(() => { feld?.classList.add('lichter-an'); }, 1800);
    }
  }

  /**
   * Während die Frage läuft.
   *
   * Die Frage steht gross auf den Geräten der Lernenden; auf dem Beamer ist
   * sie knapp gehalten, damit darunter die ganze Klasse als Figuren zu sehen
   * ist. Wer eingeloggt hat, bekommt einen goldenen Ring und hält still – was
   * jemand geantwortet hat, verrät der Beamer nicht.
   */
  function zeichneArenaFrage(b, a) {
    const q = a.question;
    const gesperrt = a.phase === 'locked';
    buehne.innerHTML = `
      <div id="arenaKopf">${arenaKopf(a)}</div>
      <div class="arena-frage-oben">
        ${arenaZeitBalken(a)}
        <div class="zeile">
          <div class="text">${esc(q?.text ?? '')}</div>
          <div class="einlog-ecke">
            <div class="code-label">eingeloggt</div>
            <div class="einlog-zaehler" id="einlogZaehler">${a.lockedCount} / ${a.aliveCount}</div>
          </div>
        </div>
        <div class="arena-antworten klein">
          ${(q?.answers ?? []).map((x) => `<div class="hex"><span class="hex-inner">
            <span class="hex-letter">${x.letter}</span>
            <span class="hex-text">${esc(x.text)}</span></span></div>`).join('')}
        </div>
        ${gesperrt ? '<div class="arena-meldung">Die Antworten sind eingeloggt …</div>' : ''}
        ${a.paused ? '<div class="arena-meldung">Pause</div>' : ''}
      </div>
      <div class="inhalt" style="margin-top:0.5vh">
        ${WLArena.arena(a.avatare, {
    lichterAn: false,
    zeigeName: a.avatare.length <= 20,
    phase: a.phase,
    maxBreite: 150,
  })}
      </div>
      ${fuss(b)}`;

    // «denkt» lässt die Köpfe leise wippen - aber nur, solange die Frage offen
    // ist. In der Spannungspause halten alle still.
    if (!gesperrt) buehne.querySelector('.arena')?.classList.add('denkt');
    fuelleArenaPlatz(buehne);
  }

  /**
   * Die Figuren so gross machen, wie die Leinwand es hergibt.
   *
   * Erst nach dem Zeichnen zu messen ist der einzige Weg: Vorher weiss niemand,
   * wie viel Platz die Frage über der Arena braucht. Eine Zeile pro Büste, kein
   * zweites Zeichnen - das Bild springt nicht.
   */
  function fuelleArenaPlatz(ziel) {
    const arena = ziel.querySelector('.arena');
    const bueste = arena?.querySelectorAll('.buest');
    if (!bueste?.length) return;
    const kasten = arena.getBoundingClientRect();
    const hoehe = window.innerHeight - kasten.top - 48;
    const breite = WLArena.breiteFuerPlatz(bueste.length, arena.clientWidth, hoehe, { max: 170 });
    for (const el of bueste) el.style.setProperty('--breite', `${breite}px`);
  }

  function zeichneArenaAufloesung(b, a) {
    const q = a.question;
    const r = a.reveal ?? {};
    const vert = r.distribution;
    const max = vert ? Math.max(1, ...vert) : 1;
    buehne.innerHTML = `
      <div id="arenaKopf">${arenaKopf(a)}</div>
      <div class="inhalt" style="margin-top:1vh">
        <div class="arena-frage">
          <div class="text">${esc(q?.text ?? '')}</div>
          <div class="arena-antworten">
            ${(q?.answers ?? []).map((x) => `<div class="hex${x.index === r.correctIndex ? ' richtig' : ''}">
              <span class="hex-inner">
                <span class="hex-letter">${x.letter}</span>
                <span class="hex-text">${esc(x.text)}</span>
                ${x.index === r.correctIndex ? '<span class="hex-zeichen">✓</span>' : ''}
              </span></div>`).join('')}
          </div>
          ${r.explanation ? `<div class="erklaerung karte">${esc(r.explanation)}</div>` : ''}
        </div>
        <div class="arena-seite">
          <div class="arena-meldung " style="text-align:center">
            ${a.keepAll ? 'Alle falsch –<br>alle bleiben!' : `${a.counts?.correct ?? 0} richtig<br>
              <span style="color:#ff8f84">${a.counts?.wrong ?? 0} raus</span>`}
          </div>
          ${vert ? `<div class="vert-balken">${vert.map((n, i) => `<div>
            <span>${n}</span>
            <div class="saeule${i === r.correctIndex ? ' richtig' : ''}"
                 style="height:${Math.round((n / max) * 100)}px"></div>
            <span>${'ABCD'[i]}</span></div>`).join('')}</div>` : ''}
        </div>
      </div>
      ${fuss(b)}`;
  }

  function zeichneArenaFinale(b, a) {
    const f = a.finale ?? { champions: [], raus: [] };
    const champions = f.champions.map((c) => ({ ...c, alive: true, licht: 'gold' }));
    buehne.innerHTML = `
      <div id="arenaKopf">${arenaKopf(a)}</div>
      <div class="inhalt" style="margin-top:1vh">
        ${WLArena.arena(champions, {
    lichterAn: true,
    konfetti: champions.length > 0,
    maxBreite: 230,
    phase: 'finale',
    kopf: champions.length
      ? `<div class="arena-meldung">${champions.length === 1 ? 'Champion' : 'Champions'} der Wissensleiter</div>`
      : '<div class="arena-meldung rot">Niemand hat die Leiter geschafft.</div>',
  })}
        <div class="arena-seite" style="flex:0 0 28%">
          <div class="karte finale-liste" style="width:100%">
            <h2>Ausgeschieden auf Stufe</h2>
            ${f.raus.length === 0 ? '<p class="hinweis">Niemand – alle sind durchgekommen.</p>' : ''}
            ${f.raus.map((e) => `<p><strong style="color:var(--gold)">Stufe ${e.step}</strong>
              <span class="hinweis">(${e.points} P)</span>: ${esc(e.namen.join(', '))}</p>`).join('')}
          </div>
        </div>
      </div>
      ${fuss(b)}`;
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
