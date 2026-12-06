/* Lehrerbereich - Fragensätze und Fragen-Editor */
(() => {
  'use strict';
  const { api, esc, download } = WL;
  window.WLT = window.WLT || {};

  let saetze = [];
  let aktuellId = null;
  let aktuell = null;      // { set_title, subject, level, learning_goals, questions }
  let warnungen = [];
  let offeneFrage = null;
  let meldung = null;
  let ziel = null;

  const STUFEN = Array.from({ length: 15 }, (_, i) => i + 1);
  const blockVon = (s) => (s <= 5 ? 'A' : s <= 10 ? 'B' : 'C');
  const BLOCK_TITEL = { A: 'Block A · Grundwissen (Stufen 1–5)', B: 'Block B · Verstehen (Stufen 6–10)', C: 'Block C · Durchblick (Stufen 11–15)' };

  WLT.saetze = {
    async zeichne(container, uebergabe) {
      ziel = container;
      if (uebergabe?.set) {   // aus der Generierung übernommen
        aktuell = uebergabe.set;
        aktuellId = null;
        warnungen = uebergabe.warnungen ?? [];
        meldung = { art: 'erfolg', text: 'Fragen übernommen. Bitte prüfen und dann speichern.' };
      }
      await ladeListe();
      malen();
    },
  };

  async function ladeListe() {
    const res = await api('/saetze');
    saetze = res.saetze;
    if (aktuellId == null && !aktuell && saetze.length) await ladeSatz(saetze[0].id);
  }

  async function ladeSatz(id) {
    const res = await api(`/saetze/${id}`);
    aktuellId = id;
    warnungen = res.warnungen ?? [];
    aktuell = {
      set_title: res.set.set_title,
      subject: res.set.subject ?? '',
      level: res.set.level ?? '',
      learning_goals: res.set.learning_goals ?? [],
      questions: res.set.questions.map((q) => ({
        id: q.id, step: q.step, block: q.block ?? blockVon(q.step), question: q.question,
        answers: q.answers, explanation: q.explanation ?? '', hint: q.hint ?? '',
        learning_goal: q.learning_goal ?? null, source: q.source ?? '',
      })),
    };
    offeneFrage = null;
  }

  // ---------------- Zeichnen ----------------

  function malen() {
    ziel.innerHTML = `
      <div class="zwei">
        <div class="karte">
          <h2>Fragensätze</h2>
          <div class="liste" id="satzListe">
            ${saetze.map((s) => `<button class="liste-eintrag" data-id="${s.id}"
              aria-current="${s.id === aktuellId}" type="button">
              <strong>${esc(s.title)}</strong>
              <small>${s.questionCount} Fragen · ${esc(s.level || '')} ${s.subject ? `· ${esc(s.subject)}` : ''}</small>
            </button>`).join('') || '<p class="hinweis">Noch kein Fragensatz vorhanden.</p>'}
          </div>
          <div class="zeile" style="margin-top:0.9rem">
            <button class="knopf klein" id="neuerSatz" type="button">Neu, leer</button>
            <button class="knopf klein" id="importKnopf" type="button">JSON importieren</button>
          </div>
          <div id="importBereich"></div>
        </div>
        <div id="editorBereich"></div>
      </div>`;

    ziel.querySelectorAll('#satzListe .liste-eintrag').forEach((b) => b.addEventListener('click', async () => {
      await ladeSatz(Number(b.dataset.id));
      meldung = null;
      malen();
    }));
    ziel.querySelector('#neuerSatz').addEventListener('click', () => {
      aktuellId = null;
      aktuell = { set_title: 'Neuer Fragensatz', subject: 'Geschichte', level: '2. Sek E', learning_goals: [], questions: [] };
      warnungen = [];
      meldung = null;
      malen();
    });
    ziel.querySelector('#importKnopf').addEventListener('click', zeigeImport);
    maleEditor();
  }

  function zeigeImport() {
    const box = ziel.querySelector('#importBereich');
    box.innerHTML = `
      <div style="margin-top:0.8rem">
        <label for="importText">JSON einfügen (oder Datei wählen)</label>
        <textarea id="importText" placeholder='{ "set_title": … }'></textarea>
        <div class="zeile" style="margin-top:0.5rem">
          <input type="file" id="importDatei" accept=".json" style="min-height:0;padding:0.3em">
          <button class="knopf klein voll" id="importPruefen" type="button">Prüfen und übernehmen</button>
        </div>
        <div id="importMeldung" style="margin-top:0.5rem"></div>
      </div>`;
    const textfeld = box.querySelector('#importText');
    box.querySelector('#importDatei').addEventListener('change', async (e) => {
      const datei = e.target.files?.[0];
      if (datei) textfeld.value = await datei.text();
    });
    box.querySelector('#importPruefen').addEventListener('click', async () => {
      const m = box.querySelector('#importMeldung');
      try {
        const res = await api('/importieren', { method: 'POST', body: { text: textfeld.value } });
        aktuellId = null;
        aktuell = res.set;
        warnungen = res.warnungen ?? [];
        meldung = { art: 'erfolg', text: 'JSON ist gültig. Bitte prüfen und speichern.' };
        malen();
      } catch (err) {
        m.innerHTML = `<p class="fehler">${esc(err.message)}</p>`;
      }
    });
  }

  function maleEditor() {
    const box = ziel.querySelector('#editorBereich');
    if (!aktuell) {
      box.innerHTML = '<div class="karte"><p class="hinweis">Wähle links einen Fragensatz oder erstelle einen neuen.</p></div>';
      return;
    }
    const proStufe = {};
    for (const q of aktuell.questions) proStufe[q.step] = (proStufe[q.step] ?? 0) + 1;
    const zuWenig = STUFEN.filter((s) => (proStufe[s] ?? 0) < 3);

    box.innerHTML = `
      <div class="karte" style="margin-bottom:1rem">
        <div class="zeile">
          <h2 style="margin:0">Fragensatz bearbeiten</h2>
          <span class="rechts zeile">
            ${aktuellId ? `<button class="knopf klein still" id="exportieren" type="button">Als JSON exportieren</button>` : ''}
            ${aktuellId ? `<button class="knopf klein gefahr" id="satzWeg" type="button">Löschen</button>` : ''}
            <button class="knopf klein voll" id="speichern" type="button">Speichern</button>
          </span>
        </div>
        <div id="satzMeldung">${meldung ? `<p class="${meldung.art === 'erfolg' ? 'erfolg' : 'fehler'}">${esc(meldung.text)}</p>` : ''}</div>
        <div class="zeile" style="margin-top:0.6rem; align-items:flex-end">
          <div class="wachsen"><label for="satzTitel">Titel</label>
            <input id="satzTitel" type="text" value="${esc(aktuell.set_title)}"></div>
          <div style="width:150px"><label for="satzFach">Fach</label>
            <input id="satzFach" type="text" value="${esc(aktuell.subject)}"></div>
          <div style="width:140px"><label for="satzStufe">Klasse</label>
            <input id="satzStufe" type="text" value="${esc(aktuell.level)}"></div>
        </div>

        <details class="block" style="margin-top:0.9rem">
          <summary>Lernziele (${aktuell.learning_goals.length})</summary>
          <div id="lernzielListe" style="margin-top:0.6rem"></div>
          <button class="knopf klein" id="lernzielNeu" type="button" style="margin-top:0.5rem">Lernziel hinzufügen</button>
        </details>

        <div class="kacheln" style="margin-top:0.9rem">
          <div class="kachel"><div class="zahl-gross">${aktuell.questions.length}</div><div class="hinweis">Fragen</div></div>
          <div class="kachel"><div class="zahl-gross">${zuWenig.length === 0 ? '✓' : zuWenig.length}</div>
            <div class="hinweis">${zuWenig.length === 0 ? 'Alle Stufen haben mind. 3 Fragen' : 'Stufen mit weniger als 3 Fragen'}</div></div>
          <div class="kachel"><div class="zahl-gross">${aktuell.learning_goals.length}</div><div class="hinweis">Lernziele</div></div>
        </div>
        ${zuWenig.length ? `<p class="warnung" style="margin-top:0.7rem">Zu wenige Fragen auf Stufe
          ${zuWenig.join(', ')}. Mindestens 3 pro Stufe sind empfohlen, damit es Ersatzfragen gibt.</p>` : ''}
        ${warnungen.length ? `<details class="block" style="margin-top:0.7rem"><summary>${warnungen.length} Hinweise aus der Prüfung</summary>
          <ul class="hinweis">${warnungen.map((w) => `<li>${esc(w)}</li>`).join('')}</ul></details>` : ''}
      </div>

      <div id="fragenListe"></div>
      <button class="knopf" id="frageNeu" type="button" style="margin-top:0.6rem">Frage von Hand hinzufügen</button>`;

    bindeKopf(box);
    maleLernziele();
    maleFragen();
  }

  function bindeKopf(box) {
    box.querySelector('#satzTitel').addEventListener('input', (e) => { aktuell.set_title = e.target.value; });
    box.querySelector('#satzFach').addEventListener('input', (e) => { aktuell.subject = e.target.value; });
    box.querySelector('#satzStufe').addEventListener('input', (e) => { aktuell.level = e.target.value; });
    box.querySelector('#speichern').addEventListener('click', speichern);
    box.querySelector('#frageNeu').addEventListener('click', () => {
      const neu = {
        id: `q-neu-${Date.now()}`, step: 1, block: 'A', question: '',
        answers: [{ text: '', correct: true }, { text: '', correct: false },
          { text: '', correct: false }, { text: '', correct: false }],
        explanation: '', hint: '', learning_goal: null, source: '',
      };
      aktuell.questions.unshift(neu);
      offeneFrage = neu.id;
      maleEditor();
    });
    box.querySelector('#lernzielNeu')?.addEventListener('click', () => {
      aktuell.learning_goals.push({ id: '', text: '' });
      maleEditor();
      box.querySelector('details.block')?.setAttribute('open', '');
    });
    box.querySelector('#exportieren')?.addEventListener('click', () => download(`/saetze/${aktuellId}/export`));
    box.querySelector('#satzWeg')?.addEventListener('click', async () => {
      if (!confirm(`Fragensatz «${aktuell.set_title}» wirklich löschen?`)) return;
      await api(`/saetze/${aktuellId}`, { method: 'DELETE' });
      aktuellId = null; aktuell = null;
      await ladeListe();
      malen();
    });
  }

  function maleLernziele() {
    const box = ziel.querySelector('#lernzielListe');
    if (!box) return;
    box.innerHTML = aktuell.learning_goals.map((g, i) => `
      <div class="zeile" style="margin-bottom:0.4rem">
        <input type="text" value="${esc(g.id)}" data-lz="${i}" data-feld="id" placeholder="2.3" style="width:90px">
        <input type="text" value="${esc(g.text)}" data-lz="${i}" data-feld="text" class="wachsen"
          placeholder="begründen, warum …">
        <button class="knopf klein gefahr" data-lzweg="${i}" type="button">weg</button>
      </div>`).join('') || '<p class="hinweis">Noch keine Lernziele. Ohne Lernziele gibt es keine Auswertung pro Lernziel.</p>';

    box.querySelectorAll('input[data-lz]').forEach((inp) => inp.addEventListener('input', () => {
      aktuell.learning_goals[Number(inp.dataset.lz)][inp.dataset.feld] = inp.value;
    }));
    box.querySelectorAll('button[data-lzweg]').forEach((b) => b.addEventListener('click', () => {
      aktuell.learning_goals.splice(Number(b.dataset.lzweg), 1);
      maleEditor();
    }));
  }

  function maleFragen() {
    const box = ziel.querySelector('#fragenListe');
    if (!box) return;
    const sortiert = [...aktuell.questions].sort((a, b) => a.step - b.step);
    let html = '';
    let letzterBlock = null;
    let letzteStufe = null;
    for (const q of sortiert) {
      const block = blockVon(q.step);
      if (block !== letzterBlock) {
        html += `<div class="gruppen-kopf">${BLOCK_TITEL[block]}</div>`;
        letzterBlock = block;
        letzteStufe = null;
      }
      if (q.step !== letzteStufe) {
        const anzahl = aktuell.questions.filter((x) => x.step === q.step).length;
        html += `<div class="hinweis" style="margin:0.5rem 0 0.3rem">Stufe ${q.step} · ${anzahl} Frage(n)${anzahl < 3 ? ' · zu wenig' : ''}</div>`;
        letzteStufe = q.step;
      }
      html += frageKarte(q);
    }
    box.innerHTML = html || '<p class="hinweis">Noch keine Fragen.</p>';
    bindeFragen(box);
  }

  function frageKarte(q) {
    const offen = offeneFrage === q.id;
    const richtig = q.answers.findIndex((a) => a.correct);
    if (!offen) {
      return `<div class="frage-karte" data-q="${esc(q.id)}">
        <div class="frage-kopf" data-auf="${esc(q.id)}">
          <span class="stufen-marke">Stufe ${q.step}</span>
          <span class="wachsen">${esc(q.question || '(noch keine Frage)')}</span>
          ${q.learning_goal ? `<span class="pille gold">${esc(q.learning_goal)}</span>` : '<span class="pille grau">kein Lernziel</span>'}
          <span class="hinweis">bearbeiten ▾</span>
        </div>
      </div>`;
    }
    return `<div class="frage-karte offen" data-q="${esc(q.id)}">
      <div class="frage-kopf" data-auf="${esc(q.id)}">
        <span class="stufen-marke">Stufe ${q.step}</span>
        <span class="wachsen"><strong>Frage bearbeiten</strong></span>
        <span class="hinweis">zuklappen ▴</span>
      </div>
      <div style="margin-top:0.7rem">
        <label>Frage</label>
        <textarea data-feld="question" data-q="${esc(q.id)}" style="min-height:64px">${esc(q.question)}</textarea>

        <label style="margin-top:0.6rem">Antworten (die richtige auswählen)</label>
        ${q.answers.map((a, i) => `<div class="antwort-zeile">
          <input type="radio" name="richtig-${esc(q.id)}" data-richtig="${i}" data-q="${esc(q.id)}"
            ${i === richtig ? 'checked' : ''} aria-label="Antwort ${'ABCD'[i]} ist richtig">
          <input type="text" value="${esc(a.text)}" data-antwort="${i}" data-q="${esc(q.id)}"
            placeholder="Antwort ${'ABCD'[i]}">
        </div>`).join('')}

        <div class="zeile" style="margin-top:0.6rem; align-items:flex-end">
          <div style="width:110px"><label>Stufe</label>
            <select data-feld="step" data-q="${esc(q.id)}">
              ${STUFEN.map((s) => `<option value="${s}" ${s === q.step ? 'selected' : ''}>${s}</option>`).join('')}
            </select></div>
          <div style="width:180px"><label>Lernziel</label>
            <select data-feld="learning_goal" data-q="${esc(q.id)}">
              <option value="">– keines –</option>
              ${aktuell.learning_goals.map((g) => `<option value="${esc(g.id)}" ${g.id === q.learning_goal ? 'selected' : ''}>${esc(g.id)}</option>`).join('')}
            </select></div>
          <div class="wachsen"><label>Quelle</label>
            <input type="text" value="${esc(q.source)}" data-feld="source" data-q="${esc(q.id)}"
              placeholder="PowerPoint, Folie 14"></div>
        </div>

        <label style="margin-top:0.6rem">Erklärung (1–2 Sätze für die Lernenden)</label>
        <textarea data-feld="explanation" data-q="${esc(q.id)}" style="min-height:54px">${esc(q.explanation)}</textarea>

        <label style="margin-top:0.6rem">Hinweis für den Heft-Joker (verrät die Lösung nicht)</label>
        <input type="text" value="${esc(q.hint)}" data-feld="hint" data-q="${esc(q.id)}">

        <div class="zeile" style="margin-top:0.8rem">
          <button class="knopf klein" data-dup="${esc(q.id)}" type="button">Duplizieren</button>
          <button class="knopf klein" data-regen="${esc(q.id)}" type="button">Neu generieren</button>
          <button class="knopf klein gefahr rechts" data-weg="${esc(q.id)}" type="button">Frage löschen</button>
        </div>
        <div data-regmeldung="${esc(q.id)}"></div>
      </div>
    </div>`;
  }

  function bindeFragen(box) {
    box.querySelectorAll('[data-auf]').forEach((el) => el.addEventListener('click', () => {
      const id = el.dataset.auf;
      offeneFrage = offeneFrage === id ? null : id;
      maleFragen();
    }));

    const finde = (id) => aktuell.questions.find((q) => q.id === id);

    box.querySelectorAll('[data-feld]').forEach((el) => el.addEventListener('input', () => {
      const q = finde(el.dataset.q);
      if (!q) return;
      const feld = el.dataset.feld;
      if (feld === 'step') { q.step = Number(el.value); q.block = blockVon(q.step); maleEditor(); return; }
      if (feld === 'learning_goal') { q.learning_goal = el.value || null; return; }
      q[feld] = el.value;
    }));

    box.querySelectorAll('[data-antwort]').forEach((el) => el.addEventListener('input', () => {
      const q = finde(el.dataset.q);
      if (q) q.answers[Number(el.dataset.antwort)].text = el.value;
    }));

    box.querySelectorAll('[data-richtig]').forEach((el) => el.addEventListener('change', () => {
      const q = finde(el.dataset.q);
      if (!q) return;
      const idx = Number(el.dataset.richtig);
      q.answers = q.answers.map((a, i) => ({ ...a, correct: i === idx }));
    }));

    box.querySelectorAll('[data-weg]').forEach((el) => el.addEventListener('click', () => {
      if (!confirm('Diese Frage löschen?')) return;
      aktuell.questions = aktuell.questions.filter((q) => q.id !== el.dataset.weg);
      offeneFrage = null;
      maleEditor();
    }));

    box.querySelectorAll('[data-dup]').forEach((el) => el.addEventListener('click', () => {
      const q = finde(el.dataset.dup);
      if (!q) return;
      const kopie = JSON.parse(JSON.stringify(q));
      kopie.id = `q-kopie-${Date.now()}`;
      aktuell.questions.push(kopie);
      offeneFrage = kopie.id;
      maleEditor();
    }));

    box.querySelectorAll('[data-regen]').forEach((el) => el.addEventListener('click', async () => {
      const q = finde(el.dataset.regen);
      const m = box.querySelector(`[data-regmeldung="${CSS.escape(el.dataset.regen)}"]`);
      if (!q || !m) return;
      if (!WLT.info?.apiKeyVorhanden) {
        m.innerHTML = '<p class="warnung">Dafür braucht es einen ANTHROPIC_API_KEY in der Datei .env. Ohne Schlüssel die Frage von Hand anpassen.</p>';
        return;
      }
      m.innerHTML = '<p class="hinweis">Neue Frage wird erzeugt …</p>';
      try {
        const { dokumente } = await api('/dokumente');
        if (dokumente.length === 0) {
          m.innerHTML = '<p class="warnung">Es sind keine Unterlagen hochgeladen. Lade zuerst im Bereich «Unterlagen» eine Datei hoch.</p>';
          return;
        }
        const res = await api('/frage-neu', {
          method: 'POST',
          body: {
            frage: q, dokumentIds: dokumente.map((d) => d.id),
            fach: aktuell.subject, stufe: aktuell.level, lernziele: aktuell.learning_goals,
          },
        });
        Object.assign(q, res.frage, { id: q.id, step: q.step });
        maleEditor();
      } catch (err) {
        m.innerHTML = `<p class="fehler">${esc(err.message)}</p>`;
      }
    }));
  }

  // ---------------- Speichern ----------------

  async function speichern() {
    const m = ziel.querySelector('#satzMeldung');
    const nutzlast = {
      set_title: aktuell.set_title,
      subject: aktuell.subject,
      level: aktuell.level,
      learning_goals: aktuell.learning_goals.filter((g) => g.id && g.text),
      questions: aktuell.questions.map((q) => ({
        id: q.id, step: q.step, block: blockVon(q.step), question: q.question,
        answers: q.answers, explanation: q.explanation, hint: q.hint,
        learning_goal: q.learning_goal, source: q.source,
      })),
    };
    m.innerHTML = '<p class="hinweis">Wird gespeichert …</p>';
    try {
      if (aktuellId) {
        const res = await api(`/saetze/${aktuellId}`, { method: 'PUT', body: { set: nutzlast } });
        warnungen = res.warnungen ?? [];
      } else {
        const res = await api('/saetze', { method: 'POST', body: { json: nutzlast } });
        aktuellId = res.setId;
        warnungen = res.warnungen ?? [];
      }
      meldung = { art: 'erfolg', text: 'Gespeichert.' };
      await ladeListe();
      await ladeSatz(aktuellId);
      malen();
    } catch (err) {
      m.innerHTML = `<p class="fehler">${esc(err.message)}</p>`;
    }
  }
})();
