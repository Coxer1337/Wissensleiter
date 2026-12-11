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

## Modus «Herausforderer»

**26. Der Server gibt den Takt vor, das Handy zeigt nur an.**
Im Modus «Herausforderer» hat nicht mehr jede Person einen eigenen Spielstand, sondern das
Spiel hat einen Zustand: Phase, Stufe, laufende Frage, Frist. Dieser Zustand liegt in der
Datenbank (`games.round_state`) und wird bei jeder Änderung an alle Handys, den Beamer und das
Dashboard geschickt. Die Handys haben keine eigene Uhr und keine eigene Frageauswahl mehr.
Nur so sehen alle garantiert dasselbe – auch wer zwischendurch die Verbindung verliert.

**27. Die Phasenabfolge ist ein eigener, reiner Zustandsautomat (`server/arena.js`).**
Die Regeln (Phasenwechsel, Auflösen einer Runde, Ausscheiden, Finale) stehen als reine
Funktionen ohne Datenbank und ohne Timer in `arena.js` und sind vollständig mit Unit-Tests
abgedeckt. Die Timer, die Datenbank und das Verteilen an die Räume liegen in
`server/arenaloop.js`. Das ist dieselbe Trennung wie `game.js` / `engine.js`.

**28. Die Frage und die Spannungspause laufen auch bei Tempo «Manuell» automatisch weiter.**
Gefordert war ein Knopf «Weiter» für jede Phase. Zwei Phasen sind davon ausgenommen: Die Frage
endet immer, wenn die Zeit abgelaufen ist oder alle eingeloggt haben – sonst könnte die
Lehrperson einzelnen Lernenden mehr Zeit geben. Und die Spannungspause nach dem Einloggen
dauert immer 2,5 Sekunden, weil sie genau dafür da ist. Alle übrigen Phasen (Auftritt,
Lichtshow, Auflösung, nächste Runde) warten im Modus «Manuell» auf den Knopf.

**29. In der Arena stehen die Namen auf dem Beamer – anders als in den anderen Modi.**
Entscheid 18 («keine Namen auf dem Beamer») gilt für die Lernstand-Modi: dort wäre es eine
öffentliche Rangliste in einer Prüfungssituation. Der Herausforderer ist ein Spiel ohne Note,
und die Lichtshow funktioniert nur, wenn man sieht, wer im grünen Licht steht. Während der
laufenden Frage zeigt der Beamer aber auch hier nur die Zahl der Eingeloggten und keine
Verteilung, damit niemand abschaut.

**30. Ein Avatar darf im Spiel nur einmal vorkommen.**
Sonst stehen zwei «🦊» nebeneinander und die Auflösung ist nicht mehr lesbar. Bereits gewählte
Emojis werden ausgegraut; wählen zwei Personen gleichzeitig dasselbe, gewinnt die erste und die
zweite bekommt eine Meldung. Die Büstenfarbe ist frei und darf sich wiederholen.

**31. Ausgeschiedene behalten die Punkte ihrer letzten bestandenen Stufe, ohne Sicherheitsstufen.**
Im Herausforderer gibt es keinen Rückfall auf Stufe 5 oder 10: wer auf Stufe 9 ausscheidet, hat
76 Punkte (Stufe 8). Die Sicherheitsstufen gehören zur Notenlogik des Lernstands. Darum ist
«Note berechnen» hier standardmässig aus, mit dem geforderten Hinweis daneben.

**32. Reicht der Fragenvorrat nicht für 15 Stufen, endet das Spiel früher.**
Der Server legt beim Start die 15 Fragen fest. Fehlt für eine Stufe eine Frage, wird das Spiel
nach der letzten vorhandenen Stufe mit dem Finale beendet – statt mit einer Frage der falschen
Stufe weiterzumachen. Im Lernstand wird ausgewichen (Entscheid 16), dort spielt jede Person
alleine; hier würden alle gemeinsam eine zu leichte Frage sehen.

**33. Die 15 Spielfragen sind für das Training gesperrt, solange das Spiel läuft.**
Wer ausgeschieden ist und weiterübt, bekommt garantiert keine Frage, die in der Arena noch
kommt. Die Sperre fällt, sobald das Spiel beendet ist.

## Training ohne Ende

**34. Eine Serie sind 15 Stufen, und gezählt wird der erste Versuch.**
Im Training kostet eine falsche Antwort kein Herz, es kommt eine Ersatzfrage derselben Stufe
(Entscheid 9). Damit wären am Schluss immer «15 von 15» richtig. Die Zusammenfassung zählt
darum, wie viele der 15 Stufen beim ersten Versuch sassen: «Serie 2 geschafft: 12 von 15 beim
ersten Versuch». Die Sitzungsstatistik («47 von 60») zählt gleich.

**35. Die neue Serie startet nach dem Countdown von selbst.**
Fünf Sekunden Zusammenfassung, dann läuft es weiter; der Knopf «Nächste Serie» überspringt die
Wartezeit. Niemand muss auf dem Handy etwas tun, um weiterzuüben – das war der Zweck der
Erweiterung.

**36. Trainingsresultate werden pro Serie gespeichert und nie in eine Note umgerechnet.**
Sie liegen im Spielstand der Person (`seriesLog`) und erscheinen in der Auswertung als
«Training». `countsForGrade` bleibt im Training `false`.

## Betrieb im Internet (Vercel)

**37. Eine Weiche statt zweier Programme.**
`server/db.js` wählt beim Start zwischen SQLite und Postgres, je nachdem ob
`DATABASE_URL` gesetzt ist. Der Spielkern (`game.js`, `grading.js`, `arena.js`,
`series.js`, `engine.js`, `arenaloop.js`) bleibt unverändert und weiss von
nichts. So kann der Internet-Betrieb den Unterricht nicht kaputt machen.

**38. Postgres mit «laden – rechnen – sichern» statt asynchronem Umbau.**
Der Spielkern ruft die Datenbank synchron auf, Postgres antwortet aber übers
Netz. Statt 1500 Zeilen auf `await` umzuschreiben, lädt `db-postgres.js` vor der
Anfrage die nötigen Zeilen in den Speicher und schreibt danach zurück.
Geschrieben wird **zeilenweise**, nie der ganze Datenbestand – sonst würden sich
zwei Lernende, die gleichzeitig antworten, gegenseitig überschreiben.

**39. Fehlt ein Bereich, knallt es laut.**
Liest die Logik eine Tabelle, die für diese Anfrage nicht geladen wurde, wirft
`db-postgres.js` einen Fehler, statt stillschweigend leer zu liefern. Ein
fehlender Bereich fällt so sofort auf – beim Bauen hat das prompt eine echte
Lücke beim Anlegen eines Spiels aufgedeckt.

**40. Ids werden im Programm gewürfelt, nicht von Postgres gezählt.**
`AUTOINCREMENT` bräuchte eine Rückfrage an die Datenbank, und die ist asynchron.
Eine Zufallszahl steht sofort fest. Bei 9 Billionen Möglichkeiten sind Doppel
praktisch ausgeschlossen.

**41. Anmelde-Tokens werden unterschrieben, nicht gespeichert.**
Auf Vercel beantwortet jede Anfrage womöglich eine andere Maschine. Eine Liste
im Arbeitsspeicher wäre dort wertlos. Preis: Ein einzelnes Token lässt sich
nicht mehr zurückziehen, es läuft nach 12 Stunden ab.

**42. Die Geräte fragen nach, statt zu lauschen.**
Ohne Dauerverbindung holt sich das Handy den Stand selbst: im «Herausforderer»
alle 2 Sekunden, beim Training allein alle 9 – dort löst ohnehin jede eigene
Antwort die nächste Anfrage aus. Beide Wege benutzen dieselbe Ereignistabelle
(`server/ereignisse.js`), damit die Logik nicht doppelt dasteht.

**43. Was im Internet fehlende Timer waren, holt die nächste Anfrage nach.**
`engine.aufholen()` prüft bei jeder Anfrage, ob eine Frist abgelaufen oder eine
Serienpause vorbei ist. Im Schulzimmer machen das weiterhin echte Timer.

**44. Unterlagen hochladen und Fragen erzeugen bleibt lokal.**
Dafür braucht es eine beschreibbare Festplatte, und der API-Schlüssel gehört
nicht auf einen öffentlichen Server. Die Route antwortet im Internet-Betrieb mit
einem Hinweis auf den Weg über Export und Import.

**45. Der «Übungsraum» ist kein neuer Begriff.**
Es ist ein normales Spiel im Modus «Training», das offen bleibt. Wer später
dazukommt, startet bei Stufe 1 – das konnte die Wissensleiter schon.

**46. Der QR-Code nimmt die Adresse, unter der die Seite gerade offen ist.**
Vorher wurde immer die LAN-Adresse des Laptops eingebaut. Im Internet-Betrieb
führte der QR-Code die Handys damit ins Nichts. Die Regel steht jetzt an einem
Ort (`server/adressen.js`) und ist geprüft: `OEFFENTLICHE_URL` zuerst, dann die
aufgerufene Adresse, und nur am eigenen Laptop die LAN-Adresse. Eine private
Adresse kann so nicht mehr herauskommen, wenn die Seite öffentlich offen ist.

**47. Der Nachfrage-Holer meldet «verbunden» selbst.**
Dashboard und Beamer starten ihr Nachfragen erst, wenn die Verbindung sich mit
`connect` gemeldet hat – das kennen sie von Socket.IO. Der Holer für den
Internet-Betrieb tat das nicht, darum blieben beide Ansichten stehen. Er meldet
sich nun selbst und versteht zusätzlich `disconnect`. Fällt eine Antwort aus,
sagt das Dashboard das auch, statt alte Zahlen als aktuell auszugeben.

**48. Eine Zählnummer verhindert doppelte Phasenwechsel.**
Im Internet-Betrieb können zwei Anfragen im selben Moment sehen, dass eine
Frist abgelaufen ist; ohne Schutz würde eine Phase übersprungen. Jeder
Arena-Zustand trägt darum eine Nummer, und die Datenbank nimmt nur den neueren
Zustand an (`round_seq`). Die zweite, gleich alte Anfrage läuft ins Leere.
Lag die Seite länger still, holt eine Anfrage mehrere Phasen nacheinander nach.

**49. Die Figuren liegen über dem Avatar, nicht an seiner Stelle.**
Die Zuteilung bleibt wie bisher (Emoji + Trikotfarbe, zugelost). Welche
animierte Figur jemand bekommt, wird aus dem Emoji gerechnet – keine neue
Spalte in der Datenbank, keine Wahl für die Lernenden, und dieselbe Person
behält ihre Figur. Fehlt ein Bild, steht das Emoji da. Darum lässt sich die
Sammlung Figur für Figur ergänzen, ohne dass zwischendurch etwas kaputt ist.

**50. Während der Frage zeigt der Beamer die Klasse, nicht nur die Frage.**
Die Frage steht ausführlich auf den Geräten der Lernenden; vorne ist sie
knapp gehalten, damit darunter alle Figuren Platz haben. Wer eingeloggt hat,
bekommt einen goldenen Ring und hält still. Was jemand geantwortet hat,
verrät der Beamer nicht – sonst könnte man abschreiben.

**51. Wer gerade ausgeschieden ist, leuchtet zuerst rot.**
Grau wird eine Figur erst in der nächsten Runde. Vorher wäre die rote
Auflösung unter dem Graufilter gar nicht zu sehen gewesen.

**52. Ein Standbild pro Figur, die Bewegung rechnet der Browser.**
Animierte GIF wären vierzig Dateien, hätten auf dem dunklen Blau harte
Ränder und müssten für jede Tempoänderung neu erzeugt werden. Zehn
Standbilder plus CSS wiegen rund 800 kB statt mehrerer Megabyte, bleiben
scharf, und Grün, Rot und Gold macht ohnehin die App. Was CSS nicht kann,
ist ein echtes Blinzeln – dafür bräuchte es ein zweites Bild je Figur.

**53. Liegt ein Bild vor, ersetzt es die ganze gezeichnete Büste.**
Die Bilder bringen Kopf, Schultern und T-Shirt mit; die gezeichnete
Silhouette darunter wäre doppelt gemoppelt. Die Farbe der Person steckt
darum im Rahmen um das Porträt statt im Stoff – und derselbe Rahmen wird
in der Auflösung grün oder rot.

**54. Welche Figur jemand bekommt, rechnet der Server aus dem Platz des
Emoji in der Liste.** So bekommen die ersten zehn Personen zehn
verschiedene Figuren, danach wiederholt es sich gleichmässig; bei 25
Lernenden kommt jede Figur zwei- bis dreimal vor. Das stand vorher in der
Quersumme des Emoji, die schon bei acht Personen Doppelte erzeugte.
Auf den Geräten der Lernenden bleibt es beim Emoji: Wer seine Figur sieht,
bevor er den Avatar wählt, sucht sich sonst doch eine aus.

**55. Im Herausforderer gibt es keine Avatarwahl mehr.**
Wer sich die Figur aussuchen kann, wechselt so lange, bis der Drache frei
ist – und das Zulosen war ja der Sinn der Sache. Emoji und Farbe vergibt
der Server beim Beitreten, die Figur ergibt sich daraus. Die Ansicht
«Wähle deinen Avatar» und die beiden Ereignisse `spieler:avatare` und
`spieler:avatar` sind samt Serverteil entfernt – nicht nur versteckt,
sonst bliebe der Weg über ein selbstgebautes Gerät offen. Dafür sieht man
seine Figur jetzt auch auf dem eigenen Gerät: Aussuchen kann man sie nicht
mehr, also lockt es auch niemanden zum Wechseln.

**56. Der Herausforderer läuft von Haus aus automatisch.**
Nach jeder Frage «Weiter» zu drücken, hält den Unterricht auf. Lichter 5 s,
Auflösung 5 s, Ankündigung der nächsten Frage 5 s, dann geht es weiter –
rund 18 Sekunden zwischen zwei Fragen. «Manuell» gibt es weiterhin in den
Einstellungen und im Dashboard, und «Weiter» spult auch im automatischen
Betrieb vor; «Pause» hält an, wenn die Lehrperson etwas erklären will.
Auf Vercel läuft kein Timer im Hintergrund: Die nächste Anfrage holt die
abgelaufene Phase nach (`aufholenSpiel`), der Beamer fragt alle 2–3 s.
