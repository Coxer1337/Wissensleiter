// Passwortschutz für den Lehrerbereich und – beim Betrieb im Internet – für die Klasse.
//
// Die Tokens sind signiert statt gespeichert. Grund: Auf Vercel beantwortet jede
// Anfrage womöglich eine andere Maschine, die von einer Liste im Arbeitsspeicher
// nichts wüsste. Ein signiertes Token trägt seine Gültigkeit in sich: Der Server
// rechnet die Unterschrift nach und weiss sofort, ob er es selbst ausgestellt hat.
import crypto from 'node:crypto';

const GUELTIG_MS = 12 * 60 * 60 * 1000; // 12 Stunden

export function teacherPassword() {
  return process.env.TEACHER_PASSWORD ?? 'lehrer';
}

/** Passwort für die Lernenden. Leer = kein Passwort (Schulzimmer im eigenen WLAN). */
export function classPassword() {
  return process.env.CLASS_PASSWORD ?? '';
}

export function brauchtKlassenPasswort() {
  return classPassword().length > 0;
}

/**
 * Schlüssel zum Unterschreiben. Eigene Variable, wenn vorhanden – sonst aus dem
 * Lehrerpasswort abgeleitet, damit die lokale Installation ohne Zusatzeinstellung
 * funktioniert. Ändert sich das Passwort, werden alte Tokens ungültig. Das ist
 * gewollt.
 */
function schluessel() {
  const roh = process.env.SESSION_SECRET || `wissensleiter:${teacherPassword()}`;
  return crypto.createHash('sha256').update(roh).digest();
}

const b64 = (buf) => Buffer.from(buf).toString('base64url');

function gleich(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  if (x.length !== y.length) return false;
  return crypto.timingSafeEqual(x, y);
}

function unterschrift(daten) {
  return b64(crypto.createHmac('sha256', schluessel()).update(daten).digest());
}

export function checkPassword(password) {
  return gleich(teacherPassword(), String(password ?? ''));
}

export function checkClassPassword(password) {
  if (!brauchtKlassenPasswort()) return true;
  return gleich(classPassword(), String(password ?? ''));
}

/** Token für eine Rolle ausstellen: «lehrer» oder «klasse». */
export function createToken(rolle = 'lehrer') {
  const daten = b64(JSON.stringify({ r: rolle, exp: Date.now() + GUELTIG_MS }));
  return `${daten}.${unterschrift(daten)}`;
}

/** Prüft Unterschrift, Ablauf und – wenn verlangt – die Rolle. */
export function readToken(token) {
  if (!token || typeof token !== 'string') return null;
  const [daten, sig] = token.split('.');
  if (!daten || !sig) return null;
  if (!gleich(sig, unterschrift(daten))) return null;
  let inhalt;
  try { inhalt = JSON.parse(Buffer.from(daten, 'base64url').toString('utf8')); } catch { return null; }
  if (!inhalt?.exp || inhalt.exp < Date.now()) return null;
  return inhalt;
}

export function isValidToken(token, rolle = 'lehrer') {
  const inhalt = readToken(token);
  return Boolean(inhalt && inhalt.r === rolle);
}

/**
 * Signierte Tokens lassen sich nicht einzeln zurückziehen – sie laufen ab.
 * Die Funktion bleibt, damit der Abmelde-Knopf im Lehrerbereich weiter geht;
 * das Handy wirft das Token dabei selbst weg.
 */
export function revokeToken() { /* nichts zu tun */ }

/** Express-Middleware für alle Lehrer-Routen. */
export function requireTeacher(req, res, next) {
  const token = req.get('x-lehrer-token') || req.query.token;
  if (!isValidToken(token, 'lehrer')) {
    res.status(401).json({ fehler: 'Nicht angemeldet. Bitte im Lehrerbereich das Passwort eingeben.' });
    return;
  }
  next();
}

/**
 * Middleware für das Beitreten von zuhause. Ist kein Klassenpasswort gesetzt,
 * lässt sie alles durch – im Schulzimmer soll niemand ein Passwort tippen müssen.
 */
export function requireClass(req, res, next) {
  if (!brauchtKlassenPasswort()) return next();
  const token = req.get('x-klassen-token') || req.body?.klassenToken || req.query.klassenToken;
  if (isValidToken(token, 'klasse') || isValidToken(token, 'lehrer')) return next();
  res.status(401).json({ fehler: 'Bitte zuerst das Klassenpasswort eingeben.', code: 'klassenpasswort' });
}
