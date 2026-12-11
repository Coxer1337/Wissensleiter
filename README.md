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

**Das Training hört nicht auf.** Nach Stufe 15 erscheint eine kurze Zusammenfassung
(«Serie 2 geschafft – 12 von 15 beim ersten Versuch», dazu die Bilanz der ganzen Lektion).
Nach fünf Sekunden startet die nächste Serie von selbst; der Knopf «Nächste Serie» überspringt
das Warten. Kein neues Beitreten, kein Neuladen, der Name bleibt. Die Fragen werden in dieser
Reihenfolge gewählt: zuerst noch nie gesehene, dann früher falsch beantwortete, zuletzt schon
richtig beantwortete. Trainingsresultate werden getrennt gespeichert und nie in eine Note
umgerechnet.

### Modus «Klassisch» (zum Spass)

Original-Prinzip: Eine falsche Antwort beendet das Spiel, Rückfall auf die Sicherheitsstufe.
Aussteigen ist jederzeit möglich. Nicht für Noten gedacht.

### Modus «Herausforderer» – so läuft eine Runde ab

Alle lösen **gleichzeitig dieselbe Frage im selben Zeitfenster**. Das Tempo gibt der Server vor,
das Handy zeigt nur an. Fünfzehn Stufen, eine Frage pro Stufe, beim Spielstart festgelegt – alle
sehen dieselbe Frage mit derselben Antwortreihenfolge. Wer falsch antwortet oder nicht
rechtzeitig einloggt, scheidet aus.

**Vor dem Spiel gibt es nichts zu wählen.** Nach dem Namen ist man drin: Figur und Farbe
lost der Server beim Beitreten zu, jedes Emoji nur einmal. Aussuchen kann sich niemand
etwas – sonst wird so lange gewechselt, bis der Drache frei ist. Auf dem eigenen Gerät
steht «Das ist deine Figur», auf dem Beamer steht sie neben allen anderen.

**Die Figuren.** Auf dem Beamer steht für jede Person eine von zehn Figuren – Fuchs, Panda,
Löwe, Frosch, Eule, Roboter, Drache, Pinguin, Astronaut, Kaktus. Zugelost, nicht wählbar, wie
die Mii-Figuren auf der Wii. Sie atmen, wippen während der Frage, hüpfen beim Richtig und
sacken beim Falsch ab; das rechnet der Browser, die Bilder selbst stehen still. Auf den
Geräten der Lernenden steht dieselbe Figur. Bilder austauschen: in `public/figuren/` legen,
`npm run figuren` – die Anleitung steht in `public/figuren/LIESMICH.md`. Fehlt ein Bild,
zeigt die Wissensleiter dort das Emoji.

Eine Runde durchläuft immer dieselben Phasen:

| Phase | Was geschieht | Dauer |
|---|---|---|
| `round_intro` | Die Arena mit allen verbliebenen Avataren, einer nach dem anderen im Licht. Kopfzeile: «Frage 7 von 15 · 68 Punkte · noch 18 von 24 im Spiel» | ca. 5 s |
| `question` | Frage und A–D, Timer auf dem Server (Block A 30 s, B 45 s, C 60 s, einstellbar). Auf dem Handy zählt erst der zweite Tipp («Antwort einloggen?»), danach «Eingeloggt – warte auf die anderen …». Der Beamer zeigt nur «19 / 24 eingeloggt», keine Namen, keine Verteilung | bis alle eingeloggt haben oder die Zeit abläuft |
| `locked` | Spannungspause, nichts geht mehr | 2–3 s |
| `reveal_arena` | Ein weisser Suchscheinwerfer wandert durch die Arena, dann fallen grüne und rote Lichtkegel von oben. Zusätzlich ✓ und ✗. Kopfzeile: «17 richtig · 7 raus». Auf dem Handy: der eigene Avatar in Grün oder Rot | 5 s |
| `reveal_answer` | Die richtige Antwort grün, dazu die Erklärung und – wenn eingeschaltet – die Verteilung A–D | 5 s |
| `finale` | Nach Stufe 15 oder wenn niemand mehr im Spiel ist: die Überlebenden als «Champions» in Goldlicht mit Konfetti, daneben die Übersicht, wer auf welcher Stufe ausgeschieden ist | bis zum Beenden |

Danach beginnt die nächste Runde wieder mit `round_intro`.

**Regeln**

- **Alle falsch → niemand scheidet aus** («Alle falsch – alle bleiben im Spiel!»). Standardmässig
  eingeschaltet, abschaltbar.
- **Ein 50:50 pro Spiel**, abschaltbar. Klassen- und Heft-Joker gibt es hier nicht.
- Wer die Seite neu lädt, während die Frage läuft, kann weiter antworten – die Frist läuft auf
  dem Server und wird durch das Neuladen nicht verlängert.
- Wer zu spät dazukommt, kann nur zuschauen oder trainieren.
- Die fünfzehn Spielfragen sind für das Training gesperrt, solange das Spiel läuft.
- **Ausgeschiedene** werden abgeblendet, verschwinden beim nächsten `round_intro` und wählen auf
  dem Handy zwischen «Weiter üben im Trainingsmodus» (sofort, im selben Raum, ohne neues
  Beitreten) und «Zuschauen».
- **Keine Note.** Es gilt die übliche Leiter ohne Rückfall auf die Sicherheitsstufe; «Note
  berechnen» ist abschaltbar vorhanden, mit dem Hinweis: Ein einziger Fehler beendet das Spiel –
  für Noten eignet sich «Lernstand» besser.

**Steuerung durch die Lehrperson.** Die Runde läuft von selbst: Lichter 5 s, Auflösung 5 s,
Ankündigung der nächsten Frage 5 s – niemand muss drücken. Im Dashboard steht «Tempo:
Automatisch / Manuell» (Standard automatisch); **«Weiter ▸»** spult jederzeit vor, **«Pause»**
hält an, wenn man etwas erklären will. Bei «Manuell» wartet jede Phase auf den Knopf.
Daneben: Start, Pause, Beenden, die Live-Liste mit Avatar, Name und Status
(im Spiel / raus auf Stufe X / im Training / zuschauend / getrennt) und ob die Person in der
laufenden Runde schon eingeloggt hat.

**Arena.** Platz für 32 Avatare in bis zu drei Tribünenreihen; die Büsten werden kleiner, je
mehr Leute mitspielen, und passen ohne Scrollen auf 1920 × 1080. Dunkler Studio-Look in
Nachtblau und Gold, alle Bewegungen sind reines CSS, damit auch ältere Schullaptops ruhig
bleiben. Töne (Spannung, heller Ton für Grün, dumpfer für Rot) laufen nur auf dem Beamer und
lassen sich dort abschalten.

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
  nicht hineinkommen. Die Anmeldung gilt 12 Stunden.

**Sobald die Wissensleiter im Internet steht** (Kapitel 9), gilt der erste Punkt nicht mehr:
Dann liegen Vornamen und Antworten in einer Datenbank bei einem Anbieter. Die Lernenden sehen
das auf ihrem Handy auch so geschrieben. Dafür gilt zusätzlich:

- Ein **Klassenpasswort** (`CLASS_PASSWORD`) steht vor dem Beitreten, damit nicht Fremde
  mitspielen. Es ist nicht dasselbe wie das Lehrerpasswort.
- Nimm Vornamen mit dem ersten Buchstaben des Nachnamens, keine vollen Namen, und kläre ab,
  was an deiner Schule erlaubt ist.
- «Alles löschen» im Reiter «Daten» löscht auch dort alles.

---

## 9. Von zuhause üben: die Wissensleiter ins Internet stellen

Im Schulzimmer läuft die Wissensleiter auf deinem Laptop. Damit die Lernenden
auch zuhause üben können, muss sie irgendwo stehen, das immer erreichbar ist.
Diese Anleitung macht das mit **Vercel** (Server) und **Neon** (Datenbank).
Beide haben ein kostenloses Einstiegsangebot; prüfe die aktuellen Bedingungen,
und beachte, dass der Gratis-Tarif von Vercel für private, nicht kommerzielle
Projekte gedacht ist.

### Was dabei anders ist – und warum

Vercel startet kein Programm, das dauernd läuft. Es ruft bei jeder Anfrage kurz
eine Funktion auf und wirft sie danach weg. Daraus folgen drei Umbauten, die
schon eingebaut sind:

| | Schulzimmer | Internet |
|---|---|---|
| **Daten** | SQLite-Datei in `data/` | Postgres-Datenbank bei Neon – eine Datei auf der Festplatte wäre nach jeder Anfrage weg |
| **Verbindung** | Socket.IO hält die Leitung offen, der Server schiebt | Die Geräte fragen nach. Beim Üben allein alle 9 Sekunden, im «Herausforderer» alle 2 Sekunden |
| **Anmeldung** | Token im Arbeitsspeicher | Unterschriebenes Token – jede Anfrage trifft womöglich eine andere Maschine, die von einer Liste im Speicher nichts wüsste |

Welche Variante läuft, entscheidet **eine einzige Einstellung**: Ist
`DATABASE_URL` gesetzt, nimmt die Wissensleiter Postgres und den Nachfrage-Takt;
ist sie leer, bleibt alles wie bisher. Am Spielablauf selbst ändert sich nichts –
Punkte, Herzen, Joker, Zeitlimits und alle vier Modi rechnet weiterhin derselbe
Code aus.

### Schritt 1: Datenbank anlegen

1. Auf <https://neon.tech> ein Konto erstellen und ein Projekt anlegen.
2. Die Verbindungszeichenfolge kopieren. **Wichtig:** die Variante mit
   «Pooled connection» – sie verträgt viele kurze Zugriffe, genau das, was eine
   Klasse am Abend erzeugt. Sie sieht etwa so aus:
   `postgresql://benutzer:passwort@ep-xyz-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require`

Die Tabellen legt die Wissensleiter beim ersten Aufruf selbst an. Du musst in
der Datenbank nichts von Hand einrichten.

**Bereits erledigt:** Das Neon-Projekt ist angelegt und mit diesem Ordner verknüpft
(`neon init`). Dabei sind entstanden:

- `neon.ts` – Neons Einstellungsdatei, gehört ins Repo
- `.neon` – merkt sich, welches Projekt verknüpft ist (nicht im Repo)
- In der `.env` die Zeilen `DATABASE_URL` und `DATABASE_URL_UNPOOLED`

**Die Zeile `DATABASE_URL` ist in der `.env` bewusst mit `#` abgeschaltet.**
Sonst würde auch die lokale Wissensleiter die Datenbank im Internet benutzen –
und im Schulzimmer ohne WLAN liefe gar nichts mehr. Zum Ausprobieren des
Internet-Betriebs das `#` entfernen, danach wieder setzen.

Für Vercel brauchst du den Wert aus der `DATABASE_URL`-Zeile deiner `.env`.

### Schritt 2: Auf Vercel veröffentlichen

1. Auf <https://vercel.com> mit dem GitHub-Konto anmelden.
2. **Add New → Project** und das Repository `Wissensleiter` importieren.
3. Bei den Einstellungen nichts ändern – die Datei `vercel.json` im Projekt
   sagt Vercel schon, was zu tun ist.
4. Unter **Environment Variables** diese vier Werte eintragen:

   | Name | Wert |
   |---|---|
   | `DATABASE_URL` | die Zeichenfolge aus Schritt 1 |
   | `TEACHER_PASSWORD` | dein Lehrerpasswort (nicht dasselbe wie das der Klasse) |
   | `CLASS_PASSWORD` | das Passwort, das die Lernenden eingeben |
   | `SESSION_SECRET` | irgendein langer Zufallstext, z. B. aus einem Passwortgenerator |

5. **Deploy** anklicken und warten, bis die Adresse erscheint, etwa
   `https://wissensleiter.vercel.app`.

Beim ersten Aufruf legt die Wissensleiter die Tabellen an und lädt den
Beispiel-Fragensatz. Das kann ein paar Sekunden dauern.

### Schritt 3: Deine Fragen hinüberbringen

Unterlagen hochladen und Fragen erzeugen lassen geht **nur in der lokalen**
Wissensleiter: Dafür braucht es eine Festplatte zum Schreiben, und der
API-Schlüssel soll nicht ins Internet. Der Weg ist darum:

1. Lokal starten, Fragensatz wie gewohnt erzeugen und prüfen.
2. Unter **Fragensätze** auf **Exportieren** klicken – du bekommst eine
   JSON-Datei.
3. Auf der Internet-Adresse im Lehrerbereich anmelden und dieselbe Datei unter
   **Fragensätze → Importieren** hochladen.

### Schritt 4: Den Übungsraum eröffnen

Ein «Übungsraum» ist nichts Besonderes – es ist ein ganz normales Spiel im
Modus **Training**, das einfach offen bleibt:

1. Im Lehrerbereich ein Spiel anlegen, Modus **Training**, **Spiel erstellen**.
2. **Spiel starten** – und danach *nicht* beenden.
3. Den Lernenden zwei Dinge geben: den Link mit dem Code
   (`https://deine-adresse.vercel.app/play/?code=1234`) und das Klassenpasswort.

Die Lernenden geben das Passwort ein, tippen ihren Namen und üben los – Serie
für Serie, ohne Ende. Wer später wiederkommt, macht dort weiter, wo er
aufgehört hat. Im Lehrerbereich siehst du unter **Resultate & Auswertung**, wer
wie viel geübt hat; Trainingsresultate ergeben nie eine Note.

### Was du beachten musst

- **Zwei verschiedene Passwörter.** Das Lehrerpasswort öffnet alles – Resultate,
  Einstellungen, Löschen. Das Klassenpasswort nur das Beitreten. Gib nie das
  Lehrerpasswort an die Klasse.
- **Namen stehen jetzt im Internet.** Lokal bleibt alles auf deinem Laptop, in
  der Cloud liegen Vornamen und Antworten bei Neon. Das steht auch so auf dem
  Handy der Lernenden. Halte dich an die Vorgaben deiner Schule und nimm
  Vornamen mit Anfangsbuchstaben, keine vollen Namen.
- **«Herausforderer» live über das Internet ist träger.** Weil die Handys
  nachfragen statt zu lauschen, können bis zu zwei Sekunden Unterschied
  entstehen. Für das gemeinsame Spiel im Schulzimmer bleibt der lokale Server
  die bessere Wahl; im Internet ist vor allem das Training sinnvoll.
- **Beide Varianten dürfen parallel laufen.** Der Laptop im Schulzimmer und die
  Internet-Variante sind getrennte Datenbanken und wissen nichts voneinander.
- **Der QR-Code zeigt dorthin, wo du gerade bist.** Öffnest du den
  Lehrerbereich über die Vercel-Adresse, steht diese Adresse im QR-Code;
  arbeitest du am Laptop über `localhost`, steht die LAN-Adresse darin. Unter
  dem QR-Code steht die Adresse immer auch als Text – kurz prüfen, bevor die
  Klasse scannt. Hast du eine eigene Domain, trag sie als `OEFFENTLICHE_URL`
  in Vercel ein; dann gilt immer sie.

### Vorher ausprobieren, ohne etwas zu veröffentlichen

```bash
npm run online-vorschau
```

Das startet die App genau so wie Vercel – ohne Socket.IO, also mit dem
Nachfrage-Takt – benutzt aber weiterhin die lokale SQLite-Datei. So siehst du
die Bedienung inklusive Klassenpasswort, bevor du ein Konto irgendwo anlegst.
Mit `CLASS_PASSWORD` in der `.env` erscheint dabei auch das Passwortfeld.

---

## 10. Für Interessierte: Aufbau und Tests

```
wissensleiter/
  server/
    index.js      Start im Schulzimmer: Express + Socket.IO + LAN-IP
    app.js        die Express-App allein (lokal und im Internet dieselbe)
    db.js         Weiche: SQLite (lokal) oder Postgres (Internet)
    db-sqlite.js  Schulzimmer: Datei in data/
    db-postgres.js Internet: laden -> Logik -> sichern, zeilenweise
    ereignisse.js was ein Handy dem Server sagen kann (Socket und HTTP)
    game.js       Spiellogik als reine Funktionen
    grading.js    Punkte -> Note
    engine.js     laufende Spiele, Server-Timer, Joker
    arena.js      Regeln und Zustandsautomat des Modus «Herausforderer» (rein)
    arenaloop.js  Ablauf der Arena: Phasen, Timer, Datenbank, Protokoll
    series.js     Fragenauswahl und Zähler für das Training ohne Ende (rein)
    runtime.js    gemeinsame Bausteine von engine.js und arenaloop.js
    extract.js    pptx/docx/pdf/txt -> Text mit Quellenangaben
    generate.js   Claude-API und Prompt für Weg B
    schema.js     Prüfung des Fragen-JSON (zod)
    adressen.js   welche Adresse in den QR-Code kommt (lokal oder Internet)
    analysis.js   Auswertungen
    export.js     xlsx und csv
    routes/api.js REST-Schnittstelle
  public/
    teacher/      Login, Upload, Editor, Dashboard, Resultate
    beamer/       QR, Lobby, Live-Leiter
    play/         Handy-Ansicht
    figuren/      animierte Figuren für «Herausforderer» (leer = Emoji, siehe LIESMICH.md)
  api/index.js    Einstiegspunkt für Vercel
  scripts/        Vorschau auf den Internet-Betrieb
  data/           SQLite-Datei und beispiel.json
  tests/
```

Der Server ist die Wahrheit: Spiellogik, Timer, Punkte und Note werden ausschliesslich auf dem
Server berechnet, der Client zeigt nur an.

```
npm test                            Unit-Tests (Spiellogik, Noten, Fragenprüfung,
                                    Arena-Zustandsautomat, Trainingsserien)
npm run lasttest                    25 gleichzeitige Spielende simulieren (Server muss laufen)
node tests/lasttest.js 40           mit anderer Anzahl
node tests/lasttest-arena.js 30     dasselbe für den Modus «Herausforderer»: prüft, ob alle
                                    Handys zur selben Zeit dieselbe Phase sehen
```

Entscheidungen, die beim Bauen getroffen wurden, stehen in `ENTSCHEIDUNGEN.md`.
