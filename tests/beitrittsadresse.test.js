/**
 * Welche Adresse steht im QR-Code?
 *
 * Der Fehler, der diese Tests nötig gemacht hat: Im Internet-Betrieb zeigte der
 * QR-Code auf die LAN-Adresse des Lehrer-Laptops. Die Handys der Lernenden
 * kamen damit nirgends hin.
 */
import { describe, it, expect } from 'vitest';
import { basis, beitrittsUrl, eigeneUrl, istLokalerHost } from '../server/adressen.js';

const opt = { port: 3000, ip: '192.168.1.42', oeffentlich: '' };
const vercel = { host: 'wissensleiter.vercel.app', proto: 'https' };
const lokal = { host: 'localhost:3000', proto: 'http' };

describe('Lokal oder von auswärts?', () => {
  it('erkennt den eigenen Laptop', () => {
    expect(istLokalerHost('localhost:3000')).toBe(true);
    expect(istLokalerHost('127.0.0.1:3000')).toBe(true);
    expect(istLokalerHost('[::1]:3000')).toBe(true);
    expect(istLokalerHost('')).toBe(true);
  });

  it('erkennt eine öffentliche Adresse', () => {
    expect(istLokalerHost('wissensleiter.vercel.app')).toBe(false);
    expect(istLokalerHost('192.168.1.42:3000')).toBe(false);
  });
});

describe('Beitrittsadresse', () => {
  it('nimmt im Internet-Betrieb die aufgerufene Adresse', () => {
    expect(beitrittsUrl(vercel, opt)).toBe('https://wissensleiter.vercel.app/play/');
  });

  it('hängt den Spielcode an', () => {
    expect(beitrittsUrl(vercel, opt, 'AB12')).toBe('https://wissensleiter.vercel.app/play/?code=AB12');
  });

  it('nimmt im Schulzimmer die LAN-Adresse, nicht localhost', () => {
    const url = beitrittsUrl(lokal, opt);
    expect(url).toBe('http://192.168.1.42:3000/play/');
    expect(url).not.toContain('localhost');
  });

  it('gibt niemals eine private Adresse heraus, wenn die Seite öffentlich offen ist', () => {
    const url = beitrittsUrl(vercel, opt);
    expect(url).not.toContain('localhost');
    expect(url).not.toMatch(/192\.168\.|\b10\.\d+\.|127\.0\.0\.1/);
  });

  it('lässt sich mit OEFFENTLICHE_URL erzwingen und schluckt den Schrägstrich am Ende', () => {
    const mitUrl = { port: 3000, ip: '192.168.1.42', oeffentlich: 'https://quiz.schule.ch/' };
    expect(beitrittsUrl(lokal, mitUrl)).toBe('https://quiz.schule.ch/play/');
    expect(beitrittsUrl(vercel, mitUrl)).toBe('https://quiz.schule.ch/play/');
  });

  it('bleibt ohne Anfrage bei der LAN-Adresse (Spielstart ohne Kopfzeilen)', () => {
    expect(basis(null, opt)).toBe('http://192.168.1.42:3000');
  });
});

describe('Adresse für die Lehrperson', () => {
  it('ist am eigenen Laptop localhost', () => {
    expect(eigeneUrl(lokal, opt, '/teacher/')).toBe('http://localhost:3000/teacher/');
  });

  it('ist im Internet die öffentliche Adresse', () => {
    expect(eigeneUrl(vercel, opt, '/beamer/')).toBe('https://wissensleiter.vercel.app/beamer/');
  });
});
