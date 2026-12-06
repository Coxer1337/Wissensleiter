// Einfacher Passwortschutz für den Lehrerbereich.
// Das Passwort steht in .env. Die Tokens leben nur im Arbeitsspeicher.
import crypto from 'node:crypto';

const tokens = new Map(); // token -> ablauf (ms)
const GUELTIG_MS = 12 * 60 * 60 * 1000; // 12 Stunden

function aufraeumen() {
  const now = Date.now();
  for (const [t, exp] of tokens) if (exp < now) tokens.delete(t);
}

export function teacherPassword() {
  return process.env.TEACHER_PASSWORD ?? 'lehrer';
}

export function checkPassword(password) {
  const expected = Buffer.from(teacherPassword());
  const given = Buffer.from(String(password ?? ''));
  if (expected.length !== given.length) return false;
  return crypto.timingSafeEqual(expected, given);
}

export function createToken() {
  aufraeumen();
  const token = crypto.randomBytes(24).toString('hex');
  tokens.set(token, Date.now() + GUELTIG_MS);
  return token;
}

export function isValidToken(token) {
  if (!token) return false;
  aufraeumen();
  const exp = tokens.get(token);
  if (!exp) return false;
  if (exp < Date.now()) { tokens.delete(token); return false; }
  return true;
}

export function revokeToken(token) {
  tokens.delete(token);
}

/** Express-Middleware für alle Lehrer-Routen. */
export function requireTeacher(req, res, next) {
  const token = req.get('x-lehrer-token') || req.query.token;
  if (!isValidToken(token)) {
    res.status(401).json({ fehler: 'Nicht angemeldet. Bitte im Lehrerbereich das Passwort eingeben.' });
    return;
  }
  next();
}
