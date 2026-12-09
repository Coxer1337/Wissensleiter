/* Lehrerbereich - Unterlagen hochladen, Text prüfen, Fragen erzeugen */
(() => {
  'use strict';
  const { api, esc } = WL;
  window.WLT = window.WLT || {};

  let dokumente = [];
  let gewaehlt = new Set();
  let ziel = null;
  let vorschauId = null;
  let promptText = null;
  let laeuft = false;
  let titel = '';            // Pflichtfeld, aus dem Dateinamen vorbelegt

  WLT.unterlagen = {
    async zeichne(container) {
      ziel = container;
      await lade();
      malen();
    },
  };

  async function lade() {
    const res = await api('/dokumente');
    dokumente = res.dokumente;
    if (gewaehlt.size === 0) dokumente.forEach((d) => gewaehlt.add(d.id));
  }

  /**
   * Titelvorschlag aus einem Dateinamen: Endung weg, Unterstriche zu Leerzeichen,
   * führende Nummerierung weg. «03_Erster-Weltkrieg_Kap1.pptx» -> «Erster-Weltkrieg Kap1».
   */
  function titelAusDateiname(name) {
    return String(name ?? '')
      .replace(/\.[a-z0-9]+$/i, '')
      .replace(/[_]+/g, ' ')
      .replace(/^\s*\d+[\s.\-)]+/, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
  }

  function lernzieleAusAuswahl() {
    const map = new Map();
    for (const d of dokumente) {
      if (!gewaehlt.has(d.id)) continue;
      for (const g of d.learningGoals ?? []) if (!map.has(g.id)) map.set(g.id, g.text);
    }
    return [...map.entries()].map(([id, text]) => ({ id, text }));
  }

  function zeichenAnzahl() {
    return dokumente.filter((d) => gewaehlt.has(d.id)).reduce((s, d) => s + d.chars, 0);
  }

  function malen() {
    const lz = lernzieleAusAuswahl();
    const zeichen = zeichenAnzahl();
    ziel.innerHTML = `
      <div class="spalten">
        <div class="karte">
          <h2>1 · Unterlagen hochladen</h2>
          <p class="hinweis">Möglich sind <strong>.pptx</strong> (Folientexte und Sprechernotizen),
          <strong>.docx</strong>, <strong>.pdf</strong>, <strong>.txt</strong> und <strong>.md</strong>.
          Die Dateien werden nur ausgelesen und nicht aufbewahrt.</p>
          <div class="zeile" style="margin-top:0.7rem">
            <input type="file" id="dateien" multiple accept=".pptx,.docx,.pdf,.txt,.md" style="min-height:0;padding:0.3em">
            <button class="knopf klein voll" id="hochladen" type="button">Hochladen und Text auslesen</button>
          </div>
          <div id="uploadMeldung" style="margin-top:0.6rem"></div>
        </div>

        <div class="karte">
          <div class="zeile"><h2 style="margin:0">2 · Ausgelesene Unterlagen</h2>
            <span class="rechts hinweis">${zeichen.toLocaleString('de-CH')} Zeichen ausgewählt</span></div>
          ${dokumente.length === 0 ? '<p class="hinweis">Noch keine Unterlagen. Lade oben eine Datei hoch.</p>' : ''}
          <div class="liste" style="margin-top:0.6rem">
            ${dokumente.map((d) => `
              <div class="liste-eintrag" style="cursor:default">
                <div class="zeile">
                  <input type="checkbox" data-dok="${d.id}" ${gewaehlt.has(d.id) ? 'checked' : ''}
                    aria-label="${esc(d.filename)} verwenden">
                  <strong class="wachsen">${esc(d.filename)}</strong>
                  <span class="pille grau">${esc(d.kind)}</span>
                  <button class="knopf klein still" data-vorschau="${d.id}" type="button">Vorschau</button>
                  <button class="knopf klein gefahr" data-dokweg="${d.id}" type="button">weg</button>
                </div>
                <small>${d.chars.toLocaleString('de-CH')} Zeichen
                  ${d.learningGoals?.length ? `· ${d.learningGoals.length} Lernziele erkannt` : ''}</small>
              </div>`).join('')}
          </div>
          <div id="vorschauBereich" style="margin-top:0.8rem"></div>
        </div>

        ${lz.length ? `<div class="karte">
          <h2>Erkannte Lernziele</h2>
          <table><tbody>${lz.map((g) => `<tr><td style="width:70px"><strong>${esc(g.id)}</strong></td>
            <td>${esc(g.text)}</td></tr>`).join('')}</tbody></table>
          <p class="hinweis" style="margin-top:0.5rem">Diese Lernziele werden den Fragen zugeordnet.
          Im Fragen-Editor kannst du sie danach noch ändern.</p>
        </div>` : ''}

        <div class="karte">
          <h2>3 · Fragen erzeugen</h2>
          <div class="zeile" style="align-items:flex-end">
            <div class="wachsen"><label for="genTitel">Titel des Fragensatzes <span style="color:var(--gold)">*</span></label>
              <input id="genTitel" type="text" required value="${esc(titel)}"
                placeholder="z. B. Erster Weltkrieg – Kapitel 1 und 2"></div>
            <div style="width:150px"><label for="genFach">Fach</label>
              <input id="genFach" type="text" value="Geschichte"></div>
            <div style="width:140px"><label for="genStufe">Klasse</label>
              <input id="genStufe" type="text" value="2. Sek E"></div>
            <div style="width:130px"><label for="genProStufe">Fragen pro Stufe</label>
              <input id="genProStufe" type="number" min="1" max="6" value="3"></div>
          </div>

          <div class="zeile" style="margin-top:0.9rem">
            <button class="knopf voll" id="wegA" type="button" ${WLT.info?.apiKeyVorhanden ? '' : 'disabled'}>
              Weg A: automatisch erzeugen</button>
            <button class="knopf" id="wegB" type="button">Weg B: Prompt zum Kopieren</button>
          </div>
          ${WLT.info?.apiKeyVorhanden
    ? `<p class="hinweis" style="margin-top:0.5rem">Weg A nutzt das Modell ${esc(WLT.info.modell)}.
        Bei langen Unterlagen dauert das ein bis zwei Minuten.</p>`
    : `<p class="warnung" style="margin-top:0.5rem">Kein ANTHROPIC_API_KEY in der Datei .env gefunden –
        Weg A ist deshalb nicht möglich. Weg B funktioniert ohne Schlüssel.</p>`}
          <div id="genMeldung" style="margin-top:0.8rem"></div>
          <div id="promptBereich"></div>
        </div>
      </div>`;

    binde();
    if (promptText) zeigePrompt();
    if (vorschauId) zeigeVorschau(vorschauId);
  }

  function binde() {
    ziel.querySelector('#hochladen').addEventListener('click', hochladen);
    ziel.querySelectorAll('[data-dok]').forEach((cb) => cb.addEventListener('change', () => {
      const id = Number(cb.dataset.dok);
      if (cb.checked) gewaehlt.add(id); else gewaehlt.delete(id);
      malen();
    }));
    ziel.querySelectorAll('[data-vorschau]').forEach((b) => b.addEventListener('click', () => {
      vorschauId = vorschauId === Number(b.dataset.vorschau) ? null : Number(b.dataset.vorschau);
      malen();
    }));
    ziel.querySelectorAll('[data-dokweg]').forEach((b) => b.addEventListener('click', async () => {
      await api(`/dokumente/${b.dataset.dokweg}`, { method: 'DELETE' });
      gewaehlt.delete(Number(b.dataset.dokweg));
      await lade();
      malen();
    }));
    ziel.querySelector('#genTitel').addEventListener('input', (e) => { titel = e.target.value; });
    ziel.querySelector('#wegA').addEventListener('click', wegA);
    ziel.querySelector('#wegB').addEventListener('click', wegB);
  }

  async function hochladen() {
    const feld = ziel.querySelector('#dateien');
    const meldung = ziel.querySelector('#uploadMeldung');
    if (!feld.files?.length) { meldung.innerHTML = '<p class="warnung">Bitte zuerst Dateien auswählen.</p>'; return; }
    const fd = new FormData();
    [...feld.files].forEach((f) => fd.append('dateien', f));
    meldung.innerHTML = '<p class="hinweis">Wird ausgelesen …</p>';
    try {
      const res = await api('/upload', { method: 'POST', body: fd });
      await lade();
      res.dokumente.forEach((d) => gewaehlt.add(d.id));
      // Titel aus dem ersten Dateinamen vorschlagen, solange keiner eingetippt ist.
      if (!titel.trim() && res.dokumente.length) titel = titelAusDateiname(res.dokumente[0].filename);
      malen();
      const box = ziel.querySelector('#uploadMeldung');
      box.innerHTML = `<p class="erfolg">${res.dokumente.length} Datei(en) ausgelesen.</p>
        ${res.fehler.length ? `<p class="fehler">${res.fehler.map(esc).join('\n')}</p>` : ''}`;
    } catch (err) {
      meldung.innerHTML = `<p class="fehler">${esc(err.message)}</p>`;
    }
  }

  async function zeigeVorschau(id) {
    const box = ziel.querySelector('#vorschauBereich');
    box.innerHTML = '<p class="hinweis">Lädt …</p>';
    try {
      const { dokument } = await api(`/dokumente/${id}`);
      box.innerHTML = `
        <details class="block" open>
          <summary>Vorschau: ${esc(dokument.filename)} (${dokument.chunks.length} Abschnitte)</summary>
          ${dokument.chunks.slice(0, 40).map((c) => `
            <div style="margin-top:0.6rem">
              <div class="pille gold">${esc(c.source)}</div>
              <p class="hinweis mono" style="white-space:pre-wrap">${esc(c.text.slice(0, 700))}${c.text.length > 700 ? ' …' : ''}</p>
            </div>`).join('')}
          ${dokument.chunks.length > 40 ? `<p class="hinweis">… und ${dokument.chunks.length - 40} weitere Abschnitte.</p>` : ''}
        </details>`;
    } catch (err) {
      box.innerHTML = `<p class="fehler">${esc(err.message)}</p>`;
    }
  }

  /** Prüft das Pflichtfeld «Titel». Gibt eine Meldung zurück oder null. */
  function titelFehlt() {
    const wert = (ziel.querySelector('#genTitel')?.value ?? '').trim();
    if (wert.length >= 3) return null;
    ziel.querySelector('#genTitel')?.focus();
    return 'Bitte zuerst einen Titel für den Fragensatz eingeben – er steht später im Lehrerbereich und im Prompt.';
  }

  function parameter() {
    return {
      dokumentIds: [...gewaehlt],
      titel: ziel.querySelector('#genTitel').value.trim(),
      fach: ziel.querySelector('#genFach').value,
      stufe: ziel.querySelector('#genStufe').value,
      proStufe: Number(ziel.querySelector('#genProStufe').value) || 3,
      lernziele: lernzieleAusAuswahl(),
    };
  }

  async function wegA() {
    if (laeuft) return;
    const meldung = ziel.querySelector('#genMeldung');
    if (gewaehlt.size === 0) { meldung.innerHTML = '<p class="warnung">Bitte mindestens eine Unterlage auswählen.</p>'; return; }
    const fehlt = titelFehlt();
    if (fehlt) { meldung.innerHTML = `<p class="warnung">${esc(fehlt)}</p>`; return; }
    laeuft = true;
    ziel.querySelector('#wegA').disabled = true;
    meldung.innerHTML = '<p class="hinweis">Die Fragen werden erzeugt. Das kann ein bis zwei Minuten dauern – bitte das Fenster offen lassen.</p>';
    try {
      const res = await api('/generieren', { method: 'POST', body: parameter() });
      WLT.wechsle('saetze', { set: res.set, warnungen: res.warnungen });
    } catch (err) {
      meldung.innerHTML = `<p class="fehler">${esc(err.message)}</p>`;
    } finally {
      laeuft = false;
      const k = ziel.querySelector('#wegA');
      if (k) k.disabled = false;
    }
  }

  async function wegB() {
    const meldung = ziel.querySelector('#genMeldung');
    if (gewaehlt.size === 0) { meldung.innerHTML = '<p class="warnung">Bitte mindestens eine Unterlage auswählen.</p>'; return; }
    const fehlt = titelFehlt();
    if (fehlt) { meldung.innerHTML = `<p class="warnung">${esc(fehlt)}</p>`; return; }
    meldung.innerHTML = '<p class="hinweis">Prompt wird zusammengestellt …</p>';
    try {
      const res = await api('/prompt', { method: 'POST', body: parameter() });
      promptText = res.prompt;
      meldung.innerHTML = '';
      zeigePrompt();
    } catch (err) {
      meldung.innerHTML = `<p class="fehler">${esc(err.message)}</p>`;
    }
  }

  function zeigePrompt() {
    const box = ziel.querySelector('#promptBereich');
    box.innerHTML = `
      <details class="block" open style="margin-top:0.8rem">
        <summary>Weg B · Schritt 1: Prompt kopieren (${promptText.length.toLocaleString('de-CH')} Zeichen)</summary>
        <p class="hinweis">Kopieren, bei Claude einfügen, Antwort abwarten – und die Antwort unten wieder einfügen.</p>
        <textarea id="promptFeld" readonly style="min-height:180px">${esc(promptText)}</textarea>
        <div class="zeile" style="margin-top:0.5rem">
          <button class="knopf klein voll" id="kopieren" type="button">In die Zwischenablage kopieren</button>
          <span id="kopierMeldung" class="hinweis"></span>
        </div>
      </details>
      <details class="block" open>
        <summary>Weg B · Schritt 2: Antwort von Claude einfügen</summary>
        <label for="antwortFeld">JSON-Antwort</label>
        <textarea id="antwortFeld" placeholder='{ "set_title": … }'></textarea>
        <div class="zeile" style="margin-top:0.5rem">
          <button class="knopf klein voll" id="antwortPruefen" type="button">Prüfen und in den Editor übernehmen</button>
        </div>
        <div id="antwortMeldung" style="margin-top:0.5rem"></div>
      </details>`;

    box.querySelector('#kopieren').addEventListener('click', async () => {
      const m = box.querySelector('#kopierMeldung');
      try {
        await navigator.clipboard.writeText(promptText);
        m.textContent = 'Kopiert.';
      } catch {
        const feld = box.querySelector('#promptFeld');
        feld.select();
        m.textContent = 'Bitte mit Ctrl+C kopieren.';
      }
    });

    box.querySelector('#antwortPruefen').addEventListener('click', async () => {
      const m = box.querySelector('#antwortMeldung');
      const text = box.querySelector('#antwortFeld').value;
      if (!text.trim()) { m.innerHTML = '<p class="warnung">Bitte die Antwort einfügen.</p>'; return; }
      m.innerHTML = '<p class="hinweis">Wird geprüft …</p>';
      try {
        const res = await api('/importieren', { method: 'POST', body: { text } });
        WLT.wechsle('saetze', { set: res.set, warnungen: res.warnungen });
      } catch (err) {
        m.innerHTML = `<p class="fehler">${esc(err.message)}</p>`;
      }
    });
  }
})();
