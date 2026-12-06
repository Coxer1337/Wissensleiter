/**
 * Lasttest: simuliert gleichzeitige Spielerinnen und Spieler über Socket.IO.
 *
 *   node tests/lasttest.js [anzahl] [url]
 *
 * Beispiel: node tests/lasttest.js 25 http://localhost:3000
 *
 * Der Server muss laufen. Der Test legt ein eigenes Spiel an und löscht es am Schluss wieder.
 */
import { io } from 'socket.io-client';

const ANZAHL = Number(process.argv[2]) || 25;
const BASIS = process.argv[3] || 'http://localhost:3000';
const PASSWORT = process.env.TEACHER_PASSWORD || 'lehrer';

const latenzen = [];
const fehler = [];
let antworten = 0;

const warte = (ms) => new Promise((r) => setTimeout(r, ms));
const zufall = (n) => Math.floor(Math.random() * n);

async function json(pfad, optionen = {}, token = null) {
  const headers = { ...(optionen.headers ?? {}) };
  if (token) headers['x-lehrer-token'] = token;
  if (optionen.body) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${BASIS}${pfad}`, {
    ...optionen,
    headers,
    body: optionen.body ? JSON.stringify(optionen.body) : undefined,
  });
  const daten = await res.json();
  if (!res.ok) throw new Error(`${pfad}: ${daten.fehler ?? res.status}`);
  return daten;
}

/** Ein simuliertes Handy. */
function spieler(name, token) {
  return new Promise((fertig) => {
    const socket = io(BASIS, { transports: ['websocket'] });
    let schritte = 0;
    let ergebnis = null;
    let beendet = false;

    const schluss = (grund) => {
      if (beendet) return;
      beendet = true;
      socket.disconnect();
      fertig({ name, schritte, ergebnis, grund });
    };

    const sende = (ereignis, nutzlast = {}, danach = null) => {
      const start = Date.now();
      socket.emit(ereignis, nutzlast, (antwort) => {
        latenzen.push(Date.now() - start);
        if (antwort && antwort.ok === false && antwort.fehler) fehler.push(`${name}: ${antwort.fehler}`);
        if (danach) danach(antwort);
      });
    };

    /** Zufällig eine der sichtbaren Antworten einloggen. */
    const antworteAuf = (v) => {
      if (beendet || !v?.question) return;
      const moeglich = v.question.answers.filter((a) => !a.hidden);
      if (moeglich.length === 0) return;
      const wahl = moeglich[zufall(moeglich.length)];
      antworten += 1;
      sende('spieler:antwort', { index: wahl.index });
    };

    socket.on('connect_error', (err) => { fehler.push(`${name}: ${err.message}`); schluss('verbindungsfehler'); });

    socket.on('connect', () => {
      socket.emit('spieler:anmelden', { token }, (res) => {
        if (!res?.ok) { fehler.push(`${name}: ${res?.fehler}`); schluss('anmeldung'); }
      });
    });

    socket.on('zustand', async (v) => {
      if (beendet) return;
      if (v.result || ['ausgestiegen', 'ausgeschieden', 'fertig'].includes(v.state.status)) {
        ergebnis = v.result;
        return schluss(v.state.status);
      }
      if (v.game.status === 'ended') return schluss('spiel_beendet');
      if (v.game.status !== 'playing') return;

      schritte += 1;
      if (schritte > 400) return schluss('abbruch_zu_viele_schritte');

      // Kurze, zufällige Denkzeit wie bei echten Lernenden
      await warte(60 + zufall(140));
      if (beendet) return;

      if (v.state.status === 'wahl') {
        // Meistens weiterspielen, manchmal aussteigen
        if (Math.random() < 0.25) sende('spieler:aussteigen');
        else sende('spieler:weiterspielen');
        return;
      }
      if (v.state.status === 'rueckmeldung') { sende('spieler:weiter'); return; }
      if (v.state.status === 'frage' && v.question) {
        // Hin und wieder kurz die App verlassen (wird nur protokolliert) und trotzdem antworten
        if (Math.random() < 0.08) sende('spieler:verlassen', { test: true });
        // Ab und zu einen Joker benutzen und danach antworten - auch wenn der
        // Joker abgelehnt wurde (z. B. zu wenige Stimmen beim Klassen-Joker).
        if (Math.random() < 0.12) {
          const frei = ['fifty', 'klasse', 'heft'].filter((j) => !v.state.jokers[j]);
          if (frei.length) {
            sende('spieler:joker', { typ: frei[zufall(frei.length)] }, (antwort) => {
              setTimeout(() => antworteAuf(antwort?.view ?? v), 50);
            });
            return;
          }
        }
        antworteAuf(v);
      }
    });

    socket.on('entfernt', () => schluss('entfernt'));
  });
}

async function main() {
  console.log(`Lasttest: ${ANZAHL} gleichzeitige Spielende auf ${BASIS}\n`);
  const t0 = Date.now();

  const { token } = await json('/api/login', { method: 'POST', body: { passwort: PASSWORT } });
  const { saetze } = await json('/api/saetze', {}, token);
  if (saetze.length === 0) throw new Error('Kein Fragensatz vorhanden. Server einmal starten, damit der Beispielsatz geladen wird.');
  const satz = saetze[0];
  console.log(`Fragensatz: «${satz.title}» (${satz.questionCount} Fragen)`);

  const { spiel } = await json('/api/spiele', {
    method: 'POST',
    body: {
      setId: satz.id,
      modus: 'lernstand',
      einstellungen: { timerEnabled: true, timeLimits: { A: 30, B: 30, C: 30 }, showGrade: true },
    },
  }, token);
  console.log(`Spiel erstellt, Code ${spiel.code}`);

  // Alle treten bei
  const tBeitritt = Date.now();
  const beitritte = await Promise.all(
    Array.from({ length: ANZAHL }, (_, i) => json('/api/beitreten', {
      method: 'POST',
      body: { code: spiel.code, name: `Testkind ${String(i + 1).padStart(2, '0')}` },
    }))
  );
  console.log(`${beitritte.length} Beitritte in ${Date.now() - tBeitritt} ms`);

  // Sockets verbinden und spielen lassen
  const laeufe = beitritte.map((b, i) => spieler(`Testkind ${String(i + 1).padStart(2, '0')}`, b.token));
  await warte(600);

  const tStart = Date.now();
  await json(`/api/spiele/${spiel.id}/start`, { method: 'POST' }, token);
  console.log(`Spiel gestartet (${Date.now() - tStart} ms)\n`);

  const ergebnisse = await Promise.race([
    Promise.all(laeufe),
    warte(120000).then(() => { throw new Error('Zeitüberschreitung: nicht alle Spielenden sind fertig geworden.'); }),
  ]);

  const dauer = Date.now() - t0;
  const { dashboard } = await json(`/api/spiele/${spiel.id}`, {}, token);
  const resultate = await json(`/api/spiele/${spiel.id}/resultate`, {}, token);

  latenzen.sort((a, b) => a - b);
  const p = (q) => latenzen[Math.min(latenzen.length - 1, Math.floor(latenzen.length * q))] ?? 0;

  console.log('--- Ergebnis ---');
  console.log(`Gesamtdauer            ${(dauer / 1000).toFixed(1)} s`);
  console.log(`Beantwortete Fragen    ${antworten}`);
  console.log(`Socket-Aufrufe         ${latenzen.length}`);
  console.log(`Antwortzeit Median     ${p(0.5)} ms`);
  console.log(`Antwortzeit p95        ${p(0.95)} ms`);
  console.log(`Antwortzeit max        ${latenzen.at(-1) ?? 0} ms`);
  console.log(`Fehler                 ${fehler.length}`);
  if (fehler.length) console.log(fehler.slice(0, 10).map((f) => `  - ${f}`).join('\n'));

  const nachStatus = {};
  for (const e of ergebnisse) nachStatus[e.grund] = (nachStatus[e.grund] ?? 0) + 1;
  console.log('\nAusgang:', JSON.stringify(nachStatus));

  const noten = resultate.rows.map((r) => r.grade).filter((n) => n != null);
  const schnitt = noten.length ? noten.reduce((a, b) => a + b, 0) / noten.length : 0;
  console.log(`Spielende in der Datenbank: ${dashboard.players.length}`);
  console.log(`Notenschnitt (Zufallsantworten): ${schnitt.toFixed(2)}`);
  console.log(`Höchste erreichte Stufe: ${Math.max(0, ...resultate.rows.map((r) => r.step))}`);

  await json(`/api/spiele/${spiel.id}`, { method: 'DELETE' }, token);
  console.log('\nTestspiel wieder gelöscht.');

  if (fehler.length > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error('Lasttest fehlgeschlagen:', err.message);
  process.exitCode = 1;
});
