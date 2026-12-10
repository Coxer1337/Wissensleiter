# Animierte Figuren

Hier hinein kommen die Bilder der Herausforderer-Figuren. Solange der Ordner
leer ist, zeigt die Wissensleiter die Emoji – es geht nichts kaputt.

## Dateinamen

```
<figur>-<zustand>.gif
```

**Zehn Figuren** (die Reihenfolge nie ändern, sie bestimmt die Zuteilung):

`fuchs` · `panda` · `loewe` · `frosch` · `eule`
`roboter` · `drache` · `pinguin` · `astronaut` · `kaktus`

**Fünf Zustände:**

| Zustand | Wann er läuft | Länge |
|---|---|---|
| `ruhe` | Lobby, Überleitung, nach dem Einloggen | 3 s, Schleife |
| `denken` | während die Frage läuft | 4 s, Schleife |
| `jubel` | richtig geantwortet | 4,5 s |
| `enttaeuschung` | falsch geantwortet | 4,5 s |
| `sieg` | Finale, für die Champions | 5 s, Schleife |

Beispiel: `fuchs-denken.gif`, `panda-jubel.gif`

## Anforderungen

- quadratisch, 512 × 512, Hintergrund `#0a1138` oder durchsichtig
- unter 150 kB pro Datei (25 Figuren gleichzeitig auf dem Beamer!)
- keine Schrift im Bild – Namen und Fragennummer legt die App darüber
- Trikotfarbe grau lassen, die Farbe kommt aus dem Spiel

## Eintragen

Jede fertige Datei in `figuren.json` unter `dateien` eintragen, ohne `.gif`:

```json
{ "dateien": ["fuchs-ruhe", "fuchs-denken", "panda-ruhe"] }
```

Danach Beamer-Seite neu laden. Was nicht eingetragen ist, bleibt ein Emoji –
du kannst also mit einer einzigen Figur anfangen.

## Wer bekommt welche Figur?

Niemand sucht sie sich aus. Die Figur wird aus dem zugelosten Avatar-Emoji
gerechnet (`public/shared/figuren.js`), bleibt für diese Person stabil und
lässt sich nicht einstellen – wie die Mii-Figuren auf der Wii.
