/**
 * Welche Adresse bekommen die Handys?
 *
 * Das ist im Schulzimmer und im Internet nicht dasselbe, darum steht die Regel
 * hier an einem Ort - und ist so auch prüfbar (tests/beitrittsadresse.test.js):
 *
 *  1. Steht OEFFENTLICHE_URL in der Umgebung, gilt sie. Damit kann man eine
 *     eigene Domain erzwingen.
 *  2. Sonst die Adresse, unter der die Seite gerade aufgerufen wurde. Auf
 *     Vercel ist das die richtige: wer die Seite erreicht, erreicht auch das
 *     Spiel.
 *  3. Nur wenn die Lehrperson am eigenen Laptop sitzt (localhost), wird die
 *     LAN-Adresse genommen - denn «localhost» führt die Handys ins Leere.
 *
 * Eine private Adresse darf also nie herauskommen, wenn die Seite über eine
 * öffentliche Domain offen ist.
 */
import { lanIp } from './net.js';

/** Wurde die Seite auf dem Laptop selbst geöffnet? */
export function istLokalerHost(host) {
  const h = String(host ?? '');
  return !h
    || h.startsWith('localhost')
    || h.startsWith('127.0.0.1')
    || h.startsWith('[::1]');
}

/**
 * @param {{host?: string, proto?: string}|null} anfrage  Kopfzeilen der Anfrage
 * @param {{port: number, oeffentlich?: string, ip?: string}} opt
 */
export function basis(anfrage, { port, oeffentlich = process.env.OEFFENTLICHE_URL, ip = null } = {}) {
  if (oeffentlich) return String(oeffentlich).replace(/\/+$/, '');
  const host = anfrage?.host ?? '';
  if (host && !istLokalerHost(host)) {
    return `${anfrage?.proto || 'http'}://${host}`;
  }
  return `http://${ip ?? lanIp()}:${port}`;
}

/** Adresse zum Mitspielen, mit Spielcode wenn vorhanden. */
export function beitrittsUrl(anfrage, opt, code = null) {
  return `${basis(anfrage, opt)}/play/${code ? `?code=${code}` : ''}`;
}

/**
 * Adresse für die Lehrperson selbst. Am eigenen Laptop ist «localhost» richtig,
 * von auswärts dieselbe Adresse, unter der die Seite gerade offen ist.
 */
export function eigeneUrl(anfrage, opt, pfad) {
  const lokal = istLokalerHost(anfrage?.host ?? '');
  return `${lokal ? `http://localhost:${opt.port}` : basis(anfrage, opt)}${pfad}`;
}
