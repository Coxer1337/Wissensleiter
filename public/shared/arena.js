/* Die Wissensleiter - Arena des Modus «Herausforderer».
   Gemeinsame Darstellung für Beamer und Handy. Kein Zustand, nur Zeichnen. */
const WLArena = (() => {
  'use strict';

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const FARBEN = {
    gold: '#e8b923', rot: '#d63b2f', blau: '#2f6fd6', gruen: '#19a463',
    violett: '#8a4fd6', orange: '#e07b1e', tuerkis: '#19a4a4', silber: '#aab2d5',
  };

  const farbe = (key) => FARBEN[key] ?? FARBEN.gold;

  /**
   * Büste: Hals, Schultern und Oberkörper als Silhouette.
   *
   * Als Kopf steht normalerweise das Emoji da. Liegt für diese Figur und
   * diesen Zustand ein Bild im Ordner public/figuren/, wird stattdessen das
   * Bild gezeigt (siehe shared/figuren.js). Fehlt es, bleibt das Emoji –
   * darum lässt sich die Bildersammlung Stück für Stück ergänzen.
   */
  function buest(a, { breite = 120, nr = 0, zeigeName = true, phase = null } = {}) {
    const klassen = ['buest'];
    if (a.licht === 'gruen') klassen.push('gruen');
    if (a.licht === 'rot' || a.raus === 'rot') klassen.push('rot');
    if (a.licht === 'gold') klassen.push('gold');
    if (!a.alive) klassen.push('raus');
    if (a.eingeloggt) klassen.push('eingeloggt');

    // Kopf: Bild wenn vorhanden, sonst Emoji.
    let kopf = `<div class="kopf">${esc(a.emoji ?? '🙂')}</div>`;
    const F = (typeof window !== 'undefined') ? window.WLFiguren : null;
    if (F && phase) {
      const quelle = F.bild(F.figurFuer(a.emoji), F.zustandFuer(phase, a));
      if (quelle) {
        kopf = `<div class="kopf"><img class="figur" src="${quelle}" alt=""
          onerror="this.replaceWith(document.createTextNode('${esc(a.emoji ?? '🙂')}'))"></div>`;
      }
    }

    const zeichen = a.licht === 'gruen' ? '<span class="zeichen" style="color:#4ee29b"> ✓</span>'
      : ((a.licht === 'rot' || a.raus === 'rot') ? '<span class="zeichen" style="color:#ff8f84"> ✗</span>' : '');
    const stufe = !a.alive && a.eliminatedAtStep ? ` <span class="hinweis">(Stufe ${a.eliminatedAtStep})</span>` : '';
    const c = farbe(a.color);

    return `<div class="${klassen.join(' ')}" data-id="${a.id ?? ''}"
      style="--trikot:${c};--breite:${breite}px;--nr:${nr}"
      ${a.name ? `title="${esc(a.name)}"` : ''}>
      <div class="licht"></div>
      ${kopf}
      <svg class="torso" viewBox="0 0 100 64" aria-hidden="true" focusable="false">
        <rect x="42" y="0" width="16" height="14" rx="4" fill="#e8c9a8" opacity="0.7"/>
        <path d="M50 11 C32 13 17 25 12 42 L8 64 H92 L88 42 C83 25 68 13 50 11 Z"
              fill="${c}" stroke="rgba(255,255,255,0.22)" stroke-width="1"/>
        <path d="M8 64 L12 42 C17 25 32 13 50 11 C42 22 32 40 30 64 Z" fill="rgba(255,255,255,0.14)"/>
        <path d="M50 11 L42 24 L50 32 L58 24 Z" fill="rgba(255,255,255,0.32)"/>
      </svg>
      ${zeigeName ? `<div class="bname">${esc(a.name ?? '')}${zeichen}${stufe}</div>` : ''}
    </div>`;
  }

  /** Breite einer Büste, damit auch 32 Personen ohne Scrollen Platz haben. */
  function breiteFuer(anzahl, { max = 190, min = 74 } = {}) {
    if (anzahl <= 6) return max;
    if (anzahl <= 12) return 150;
    if (anzahl <= 20) return 118;
    if (anzahl <= 28) return 96;
    return min;
  }

  /** Avatare in Reihen aufteilen, hintere Reihe zuerst (wie eine Tribüne). */
  function reihen(avatare, anzahlReihen) {
    const n = Math.max(1, anzahlReihen);
    const proReihe = Math.ceil(avatare.length / n);
    const out = [];
    for (let i = 0; i < n; i += 1) {
      const teil = avatare.slice(i * proReihe, (i + 1) * proReihe);
      if (teil.length) out.push(teil);
    }
    return out;
  }

  function reihenAnzahl(anzahl) {
    if (anzahl <= 6) return 1;
    if (anzahl <= 14) return 2;
    return 3;
  }

  /**
   * Ganze Arena zeichnen.
   * @param {Array} avatare Liste vom Server
   * @param {object} opt { lichterAn, auftritt, scheinwerfer, konfetti, zeigeName, maxBreite }
   */
  function arena(avatare, opt = {}) {
    const liste = avatare ?? [];
    const breite = opt.breite ?? breiteFuer(liste.length, { max: opt.maxBreite ?? 190, min: opt.minBreite ?? 74 });
    const gruppen = reihen(liste, opt.reihen ?? reihenAnzahl(liste.length));
    let nr = 0;
    const klassen = ['arena'];
    if (opt.lichterAn) klassen.push('lichter-an');
    if (opt.auftritt) klassen.push('auftritt');

    return `<div class="${klassen.join(' ')}">
      ${opt.scheinwerfer ? '<div class="scheinwerfer"></div>' : ''}
      ${opt.konfetti ? konfetti() : ''}
      ${opt.kopf ?? ''}
      <div class="arena-reihen">
        ${gruppen.map((gruppe, i) => `<div class="arena-reihe" data-reihe="${gruppen.length - 1 - i}">
          ${gruppe.map((a) => buest(a, {
    breite, nr: nr++, zeigeName: opt.zeigeName !== false, phase: opt.phase ?? null,
  })).join('')}
        </div>`).join('')}
      </div>
      ${opt.fuss ?? ''}
    </div>`;
  }

  function konfetti(anzahl = 26) {
    const farbenListe = ['#e8b923', '#4ee29b', '#ff8f84', '#8a4fd6', '#f4f6ff', '#2f6fd6'];
    let html = '<div class="konfetti" aria-hidden="true">';
    for (let i = 0; i < anzahl; i += 1) {
      const links = Math.round((i / anzahl) * 100 + (i % 3) * 2);
      const dauer = (2.6 + (i % 5) * 0.45).toFixed(2);
      const verzug = ((i % 7) * 0.32).toFixed(2);
      html += `<i style="left:${links}%;background:${farbenListe[i % farbenListe.length]};
        animation-duration:${dauer}s;animation-delay:${verzug}s"></i>`;
    }
    return `${html}</div>`;
  }

  const PHASEN_TITEL = {
    lobby: 'Lobby',
    round_intro: 'Die Herausforderer',
    question: 'Frage läuft',
    locked: 'Die Antworten sind eingeloggt …',
    reveal_arena: 'Licht an!',
    reveal_answer: 'Die Auflösung',
    finale: 'Finale',
  };

  return { arena, buest, konfetti, breiteFuer, farbe, FARBEN, PHASEN_TITEL, esc };
})();
