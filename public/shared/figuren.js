/* Die Wissensleiter – Figuren für den Modus «Herausforderer».
 *
 * Jede Person bekommt beim Beitreten einen Avatar zugelost (Emoji + Farbe).
 * Dieses Modul legt darüber eine zweite Schicht: Gibt es zu einer Figur ein
 * Bild, wird das Bild gezeigt; gibt es keines, bleibt das Emoji stehen. So
 * läuft das Spiel auch ohne ein einziges Bild weiter.
 *
 * Bewegung kommt NICHT aus den Bildern, sondern aus CSS (shared/arena.css):
 * Atmen, Wippen, Hüpfen und Absacken rechnet der Browser. Darum genügt EIN
 * Standbild pro Figur – keine 40 Animationsdateien, scharfe Ränder, und das
 * Tempo lässt sich jederzeit ändern.
 *
 * Dateien liegen in  public/figuren/  und heissen
 *
 *     <figur>.<endung>              z. B.  fuchs.webp      (Standbild)
 *     <figur>-<zustand>.<endung>    z. B.  fuchs-jubel.webp (freiwillig)
 *
 * Welche Dateien es gibt, schreibt «npm run figuren» in figuren.json.
 */
const WLFiguren = (() => {
  'use strict';

  /** Die Truppe. Reihenfolge nie ändern – sie bestimmt, wer welche Figur hat. */
  const FIGUREN = [
    'fuchs', 'panda', 'loewe', 'frosch', 'eule',
    'roboter', 'drache', 'pinguin', 'astronaut', 'kaktus',
  ];

  /** Zustände, abgeleitet aus der Phase des Spiels. */
  const ZUSTAENDE = ['ruhe', 'denken', 'jubel', 'enttaeuschung', 'sieg'];

  /** Welcher Zustand gehört zu welcher Phase? */
  function zustandFuer(phase, a = {}) {
    if (phase === 'finale') return (a.licht === 'gold' || a.alive) ? 'sieg' : 'enttaeuschung';
    if (phase === 'reveal_arena' || phase === 'reveal_answer') {
      if (a.licht === 'gruen') return 'jubel';
      if (a.licht === 'rot' || a.raus === 'rot') return 'enttaeuschung';
      return 'ruhe';
    }
    if (phase === 'question') return a.eingeloggt ? 'ruhe' : 'denken';
    return 'ruhe';
  }

  /**
   * Welche Figur gehört zu diesem Avatar?
   *
   * Aus dem Emoji gerechnet, nicht gespeichert: Dieselbe Person behält ihre
   * Figur, solange sie ihren Avatar behält, und es braucht keine neue Spalte
   * in der Datenbank. Aussuchen kann sie sich niemand – so gewollt.
   */
  function figurFuer(emoji) {
    let summe = 0;
    for (const zeichen of String(emoji ?? '')) summe += zeichen.codePointAt(0);
    return FIGUREN[summe % FIGUREN.length];
  }

  // ---------- Welche Bilder gibt es wirklich? ----------

  let dateien = new Map();   // "fuchs" oder "fuchs-jubel" -> "fuchs.webp"
  let geladen = false;

  /** Einmal pro Seite nachschauen, welche Bilder im Ordner liegen. */
  async function laden() {
    if (geladen) return dateien;
    geladen = true;
    try {
      const r = await fetch('/figuren/figuren.json', { cache: 'no-cache' });
      if (!r.ok) return dateien;
      const inhalt = await r.json();
      for (const name of inhalt?.dateien ?? []) {
        dateien.set(String(name).replace(/\.[^.]+$/, ''), name);
      }
    } catch {
      /* Kein Ordner, keine Bilder - die Emoji übernehmen. */
    }
    return dateien;
  }

  /**
   * Bildadresse für Figur und Zustand.
   *
   * Erst das Bild für genau diesen Zustand, sonst das Standbild der Figur,
   * sonst nichts (dann zeigt die Arena das Emoji).
   */
  function bild(figur, zustand) {
    const datei = dateien.get(`${figur}-${zustand}`) ?? dateien.get(figur);
    return datei ? `/figuren/${datei}` : null;
  }

  /** Gibt es überhaupt Bilder? */
  const istBereit = () => dateien.size > 0;

  return { FIGUREN, ZUSTAENDE, zustandFuer, figurFuer, laden, bild, istBereit };
})();

if (typeof window !== 'undefined') window.WLFiguren = WLFiguren;
