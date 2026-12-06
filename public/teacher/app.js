/* Lehrerbereich - Gerüst und Navigation */
(() => {
  'use strict';
  const { api, esc, anmeldeFormular, token, loescheToken } = WL;

  const buehne = document.getElementById('buehne');
  const reiterLeiste = document.getElementById('reiter');
  const kopfInfo = document.getElementById('kopfInfo');
  const abmeldenKnopf = document.getElementById('abmelden');

  const BEREICHE = [
    { id: 'spiel', titel: 'Spiel', modul: () => WLT.spiel },
    { id: 'saetze', titel: 'Fragensätze', modul: () => WLT.saetze },
    { id: 'unterlagen', titel: 'Unterlagen & Fragen erzeugen', modul: () => WLT.unterlagen },
    { id: 'resultate', titel: 'Resultate & Auswertung', modul: () => WLT.resultate },
    { id: 'daten', titel: 'Daten', modul: () => datenBereich },
  ];

  const zustand = { bereich: 'spiel', info: null };
  window.WLT = window.WLT || {};
  WLT.zustand = zustand;
  WLT.wechsle = (id, daten) => { zustand.bereich = id; zustand.uebergabe = daten; zeichne(); };

  async function start() {
    if (!token()) {
      reiterLeiste.hidden = true;
      abmeldenKnopf.hidden = true;
      anmeldeFormular(buehne, start);
      return;
    }
    try {
      zustand.info = await api('/info');
      WLT.info = zustand.info;
    } catch (err) {
      if (err.unauth) return start();
      buehne.innerHTML = `<p class="fehler">${esc(err.message)}</p>`;
      return;
    }
    abmeldenKnopf.hidden = false;
    kopfInfo.innerHTML = `Handys: <strong>${esc(zustand.info.joinUrl)}</strong>
      · Fragengenerierung: ${zustand.info.apiKeyVorhanden
    ? `automatisch (${esc(zustand.info.modell)})`
    : 'Weg B – Prompt kopieren'}`;
    zeichneReiter();
    zeichne();
  }

  function zeichneReiter() {
    reiterLeiste.hidden = false;
    reiterLeiste.innerHTML = BEREICHE.map((b) => `
      <button role="tab" id="reiter-${b.id}" data-id="${b.id}"
        aria-selected="${b.id === zustand.bereich}" type="button">${esc(b.titel)}</button>`).join('');
    reiterLeiste.querySelectorAll('button').forEach((btn) => {
      btn.addEventListener('click', () => { zustand.bereich = btn.dataset.id; zustand.uebergabe = null; zeichne(); });
      btn.addEventListener('keydown', (e) => {
        const ids = BEREICHE.map((b) => b.id);
        const i = ids.indexOf(btn.dataset.id);
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          const next = ids[(i + (e.key === 'ArrowRight' ? 1 : ids.length - 1)) % ids.length];
          zustand.bereich = next;
          zeichne();
          document.getElementById(`reiter-${next}`)?.focus();
        }
      });
    });
  }

  function zeichne() {
    reiterLeiste.querySelectorAll('button').forEach((b) => {
      b.setAttribute('aria-selected', String(b.dataset.id === zustand.bereich));
    });
    const bereich = BEREICHE.find((b) => b.id === zustand.bereich) ?? BEREICHE[0];
    const modul = bereich.modul();
    buehne.innerHTML = '<p class="hinweis">Lädt …</p>';
    Promise.resolve(modul.zeichne(buehne, zustand.uebergabe)).catch((err) => {
      if (err.unauth) return start();
      buehne.innerHTML = `<p class="fehler">${esc(err.message)}</p>`;
    });
  }

  abmeldenKnopf.addEventListener('click', async () => {
    try { await api('/logout', { method: 'POST' }); } catch { /* egal */ }
    loescheToken();
    location.reload();
  });

  // ---------------- Bereich «Daten» ----------------

  const datenBereich = {
    async zeichne(ziel) {
      const [{ spiele }, { saetze }, { dokumente }] = await Promise.all([
        api('/spiele'), api('/saetze'), api('/dokumente'),
      ]);
      ziel.innerHTML = `
        <div class="spalten">
          <div class="karte">
            <h2>Datenschutz</h2>
            <p class="hinweis">Alle Namen und Resultate liegen ausschliesslich lokal in der Datei
            <span class="mono">data/wissensleiter.db</span> auf diesem Laptop. An die KI-Schnittstelle geht
            nur Unterrichtsstoff – nie Schülerdaten. Es gibt keine Verbindung zu einem Server im Internet.</p>
            <table style="margin-top:0.8rem"><tbody>
              <tr><td>Spiele</td><td class="zahl">${spiele.length}</td></tr>
              <tr><td>Fragensätze</td><td class="zahl">${saetze.length}</td></tr>
              <tr><td>Hochgeladene Unterlagen</td><td class="zahl">${dokumente.length}</td></tr>
            </tbody></table>
          </div>
          <div class="karte">
            <h2>Aufräumen</h2>
            <p class="hinweis">«Alle Spieldaten löschen» entfernt Spiele, Spielernamen, Antworten und
            Protokolle. Die Fragensätze bleiben erhalten.</p>
            <div class="zeile" style="margin-top:0.8rem">
              <button class="knopf gefahr" id="spieldatenWeg" type="button">Alle Spieldaten löschen</button>
              <button class="knopf gefahr" id="allesWeg" type="button">Alles löschen (auch Fragensätze)</button>
            </div>
            <div id="datenMeldung" style="margin-top:0.8rem"></div>
          </div>
          <div class="karte">
            <h2>Netzwerk</h2>
            <p class="hinweis">Beitreten über: <strong>${esc(zustand.info.joinUrl)}</strong></p>
            <p class="hinweis">Erkannte Adressen dieses Laptops:</p>
            <ul class="hinweis">${zustand.info.alleIps.map((a) => `<li>${esc(a.address)} <span class="mono">(${esc(a.name)})</span></li>`).join('')}</ul>
            <p class="hinweis">Wenn die Handys den Server nicht finden: Windows-Firewall für private Netzwerke
            freigeben, oder den Hotspot des Lehrer-Handys verwenden (Laptop und Handys im selben Netz).</p>
          </div>
        </div>`;

      // Nach dem Löschen den Bereich neu zeichnen, damit die Zähler stimmen.
      const nachLoeschen = async (text) => {
        await datenBereich.zeichne(ziel);
        ziel.querySelector('#datenMeldung').innerHTML = `<p class="erfolg">${text}</p>`;
      };
      ziel.querySelector('#spieldatenWeg').addEventListener('click', async () => {
        if (!confirm('Wirklich alle Spiele, Namen und Antworten löschen? Das kann nicht rückgängig gemacht werden.')) return;
        await api('/daten-loeschen', { method: 'POST', body: { alles: false } });
        await nachLoeschen('Alle Spieldaten sind gelöscht.');
      });
      ziel.querySelector('#allesWeg').addEventListener('click', async () => {
        if (!confirm('Wirklich ALLES löschen – inklusive Fragensätze und hochgeladene Unterlagen?')) return;
        await api('/daten-loeschen', { method: 'POST', body: { alles: true } });
        await nachLoeschen('Alle Daten sind gelöscht. Beim nächsten Serverstart wird der Beispielsatz neu geladen.');
      });
    },
  };

  start();
})();
