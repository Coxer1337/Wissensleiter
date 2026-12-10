/**
 * Lasttest für den Internet-Betrieb (Vercel, ohne Socket.IO).
 *
 *   node tests/lasttest-online.js [anzahl] [url]
 *
 * Beispiel: node tests/lasttest-online.js 25 https://wissensleiter.vercel.app
 *
 * Unterschied zu tests/lasttest.js: Dort halten die Handys eine Leitung offen.
 * Hier schickt jedes simulierte Handy jedes Ereignis als eigene HTTP-Anfrage an
 * /api/handy und fragt zwischendurch nach - genau wie die echte App im
 * Internet-Betrieb. Gemessen wird damit das, was die Lernenden zuhause spüren.
 *
 * Steht ein Klassenpasswort, als CLASS_PASSWORD in die Umgebung legen.
 * Das Lehrerpasswort kommt aus TEACHER_PASSWORD.
 */
const ANZAHL = Number(process.argv[2]) || 25;
const BASIS = (process.argv[3] || 'http://localhost:3000').replace(/\/+$/, '');
const PASSWORT = process.env.TEACHER_PASSWORD || 'lehrer';
const KLASSENPASSWORT = process.env.CLASS_PASSWORD || '';

const latenzen = [];
const fehler = [];
let antworten = 0;
let anfragen = 0;

const warte = (ms) => new Promise((r) => setTimeout(r, ms));
const zufall = (n) => Math.floor(Math.random() * n);

async function json(pfad, optionen = {}, kopf = {}) {
  const headers = { ...kopf, ...(optionen.headers ?? {}) };
  if (optionen.body) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${BASIS}${pfad}`, {
    ...optionen,
    headers,
    body: optionen.body ? JSON.stringify(optionen.body) : undefined,
  });
  const daten = await res.json().catch(() => ({ fehler: `Antwort war kein JSON (${res.status})` }));
  if (!res.ok) throw new Error(`${pfad}: ${daten.fehler ?? res.status}`);
  return daten;
}

/** Ein Ereignis des Handys, als HTTP-Anfrage - und die Zeit dafür messen. */
async function handy(name, token, ereignis, nutzlast = {}, klassenToken = null) {
  const start = Date.now();
  anfragen += 1;
  try {
    const res = await json('/api/handy', { method: 'POST', body: { token, name: ereignis, payload: nutzlast } },
      klassenToken ? { 'x-klassen-token': klassenToken } : {});
    latenzen.push(Date.now() - start);
    if (res?.ok === false && res.fehler) fehler.push(`${name}: ${res.fehler}`);
    return res;
  } catch (err) {
    latenzen.push(Date.now() - start);
    fehler.push(`${name}: ${err.message}`);
    return null;
  }
}

/** Ein simuliertes Handy im Internet-Betrieb. */
async function spieler(name, token, klassenToken) {
  let schritte = 0;
  let ergebnis = null;

  const antworteAuf = async (v) => {
    const moeglich = (v?.question?.answers ?? []).filter((a) => !a.hidden);
    if (!moeglich.length) return null;
    antworten += 1;
    return handy(name, token, 'spieler:antwort', { index: moeglich[zufall(moeglich.length)].index }, klassenToken);
  };

  let res = await handy(name, token, 'spieler:ansicht', {}, klassenToken);
  while (schritte < 400) {
    const v = res?.view;
    if (!v) {
      // Nichts Neues (oder ein Fehler): kurz warten und nachfragen.
      await warte(400);
      res = await handy(name, token, 'spieler:ansicht', {}, klassenToken);
      schritte += 1;
      continue;
    }
    if (v.result || ['ausgestiegen', 'ausgeschieden', 'fertig'].includes(v.state?.status)) {
      ergebnis = v.result;
      return { name, schritte, ergebnis, grund: v.state?.status ?? 'fertig' };
    }
    if (v.game?.status === 'ended') return { name, schritte, ergebnis, grund: 'spiel_beendet' };

    schritte += 1;
    await warte(60 + zufall(140));   // Denkzeit

    if (v.game?.status !== 'playing') {
      await warte(500);
      res = await handy(name, token, 'spieler:ansicht', {}, klassenToken);
      continue;
    }
    if (v.state.status === 'wahl') {
      res = await handy(name, token, Math.random() < 0.25 ? 'spieler:aussteigen' : 'spieler:weiterspielen', {}, klassenToken);
      continue;
    }
    if (v.state.status === 'rueckmeldung') {
      res = await handy(name, token, 'spieler:weiter', {}, klassenToken);
      continue;
    }
    if (v.state.status === 'serie') {
      res = await handy(name, token, 'spieler:naechste-serie', {}, klassenToken);
      continue;
    }
    if (v.state.status === 'frage' && v.question) {
      if (Math.random() < 0.12) {
        const frei = ['fifty', 'klasse', 'heft'].filter((j) => !v.state.jokers?.[j]);
        if (frei.length) {
          const nach = await handy(name, token, 'spieler:joker', { typ: frei[zufall(frei.length)] }, klassenToken);
          res = (await antworteAuf(nach?.view ?? v)) ?? nach;
          continue;
        }
      }
      res = (await antworteAuf(v)) ?? res;
      continue;
    }
    // Unbekannter Zwischenstand: einfach nachfragen.
    await warte(400);
    res = await handy(name, token, 'spieler:ansicht', {}, klassenToken);
  }
  return { name, schritte, ergebnis, grund: 'abbruch_zu_viele_schritte' };
}

async function main() {
  console.log(`Lasttest Internet-Betrieb: ${ANZAHL} gleichzeitige Spielende auf ${BASIS}\n`);
  const t0 = Date.now();

  const { token } = await json('/api/login', { method: 'POST', body: { passwort: PASSWORT } });
  const lehrer = { 'x-lehrer-token': token };

  const info = await json('/api/info');
  console.log(`Betriebsart: ${info.online ? 'Internet (Postgres)' : 'lokal (SQLite)'}`
    + ` · Klassenpasswort ${info.brauchtKlassenPasswort ? 'nötig' : 'nicht nötig'}`);
  console.log(`Beitrittsadresse laut Server: ${info.joinUrl}`);

  let klassenToken = null;
  if (info.brauchtKlassenPasswort) {
    if (!KLASSENPASSWORT) throw new Error('Dieser Server braucht ein Klassenpasswort. CLASS_PASSWORD in die Umgebung legen.');
    const k = await json('/api/klasse/login', { method: 'POST', body: { passwort: KLASSENPASSWORT } });
    klassenToken = k.token;
  }
  const klasse = klassenToken ? { 'x-klassen-token': klassenToken } : {};

  const { saetze } = await json('/api/saetze', {}, lehrer);
  if (!saetze.length) throw new Error('Kein Fragensatz vorhanden. Zuerst einen Fragensatz importieren.');
  const satz = saetze[0];
  console.log(`Fragensatz: «${satz.title}» (${satz.questionCount} Fragen)`);

  const { spiel } = await json('/api/spiele', {
    method: 'POST',
    body: {
      setId: satz.id,
      modus: 'lernstand',
      einstellungen: { timerEnabled: true, timeLimits: { A: 30, B: 30, C: 30 }, showGrade: true },
    },
  }, lehrer);
  console.log(`Spiel erstellt, Code ${spiel.code}`);

  const tBeitritt = Date.now();
  const beitritte = await Promise.all(
    Array.from({ length: ANZAHL }, (_, i) => json('/api/beitreten', {
      method: 'POST',
      body: { code: spiel.code, name: `Testkind ${String(i + 1).padStart(2, '0')}` },
    }, klasse)),
  );
  console.log(`${beitritte.length} Beitritte in ${Date.now() - tBeitritt} ms`);

  await json(`/api/spiele/${spiel.id}/start`, { method: 'POST' }, lehrer);
  console.log('Spiel gestartet\n');

  const laeufe = beitritte.map((b, i) => spieler(`Testkind ${String(i + 1).padStart(2, '0')}`, b.token, klassenToken));
  const ergebnisse = await Promise.race([
    Promise.all(laeufe),
    warte(180000).then(() => { throw new Error('Zeitüberschreitung: nicht alle Spielenden sind fertig geworden.'); }),
  ]);

  const dauer = Date.now() - t0;
  const { dashboard } = await json(`/api/spiele/${spiel.id}`, {}, lehrer);
  const resultate = await json(`/api/spiele/${spiel.id}/resultate`, {}, lehrer);

  latenzen.sort((a, b) => a - b);
  const p = (q) => latenzen[Math.min(latenzen.length - 1, Math.floor(latenzen.length * q))] ?? 0;

  console.log('--- Ergebnis ---');
  console.log(`Gesamtdauer            ${(dauer / 1000).toFixed(1)} s`);
  console.log(`Beantwortete Fragen    ${antworten}`);
  console.log(`HTTP-Anfragen          ${anfragen}`);
  console.log(`Antwortzeit Median     ${p(0.5)} ms`);
  console.log(`Antwortzeit p95        ${p(0.95)} ms`);
  console.log(`Antwortzeit max        ${latenzen.at(-1) ?? 0} ms`);
  console.log(`Fehler                 ${fehler.length}`);
  if (fehler.length) console.log(fehler.slice(0, 10).map((f) => `  - ${f}`).join('\n'));

  const nachStatus = {};
  for (const e of ergebnisse) nachStatus[e.grund] = (nachStatus[e.grund] ?? 0) + 1;
  console.log('\nAusgang:', JSON.stringify(nachStatus));
  console.log(`Spielende in der Datenbank: ${dashboard.players.length}`);
  console.log(`Höchste erreichte Stufe: ${Math.max(0, ...resultate.rows.map((r) => r.step))}`);

  await json(`/api/spiele/${spiel.id}`, { method: 'DELETE' }, lehrer);
  console.log('\nTestspiel wieder gelöscht.');

  if (fehler.length > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error('\nLasttest abgebrochen:', err.message);
  process.exitCode = 1;
});
