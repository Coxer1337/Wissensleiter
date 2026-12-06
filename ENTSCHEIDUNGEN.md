# Entscheidungen

Wo die Anforderungen offen waren oder sich zwei Punkte widersprachen, wurde entschieden und
hier festgehalten. Alles Genannte lässt sich im Code an einer Stelle ändern.

## Technik

**1. Kein Vite/Svelte, sondern reines HTML/CSS/JS.**
Die Anforderung liess «einfaches HTML/CSS/JS oder Vite+Svelte» offen, mit dem Kriterium
«was am wartbarsten bleibt». Für eine Lehrperson ohne Informatikhintergrund ist ein Projekt
ohne Build-Schritt wartbarer: `npm install`, `npm start`, fertig. Keine Build-Pipeline, kein
`dist`-Ordner, keine Versionskonflikte in zwei Jahren. Die Dateien in `public/` kann man
direkt öffnen und lesen. Dafür wird bewusst auf Komponenten-Komfort verzichtet; die drei
Oberflächen sind in kleine Module pro Reiter aufgeteilt (`saetze.js`, `unterlagen.js`,
`spiel.js`, `resultate.js`).

**2. Die Beamer-Ansicht ist ebenfalls passwortgeschützt.**
Hier widersprachen sich zwei Anforderungen: Der Lehrerbereich soll geschützt sein, «damit
Schüler im gleichen Netz nicht ins Dashboard kommen» – die Lobby auf dem Beamer zeigt aber
die Namen aller Mitspielenden, und die Namen sind genau das, was geschützt werden muss.
Deshalb braucht die Beamer-Ansicht dasselbe Passwort. Praktisch fällt das nicht auf: Der Knopf
«Beamer-Ansicht öffnen» im Lehrerbereich gibt den Anmelde-Token weiter, das Fenster öffnet
direkt.

**3. Das Beamer-Fenster wählt das Spiel über die Adresse (`/beamer/?spiel=<id>`).**
So lassen sich zwei Spiele parallel auf zwei Bildschirmen zeigen, und der Beamer muss keine
eigene Auswahl anbieten.

**4. Die Lehrer-Anmeldung liegt nur im Arbeitsspeicher und gilt 12 Stunden.**
Kein Session-Cookie in der Datenbank, keine Anmeldedaten auf der Platte. Folge: Nach einem
Serverneustart muss man sich neu anmelden. Das ist für einen Laptop im Schulzimmer der
richtige Kompromiss.

**5. PDF-Unterstützung ist eingebaut, aber als Zweitwahl.**
`.pdf` war in der Anforderung als «optional» markiert. Es funktioniert über `pdf-parse`,
liefert aber nur Seitentexte ohne Struktur – `.pptx` und `.docx` geben deutlich bessere
Quellenangaben. Im Lehrerbereich steht ein entsprechender Hinweis.

**6. Hochgeladene Dateien werden nach dem Auslesen gelöscht.**
Gespeichert wird nur der extrahierte Text in der Datenbank. Das hält die Datenmenge klein und
ist datenschutzfreundlicher als ein Ordner mit Originaldateien.

**7. Die Live-Ansichten werden nur neu gezeichnet, wenn sich etwas geändert hat.**
Das Dashboard aktualisiert sich alle zwei Sekunden. Beim ersten Versuch wurde dabei die ganze
Tabelle neu aufgebaut – geklickte Knöpfe gingen dadurch verloren. Jetzt wird pro Block eine
Signatur verglichen; nur die Restzeiten werden in den bestehenden Zellen hochgezählt.

## Spielregeln

**8. «Klassisch» ist als Spiel mit einem Herzen umgesetzt.**
Der Modus ist in der Anforderung über die Lernstand-Regeln definiert («eine falsche Antwort
beendet das Spiel, Aussteigen jederzeit möglich»). Technisch ist das identisch mit
«1 Herz + Wahl vor jeder Frage». So gibt es nur eine Spiellogik und nicht zwei.

**9. «Training» hat unbegrenzt Herzen (intern `hearts: null`).**
Eine falsche Antwort kostet nichts, es kommt eine Ersatzfrage derselben Stufe mit der
ausführlichen Erklärung. Aussteigen gibt es im Training nicht, weil es keine Note gibt –
die Lehrperson beendet das Spiel.

**10. Wer auf Stufe 5 ausscheidet, erhält 0 Punkte.**
Die Sicherheitsstufe 5 greift erst, wenn Stufe 5 bestanden ist. Scheitert jemand *an* der
fünften Frage, ist keine Sicherheitsstufe erreicht. Das entspricht dem Satz «vor Stufe 5
Ausscheiden = 0 Punkte» und dem Original-Spielprinzip.

**11. «Spiel beenden» durch die Lehrperson zählt als Aussteigen, nicht als Ausscheiden.**
Wer noch spielt, behält die bis dahin erreichten Punkte der zuletzt bestandenen Stufe. Es wäre
unfair, jemanden für das Ende der Lektion zu bestrafen. In der Resultattabelle erscheinen diese Personen mit dem Status
«ausgestiegen», im Ereignisprotokoll steht der Grund «spiel_beendet».

**12. Pausieren friert den Timer ein.**
Beim Pausieren wird die Restzeit gespeichert, beim Fortsetzen daraus eine neue Frist berechnet.
Eine Pause von zehn Minuten kostet also keine Sekunde Bedenkzeit.

**13. Ein Neuladen des Handys bringt keine neue Zeit.**
Der Server speichert pro Person einen absoluten Zeitpunkt, nicht eine Restdauer. Nach einem
Verbindungsabbruch wird der Timer aus diesem Zeitpunkt neu gestellt; war er bereits abgelaufen,
wird die Frage sofort als falsch gewertet. Die Wiederanmeldung läuft über ein Token im
`localStorage` des Handys.

**14. Beim Klassen-Joker zählen nur die Stimmen der anderen.**
Die eigene Stimme wäre keine Hilfe. Gezählt werden alle Antworten, welche andere Mitspielende
auf dieselbe Frage bereits gegeben haben. Sind es weniger als drei, erscheint «Noch zu wenige
Stimmen» und der Joker bleibt erhalten – wie gefordert.

**15. Die Stimmen werden auf die eigene Antwortreihenfolge umgerechnet.**
Weil die Antworten auf jedem Handy anders sortiert sind, speichert der Server immer den
*ursprünglichen* Index der gewählten Antwort. Erst für die Anzeige wird auf die eigene
Reihenfolge umgerechnet.

**16. Reicht der Fragenvorrat einer Stufe nicht, wird ausgewichen.**
Reihenfolge: zuerst eine noch nicht gesehene Frage derselben Stufe, dann eine der Stufe
darunter, dann darüber, erst zuletzt eine Wiederholung. Jeder solche Fall wird im
Einzelprotokoll vermerkt, damit die Lehrperson die Note einordnen kann. Alternative wäre
gewesen, das Spiel abzubrechen – das hilft niemandem mitten in einer Prüfung.

**17. Noten werden kaufmännisch auf halbe Noten gerundet.**
`Math.round(wert * 2) / 2`, also 4.25 → 4.5. Die drei Ankerwerte der Anforderung (60 → 4,
80 → 5, 100 → 6) ergeben sich ohnehin exakt.

**18. Kein öffentliches Ranking auf dem Beamer.**
Während des Spiels zeigt der Beamer nur, wie viele Personen auf welcher Stufe stehen – ohne
Namen, wie gefordert. Auch nach dem Spiel bleibt die Rangliste im Lehrerbereich. Namen und
Noten gemeinsam an die Wand zu projizieren, wäre in einer Prüfungssituation nicht in Ordnung.

**19. Die Note ist auf dem Handy standardmässig nicht sichtbar.**
Nur wenn die Lehrperson beim Erstellen des Spiels «Note sichtbar» einschaltet, sieht die
Schülerin oder der Schüler am Schluss die Note. Angezeigt werden immer: Stufe, Punkte,
Joker-Abzug und die Rückmeldung pro Lernziel.

**20. Die Rückmeldung pro Lernziel kennt drei Stufen.**
Gefordert waren Stärken und Lücken. Mit nur zwei Bändern (über 75 % / unter 50 %) blieb das
Mittelfeld ohne Rückmeldung. Jetzt gibt es zusätzlich einen Satz für 50–75 %
(«Bei … lohnt sich noch eine Repetition»), passend zur gelben Ampel der Lehrer-Auswertung.

**21. Der Wechsel in den Hintergrund wird protokolliert, aber nicht bestraft.**
`visibilitychange` zählt pro Person, wie oft die App während einer laufenden Frage verlassen
wurde. Das Dashboard zeigt die Zahl als Hinweis. Automatisch passiert nichts – ein Anruf oder
eine Benachrichtigung ist kein Betrug, und die Beurteilung gehört der Lehrperson.

## Inhalte

**22. Der Beispiel-Fragensatz stammt aus den vorhandenen Unterrichtsinhalten.**
`data/beispiel.json` enthält 45 Fragen (3 pro Stufe) zu Imperialismus und Erstem Weltkrieg,
aufgebaut auf den Unterlagen, die im Projektordner liegen. So ist das Beispiel sofort
brauchbar und zeigt gleichzeitig, wie gute Fragen pro Stufe aussehen.

**23. Lange Unterlagen werden abschnittsweise generiert.**
Mehr als rund 20 000 Zeichen Stoff gehen nicht in einem Stück an die API, sondern in
Abschnitten; die Fragen werden danach gleichmässig auf die 15 Stufen verteilt. Sonst
entstehen Fragen nur zum ersten Drittel des Stoffs.

**24. Als Lernziel-Nummer gilt nur eine Zahl mit Punkt oder eine Zeile mit «Ich kann».**
Ohne diese Regel wurde die Jahreszahl «1914» aus einer Zeittabelle als Lernziel 1914 gelesen.

**25. Der Fragen-Editor ist nicht überspringbar.**
Nach der Generierung landet man immer im Editor und muss «Fragensatz speichern» drücken. Eine
KI-generierte Prüfung ungesehen einzusetzen, wäre fachlich nicht vertretbar – unabhängig
davon, wie gut die Fragen aussehen.
