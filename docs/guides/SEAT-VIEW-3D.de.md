# 3D-Platzansicht

[English](SEAT-VIEW-3D.md) | **Deutsch**

Mit der 3D-Platzansicht können Besucher den Saal von dem Platz aus betrachten, den sie kaufen
möchten (**Blick von diesem Platz**), oder durch den ganzen Saal gehen (**3D-Ansicht der
Halle**). Sie ist ein Eindruck, keine Vermessung. Die Szene besteht aus drei Arten von Dateien, die
du einmal pro Saalplan vorbereiten:

- einem **Hallenmodell** (der leere Raum: Wände, Boden, Decke, Bühne, Balkone),
- einem **Stuhlmodell**, das die Ansicht an jedem Platz aufstellt,
- optionalen **3D-Objekten** (Lautsprecher, Mischpult, Säulen, ein Podest, Bühnentreppen).

Alle Modelle sind binäre glTF-Dateien (`.glb`). Stühle gehören nie zum Hallenmodell; die Ansicht
stellt sie an den Plätzen des Plans auf.

<table>
  <tr>
    <td width="50%" valign="top"><img src="../img/shop-3d-seat.webp" alt="Blick von einem gewählten Platz zur Bühne mit beleuchteten Bühnenlampen" width="440"><br><sub>„Blick von diesem Platz“ für einen gewählten Platz</sub></td>
    <td width="50%" valign="top"><img src="../img/shop-3d-hall.webp" alt="Gesamtansicht der Demo-Halle von oben mit Sitzen, Balkon und Bühnenlicht" width="440"><br><sub>„3D-Ansicht der Halle“: der ganze Raum von oben</sub></td>
  </tr>
</table>

Die Bilder zeigen die ausgedachte Demo-Halle, die mit den Demodaten mitgeliefert wird (siehe
[Öffentliche Demo](../operations/DEMO.de.md)). Ihr Generator
([`scripts/demo-3d`](../../scripts/demo-3d/README.md)) ist ein vollständiges Beispiel für alle
hier beschriebenen Modellarten, auch für die Bühnenlichter.

## Was der Besucher sieht

- In der Platzliste der Veranstaltungsseite hat jeder gewählte Platz eine Schaltfläche **Blick
  von diesem Platz**. Eine Schaltfläche **3D-Ansicht der Halle** öffnet die Ansicht des ganzen
  Saals.
- Bedienung: mit der linken Maustaste **ziehen**, um sich umzusehen; **mittlere oder rechte
  Maustaste ziehen** (oder zwei Finger auf dem Touchscreen), um sich zu bewegen; **Mausrad** oder
  **Pinch** zum Zoomen; **Doppelklick**, um zu einer Stelle zu gehen; Pfeiltasten / WASD zum Gehen,
  Plus / Minus zum Zoomen, Pos1 zum Zurücksetzen.
- Browser ohne WebGL sehen einen Hinweis und können Plätze weiterhin im Plan wählen.

<img src="../img/shop-3d-mobile.webp" alt="3D-Ansicht von einem Platz auf dem Telefon" width="260" align="right">

- Die Ansicht läuft auf Telefonen: ein Finger schaut sich um, zwei Finger verschieben und zoomen.
  Telefone und schwache Grafikchips nutzen weniger echte Lichter, die Szene mit Lampen bleibt flüssig.

## 1. Modelle vorbereiten

### Anforderungen an GLB-Dateien

| Thema        | Anforderung                                                                                                                                                      |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Format       | Binäres glTF 2.0 (`.glb`), eine einzelne, in sich geschlossene Datei.                                                                                            |
| Obenachse    | **Y nach oben.**                                                                                                                                                 |
| Einheit      | **Meter.** Andere Einheiten lassen sich mit **Meter pro Modelleinheit** korrigieren (0,01 für Zentimeter, 0,001 für Millimeter), Meter sind aber am einfachsten. |
| Ursprung     | Saal: der Ursprung ist der Bezugspunkt, auf den du den Plan abbildest (eine Ecke oder die Bühnenmitte). Stühle und Objekte: die **Bodenmitte der Grundfläche**.  |
| Vorderseite  | Die Vorderseite eines Stuhls oder Objekts zeigt nach **+Z**.                                                                                                     |
| Texturen     | Eingebettet, empfohlen **1024 px oder kleiner** (JPEG oder PNG). Große Texturen kosten auf Smartphones Speicher.                                                 |
| Kompression  | **Kein Draco, kein KTX2, kein meshopt.** Dateien, die solche Erweiterungen voraussetzen, werden abgelehnt.                                                       |
| Externe URIs | Nicht erlaubt. Alles muss in der `.glb` stecken (eingebettete `data:`-URIs sind in Ordnung).                                                                     |
| Größe        | Höchstens **64 MiB** pro Modell; der JSON-Teil der Datei höchstens 8 MiB. Strebe deutlich weniger an (siehe Tipps zur Leistung).                                 |

### Ablauf in Blender

1. Modelliere den Saal in echter Größe, 1 Blender-Einheit = 1 Meter (Szeneneigenschaften,
   Einheiten: Metrisch, Skalierung 1,0). Lass Stühle aus dem Hallenmodell heraus.
2. Modelliere einen Stuhl getrennt. Lege seinen Ursprung auf den Boden in die Mitte der
   Sitzfläche, die Vorderseite des Stuhls zeigt in Blender nach **-Y** (die Seite, die du in der
   Vorderansicht, Ziffernblock 1, sehen). Der Exporter macht daraus glTF +Z.
3. Wende Skalierung und Rotation an (Objekt, Anwenden, Alle Transformationen), damit Objekte
   die Skalierung 1 haben.
4. Verkleinere die Datei: Netze mit gleichem Material zusammenfassen, verdeckte Geometrie
   löschen, Beleuchtung bei Bedarf in Texturen einbrennen, Texturen auf 1024 px verkleinern.
5. Exportiere mit **Datei, Exportieren, glTF 2.0 (.glb)**:
   - Format: **glTF Binär (.glb)**
   - Einbeziehen: nur, was du brauchst (keine Kameras). Die Ansicht hat eine eigene Beleuchtung;
     Lichter brauchst du nur für eigene Effekte (Daten, Beleuchtung, **Punktuelle Lichter** an).
     Sie wirken im Hallenmodell und in Objekten des 3D-Editors, nicht in Stühlen und nicht in
     3D-Objekten des 2D-Editors.
   - Optional: Soll ein Objekt (samt Kindobjekten und Lichtern) in der Ansicht des ganzen Saals
     verschwinden, am Platz aber sichtbar sein, zum Beispiel Lichtkegel unter einer ausgeblendeten
     Decke, gib ihm die boolesche benutzerdefinierte Eigenschaft `hideInOverview` = true und
     exportiere mit **Benutzerdefinierte Eigenschaften** an (nur Hallenmodell und Objekte des
     3D-Editors).
   - Optional: Bühnenlicht-Effekte. Gib einem **Material** die benutzerdefinierte Eigenschaft
     `effect` mit `beam` (ein Kegel mit glatten Normalen; läuft an den Rändern weich aus), `glow`
     (ein flacher Lichtfleck) oder `halo` (ein zur Kamera gedrehter Schein um eine Linse: alle vier
     Eckpunkte auf der Linsenmitte, erste UV-Map = Eckenversatz in Metern, zweite UV-Map = Ecke von
     -1 bis 1). Die Farbe ist die Emission des Materials, die Deckkraft kommt aus dem Alpha des
     ersten Farbattributs, das das Netz haben muss. Diese Effekte werden additiv gezeichnet und
     kosten sehr wenig; selbst beleuchten sie nichts. Die Halo-Werte werden so gelesen, wie sie in
     der glTF-Datei stehen; Blenders Export spiegelt V, trage dort also `1 - v` ein. Die Geometrie
     von Kegeln und Lichtflecken zählt zur Größe, auf die ein Modell im 3D-Editor angepasst wird.
   - Echte Lichter kosten pro Pixel. Hallenmodell und Objekte des 3D-Editors nutzen zusammen
     höchstens 32 Punkt- und Spotlichter, auf Telefonen, Tablets und schwachen Grafikchips nur
     sechs (zuerst die Halle, dann die Objekte). Exportiere also die wichtigen zuerst.
   - Transformation: **+Y oben** (Standard). Prüfe das Ergebnis in der Vorschau der
     Medienbibliothek.
   - Netz: **Modifikatoren anwenden** an; **Kompression (Draco): aus**
   - Material: Export, Bilder: **JPEG** oder **PNG**
6. Lade die Datei hoch (nächster Abschnitt) und prüfe sie in der Vorschau. Schaut ein
   Stuhl in die falsche Richtung, nutze **Zusätzliche Drehung** bei den Stuhl-Einstellungen,
   statt neu zu exportieren.

## 2. Modelle hochladen und verwalten

Modelle liegen in der Medienbibliothek (**Medienbibliothek**) als Art **3D-Hallenmodell** oder werden
direkt im 3D-Editor mit **GLB hochladen** hochgeladen. Die Bibliothek zeigt eine gerenderte
Vorschau jedes Modells (mit Schaltflächen zum Drehen um 90 Grad) und eine Schaltfläche
**Herunterladen**, damit du ein Modell herausnehmen, bearbeiten und die neue Fassung hochladen
kannst. Uploads werden geprüft; die Fehlermeldung nennt das Problem (beschädigte Datei,
nicht unterstützte Kompression, zu groß).

## 3. Die 3D-Ansicht eines Plans einrichten

Öffne den Saalplan (oder die eigene Kopie der Veranstaltung im Tab **Plätze & Kontingente** der
Veranstaltung) und wähle **3D-Ansicht**. Die Seite hat folgende Abschnitte und eine
Live-Vorschau (ganzer Saal oder von einem gewählten Platz):

1. **Hallenmodell:** die GLB wählen, **Meter pro Modelleinheit** setzen und bei Bedarf Position
   (X, Y, Z) und Drehung des Modells. Die **Grundhelligkeit** (0,05 bis 1,5, Standard 1) skaliert
   die eigene Beleuchtung der Ansicht: Mit kleineren Werten dunkelst du den Saal für die Stimmung
   ab, damit leuchtende (emissive) Materialien und Lichter deiner Modelle hervortreten.
2. **Plan zur Halle:** wie Plan-Pixel zu Metern im Saal werden. Die Standard-Zuordnung ist 0,01 Meter
   pro Pixel (ein Plan-Pixel ist ein Zentimeter) ohne Versatz. Jeder Block kann eine **eigene
   Zuordnung** haben, zum Beispiel ein Balkon auf anderer Höhe (**Bodenhöhe**).
3. **Anhand von Referenzplätzen kalibrieren:** wähle zwei oder mehr Plätze eines Blocks und gib
   ein, wo sie im Hallenmodell wirklich liegen (X und Z in Metern; aus deinem Modellierprogramm
   ablesen). Die Zuordnung (Maßstab, Drehung, Versatz) wird nach der Methode der kleinsten
   Quadrate berechnet und der verbleibende mittlere Fehler angezeigt; **Ergebnis übernehmen**
   speichert sie. Aktiviere die anisotrope Option, wenn sich der Maßstab in X und Z
   unterscheidet (mindestens drei Plätze). Kalibriere jeden Block, der an anderer Stelle
   liegt.
4. **Blickpunkt:** Augenhöhe über dem Boden (Standard 1,2 m), optional ein fester Blickpunkt. Ohne
   Blickpunkt geht der Blick zur Bühne des Plans oder geradeaus in die Richtung, in die der Platz
   zeigt.
5. **Sichtwinkel:** weiter hinten liegende Plätze starten mit einem engeren Sichtwinkel, damit die
   Bühne nicht so weit weg wirkt. Basis-Sichtwinkel (Standard 65 Grad) bis zu einer Referenzdistanz
   (Standard 3,3 m); darüber verengt es sich pro Meter um einen Prozentsatz des Grundwerts
   (Standard 2,4 %), innerhalb eines Minimums und Maximums. Besucher können weiter zoomen; Pos1
   setzt zurück.
6. **Stühle:** das Stuhlmodell, **Skalierung**, **Höhenversatz**, **Zusätzliche Drehung** (90,
   180, 270 bei Modellen, die in eine andere Richtung zeigen) und eine optionale Einfärbung freier
   Stühle. Ohne Stuhlmodell wird ein einfacher eingebauter Stuhl verwendet.
7. **Objekte:** Quader oder Modelle, die nicht zum Hallenmodell gehören. Die meisten Objekte lassen
   sich leichter im 2D-Editor platzieren, siehe unten.

**Speichern** sichert die Konfiguration; **3D-Ansicht entfernen** löscht sie (die hochgeladenen
Dateien bleiben in der Medienbibliothek).

### Pro Veranstaltung einschalten

Die 3D-Ansicht ist **für jede Veranstaltung standardmäßig aus**. Schalte sie im Tab
**Verkaufseinstellungen** der Veranstaltung ein (**3D-Ansicht vom Sitzplatz anbieten**). Sie erscheint nur, wenn der
Plan der Veranstaltung ein Hallenmodell hat. Meldet die 3D-Seite des Plans, dass die Ansicht für die
Veranstaltung aus ist, verlinkt sie diese Einstellung.

## 4. Treppen und 3D-Objekte im 2D-Editor

Zwei Elementtypen im Sitzplan-Editor erscheinen in der 3D-Ansicht:

- **Bühnentreppe**: ein Rechteck aufziehen; die Breite ist die Treppenbreite, die Länge
  der Lauf, und die Treppe steigt zum **oberen Planrand** hin an (Element drehen, um sie zu
  wenden). Eigenschaften: **Höhe (m)** (Gesamthöhe in Metern), **Starthöhe (m)** (für Treppen, die auf
  einem Bühnenboden oder Balkon beginnen), **Anzahl Stufen**, **Handläufe**, Stufenfarbe und Trittflächenfarbe.
- **3D-Objekt:** ein Rechteck für die Grundfläche aufziehen und in den Eigenschaften ein Modell
  wählen. Der Ursprung des Modells liegt in der Bodenmitte der Grundfläche, seine Vorderseite (+Z)
  zeigt bei Drehung 0 zum oberen Planrand. Eigenschaften: **Höhe über Boden (m)** (hängend oder
  auf einem Podest), **Maßstab**, **Modelldrehung**. **Grundfläche an Modellgröße anpassen**
  passt das Rechteck dem Modell an.

**Drehkonvention:** eine positive Drehung (`rotY`) dreht die Vorderseite (+Z) eines Modells in
Richtung +X. Das gilt auch für Objekte im 3D-Editor.

### Sounds beim Anklicken

Ein 3D-Objekt kann Sounds abspielen: Füge in seinen Eigenschaften unter **Sounds beim Anklicken**
bis zu 12 hinzu (mehrere Dateien auf einmal hochladen oder aus der Mediathek wählen). Wer das
Objekt in der 3D-Ansicht anklickt, hört zufällig einen davon, während das Objekt wackelt. Die
**Wackelstärke** (0 bis 2, Standard 1) bestimmt, wie stark es sich bewegt; bei 0 bleibt es ruhig.

- Formate: MP3, OGG, WAV und M4A, höchstens 2 MB je Datei. Nicht jeder Browser spielt jedes Format
  ab; am sichersten ist MP3.
- Hochgeladene Sounds sind öffentlich wie die 3D-Modelle. Verwende nur Aufnahmen, die du
  veröffentlichen darfst.
- Ein Sound, den ein Plan verwendet, kann in der Mediathek nicht gelöscht werden.

### Ein Element im Shop-Plan ausblenden

Aktiviere **Im 2D-Shopplan ausblenden** in den Eigenschaften des Elements. Das Element
bleibt im Editor und in der 3D-Ansicht, wird aber nicht im Sitzplan des Shops gezeichnet. Das ist
nützlich für Lautsprecher, Säulen und andere Objekte, die den 2D-Plan nur unübersichtlich machen
würden.

### Arbeiten mit vielen Elementen

Das Editor-Panel **Elemente und Sichtbarkeit** hilft bei überlappenden Objekten: 3D-Objekte
anzeigen oder sperren (gesperrte Objekte lassen sich nicht versehentlich auswählen), nur
3D-Objekte anzeigen, im Shop ausgeblendete Elemente anzeigen und die Elementliste durchsuchen.
Erneut auf dieselbe Stelle klicken oder Alt+Klick wählt das darunterliegende Element; ein
Rechtsklick listet alles unter dem Mauszeiger auf; Tab / Umschalt+Tab wählen das nächste /
vorherige Element. Beschriftungen lassen sich mit einem Griff auf der Zeichenfläche verschieben
(das Symbol wandert mit); **Beschriftungsposition zurücksetzen** stellt die Standardposition
wieder her.

## 5. Bühnenlichter

Die Ansicht kann Licht auf drei Arten zeigen, die du kombinieren kannst:

| Was                 | So entsteht es                                                                                                                                                                |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Lichteffekte**    | Materialien mit der Eigenschaft `effect` (`beam`, `glow`, `halo`): weiche Lichtkegel im Dunst, Lichtflecken dort, wo ein Strahl landet, leuchtende Höfe um Linsen.            |
| **Echte Lichter**   | Spot- und Punktlichter deiner glTF-Datei. Sie beleuchten Stühle, Wände und Boden (beim Export **Punktuelle Lichter** an). Höchstens 32 pro Szene, auf Telefonen sechs.        |
| **Grundhelligkeit** | Einstellung auf der 3D-Seite des Plans (0,05 bis 1,5). Dunkelt die eingebaute Beleuchtung ab, damit die Effekte hervortreten; echte Lichter und Effekte werden nicht gedimmt. |

So richtest du es ein:

1. Lege die Lampen in ein **3D-Objekt** (ein Modell-Objekt auf der 3D-Seite, kein Stuhl und kein
   2D-Objekt). Gib ihm als Größe die Maße des Modells, damit es nicht gestreckt wird, und die
   Position 0 / 0 / 0, wenn das Modell in Hallenkoordinaten gebaut ist.
2. Ein Lichtstrahl ist ein hohler Kegel von der Linse nach außen mit glatten Normalen. Gib dem Netz
   ein Farbattribut (`COLOR_0`), dessen **Alpha** die Deckkraft entlang des Kegels ist, meist
   auslaufend zum Ende. Farbe und Stärke kommen aus der **Emission** des Materials.
3. Lass die Strahlen enden, wo sie etwas treffen: Boden, Bühnenpodest, Wand oder Decke (ein
   `glow`-Fleck dort sieht gut aus). Effekte werden nicht vom Raum abgeschnitten; das Modell muss
   sie stoppen.
4. Optional: `hideInOverview` an Lampen und Strahlen, die die Ansicht des ganzen Saals stören,
   zum Beispiel unter einer ausgeblendeten Decke.
5. Senke die **Grundhelligkeit** (zum Beispiel auf 0,7), bis die Strahlen gut zu sehen sind.

Effekte werden additiv gezeichnet und kosten sehr wenig. Echte Lichter kosten pro Pixel, nimm also
wenige und exportiere die wichtigen zuerst. Die Lampen der Demo-Halle sind ein fertiges Beispiel:
[`build_stage_lights` in `scripts/demo-3d`](../../scripts/demo-3d/build_demo_models.py) schreibt
die glTF-Datei direkt (Kegel mit Vertex-Alpha, Höfe, Lichtflecken und Spotlichter).

## 6. Export, Import und Modelle austauschen

- Der **Export** eines Master-Plans hat die Option **3D-Modelle und Sounds einbeziehen**. Damit ist der
  Download ein ZIP-Archiv (`.tixplan.zip`, Dateiversion 4) mit `plan.tixplan.json` und den
  Modellen als normale `.glb`-Dateien in `models/` (Sounds von 3D-Objekten in `sounds/`). Ohne die Option erhältst du eine kleine
  `.tixplan.json` und musst die Modelle nach dem Import erneut wählen.
- Der **Import** akzeptiert das ZIP und reine JSON-Dateien der Versionen 1 bis 4. **Ältere
  Programmversionen können neue Plandateien nicht importieren**, aktualisiere zuerst die
  Ziel-Installation.
- Grenzen und Sicherheitsprüfungen beim Import stehen unter
  [Sitzpläne, Export und Import](SEATING-PLANS.de.md#export-und-import).
- Um ein Modell zu ändern: aus der Medienbibliothek herunterladen (oder aus dem ZIP nehmen),
  bearbeiten, erneut hochladen und im 3D-Editor wählen.

## Tipps zur Leistung

- Halte das Hallenmodell bei wenigen hunderttausend Dreiecken; entferne alles, was der
  Besucher nicht sieht (Rückseiten von Wänden, das Innere von Möbeln).
- Texturen höchstens 1024 px und Materialien wiederverwenden. Unter 20 MB Gesamtgröße lädt es
  auch über eine Mobilfunkverbindung angenehm.
- Nimm ein **einfaches Stuhlmodell** (einige hundert Dreiecke): die Ansicht zeichnet eine
  Kopie pro Platz, in großen Sälen mehrere tausend.
- Lieber wenige zusammengeführte Netze als tausende kleine Objekte.
- Strahlen sind billig, echte Lichter nicht: begrenze sie auf eine Handvoll wichtiger (Moving
  Heads, Hauptlichter).
- Prüfe die Vorschau des 3D-Editors auf einem Smartphone, bevor du die Ansicht für eine
  Veranstaltung einschalten.

## Fehlerbehebung

| Problem                                                   | Wahrscheinliche Ursache und Lösung                                                                                                           |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Upload meldet, das Modell sei nicht lesbar                | Draco-, KTX2- oder meshopt-Kompression, externe Dateien oder eine beschädigte Datei. Ohne Kompression neu exportieren.                       |
| Upload meldet, das Modell sei zu groß                     | Über 64 MiB. Texturen und Geometrie verkleinern.                                                                                             |
| Die Halle ist winzig oder riesig                          | Falsche Einheit. **Meter pro Modelleinheit** setzen (0,01 für Zentimeter).                                                                   |
| Die Halle liegt auf der Seite                             | Das Modell ist nicht Y-oben. Mit +Y oben neu exportieren.                                                                                    |
| Stühle stehen außerhalb oder neben der Halle              | Die Zuordnung Plan zur Halle stimmt nicht. Für jeden Block **Anhand von Referenzplätzen kalibrieren**.                                       |
| Stühle schauen von der Bühne weg                          | Die Stuhlvorderseite ist nicht +Z. **Zusätzliche Drehung** nutzen (90, 180, 270).                                                            |
| Ein Balkon steht im Erdgeschoss                           | Dem Block eine eigene Zuordnung mit der richtigen **Bodenhöhe** geben.                                                                       |
| Der Besucher sieht keine 3D-Schaltfläche                  | Die Ansicht ist für die Veranstaltung aus (Tab Verkaufseinstellungen) oder der Plan hat kein Hallenmodell.                                   |
| „Dieser Browser kann kein 3D anzeigen“                    | Kein WebGL (altes Gerät, Hardwarebeschleunigung aus). Besucher können Plätze weiterhin im Plan wählen.                                       |
| Import eines Plans aus einem ZIP schlägt fehl             | Das Archiv ist beschädigt, enthält andere Dateien als `plan.tixplan.json`, `models/*.glb` und `sounds/*` oder überschreitet die Grenzen.     |
| Upload eines großen Plans hinter einem Proxy schlägt fehl | Body-Limit des Proxys erhöhen, siehe [INSTALL.de.md](../operations/INSTALL.de.md) (nginx `client_max_body_size`; Cloudflare erlaubt 100 MB). |
