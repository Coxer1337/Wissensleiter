/* Die Wissensleiter – animierte Figuren für den Modus «Herausforderer».
 *
 * Jede Person bekommt beim Beitreten einen Avatar zugelost (Emoji + Trikotfarbe).
 * Dieses Modul legt darüber eine zweite Schicht: Gibt es zu einem Avatar ein
 * Bild, wird das Bild gezeigt; gibt es keines, bleibt das Emoji stehen. So
 * funktioniert das Spiel weiter, auch wenn noch kein einziges Bild da ist – und
 * es wird Stück für Stück schöner, sobald welche im Ordner liegen.
 *
 * Dateien gehören nach  public/figuren/  und heissen
 *
 *     <figur>-<zustand>.gif        z. B.  fuchs-denken.gif
 *
 * Welche Dateien es gibt, steht in public/figuren/figuren.json. Fehlt die
 * Datei oder ist eine Figur nicht aufgeführt, zeigt die Wissensleiter das
 * Emoji – das ist kein Fehler, sondern der Normalfall vor dem ersten Bild.
 */
const WLFiguren = (() => {
  'use strict';

  /** Die Truppe. Reihenfolge nie ändern – sie bestimmt, wer welche Figur hat. */
  const FIGUREN = [
    'fuchs', 'panda', 'loewe', 'frosch', 'eule',
    'roboter', 'drache', 'pinguin', 'astronaut', 'kaktus',
  ];

  /** Zustände, passend zu den Phasen des Spiels. */
  const ZUSTAENDE = ['ruhe', 'denken', 'jubel', 'enttaeuschung', 'sieg'];

  /** Welcher Zustand gehört zu welcher Phase? */
  function zustandFuer(phase, a = {}) {
    if (phase === 'finale') return a.licht === 'gold' || a.alive ? 'sieg' : 'enttaeuschung';
    if (phase === 'reveal_arena' || phase === 'reveal_answer') {
      if (a.licht === 'gruen') return 'jubel';
      if (a.licht === 'rot' || a.raus === 'rot') return 'enttaeuschung';
      return 'ruhe';
    }
    if (phase === 'question') return a.eingeloggt ? 'ruhe' : 'denken';
    if (phase === 'locked') return 'ruhe';
    return 'ruhe';
  }

  /**
   * Welche Figur gehört zu diesem Avatar?
   *
   * Aus dem Emoji gerechnet, nicht gespeichert: Dieselbe Person behält damit
   * ihre Figur, solange sie ihren Avatar behält, und es braucht keine neue
   * Spalte in der Datenbank. Niemand kann sie sich aussuchen – gewollt.
   */
  function figurFuer(emoji) {
    const text = String(emoji ?? '');
    let summe = 0;
    for (const zeichen of text) summe += zeichen.codePointAt(0);
    return FIGUREN[summe % FIGUREN.length];
  }

  // ---------- Welche Bilder gibt es wirklich? ----------

  let vorhanden = new Set();   // "fuchs-denken"
  let geladen = false;

  /** Einmal pro Seite nachschauen, welche Bilder im Ordner liegen. */
  async function laden() {
    if (geladen) return vorhanden;
    geladen = true;
    try {
      const r = await fetch('/figuren/figuren.json', { cache: 'no-cache' });
      if (!r.ok) return vorhanden;
      const liste = await r.json();
      if (Array.isArray(liste?.dateien)) vorhanden = new Set(liste.dateien);
    } catch {
      /* Kein Ordner, keine Bilder - die Emoji übernehmen. */
    }
    return vorhanden;
  }

  /** Bildadresse für Figur und Zustand, oder null wenn es das Bild nicht gibt. */
  function bild(figur, zustand) {
    const name = `${figur}-${zustand}`;
    if (!vorhanden.has(name)) return null;
    return `/figuren/${name}.gif`;
  }

  /** Gibt es überhaupt Bilder? Für Hinweise im Lehrerbereich. */
  const istBereit = () => vorhanden.size > 0;

  return { FIGUREN, ZUSTAENDE, zustandFuer, figurFuer, laden, bild, istBereit };
})();

if (typeof window !== 'undefined') window.WLFiguren = WLFiguren;
