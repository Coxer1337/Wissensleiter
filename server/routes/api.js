// REST-Schnittstelle: Lehrerbereich (geschützt) und Beitreten (offen).
import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs/promises';
import QRCode from 'qrcode';

import * as db from '../db.js';
import * as engine from '../engine.js';
import * as ereignisse from '../ereignisse.js';
import * as analysis from '../analysis.js';
import * as exporter from '../export.js';
import * as generate from '../generate.js';
import { extractFile } from '../extract.js';
import { validateSet, warningsFor } from '../schema.js';
import { defaultSettings, MODES, TOTAL_STEPS } from '../defaults.js';
import {
  checkPassword, checkClassPassword, brauchtKlassenPasswort,
  createToken, requireTeacher, requireClass, revokeToken,
} from '../auth.js';
import { lanIp, allLanIps } from '../net.js';

import { UPLOAD_DIR } from '../paths.js';

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
    filename: (_req, file, cb) => {
      const safe = file.originalname.replace(/[^\w.\- äöüÄÖÜ]/g, '_');
      cb(null, `${Date.now()}-${safe}`);
    },
  }),
  limits: { fileSize: 60 * 1024 * 1024, files: 10 },
});

/**
 * Welche Daten braucht diese Anfrage?
 *
 * Nur bei Postgres nötig: Dort wird vor der Anfrage geladen und danach
 * geschrieben, weil die Spiellogik synchron arbeitet, die Datenbank aber übers
 * Netz antwortet. Wir laden bewusst eher zu viel als zu wenig – ein Spiel mit
 * einer Klasse sind ein paar hundert Kilobyte.
 */
/**
 * Routen, die gar keine Datenbank brauchen: Passwoerter pruefen, Tokens
 * ausstellen, JSON pruefen, und die Generierungsrouten, die im
 * Internet-Betrieb ohnehin sofort abweisen. Fuer sie faellt die Reise zur
 * Datenbank weg - das spart pro Aufruf eine volle Runde uebers Netz.
 */
const OHNE_DATENBANK = new Set([
  '/info', '/login', '/logout', '/klasse/login', '/importieren',
  '/upload', '/generieren', '/prompt', '/frage-neu', '/klassenliste',
]);

function bereichFuer(req) {
  const teile = req.path.split('/').filter(Boolean);
  const kopf = teile[0] ?? '';
  const o = {};

  // Ein bestimmtes Spiel, ein bestimmter Fragensatz, ein Spielcode, ein Handy
  if (kopf === 'spiele' && teile[1]) o.gameId = Number(teile[1]);
  if (kopf === 'spiel' && teile[1]) o.code = teile[1];
  if (kopf === 'saetze' && teile[1]) o.setId = Number(teile[1]);
  if (kopf === 'beitreten') o.code = req.body?.code;
  if (kopf === 'handy') o.token = req.body?.token;

  // Listen
  if (kopf === 'saetze' && !teile[1]) o.uebersicht = true;
  if (kopf === 'spiele' && !teile[1]) {
    o.uebersicht = true;
    // Ein neues Spiel braucht die Fragen seines Satzes - der steht nur im Rumpf.
    if (req.body?.setId) o.setId = Number(req.body.setId);
  }

  // Alles rund um Unterlagen und Fragengenerierung braucht die Dokumente.
  if (['dokumente', 'upload', 'generieren', 'prompt', 'frage-neu', 'importieren'].includes(kopf)) {
    o.uebersicht = true;
    o.dokumente = true;
  }

  // Loeschen raeumt quer durch alles auf.
  if (kopf === 'daten-loeschen') {
    o.uebersicht = true;
    o.dokumente = true;
  }

  // Auswertungen brauchen jede einzelne Antwort.
  if (req.path.includes('/resultate') || req.path.includes('/auswertung')
      || req.path.includes('/protokoll') || req.path.includes('/dashboard')) {
    o.antworten = true;
  }

  // Sicherheitsnetz: Eine Route, die hier niemand eingetragen hat, bekommt
  // lieber zu viel als zu wenig. Sonst bricht sie mit «Bereich nicht geladen»
  // ab - genau das ist auf Vercel schon einmal passiert.
  if (!Object.keys(o).length) {
    o.uebersicht = true;
    o.dokumente = true;
  }
  return o;
}

export function createApi({ port }) {
  const api = express.Router();
  api.use(express.json({ limit: '20mb' }));

  // Postgres: laden -> Anfrage -> sichern. Ohne DATABASE_URL passiert hier nichts.
  if (db.ISTPOSTGRES) {
    api.use(async (req, res, next) => {
      if (OHNE_DATENBANK.has(req.path)) return next();
      try {
        await db.laden(bereichFuer(req));
      } catch (err) {
        console.error('Laden fehlgeschlagen:', err);
        return res.status(503).json({ fehler: 'Datenbank nicht erreichbar.' });
      }
      // Erst sichern, dann antworten - sonst sieht die nächste Anfrage alte Daten.
      const json = res.json.bind(res);
      res.json = (body) => {
        db.sichern()
          .then(() => json(body))
          .catch((err) => {
            console.error('Sichern fehlgeschlagen:', err);
            if (!res.headersSent) { res.status(500); json({ fehler: 'Speichern fehlgeschlagen.' }); }
          });
        return res;
      };
      next();
    });
  }

  const fail = (res, status, message) => res.status(status).json({ fehler: message });
  const wrap = (handler) => async (req, res) => {
    try { await handler(req, res); } catch (err) {
      console.error('API-Fehler:', err);
      if (!res.headersSent) fail(res, 400, err.message || 'Unbekannter Fehler');
    }
  };

  // Im Schulzimmer zeigt der QR-Code auf die LAN-Adresse des Laptops, im Internet
  // auf die Adresse, unter der die Seite gerade aufgerufen wurde.
  const basis = (req) => (
    process.env.OEFFENTLICHE_URL
    || (req && req.get('host') && !req.get('host').startsWith('localhost')
      ? `${req.get('x-forwarded-proto') || req.protocol}://${req.get('host')}`
      : `http://${lanIp()}:${port}`)
  );
  /**
   * Auf Vercel gibt es keine Festplatte, auf die man schreiben darf, und der
   * API-Schlüssel für die Fragengenerierung gehört nicht ins Internet. Diese
   * beiden Schritte macht die Lehrperson darum lokal und lädt den fertigen
   * Fragensatz als JSON hoch.
   */
  const nurLokal = (req, res, next) => {
    if (!db.ISTPOSTGRES) return next();
    fail(res, 501, 'Unterlagen hochladen und Fragen erzeugen geht nur in der lokalen Wissensleiter. '
      + 'Dort den Fragensatz erstellen, als JSON exportieren und hier unter «Fragensätze» importieren.');
  };

  const joinUrl = (code, req = null) => `${basis(req)}/play/${code ? `?code=${code}` : ''}`;

  /**
   * Adresse für die Lehrperson selbst. Lokal ist «localhost» das Richtige – sie
   * sitzt ja an diesem Laptop. Wird die Seite von auswärts aufgerufen, etwa über
   * Vercel, muss dieselbe Adresse zurückkommen, unter der sie gerade offen ist.
   */
  const eigeneUrl = (req, pfad) => {
    const host = req?.get('host') || '';
    const vonAussen = host && !host.startsWith('localhost') && !host.startsWith('127.0.0.1');
    return `${vonAussen ? basis(req) : `http://localhost:${port}`}${pfad}`;
  };

  // ================= offen =================

  api.get('/info', (req, res) => {
    res.json({
      ip: lanIp(),
      port,
      alleIps: allLanIps(),
      joinUrl: joinUrl(null, req),
      online: Boolean(process.env.DATABASE_URL),
      brauchtKlassenPasswort: brauchtKlassenPasswort(),
      lehrerUrl: eigeneUrl(req, '/teacher/'),
      beamerUrl: eigeneUrl(req, '/beamer/'),
      apiKeyVorhanden: generate.hasApiKey(),
      modell: generate.DEFAULT_MODEL,
      modi: MODES,
      stufen: TOTAL_STEPS,
    });
  });

  api.post('/login', (req, res) => {
    if (!checkPassword(req.body?.passwort)) {
      return fail(res, 401, 'Falsches Passwort.');
    }
    res.json({ token: createToken() });
  });

  api.post('/logout', (req, res) => {
    revokeToken(req.get('x-lehrer-token'));
    res.json({ ok: true });
  });

  // Anmeldung der Klasse, wenn die Wissensleiter im Internet steht.
  api.post('/klasse/login', (req, res) => {
    if (!checkClassPassword(req.body?.passwort)) return fail(res, 401, 'Falsches Klassenpasswort.');
    res.json({ token: createToken('klasse') });
  });

  api.get('/spiel/:code', requireClass, (req, res) => {
    const game = engine.gameByCode(req.params.code);
    if (!game) return fail(res, 404, 'Spielcode unbekannt.');
    const taken = new Set(db.listPlayers(game.id).map((p) => p.name.toLowerCase()));
    res.json({
      code: game.code,
      status: game.status,
      mode: game.mode,
      modeLabel: MODES[game.mode]?.label ?? game.mode,
      brauchtAvatar: Boolean(MODES[game.mode]?.needsAvatar),
      klassenliste: Array.isArray(game.classList)
        ? game.classList.filter((n) => !taken.has(n.toLowerCase()))
        : null,
    });
  });

  /**
   * Spielen ohne Dauerverbindung.
   *
   * Im Schulzimmer hält Socket.IO die Leitung offen und der Server schiebt neue
   * Ansichten von sich aus. Auf Vercel gibt es keine offene Leitung: Das Handy
   * schickt hier dasselbe Ereignis als normale Anfrage und bekommt die neue
   * Ansicht als Antwort zurück.
   */
  api.post('/handy', requireClass, wrap(async (req, res) => {
    const { token, name, payload } = req.body ?? {};
    const p = token ? db.getPlayerByToken(token) : null;
    if (!p) return res.status(401).json({ ok: false, fehler: 'Nicht angemeldet.', code: 'unbekannt' });
    if (!ereignisse.ERLAUBT.includes(name)) {
      return res.status(400).json({ ok: false, fehler: `Unbekanntes Ereignis «${name}».` });
    }
    // Erst nachholen, was ohne laufenden Server liegen geblieben ist.
    engine.aufholen(p.id);
    res.json(ereignisse.fuerSpieler(name, p.id, payload));
  }));

  api.post('/beitreten', requireClass, wrap(async (req, res) => {
    const { code, name, token } = req.body ?? {};
    try {
      const info = engine.joinGame({ code, name, token });
      res.json({ ...info, view: engine.view(info.playerId) });
    } catch (err) {
      fail(res, 400, err.message);
    }
  }));

  // ================= Lehrerbereich =================

  api.use(requireTeacher);

  // ---- Fragensaetze ----

  api.get('/saetze', (_req, res) => res.json({ saetze: db.listSets() }));

  api.get('/saetze/:id', (req, res) => {
    const set = db.getFullSet(Number(req.params.id));
    if (!set) return fail(res, 404, 'Fragensatz nicht gefunden.');
    res.json({ set, warnungen: warningsFor({ ...set, questions: set.questions }, {}) });
  });

  api.post('/saetze', wrap(async (req, res) => {
    const source = req.body?.json ?? req.body?.set ?? req.body;
    const result = validateSet(source);
    if (!result.ok) return fail(res, 400, result.errors.join('\n'));
    const data = result.data;
    const setId = db.createSet({
      title: req.body?.titel || data.set_title,
      subject: data.subject,
      level: data.level,
      learningGoals: data.learning_goals,
    });
    db.replaceQuestions(setId, data.questions);
    engine.invalidatePool(setId);
    res.json({ setId, warnungen: result.warnings });
  }));

  api.put('/saetze/:id', wrap(async (req, res) => {
    const setId = Number(req.params.id);
    if (!db.getSetRow(setId)) return fail(res, 404, 'Fragensatz nicht gefunden.');
    const result = validateSet(req.body?.set ?? req.body);
    if (!result.ok) return fail(res, 400, result.errors.join('\n'));
    const data = result.data;
    db.updateSetMeta(setId, {
      title: data.set_title, subject: data.subject, level: data.level, learningGoals: data.learning_goals,
    });
    db.replaceQuestions(setId, data.questions);
    engine.invalidatePool(setId);
    res.json({ ok: true, warnungen: result.warnings });
  }));

  api.delete('/saetze/:id', (req, res) => {
    db.deleteSet(Number(req.params.id));
    engine.invalidatePool(Number(req.params.id));
    res.json({ ok: true });
  });

  api.get('/saetze/:id/export', (req, res) => {
    const setId = Number(req.params.id);
    const set = db.getFullSet(setId);
    if (!set) return fail(res, 404, 'Fragensatz nicht gefunden.');
    const payload = {
      set_title: set.set_title, subject: set.subject, level: set.level,
      learning_goals: set.learning_goals,
      questions: set.questions.map(({ rowId, ...q }) => q),
    };
    const name = set.set_title.replace(/[^\w äöüÄÖÜ-]/g, '_');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(name)}.json"`);
    res.send(JSON.stringify(payload, null, 2));
  });

  // ---- Unterlagen hochladen und Text holen ----

  api.post('/upload', nurLokal, upload.array('dateien'), wrap(async (req, res) => {
    const out = [];
    const fehler = [];
    for (const file of req.files ?? []) {
      try {
        const extracted = await extractFile(file.path, file.originalname);
        const id = db.saveDocument({
          filename: extracted.filename, kind: extracted.kind,
          chunks: extracted.chunks, learningGoals: extracted.learningGoals, chars: extracted.chars,
        });
        out.push({ id, ...extracted });
      } catch (err) {
        fehler.push(`${file.originalname}: ${err.message}`);
      } finally {
        await fs.unlink(file.path).catch(() => {});
      }
    }
    res.json({ dokumente: out, fehler });
  }));

  api.get('/dokumente', (_req, res) => res.json({ dokumente: db.listDocuments() }));

  api.get('/dokumente/:id', (req, res) => {
    const doc = db.getDocument(Number(req.params.id));
    if (!doc) return fail(res, 404, 'Dokument nicht gefunden.');
    res.json({ dokument: doc });
  });

  api.delete('/dokumente/:id', (req, res) => {
    db.deleteDocument(Number(req.params.id));
    res.json({ ok: true });
  });

  // ---- Fragen erzeugen ----

  function collectChunks(documentIds) {
    const docs = (documentIds ?? []).map((id) => db.getDocument(Number(id))).filter(Boolean);
    if (docs.length === 0) throw new Error('Bitte mindestens ein Dokument auswählen.');
    const chunks = docs.flatMap((d) => d.chunks);
    const goalMap = new Map();
    for (const d of docs) for (const g of d.learningGoals ?? []) if (!goalMap.has(g.id)) goalMap.set(g.id, g.text);
    return { chunks, goals: [...goalMap.entries()].map(([id, text]) => ({ id, text })), docs };
  }

  /** Der Titel ist Pflicht: er steht im Prompt und später im Lehrerbereich. */
  function titelOder(res, wert) {
    const titel = String(wert ?? '').trim();
    if (titel.length >= 3) return titel;
    fail(res, 400, 'Bitte einen Titel für den Fragensatz angeben.');
    return null;
  }

  api.post('/prompt', nurLokal, wrap(async (req, res) => {
    const titel = titelOder(res, req.body?.titel);
    if (!titel) return;
    const { chunks, goals } = collectChunks(req.body?.dokumentIds);
    const prompt = generate.buildCopyPrompt({
      chunks,
      title: titel,
      subject: req.body?.fach || 'Geschichte',
      level: req.body?.stufe || '2. Sek E',
      goals: req.body?.lernziele ?? goals,
      perStep: Number(req.body?.proStufe) || 3,
    });
    res.json({ prompt, zeichen: prompt.length, lernziele: goals });
  }));

  api.post('/generieren', nurLokal, wrap(async (req, res) => {
    if (!generate.hasApiKey()) {
      return fail(res, 400, 'Kein ANTHROPIC_API_KEY in .env. Bitte Weg B verwenden (Prompt kopieren).');
    }
    const titel = titelOder(res, req.body?.titel);
    if (!titel) return;
    const { chunks, goals } = collectChunks(req.body?.dokumentIds);
    const result = await generate.generateQuestions({
      chunks,
      title: titel,
      subject: req.body?.fach || 'Geschichte',
      level: req.body?.stufe || '2. Sek E',
      goals: req.body?.lernziele ?? goals,
      perStep: Number(req.body?.proStufe) || 3,
    });
    res.json({ set: result.data, warnungen: result.warnings });
  }));

  api.post('/importieren', wrap(async (req, res) => {
    const result = validateSet(req.body?.text ?? req.body?.json ?? '');
    if (!result.ok) return fail(res, 400, result.errors.join('\n'));
    res.json({ set: result.data, warnungen: result.warnings });
  }));

  api.post('/frage-neu', nurLokal, wrap(async (req, res) => {
    if (!generate.hasApiKey()) return fail(res, 400, 'Dafür braucht es einen ANTHROPIC_API_KEY in .env.');
    const { chunks, goals } = collectChunks(req.body?.dokumentIds);
    const frage = req.body?.frage;
    if (!frage?.question) return fail(res, 400, 'Es fehlt die bisherige Frage.');
    const neu = await generate.regenerateQuestion({
      question: frage, chunks,
      subject: req.body?.fach, level: req.body?.stufe, goals: req.body?.lernziele ?? goals,
    });
    res.json({ frage: neu });
  }));

  // ---- Klassenliste ----

  api.post('/klassenliste', nurLokal, upload.single('datei'), wrap(async (req, res) => {
    let text = req.body?.text ?? '';
    if (req.file) {
      text = await fs.readFile(req.file.path, 'utf8');
      await fs.unlink(req.file.path).catch(() => {});
    }
    const namen = String(text)
      .split(/\r?\n|;|,/)
      .map((n) => n.trim().replace(/\s+/g, ' '))
      .filter((n) => n.length >= 2 && !/^name/i.test(n));
    const eindeutig = [...new Map(namen.map((n) => [n.toLowerCase(), n])).values()];
    res.json({ namen: eindeutig });
  }));

  // ---- Spiele ----

  api.get('/spiele', (_req, res) => res.json({ spiele: db.listGames() }));

  api.post('/spiele', wrap(async (req, res) => {
    const setId = Number(req.body?.setId);
    const mode = req.body?.modus || 'lernstand';
    if (!MODES[mode]) return fail(res, 400, 'Unbekannter Modus.');
    const settings = { ...defaultSettings(mode), ...(req.body?.einstellungen ?? {}) };
    const game = engine.createGame({
      setId, mode, settings,
      classList: Array.isArray(req.body?.klassenliste) && req.body.klassenliste.length
        ? req.body.klassenliste : null,
    });
    res.json({ spiel: game, joinUrl: joinUrl(game.code) });
  }));

  api.get('/spiele/:id', (req, res) => {
    engine.aufholenSpiel(Number(req.params.id));
    const d = engine.dashboard(Number(req.params.id));
    if (!d) return fail(res, 404, 'Spiel nicht gefunden.');
    res.json({ dashboard: d, joinUrl: joinUrl(d.game.code, req) });
  });

  // Beamer ohne Dauerverbindung: Er fragt regelmässig nach dem aktuellen Bild.
  api.get('/spiele/:id/beamer', (req, res) => {
    engine.aufholenSpiel(Number(req.params.id));
    const b = engine.beamer(Number(req.params.id));
    if (!b) return fail(res, 404, 'Spiel nicht gefunden.');
    res.json({ beamer: b });
  });

  api.get('/spiele/:id/qr', wrap(async (req, res) => {
    const game = engine.game(Number(req.params.id));
    if (!game) return fail(res, 404, 'Spiel nicht gefunden.');
    const url = joinUrl(game.code);
    const dataUrl = await QRCode.toDataURL(url, { width: 640, margin: 1, errorCorrectionLevel: 'M' });
    res.json({ code: game.code, joinUrl: url, qr: dataUrl });
  }));

  api.post('/spiele/:id/start', (req, res) => res.json({ spiel: engine.startGame(Number(req.params.id)) }));
  api.post('/spiele/:id/pause', (req, res) => res.json({ spiel: engine.pauseGame(Number(req.params.id)) }));
  api.post('/spiele/:id/fortsetzen', (req, res) => res.json({ spiel: engine.resumeGame(Number(req.params.id)) }));
  api.post('/spiele/:id/beenden', (req, res) => res.json({ spiel: engine.endGame(Number(req.params.id)) }));

  api.post('/spiele/:id/weiter', (req, res) => {
    const state = engine.advanceArena(Number(req.params.id));
    if (!state) return fail(res, 400, 'Dieses Spiel läuft nicht im Modus «Herausforderer».');
    res.json({ arena: state });
  });

  api.patch('/spiele/:id/einstellungen', wrap(async (req, res) => {
    const settings = engine.updateSettings(Number(req.params.id), req.body?.einstellungen ?? {});
    res.json({ einstellungen: settings });
  }));

  api.post('/spiele/:id/spieler/:pid/zuruecksetzen', (req, res) => {
    engine.resetPlayer(Number(req.params.id), Number(req.params.pid));
    res.json({ ok: true });
  });

  api.delete('/spiele/:id/spieler/:pid', (req, res) => {
    engine.removePlayer(Number(req.params.id), Number(req.params.pid));
    res.json({ ok: true });
  });

  api.delete('/spiele/:id', (req, res) => {
    db.deleteGame(Number(req.params.id));
    res.json({ ok: true });
  });

  // ---- Resultate und Auswertung ----

  api.get('/spiele/:id/resultate', (req, res) => {
    const data = analysis.results(Number(req.params.id));
    if (!data) return fail(res, 404, 'Spiel nicht gefunden.');
    res.json(data);
  });

  api.get('/spiele/:id/auswertung', (req, res) => {
    const id = Number(req.params.id);
    const fragen = analysis.perQuestion(id);
    const lernziele = analysis.perGoal(id);
    if (!fragen) return fail(res, 404, 'Spiel nicht gefunden.');
    res.json({ fragen: fragen.rows, lernziele: lernziele.rows, schwerste: engine.hardestQuestion(id) });
  });

  api.get('/spiele/:id/protokoll/:pid', (req, res) => {
    const data = analysis.protocol(Number(req.params.id), Number(req.params.pid));
    if (!data) return fail(res, 404, 'Protokoll nicht gefunden.');
    res.json(data);
  });

  api.get('/spiele/:id/protokoll/:pid/csv', (req, res) => {
    const data = analysis.protocol(Number(req.params.id), Number(req.params.pid));
    if (!data) return fail(res, 404, 'Protokoll nicht gefunden.');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="protokoll-${encodeURIComponent(data.player.name)}.csv"`);
    res.send(exporter.protocolCsv(data));
  });

  api.get('/spiele/:id/resultate/csv', (req, res) => {
    const csv = exporter.resultsCsv(Number(req.params.id));
    if (!csv) return fail(res, 404, 'Spiel nicht gefunden.');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="resultate.csv"');
    res.send(csv);
  });

  api.get('/spiele/:id/resultate/xlsx', wrap(async (req, res) => {
    const buffer = await exporter.resultsXlsx(Number(req.params.id));
    if (!buffer) return fail(res, 404, 'Spiel nicht gefunden.');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="resultate.xlsx"');
    res.send(Buffer.from(buffer));
  }));

  // ---- Datenschutz ----

  api.post('/daten-loeschen', wrap(async (req, res) => {
    if (req.body?.alles) {
      db.deleteEverything();
      await fs.rm(UPLOAD_DIR, { recursive: true, force: true }).catch(() => {});
      await fs.mkdir(UPLOAD_DIR, { recursive: true }).catch(() => {});
      return res.json({ ok: true, umfang: 'alles' });
    }
    db.deleteAllGameData();
    res.json({ ok: true, umfang: 'spieldaten' });
  }));

  // Letzte Auffanglinie: Ohne das antwortet Express mit einer HTML-Seite
  // «Internal Server Error». Die Oberflaeche erwartet aber JSON und zeigt
  // sonst den rohen HTML-Text an.
  api.use((err, _req, res, _next) => {
    console.error('Unbehandelter Fehler in der API:', err);
    if (res.headersSent) return;
    res.status(500).json({ fehler: 'Unerwarteter Fehler im Server.', detail: String(err?.message ?? err) });
  });

  return api;
}
