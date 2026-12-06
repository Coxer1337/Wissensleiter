// REST-Schnittstelle: Lehrerbereich (geschützt) und Beitreten (offen).
import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs/promises';
import QRCode from 'qrcode';

import * as db from '../db.js';
import * as engine from '../engine.js';
import * as analysis from '../analysis.js';
import * as exporter from '../export.js';
import * as generate from '../generate.js';
import { extractFile } from '../extract.js';
import { validateSet, warningsFor } from '../schema.js';
import { defaultSettings, MODES, TOTAL_STEPS } from '../defaults.js';
import { checkPassword, createToken, requireTeacher, revokeToken } from '../auth.js';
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

export function createApi({ port }) {
  const api = express.Router();
  api.use(express.json({ limit: '20mb' }));

  const fail = (res, status, message) => res.status(status).json({ fehler: message });
  const wrap = (handler) => async (req, res) => {
    try { await handler(req, res); } catch (err) {
      console.error('API-Fehler:', err);
      if (!res.headersSent) fail(res, 400, err.message || 'Unbekannter Fehler');
    }
  };

  const joinUrl = (code) => `http://${lanIp()}:${port}/play/${code ? `?code=${code}` : ''}`;

  // ================= offen =================

  api.get('/info', (_req, res) => {
    res.json({
      ip: lanIp(),
      port,
      alleIps: allLanIps(),
      joinUrl: joinUrl(),
      lehrerUrl: `http://localhost:${port}/teacher/`,
      beamerUrl: `http://localhost:${port}/beamer/`,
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

  api.get('/spiel/:code', (req, res) => {
    const game = engine.gameByCode(req.params.code);
    if (!game) return fail(res, 404, 'Spielcode unbekannt.');
    const taken = new Set(db.listPlayers(game.id).map((p) => p.name.toLowerCase()));
    res.json({
      code: game.code,
      status: game.status,
      mode: game.mode,
      klassenliste: Array.isArray(game.classList)
        ? game.classList.filter((n) => !taken.has(n.toLowerCase()))
        : null,
    });
  });

  api.post('/beitreten', wrap(async (req, res) => {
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

  api.post('/upload', upload.array('dateien'), wrap(async (req, res) => {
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

  api.post('/prompt', wrap(async (req, res) => {
    const { chunks, goals } = collectChunks(req.body?.dokumentIds);
    const prompt = generate.buildCopyPrompt({
      chunks,
      title: req.body?.titel || 'Fragensatz',
      subject: req.body?.fach || 'Geschichte',
      level: req.body?.stufe || '2. Sek E',
      goals: req.body?.lernziele ?? goals,
      perStep: Number(req.body?.proStufe) || 3,
    });
    res.json({ prompt, zeichen: prompt.length, lernziele: goals });
  }));

  api.post('/generieren', wrap(async (req, res) => {
    if (!generate.hasApiKey()) {
      return fail(res, 400, 'Kein ANTHROPIC_API_KEY in .env. Bitte Weg B verwenden (Prompt kopieren).');
    }
    const { chunks, goals } = collectChunks(req.body?.dokumentIds);
    const result = await generate.generateQuestions({
      chunks,
      title: req.body?.titel || 'Fragensatz',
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

  api.post('/frage-neu', wrap(async (req, res) => {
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

  api.post('/klassenliste', upload.single('datei'), wrap(async (req, res) => {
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
    const d = engine.dashboard(Number(req.params.id));
    if (!d) return fail(res, 404, 'Spiel nicht gefunden.');
    res.json({ dashboard: d, joinUrl: joinUrl(d.game.code) });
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

  return api;
}
