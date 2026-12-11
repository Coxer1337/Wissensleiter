# Die Figuren der Wissensleiter

Zehn Figuren, im Modus «Herausforderer» auf dem Beamer. Zugelost, nicht
wählbar – wie die Mii-Figuren auf der Wii.

| Datei | Figur |
|---|---|
| `fuchs.webp` | Fuchs |
| `panda.webp` | Panda |
| `loewe.webp` | Löwe |
| `frosch.webp` | Frosch |
| `eule.webp` | Eule |
| `roboter.webp` | Roboter |
| `drache.webp` | Drache |
| `pinguin.webp` | Pinguin |
| `astronaut.webp` | Astronaut |
| `kaktus.webp` | Kaktus |

## Ein Standbild genügt

Die Bewegung rechnet der Browser, nicht die Datei: Atmen, Wippen während der
Frage, ein Hüpfer beim Richtig, Absacken beim Falsch. Darum braucht es **ein**
Bild pro Figur und keine vierzig Animationsdateien. Das Tempo steht in
`public/shared/arena.css` und lässt sich dort in einer Zeile ändern.

Grün, Rot und Gold macht ebenfalls die App – der Rahmen um das Bild färbt
sich. Ins Bild gehört davon nichts.

## Ein Bild austauschen oder ergänzen

1. Bild in diesen Ordner legen, benannt wie in der Tabelle.
   Erlaubt sind `.webp`, `.png`, `.jpg`, `.avif` und `.gif`.
2. `npm run figuren` ausführen. Das schreibt `figuren.json`, und die App
   nimmt das Bild beim nächsten Laden der Seite.

Fehlt eine Datei, zeigt die Wissensleiter dort das Emoji. Das Spiel läuft
also auch mit drei Bildern oder mit gar keinem.

## Anforderungen an ein neues Bild

- Quadratisch, mindestens 512 × 512.
- Brustbild von vorne: Kopf, Schultern, **graues** T-Shirt. Die Farbe der
  Person steckt im Rahmen, nicht im Hemd.
- Hintergrund dunkelblau (`#0a1138`) oder durchsichtig.
- Keine Schrift, keine Zahlen, kein Rahmen im Bild.
- Freundlich und neutral – die Figur steht für ein Kind in der Klasse.

## Eigenes Bild für einen Zustand

Wer für eine Figur ein eigenes Bild für Jubel oder Enttäuschung hat, legt es
als `<figur>-<zustand>.<endung>` daneben, zum Beispiel `fuchs-jubel.webp`.
Zustände: `ruhe`, `denken`, `jubel`, `enttaeuschung`, `sieg`. Gibt es keines,
nimmt die App das Standbild und bewegt es.

`figuren.json` schreibt `npm run figuren` – nicht von Hand ändern.
