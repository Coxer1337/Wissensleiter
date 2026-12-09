/**
 * Lasttest für den Modus «Herausforderer»: simuliert gleichzeitige Lernende
 * über Socket.IO und prüft, dass alle dieselbe Phase zur selben Zeit sehen.
 *
 *   node tests/lasttest-arena.js [anzahl] [url]
 *
 * Beispiel: node tests/lasttest-arena.js 30 http://localhost:3000
 *
 * Der Server muss laufen. Der Test legt ein eigenes Spiel an und löscht es am Schluss.
 */
import { io } from 'socket.io-client';

const ANZAHL = Number(process.argv[2]) || 30;
const BASIS = process.argv[3] || 'http://localhost:3000';
const PASSWORT = process.env.TEACHER_PASSWORD || 'lehrer';

const latenzen = [];
const fehler = [];
/** phase|step -> Zeitpunkte, an denen die Handys diese Phase gesehen haben. */
const phasenZeiten = new Map();
let eingeloggt = 0;

const warte = (ms) => new Promise((r) => setTimeout(r, ms));
const zufall = (n) => Math.floor(Math.random() * n);

async function json(pfad, optionen = {}, token = null) {
  const headers = { ...(optionen.headers ?? {}), connection: 'close' };
  if (token) headers['x-lehrer-token'] = token;
  if (optionen.body) headers['Content-Type'] = 'application/json';
  // Bei 30 gleichzeitigen Sockets kann eine wiederverwendete Verbindung
  // abbrechen. Darum zwei Versuche, bevor der Test aufgibt.
  let letzter = null;
  for (let versuch = 0; versuch < 3; versuch += 1) {
    try {
      const res = await fetch(`${BASIS}${pfad}`, {
        ...optionen,
        headers,
        body: optionen.body ? JSON.stringify(optionen.body) : undefined,
      });
      const daten = await res.json();
      if (!res.ok) throw new Error(`${pfad}: ${daten.fehler ?? res.status}`);
      return daten;
    } catch (err) {
      letzter = err;
      if (!/fetch failed|ECONNRESET|socket hang up/i.test(err.message)) throw err;
      await warte(150);
    }
  }
  throw letzter;
}

function merkePhase(phase, step) {
  const key = `${phase}|${step}`;
  if (!phasenZeiten.has(key)) phasenZeiten.set(key, []);
  phasenZeiten.get(key).push(Date.now());
}

/** Ein simuliertes Handy im Modus «Herausforderer». */
function spieler(name, token, index) {
  return new Promise((fertig) => {
    const socket = io(BASIS, { transports: ['websocket'] });
    let beendet = false;
    let letztePhase = null;
    let letzteFrage = null;
    let letzterSchritt = null;   // damit nur auf Änderungen reagiert wird
    let ergebnis = null;
    let raus = null;
    let imTraining = false;
    let serien = 0;

    const schluss = (grund) => {
      if (beendet) return;
      beendet = true;
      socket.disconnect();
      fertig({ name, grund, raus, ergebnis, imTraining, serien });
    };

    const sende = (ereignis, nutzlast = {}, danach = null) => {
      const start = Date.now();
      socket.emit(ereignis, nutzlast, (antwort) => {
        latenzen.push(Date.now() - start);
        if (antwort && antwort.ok === false && antwort.reason) {
          // Abgelehnte Joker und Doppel-Einloggungen sind erwartbar, nicht gezählt.
          if (!['joker_schon_benutzt', 'schon_eingeloggt', 'nicht_im_spiel', 'keine_offene_frage'].includes(antwort.reason)) {
            fehler.push(`${name}: ${antwort.reason}`);
          }
        }
        if (danach) danach(antwort);
      });
    };

    socket.on('connect_error', (err) => { fehler.push(`${name}: ${err.message}`); schluss('verbindungsfehler'); });

    socket.on('connect', () => {
      socket.emit('spieler:anmelden', { token }, (res) => {
        if (!res?.ok) { fehler.push(`${name}: ${res?.fehler}`); schluss('anmeldung'); return; }
        // Avatar wählen: jede Person nimmt ein anderes Emoji. Greifen zwei Handys
        // im selben Augenblick zu, weist der Server das zweite ab - dann einfach
        // das nächste freie Emoji nehmen.
        const avatarVersuch = (runde) => {
          if (runde > 8) return;
          socket.emit('spieler:avatare', {}, (a) => {
            const frei = (a?.auswahl?.emojis ?? []).filter((e) => !e.vergeben);
            if (!frei.length) return;
            const farben = a?.auswahl?.farben ?? [];
            const wahl = frei[(index + runde) % frei.length];
            socket.emit('spieler:avatar', {
              emoji: wahl.emoji,
              farbe: farben[index % Math.max(1, farben.length)]?.key,
            }, (res) => {
              if (!res?.ok) setTimeout(() => avatarVersuch(runde + 1), 20 + zufall(60));
            });
          });
        };
        avatarVersuch(0);
      });
    });

    socket.on('zustand', async (v) => {
      if (beendet) return;

      // Training im selben Raum: läuft über die normale Spielansicht.
      if (!v.arena) {
        imTraining = true;
        if (v.serie?.nummer) serien = Math.max(serien, v.serie.nummer);
        if (v.game.status !== 'playing') return schluss('spiel_beendet');
        // Ein echtes Handy reagiert auf Änderungen, nicht auf jede Sendung.
        const schritt = `${v.state?.status}|${v.question?.qid ?? ''}|${v.serie?.nummer ?? ''}`;
        if (schritt === letzterSchritt) return;
        letzterSchritt = schritt;
        await warte(40 + zufall(80));
        if (beendet) return;
        if (v.state?.status === 'serie') { sende('spieler:naechste-serie'); return; }
        if (v.state?.status === 'rueckmeldung') { sende('spieler:weiter'); return; }
        if (v.state?.status === 'frage' && v.question) {
          const moeglich = v.question.answers.filter((x) => !x.hidden);
          sende('spieler:antwort', { index: moeglich[zufall(moeglich.length)].index });
        }
        return;
      }

      const a = v.arena;
      if (a.phase !== letztePhase) {
        letztePhase = a.phase;
        merkePhase(a.phase, a.step);
      }

      if (v.game.status === 'ended') return schluss('spiel_beendet');
      if (a.phase === 'finale') {
        ergebnis = v.result;
        return schluss(a.mich.alive ? 'champion' : 'ausgeschieden');
      }

      // Ausgeschieden: Hälfte übt weiter, Hälfte schaut zu.
      if (a.mich.role === 'wahl') {
        raus = a.mich.eliminatedAtStep;
        await warte(50);
        if (beendet) return;
        sende('spieler:rolle', { wahl: index % 2 === 0 ? 'training' : 'zuschauen' });
        return;
      }

      if (a.phase === 'question' && v.question && a.mich.alive && a.mich.lockedIndex === null) {
        if (letzteFrage === `${a.step}|${v.question.qid}`) return;
        letzteFrage = `${a.step}|${v.question.qid}`;
        await warte(80 + zufall(400));
        if (beendet) return;
        // Ab und zu 50:50 benutzen und danach antworten.
        if (!a.mich.jokerUsed && Math.random() < 0.15) {
          sende('spieler:joker', { typ: 'fifty' }, (antwort) => {
            const frage = antwort?.view?.question ?? v.question;
            const moeglich = frage.answers.filter((x) => !x.hidden);
            eingeloggt += 1;
            sende('spieler:antwort', { index: moeglich[zufall(moeglich.length)].index });
          });
          return;
        }
        // Wenige antworten nie: so wird «nicht eingeloggt = falsch» mitgeprüft.
        if (Math.random() < 0.06) return;
        const moeglich = v.question.answers.filter((x) => !x.hidden);
        eingeloggt += 1;
        sende('spieler:antwort', { index: moeglich[zufall(moeglich.length)].index });
      }
    });

    socket.on('entfernt', () => schluss('entfernt'));
  });
}

async function main() {
  console.log(`Lasttest Herausforderer: ${ANZAHL} gleichzeitige Spielende auf ${BASIS}\n`);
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
      modus: 'herausforderer',
      einstellungen: {
        tempo: 'automatisch',
        timerEnabled: true,
        timeLimits: { A: 6, B: 6, C: 6 },
        phaseMs: { round_intro: 400, locked: 400, reveal_arena: 500, reveal_answer: 600 },
      },
    },
  }, token);
  console.log(`Spiel erstellt, Code ${spiel.code}, Tempo automatisch`);

  const beitritte = await Promise.all(
    Array.from({ length: ANZAHL }, (_, i) => json('/api/beitreten', {
      method: 'POST',
      body: { code: spiel.code, name: `Testkind ${String(i + 1).padStart(2, '0')}` },
    }))
  );
  console.log(`${beitritte.length} Beitritte`);

  const laeufe = beitritte.map((b, i) => spieler(`Testkind ${String(i + 1).padStart(2, '0')}`, b.token, i));
  await warte(900);   // Avatare wählen lassen

  await json(`/api/spiele/${spiel.id}/start`, { method: 'POST' }, token);
  console.log('Spiel gestartet\n');

  // Das Training läuft nach dem Finale absichtlich weiter. Darum beendet die
  // «Lehrperson» das Spiel, sobald das Finale erreicht ist - wie im Schulzimmer.
  let finaleNach = null;
  const beobachter = (async () => {
    try {
    for (let i = 0; i < 400; i += 1) {
      await warte(400);
      const { dashboard } = await json(`/api/spiele/${spiel.id}`, {}, token);
      if (dashboard.arena?.phase === 'finale') {
        finaleNach = { step: dashboard.arena.step, champions: dashboard.arena.aliveCount };
        await warte(800);
        await json(`/api/spiele/${spiel.id}/beenden`, { method: 'POST' }, token);
        return;
      }
      if (dashboard.game.status === 'ended') return;
    }
    } catch (err) {
      fehler.push(`Beobachter: ${err.message}`);
    }
  })();

  const ergebnisse = await Promise.race([
    Promise.all(laeufe),
    warte(180000).then(() => { throw new Error('Zeitüberschreitung: das Spiel ist nicht fertig geworden.'); }),
  ]);

  await beobachter;
  const dauer = Date.now() - t0;
  const { dashboard } = await json(`/api/spiele/${spiel.id}`, {}, token);
  const resultate = await json(`/api/spiele/${spiel.id}/resultate`, {}, token);

  latenzen.sort((a, b) => a - b);
  const p = (q) => latenzen[Math.min(latenzen.length - 1, Math.floor(latenzen.length * q))] ?? 0;

  // Gleichtakt prüfen: wie weit liegen die Handys bei derselben Phase auseinander?
  let maxSpreizung = 0;
  let schlimmste = '';
  for (const [key, zeiten] of phasenZeiten) {
    if (zeiten.length < 2) continue;
    const spreizung = Math.max(...zeiten) - Math.min(...zeiten);
    if (spreizung > maxSpreizung) { maxSpreizung = spreizung; schlimmste = key; }
  }

  console.log('--- Ergebnis ---');
  console.log(`Gesamtdauer                ${(dauer / 1000).toFixed(1)} s`);
  console.log(`Eingeloggte Antworten      ${eingeloggt}`);
  console.log(`Socket-Aufrufe             ${latenzen.length}`);
  console.log(`Antwortzeit Median         ${p(0.5)} ms`);
  console.log(`Antwortzeit p95            ${p(0.95)} ms`);
  console.log(`Antwortzeit max            ${latenzen.at(-1) ?? 0} ms`);
  console.log(`Phasen gesehen             ${phasenZeiten.size}`);
  console.log(`Finale                     Stufe ${finaleNach?.step ?? '-'}, ${finaleNach?.champions ?? 0} Champion(s)`);
  console.log(`Grösste Spreizung          ${maxSpreizung} ms (${schlimmste})`);
  console.log(`Fehler                     ${fehler.length}`);
  if (fehler.length) console.log(fehler.slice(0, 10).map((x) => `  - ${x}`).join('\n'));

  const nachGrund = {};
  for (const e of ergebnisse) nachGrund[e.grund] = (nachGrund[e.grund] ?? 0) + 1;
  console.log('\nAusgang:', JSON.stringify(nachGrund));
  const imTraining = ergebnisse.filter((e) => e.imTraining);
  console.log(`Ins Training gewechselt:   ${imTraining.length} (max. Serie ${Math.max(0, ...imTraining.map((e) => e.serien))})`);
  console.log(`Ausgeschieden auf Stufe:   ${ergebnisse.filter((e) => e.raus).map((e) => e.raus).sort((a, b) => a - b).join(', ') || '–'}`);
  console.log(`Spielende in der Datenbank: ${dashboard.players.length}`);
  console.log(`Höchste erreichte Stufe:   ${Math.max(0, ...resultate.rows.map((r) => r.step))}`);

  if (maxSpreizung > 3000) {
    fehler.push(`Gleichtakt verletzt: ${maxSpreizung} ms Unterschied bei ${schlimmste}`);
    console.log('\nWARNUNG: Die Handys sahen dieselbe Phase mehr als 3 Sekunden auseinander.');
  }

  await json(`/api/spiele/${spiel.id}`, { method: 'DELETE' }, token);
  console.log('\nTestspiel wieder gelöscht.');

  if (fehler.length > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error('Lasttest fehlgeschlagen:', err.message);
  process.exitCode = 1;
});
