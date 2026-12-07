# Die Wissensleiter

Eine Lernstandsüberprüfung im Stil einer Quizshow: 15 Fragen, die immer schwieriger werden,
Sicherheitsstufen, Joker und Aussteigen. Statt Geld gibt es Punkte, und aus den Punkten wird
eine Schweizer Note (1–6).

Die App läuft auf dem Laptop der Lehrperson im Schulzimmer. Die Lernenden melden sich mit dem
Handy über einen QR-Code an und spielen gleichzeitig, jede und jeder im eigenen Tempo.

**Alle Daten bleiben lokal.** Namen und Resultate liegen ausschliesslich in einer Datei auf dem
Laptop. Ins Internet geht nur dann etwas, wenn die Fragengenerierung über die Claude-API genutzt
wird – und dann ausschliesslich Unterrichtsstoff, nie Schülerdaten.

---

## 1. Installation (einmalig)

1. **Node.js installieren** – die LTS-Version von <https://nodejs.org>. Beim Installieren alles
   so lassen, wie es vorgeschlagen wird.
2. **Terminal im Projektordner öffnen.**
   Windows: im Datei-Explorer in den Ordner `wissensleiter` wechseln, in die Adresszeile
   `powershell` tippen und Enter drücken.
3. **Pakete installieren:**

   ```
   npm install
   ```

4. **Einstellungen anlegen:** Die Datei `.env.example` kopieren und die Kopie `.env` nennen.
   Darin mindestens das Passwort ändern:

   ```
   PORT=3000
   TEACHER_PASSWORD=meinPasswort
   ANTHROPIC_API_KEY=
   ANTHROPIC_MODEL=claude-sonnet-5-5
   ```

## 1b. Auf einen zweiten Laptop holen

Der Code liegt auf GitHub: <https://github.com/Coxer1337/Wissensleiter>

Auf dem anderen Laptop Node.js installieren (siehe oben), dann im Ordner, in dem das
Projekt liegen soll:

```
git clone https://github.com/Coxer1337/Wissensleiter.git wissensleiter
cd wissensleiter
npm install
```

Ohne Git geht es auch: auf GitHub **Code → Download ZIP**, entpacken, und im entpackten
Ordner einmal `npm install` ausführen (oder gleich «Wissensleiter starten.cmd»
doppelklicken – der Starter installiert fehlende Pakete selbst).

**Auf einem Mac** heisst der Starter «Wissensleiter starten.command». Er muss nach dem
Klonen oder Entpacken einmalig ausführbar gemacht werden, sonst passiert beim Doppelklick
nichts:

```
chmod +x "Wissensleiter starten.command"
```

Beim allerersten Doppelklick blockiert macOS heruntergeladene Skripte: einmal
Rechtsklick → Öffnen, danach genügt der Doppelklick.

Zwei Dinge sind bewusst **nicht** im Repo, weil sie auf den einzelnen Laptop gehören:

- **`.env`** mit deinem Passwort. Der Starter legt beim ersten Mal eine Kopie von
  `.env.example` an – darin steht als Passwort `lehrer`. **Vor dem Unterricht ändern.**
- **`data/wissensleiter.db`** mit Namen und Resultaten. Die Datenbank entsteht beim
  ersten Start neu, der Beispiel-Fragensatz mit 45 Fragen wird automatisch geladen.

Eigene Fragensätze nimmst du am einfachsten über «Als JSON exportieren» im Fragen-Editor
mit und importierst sie auf dem anderen Laptop wieder.

## 2. Starten

Im Datei-Explorer doppelklicken auf:

**Wissensleiter starten.cmd**

Das Fenster offen lassen – es ist der Server. Nach fünf Sekunden öffnet sich der
Lehrerbereich von selbst im Browser. Fehlen die Pakete oder die Datei `.env`, legt der
Starter sie beim ersten Mal an.

Wer lieber tippt, nimmt im Projektordner:

```
npm start
```

Im Terminal erscheinen drei Adressen:

```
   Lehrerbereich   http://localhost:3000/teacher/
   Beamer          http://localhost:3000/beamer/
   Für die Handys  http://192.168.1.57:3000/play/
```

Beenden mit `Ctrl+C`.

### Windows-Firewall

Beim allerersten Start fragt Windows, ob Node.js auf das Netzwerk zugreifen darf.
**«Private Netzwerke» ankreuzen und «Zugriff zulassen» klicken.** Sonst finden die Handys den
Laptop nicht. Wurde das Fenster versehentlich weggeklickt: Windows-Einstellungen →
Netzwerk und Internet → Windows-Firewall → «App durch Firewall kommunizieren lassen» → Node.js
für private Netzwerke erlauben.

### Wenn das Schul-WLAN die Geräte trennt

Viele Schulnetze isolieren die Geräte voneinander (Client-Isolation). Dann erreichen die Handys
den Laptop nicht, obwohl alles richtig eingerichtet ist. Lösung: **Hotspot des Lehrer-Handys**
einschalten, Laptop und alle Schüler-Handys damit verbinden, Server neu starten (die Adresse
ändert sich) und den neuen QR-Code zeigen.

---

## 3. Erster Unterrichtseinsatz in 5 Schritten

1. **Starten und anmelden.** Auf «Wissensleiter starten.cmd» doppelklicken; der Browser öffnet den Lehrerbereich. Dort das
   Passwort aus der `.env` eingeben. Beim ersten Start ist bereits ein Beispiel-Fragensatz mit
   45 Fragen geladen – damit kann sofort gespielt werden.
2. **Spiel erstellen.** Reiter «Spiel» → Fragensatz und Modus wählen → «Spiel erstellen».
   Es entsteht ein vierstelliger Spielcode.
3. **Beamer öffnen.** Knopf «Beamer-Ansicht öffnen», dann im neuen Fenster auf «Vollbild».
   Dort erscheinen QR-Code und Spielcode gross für die Klasse.
4. **Starten.** Sobald alle Namen in der Lobby stehen: «Spiel starten». Danach spielt jede und
   jeder im eigenen Tempo. Das Dashboard zeigt live, wer auf welcher Stufe steht.
5. **Auswerten.** Nach dem Spiel «Spiel beenden» → Reiter «Resultate & Auswertung».
   Dort gibt es die Notenliste, die Auswertung pro Frage und pro Lernziel (Ampel) sowie den
   Export als `.xlsx` oder `.csv`.

---

## 4. Eigene Fragen aus den Unterrichtsunterlagen

Reiter **«Unterlagen & Fragen erzeugen»**.

1. **Hochladen:** `.pptx` (Folientexte und Sprechernotizen), `.docx`, `.pdf`, `.txt` oder `.md`.
   Die App liest den Text aus und merkt sich die Quelle (z. B. «Folie 14»). Eine Tabelle mit den
   Spalten «Nr.» und «Ich kann …» wird automatisch als Lernziel-Liste erkannt.
   Mit «Vorschau» lässt sich prüfen, ob der Text sauber ausgelesen wurde.
2. **Fragen erzeugen** – zwei Wege:

   **Weg A – automatisch (mit API-Schlüssel).**
   In der Datei `.env` den Schlüssel eintragen:

   ```
   ANTHROPIC_API_KEY=sk-ant-…
   ```

   Den Schlüssel gibt es unter <https://console.anthropic.com> (Kreditkarte nötig, ein
   Fragensatz kostet wenige Rappen). Nach dem Eintragen den Server neu starten. Dann genügt ein
   Klick auf «Weg A: automatisch erzeugen» – das dauert ein bis zwei Minuten.

   **Weg B – ohne Schlüssel.**
   Klick auf «Weg B: Prompt zum Kopieren». Die App stellt die vollständige Anweisung samt
   Unterrichtsstoff zusammen. Diesen Text kopieren, bei Claude (oder einem anderen Chat)
   einfügen, die Antwort abwarten und wieder in das Feld «Schritt 2» einfügen. Die App prüft die
   Antwort und meldet Fehler verständlich.

3. **Fragen-Editor (bitte immer vor dem Spiel durchgehen).**
   Reiter «Fragensätze»: Jede Frage lässt sich bearbeiten, löschen, duplizieren, von Hand
   ergänzen oder (mit API-Schlüssel) einzeln neu generieren. Die App warnt, wenn eine Stufe
   weniger als 3 Fragen hat oder Fragen doppelt wirken. Fragensätze lassen sich als JSON
   exportieren und wieder importieren.

---

## 5. Die Spielregeln

### Die Leiter

| Block | Stufen | Anspruch | Fragetyp |
|---|---|---|---|
| A – Grundwissen | 1–5 | Grundansprüche | Fakten: wer, was, wann, wo |
| B – Verstehen | 6–10 | erweitert | Zusammenhänge, Ursache und Folge |
| C – Durchblick | 11–15 | hoch | begründen, vergleichen, Quellen deuten |

| Stufe | 1 | 2 | 3 | 4 | **5** | 6 | 7 | 8 | 9 | **10** | 11 | 12 | 13 | 14 | **15** |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Punkte | 12 | 24 | 36 | 48 | **60** | 64 | 68 | 72 | 76 | **80** | 84 | 88 | 92 | 96 | **100** |

**Sicherheitsstufen** sind 5 und 10 (golden markiert).

**Note** = 1 + 5 × Endpunkte / 100, gerundet auf halbe Noten:

- Grundwissen komplett (Stufe 5) = 60 Punkte = **Note 4**
- Verstehen komplett (Stufe 10) = 80 Punkte = **Note 5**
- ganze Leiter (Stufe 15) = 100 Punkte = **Note 6**

### Modus «Lernstand» (Standard, für die Note)

- **3 Herzen.** Eine falsche Antwort (oder abgelaufene Zeit) kostet ein Herz. Die richtige
  Antwort und eine kurze Erklärung werden gezeigt, danach kommt eine **Ersatzfrage derselben
  Stufe**. Die Punkte bleiben erhalten, man fällt nicht zurück.
- **Letztes Herz:** Vor jeder weiteren Frage erscheint die Wahl «Weiterspielen» oder
  «Aussteigen». Wer mit dem letzten Herz falsch antwortet, scheidet aus und fällt auf die letzte
  Sicherheitsstufe zurück (80, 60 oder – vor Stufe 5 – 0 Punkte).
- **Joker** (je einmal): **50:50** (zwei falsche Antworten verschwinden), **Klassen-Joker**
  (echte Live-Abstimmung der Mitspielenden; unter 3 Stimmen wird er nicht verbraucht),
  **Heft-Joker** (Hinweis aus den Unterlagen). Jeder benutzte Joker kostet am Schluss 2 Punkte
  (einstellbar, auch 0).
- **Zeitlimit pro Frage:** Block A 40 s, Block B 60 s, Block C 90 s (einstellbar, auch
  abschaltbar). Der Timer läuft auf dem Server – ein Neuladen der Seite bringt keine neue Zeit.

### Modus «Training» (ohne Note)

Unbegrenzt Herzen, keine Joker-Abzüge, nach jeder Frage eine ausführliche Erklärung mit
Quellenangabe. Ideal zum Üben vor dem Lernstand-Spiel.

### Modus «Klassisch» (zum Spass)

Original-Prinzip: Eine falsche Antwort beendet das Spiel, Rückfall auf die Sicherheitsstufe.
Aussteigen ist jederzeit möglich. Nicht für Noten gedacht.

### Gegen Abschreiben

- Jede Person bekommt pro Stufe eine zufällige Frage aus dem Pool dieser Stufe.
- Die Antworten A–D erscheinen bei jedem Handy in anderer Reihenfolge.
- Welche Antwort richtig ist, weiss nur der Server. Das Handy erfährt es erst nach dem Einloggen.
- Das Dashboard protokolliert, wenn ein Handy während einer Frage in den Hintergrund geht
  (Tab gewechselt). Das ist ein Hinweis, keine Sperre.

---

## 6. Während des Spiels

Auf dem **Dashboard** sieht die Lehrperson für jede Person: Stufe, Punkte, Herzen, benutzte
Joker, Status, Restzeit, Verbindung und wie oft die App verlassen wurde. Möglich sind:
Spiel pausieren (der Timer friert ein), Spiel beenden, einzelne Person zurücksetzen oder
entfernen.

Der **Beamer** zeigt während des Spiels nur die Leiter mit anonymen Markern – wie viele Personen
auf welcher Stufe stehen, **ohne Namen**. Es gibt bewusst kein öffentliches Ranking.
Optional einschaltbar ist die anonyme Statistik «Schwierigste Frage bisher».

---

## 7. Nach dem Spiel

- **Resultate:** Name, erreichte Stufe, Punkte, Joker-Abzug, Endpunkte, Note (halbe Noten).
- **Export:** `.xlsx` (drei Blätter: Resultate, pro Frage, pro Lernziel) und `.csv`
  (Semikolon-getrennt, öffnet direkt in Excel).
- **Pro Frage:** wie viele sie gesehen und richtig beantwortet haben und welche falsche Antwort
  am häufigsten gewählt wurde.
- **Pro Lernziel:** Prozent richtig als Ampel – über 75 % grün, 50–75 % gelb, unter 50 % rot.
  Daran sieht man, was repetiert werden muss.
- **Einzelprotokoll:** alle gesehenen Fragen, gewählte Antwort, richtig oder falsch, benötigte
  Zeit und benutzte Joker. Über «Drucken» direkt für ein Elterngespräch nutzbar.

---

## 8. Datenschutz

- Namen und Resultate liegen nur in `data/wissensleiter.db` auf dem Laptop.
- Hochgeladene Dateien werden ausgelesen und sofort wieder gelöscht; gespeichert wird nur der
  Text.
- An die Claude-API geht ausschliesslich Unterrichtsstoff.
- Im Reiter «Daten» gibt es «Alle Spieldaten löschen» (Fragensätze bleiben) und
  «Alles löschen».
- Der Lehrerbereich ist mit dem Passwort aus `.env` geschützt, damit Lernende im selben Netz
  nicht hineinkommen. Die Anmeldung gilt 12 Stunden und nur bis zum nächsten Serverstart.

---

## 9. Für Interessierte: Aufbau und Tests

```
wissensleiter/
  server/
    index.js      Express + Socket.IO, LAN-IP, Start
    game.js       Spiellogik als reine Funktionen
    grading.js    Punkte -> Note
    engine.js     laufende Spiele, Server-Timer, Joker
    db.js         SQLite-Schema und Zugriffe
    extract.js    pptx/docx/pdf/txt -> Text mit Quellenangaben
    generate.js   Claude-API und Prompt für Weg B
    schema.js     Prüfung des Fragen-JSON (zod)
    analysis.js   Auswertungen
    export.js     xlsx und csv
    routes/api.js REST-Schnittstelle
  public/
    teacher/      Login, Upload, Editor, Dashboard, Resultate
    beamer/       QR, Lobby, Live-Leiter
    play/         Handy-Ansicht
  data/           SQLite-Datei und beispiel.json
  tests/
```

Der Server ist die Wahrheit: Spiellogik, Timer, Punkte und Note werden ausschliesslich auf dem
Server berechnet, der Client zeigt nur an.

```
npm test                  Unit-Tests (Spiellogik, Noten, Fragenprüfung)
npm run lasttest          25 gleichzeitige Spielende simulieren (Server muss laufen)
node tests/lasttest.js 40 mit anderer Anzahl
```

Entscheidungen, die beim Bauen getroffen wurden, stehen in `ENTSCHEIDUNGEN.md`.
