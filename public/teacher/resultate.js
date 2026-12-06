/* Lehrerbereich - Resultate, Auswertung pro Frage und pro Lernziel, Einzelprotokoll */
(() => {
  'use strict';
  const { api, esc, download, MODUS_NAMEN, STATUS_NAMEN, JOKER_NAMEN } = WL;
  window.WLT = window.WLT || {};

  let ziel = null;
  let spielId = null;
  let spiele = [];
  let daten = null;      // Resultate
  let auswertung = null; // pro Frage / pro Lernziel
  let protokoll = null;

  WLT.resultate = {
    async zeichne(container, uebergabe) {
      ziel = container;
      if (uebergabe?.spielId) spielId = uebergabe.spielId;
      const res = await api('/spiele');
      spiele = res.spiele;
      if (!spielId && spiele.length) spielId = spiele[0].id;
      if (!spielId) {
        ziel.innerHTML = '<div class="karte"><p class="hinweis">Es gibt noch kein Spiel.</p></div>';
        return;
      }
      await lade();
      malen();
    },
  };

  async function lade() {
    protokoll = null;
    [daten, auswertung] = await Promise.all([
      api(`/spiele/${spielId}/resultate`),
      api(`/spiele/${spielId}/auswertung`),
    ]);
  }

  const proz = (q) => `${Math.round(q * 100)} %`;
  const note = (n) => (n == null ? '–' : String(n.toFixed(1)).replace('.', ','));

  function malen() {
    const g = daten.game;
    const s = daten.settings;
    ziel.innerHTML = `
      <div class="karte" style="margin-bottom:1rem">
        <div class="zeile">
          <div style="min-width:260px">
            <label for="spielWahl">Spiel</label>
            <select id="spielWahl">
              ${spiele.map((x) => `<option value="${x.id}" ${x.id === spielId ? 'selected' : ''}>
                ${esc(x.code)} · ${esc(x.setTitle ?? '')} · ${new Date(x.createdAt).toLocaleDateString('de-CH')}
                · ${esc(STATUS_NAMEN[x.status] ?? x.status)}</option>`).join('')}
            </select>
          </div>
          <span class="rechts zeile nicht-drucken">
            <button class="knopf klein" id="xlsx" type="button">Als .xlsx</button>
            <button class="knopf klein" id="csv" type="button">Als .csv</button>
            <button class="knopf klein still" id="drucken" type="button">Drucken</button>
          </span>
        </div>
        <p class="hinweis" style="margin-top:0.5rem">
          Modus ${esc(MODUS_NAMEN[g.mode] ?? g.mode)} ·
          ${s.countsForGrade ? 'zählt für die Note' : 'zählt nicht für die Note'} ·
          Joker-Abzug ${s.jokerCost} Punkte ·
          ${daten.rows.length} Spielende</p>
      </div>

      <div class="karte" style="margin-bottom:1rem">
        <h2>Resultate</h2>
        <div id="resultatTabelle"></div>
      </div>

      <div class="karte" style="margin-bottom:1rem">
        <h2>Auswertung pro Lernziel</h2>
        <p class="hinweis">Anteil richtiger Antworten über alle Fragen dieses Lernziels.
        Über 75 % grün, 50–75 % gelb, unter 50 % rot.</p>
        <div id="lernzielTabelle" style="margin-top:0.6rem"></div>
      </div>

      <div class="karte" style="margin-bottom:1rem">
        <h2>Auswertung pro Frage</h2>
        <div id="frageTabelle" style="margin-top:0.6rem"></div>
      </div>

      <div class="karte" id="protokollKarte">
        <h2>Einzelprotokoll</h2>
        <p class="hinweis">Für Elterngespräche: alle gesehenen Fragen, gewählte Antwort, Zeit und Joker.</p>
        <div id="protokollBereich" style="margin-top:0.6rem"></div>
      </div>`;

    ziel.querySelector('#spielWahl').addEventListener('change', async (e) => {
      spielId = Number(e.target.value);
      await lade();
      malen();
    });
    ziel.querySelector('#xlsx').addEventListener('click', () => download(`/spiele/${spielId}/resultate/xlsx`));
    ziel.querySelector('#csv').addEventListener('click', () => download(`/spiele/${spielId}/resultate/csv`));
    ziel.querySelector('#drucken').addEventListener('click', () => window.print());

    maleResultate();
    maleLernziele();
    maleFragen();
    maleProtokollWahl();
  }

  function maleResultate() {
    const box = ziel.querySelector('#resultatTabelle');
    if (daten.rows.length === 0) {
      box.innerHTML = '<p class="hinweis">Noch keine Teilnehmenden in diesem Spiel.</p>';
      return;
    }
    const mitNote = daten.settings.countsForGrade;
    const noten = daten.rows.map((r) => r.grade).filter((n) => n != null);
    const schnitt = noten.length ? noten.reduce((a, b) => a + b, 0) / noten.length : null;
    const genuegend = noten.filter((n) => n >= 4).length;

    box.innerHTML = `
      ${mitNote && noten.length ? `<div class="kacheln" style="margin-bottom:0.8rem">
        <div class="kachel"><div class="zahl-gross">${note(schnitt)}</div><div class="hinweis">Notenschnitt</div></div>
        <div class="kachel"><div class="zahl-gross">${genuegend}/${noten.length}</div><div class="hinweis">genügend (ab 4)</div></div>
        <div class="kachel"><div class="zahl-gross">${Math.max(...daten.rows.map((r) => r.step))}</div><div class="hinweis">höchste Stufe</div></div>
      </div>` : ''}
      <table>
        <thead><tr>
          <th>Name</th><th>Status</th><th class="zahl">Stufe</th><th class="zahl">Punkte</th>
          <th class="zahl">Abzug</th><th class="zahl">Endpunkte</th><th class="zahl">Note</th>
          <th class="zahl">Joker</th><th class="zahl">richtig / gesehen</th><th class="nicht-drucken"></th>
        </tr></thead>
        <tbody>
          ${daten.rows.map((r) => `<tr>
            <td><strong>${esc(r.name)}</strong></td>
            <td><span class="pille ${r.status === 'ausgeschieden' ? 'rot' : r.status === 'fertig' ? 'gruen' : 'gold'}">${esc(r.status)}</span></td>
            <td class="zahl">${r.step}</td>
            <td class="zahl">${r.rawPoints}</td>
            <td class="zahl">${r.deduction ? `− ${r.deduction}` : '0'}</td>
            <td class="zahl"><strong>${r.finalPoints}</strong></td>
            <td class="zahl"><strong>${mitNote ? note(r.grade) : '–'}</strong></td>
            <td class="zahl">${r.jokersUsedCount}</td>
            <td class="zahl">${r.questionsCorrect} / ${r.questionsSeen}</td>
            <td class="nicht-drucken"><button class="knopf klein still" data-prot="${r.playerId}" type="button">Protokoll</button></td>
          </tr>`).join('')}
        </tbody>
      </table>
      ${daten.rows.some((r) => r.goalFeedback?.text) ? `<details class="block" style="margin-top:0.8rem">
        <summary>Rückmeldungen pro Lernziel (wie die Lernenden sie sehen)</summary>
        <table><tbody>${daten.rows.filter((r) => r.goalFeedback?.text)
    .map((r) => `<tr><td style="width:160px"><strong>${esc(r.name)}</strong></td>
      <td class="hinweis">${esc(r.goalFeedback.text)}</td></tr>`).join('')}</tbody></table>
      </details>` : ''}`;

    box.querySelectorAll('[data-prot]').forEach((b) => b.addEventListener('click', () => zeigeProtokoll(Number(b.dataset.prot))));
  }

  function maleLernziele() {
    const box = ziel.querySelector('#lernzielTabelle');
    const rows = auswertung.lernziele ?? [];
    if (rows.length === 0) {
      box.innerHTML = '<p class="hinweis">Dieser Fragensatz hat keine Lernziele. Trage sie im Fragen-Editor ein, dann gibt es hier eine Ampel-Auswertung.</p>';
      return;
    }
    box.innerHTML = `<table>
      <thead><tr><th>Ampel</th><th>Nr.</th><th>Lernziel</th><th class="zahl">Fragen</th>
        <th class="zahl">Antworten</th><th class="zahl">richtig</th><th>Anteil</th></tr></thead>
      <tbody>${rows.map((r) => `<tr>
        <td><span class="ampel ${r.light}"></span>${r.light === 'grau' ? 'keine Daten' : ''}</td>
        <td><strong>${esc(r.goal)}</strong></td>
        <td>${esc(r.text)}</td>
        <td class="zahl">${r.questionCount}</td>
        <td class="zahl">${r.answers}</td>
        <td class="zahl">${r.correct}</td>
        <td>${r.answers === 0 ? '<span class="hinweis">noch nicht gefragt</span>' : `<div class="balken-zeile"><div class="balken-huelle">
          <div class="balken-fuell" style="width:${Math.round(r.quote * 100)}%;background:${
  { gruen: 'var(--gruen)', gelb: '#f2b705', rot: 'var(--rot)' }[r.light] ?? '#6b74a8'}"></div></div>
          <span style="width:3.4em;text-align:right">${proz(r.quote)}</span></div>`}</td>
      </tr>`).join('')}</tbody></table>
      <p class="hinweis" style="margin-top:0.6rem">Rote und gelbe Lernziele lohnt es sich zu repetieren.</p>`;
  }

  function maleFragen() {
    const box = ziel.querySelector('#frageTabelle');
    const rows = auswertung.fragen ?? [];
    if (rows.length === 0) {
      box.innerHTML = '<p class="hinweis">Es wurde noch keine Frage beantwortet.</p>';
      return;
    }
    box.innerHTML = `
      ${auswertung.schwerste ? `<p class="warnung">Schwierigste Frage: Stufe ${auswertung.schwerste.step},
        ${proz(auswertung.schwerste.quote)} richtig – «${esc(auswertung.schwerste.question)}»</p>` : ''}
      <table>
        <thead><tr><th class="zahl">Stufe</th><th>Frage</th><th>Lernziel</th><th class="zahl">gesehen</th>
          <th class="zahl">richtig</th><th>Anteil</th><th class="zahl">Zeit abgel.</th>
          <th>häufigste falsche Antwort</th><th class="zahl">Ø Sek.</th></tr></thead>
        <tbody>${rows.map((r) => `<tr>
          <td class="zahl">${r.step ?? '–'}</td>
          <td>${esc(r.question)}<br><small class="hinweis">${esc(r.source)}</small></td>
          <td>${r.learningGoal ? `<span class="pille gold">${esc(r.learningGoal)}</span>` : '–'}</td>
          <td class="zahl">${r.seen}</td>
          <td class="zahl">${r.correct}</td>
          <td><div class="balken-zeile"><div class="balken-huelle">
            <div class="balken-fuell" style="width:${Math.round(r.quote * 100)}%;background:${
  r.quote > 0.75 ? 'var(--gruen)' : r.quote >= 0.5 ? '#f2b705' : 'var(--rot)'}"></div></div>
            <span style="width:3.4em;text-align:right">${proz(r.quote)}</span></div></td>
          <td class="zahl">${r.timedOut || '–'}</td>
          <td class="hinweis">${r.topWrongAnswer ? `${esc(r.topWrongAnswer)} (${r.topWrongCount}×)` : '–'}</td>
          <td class="zahl">${r.avgSeconds || '–'}</td>
        </tr>`).join('')}</tbody></table>`;
  }

  function maleProtokollWahl() {
    const box = ziel.querySelector('#protokollBereich');
    if (daten.rows.length === 0) { box.innerHTML = '<p class="hinweis">Keine Teilnehmenden.</p>'; return; }
    box.innerHTML = `<div class="zeile nicht-drucken">
      ${daten.rows.map((r) => `<button class="knopf klein" data-prot2="${r.playerId}" type="button">${esc(r.name)}</button>`).join('')}
    </div><div id="protokollInhalt" style="margin-top:0.8rem"></div>`;
    box.querySelectorAll('[data-prot2]').forEach((b) => b.addEventListener('click', () => zeigeProtokoll(Number(b.dataset.prot2))));
    if (protokoll) maleProtokoll();
  }

  async function zeigeProtokoll(playerId) {
    const inhalt = ziel.querySelector('#protokollInhalt');
    inhalt.innerHTML = '<p class="hinweis">Lädt …</p>';
    try {
      protokoll = await api(`/spiele/${spielId}/protokoll/${playerId}`);
      maleProtokoll();
      ziel.querySelector('#protokollKarte').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) {
      inhalt.innerHTML = `<p class="fehler">${esc(err.message)}</p>`;
    }
  }

  function maleProtokoll() {
    const inhalt = ziel.querySelector('#protokollInhalt');
    if (!inhalt || !protokoll) return;
    const p = protokoll;
    const e = p.evaluation;
    inhalt.innerHTML = `
      <div class="zeile">
        <h3 style="margin:0">${esc(p.player.name)}</h3>
        <span class="pille gold">${esc(p.player.status)}</span>
        <span class="rechts nicht-drucken">
          <button class="knopf klein still" id="protCsv" type="button">Als .csv</button>
          <button class="knopf klein still" id="protDruck" type="button">Drucken</button>
        </span>
      </div>
      <div class="kacheln" style="margin:0.7rem 0">
        <div class="kachel"><div class="zahl-gross">${e.completedStep}/15</div><div class="hinweis">Stufe</div></div>
        <div class="kachel"><div class="zahl-gross">${e.finalPoints}</div><div class="hinweis">Endpunkte (nach ${e.deduction} Abzug)</div></div>
        <div class="kachel"><div class="zahl-gross">${p.settings.countsForGrade ? note(e.grade) : '–'}</div><div class="hinweis">Note</div></div>
        <div class="kachel"><div class="zahl-gross">${p.totals.correct}/${p.totals.seen}</div><div class="hinweis">richtig</div></div>
        <div class="kachel"><div class="zahl-gross">${Math.round(p.totals.seconds)} s</div><div class="hinweis">Gesamtzeit</div></div>
        <div class="kachel"><div class="zahl-gross">${p.leaves}</div><div class="hinweis">App verlassen</div></div>
      </div>
      ${e.goalFeedback?.text ? `<p class="warnung">${esc(e.goalFeedback.text)}</p>` : ''}
      <table>
        <thead><tr><th class="zahl">Nr.</th><th class="zahl">Stufe</th><th>Frage</th>
          <th>gewählte Antwort</th><th>richtige Antwort</th><th>Bewertung</th>
          <th class="zahl">Sek.</th><th>Joker</th><th>Lernziel</th></tr></thead>
        <tbody>${p.rows.map((r) => `<tr>
          <td class="zahl">${r.nr}</td>
          <td class="zahl">${r.askedStep}${r.fromFallback ? '<br><small class="hinweis">Frage aus Stufe ' + r.questionStep + '</small>' : ''}</td>
          <td>${esc(r.question)}</td>
          <td>${esc(r.chosen)}</td>
          <td>${r.correct ? '<span class="hinweis">–</span>' : esc(r.correctAnswer)}</td>
          <td>${r.correct ? '<span class="pille gruen">✓ richtig</span>'
    : r.timedOut ? '<span class="pille rot">✗ Zeit abgelaufen</span>' : '<span class="pille rot">✗ falsch</span>'}</td>
          <td class="zahl">${r.seconds ?? '–'}</td>
          <td class="hinweis">${r.jokers.map((j) => esc(JOKER_NAMEN[j] ?? j)).join(' + ') || '–'}</td>
          <td>${r.learningGoal ?? '–'}</td>
        </tr>`).join('')}</tbody>
      </table>
      ${p.rows.length === 0 ? '<p class="hinweis">Diese Person hat noch keine Frage beantwortet.</p>' : ''}`;

    inhalt.querySelector('#protCsv')?.addEventListener('click', () => download(`/spiele/${spielId}/protokoll/${p.player.id}/csv`));
    inhalt.querySelector('#protDruck')?.addEventListener('click', () => window.print());
  }
})();
