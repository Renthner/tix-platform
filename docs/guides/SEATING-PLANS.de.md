# Saalpläne und Veranstaltungen ohne Saalplan

[English](SEATING-PLANS.md) | **Deutsch**

Jede Veranstaltung mit nummerierten Plätzen wird über einen Saalplan verkauft. **Master-Pläne**
zeichnest du einmal pro Spielstätte; jede Veranstaltung bekommt eine **eigene Kopie**, die du
ändern kannst, ohne andere Veranstaltungen zu berühren. Veranstaltungen ohne nummerierte Plätze
(Messe, Clubabend) verkaufst du stattdessen aus **Kontingenten** – siehe
[Veranstaltungen ohne Saalplan](#veranstaltungen-ohne-saalplan).

![Saalplan-Editor](../img/admin-seat-editor.webp)

## Spielstätten und Master-Pläne

1. Öffne **Spielstätten & Saalpläne → Neue Spielstätte**. Trage Name, Anschrift, **Zeitzone** und
   – für Karten und Wallet-Pässe – Breiten-/Längengrad oder einen **Google-Maps-Link** ein.
2. Lege auf der Seite der Spielstätte unter **Master-Saalpläne** über **Neuer Master-Plan** einen Plan an
   (Breite und Höhe der Zeichenfläche) und wähle **Anlegen & Editor öffnen**.
3. Pläne lassen sich **Duplizieren**, **Umbenennen**, **Exportieren** und löschen. Das Löschen
   eines Master-Plans berührt keine Veranstaltungen, die daraus entstanden sind – sie behalten
   ihre Kopien.

## Einen Plan zeichnen

Die **Werkzeuge** stehen links; das Feld **Eigenschaften** rechts bearbeitet die aktuelle
Auswahl. Mit **Speichern** (oder Strg+S) sicherst du; **Rückgängig**/**Wiederholen** funktionieren
wie gewohnt.

| Werkzeug                                    | Was es anlegt                                                                    |
| ------------------------------------------- | -------------------------------------------------------------------------------- |
| **Block (Rechteck)** / **Block (Polygon)**  | Einen Block. Art **Sitzplätze** oder **Stehplätze / freie Platzwahl**.           |
| **Gerade Reihe** / **Gebogene Reihe**       | Eine Platzreihe: ersten und letzten Platz anklicken (bei Bögen den Kurvenpunkt). |
| **Tisch mit Plätzen**                       | Einen runden Tisch mit Plätzen drumherum.                                        |
| **Bühne**, **Text**, Formen, **Linie**      | Gestaltung und Orientierung im Plan.                                             |
| **Notausgang**, **Einrichtung (WC, Bar …)** | Markierungen mit Symbol; Text- und Symbolfarbe sind einstellbar.                 |
| **Eingang**                                 | Eingangsmarkierung mit kurzem **Code** (z. B. A) auf Tickets und Scannern.       |

Typischer Ablauf:

1. Block zeichnen, benennen und eine **Standard-Preiskategorie** wählen.
2. Reihen im Block anlegen. Der Reihen-Dialog legt auch mehrere Reihen auf einmal an (**Anzahl
   Reihen**, **Abstand zwischen den Reihen**) und schlägt Reihenbezeichnungen vor.
3. **Nummerierung** (1, 2, 3 … / … 3, 2, 1 / ungerade links – gerade rechts ab Mitte), **Position
   der Reihenbezeichnung** und **Sitze schauen** (entlang der Reihe oder feste Richtung) anpassen.
4. Für versetzte oder unregelmäßige Reihen gibt es **Gleichmäßig verteilen**, **Reihe teilen…**,
   **In Block verschieben** und **Reihenbezeichnungen ausrichten**.
5. Bühne, Eingänge, Notausgänge und Einrichtungen ergänzen.

> **Gut zu wissen:** **Blockname im Saalplan anzeigen** und **Blockbezeichnung auf Tickets
> drucken** sind getrennte Schalter. Platznummern erscheinen im Shop erst bei starkem Zoom (und nur
> mit **Platznummern anzeigen**).

### Tastenkürzel

| Tasten                                    | Aktion                                                            |
| ----------------------------------------- | ----------------------------------------------------------------- |
| V · H · S/P · R/A · T · N                 | Auswählen · Ansicht verschieben · Block · Reihe · Tisch · Eingang |
| Leertaste + Ziehen, mittlere Maustaste    | Ansicht verschieben                                               |
| Mausrad · F · +/−                         | Zoom am Mauszeiger · einpassen · zoomen                           |
| Umschalt+Klick · Ziehen auf freier Fläche | Zur Auswahl hinzufügen · Bereichsauswahl                          |
| Doppelklick auf einen Platz               | Ganze Reihe auswählen                                             |
| Pfeiltasten (Umschalt ×10)                | Um einen Rasterschritt verschieben                                |
| Entf · Strg+Z · Strg+S                    | Löschen · rückgängig · speichern                                  |

Die **Einzeltasten-Kürzel** lassen sich abschalten, wenn du Spracheingabe nutzt.

## Preiskategorien im Plan

- Im **Master-Plan** legt das Feld **Preiskategorien** die Kategorien des Plans fest (Name und
  Farbe). Veranstaltungen aus diesem Plan bekommen sie als Preiskategorien; die Preise setzt du
  pro Veranstaltung.
- Im **Veranstaltungsplan** wählst du Plätze, Reihen oder Blöcke aus und setzt eine
  **Preiskategorie**. Die Kategorien selbst legst du im Reiter **Preise & Tarife** an.
- Die Statuszeile zeigt, wie viele Plätze noch **ohne Kategorie** sind – sie sind nicht
  verkäuflich.

## Rollstuhl- und Begleitplätze

1. Platz auswählen und unter **Barrierefreiheit & Sicht** **Rollstuhlplatz** oder **Begleitplatz**
   ankreuzen. **Sichteinschränkung** markiert Plätze mit eingeschränkter Sicht.
2. Ein Begleitplatz gehört automatisch zum benachbarten Rollstuhlplatz. Gibt es keinen daneben,
   wähle ihn unter **Gehört zu Rollstuhlplatz** aus.
3. Unter **Rollstuhl- & Begleitplätze** legst du fest, was diese Plätze im Plan zeigen: ein
   Symbol, die Platznummer, einen Kurztext (bis 3 Zeichen) oder nichts.

Mit **Begleitplätze nur zusammen mit dem zugehörigen Rollstuhlplatz** (Einstellungen → Warenkorb
& Plätze, pro Veranstaltung überschreibbar) ist ein Begleitplatz nur zusammen mit seinem
Rollstuhlplatz buchbar – oder allein, wenn dieser Rollstuhlplatz schon an dieselbe Kunden-E-Mail
verkauft wurde.

> **Gut zu wissen:** Ein Tarif lässt sich mit **Nur auf Plätzen** auf Rollstuhl- oder
> Begleitplätze beschränken, und eine Preiskategorie kann von der Bestplatzbuchung ausgenommen
> werden (z. B. Rollstuhlplätze).

## Plätze sperren

Plätze auswählen und einen **Sperrgrund** wählen – **Presse**, **VIP**, **Technik (Kamera, FOH
…)**, **Künstler** oder **Sonstiges** – plus optionale Notiz. Gesperrte Plätze sind online nicht
kaufbar. **Freigeben** macht sie wieder verkäuflich. An der Abendkasse macht **Gesperrte Plätze
freigeben** sie für einen Verkauf am Schalter wählbar.

## Die Kopie der Veranstaltung

- Den Veranstaltungsplan öffnest du im Reiter **Plätze & Kontingente → Saalplan-Editor öffnen**.
  Die Seite zeigt Summen, gesperrte Plätze, Stehplatz-Kapazität und Plätze je Kategorie.
- Die Kopie kannst du jederzeit ändern (z. B. Plätze für eine Kamera entfernen). Plätze mit
  Bestellungen werden nur weich entfernt.
- **Spielstätte, Bestuhlung und Plan lassen sich nur tauschen, solange die Veranstaltung ein
  Entwurf ohne Bestellungen ist.** Nutze **Ändern…** unter **Spielstätte & Bestuhlung** oder
  **Saalplan ersetzen …** (Kopie eines anderen Plans der Spielstätte oder eine Plan-Datei).
  Testbestellungen müssen vorher gelöscht werden.

## Export und Import

- **Exportieren** an einem Master-Plan lädt eine Plandatei mit Blöcken, Reihen, Plätzen,
  Elementen, Eingängen, eigenen Symbolen und Hintergrundbild herunter. Preiskategorien werden als
  Name und Farbe exportiert. Der Export-Dialog hat die Option **3D-Modelle und Sounds einbeziehen**
  (standardmäßig an). Damit ist der Download ein **ZIP-Archiv** (`<Name>.tixplan.zip`,
  Dateiversion 4) mit `plan.tixplan.json`, je einer normalen `.glb`-Datei pro Modell in `models/`
  (Name `<Hash>-<Name>.glb`; so kannst du ein Modell herausnehmen, in einem glTF-Editor
  bearbeiten und wieder hochladen) und einer `README.txt`. Ohne die Option oder wenn der Plan
  keine Modelle nutzt, erhältst du eine kleine `.tixplan.json`-Datei; die Modelle müssen nach
  dem Import neu gewählt werden.
- **Import** akzeptiert ein ZIP-Archiv (am Inhalt erkannt, nicht am Namen), eine einfache
  JSON-Datei und ältere Dateien mit Base64-eingebetteten Modellen (Version 3). Das Archiv wird
  geprüft, bevor etwas gespeichert wird: Nur `plan.tixplan.json`, `models/*.glb` und `sounds/*` sind erlaubt
  (keine anderen Namen, Ordner oder `..`), jedes Modell muss zu seinem SHA-256 im Plan passen und
  ein gültiges GLB sein, außerdem gelten die Grenzen: höchstens 400 Archiv-Einträge, 300 Modelle,
  64 MB je Modell und **64 MB Modelle insgesamt**, 40 MB für das Plan-JSON, Kompressionsfaktor
  höchstens 200:1 bei großen Einträgen; der Upload selbst ist höchstens etwa 125 MB (JSON mit
  Base64-Modellen) bzw. 104 MiB (ZIP) groß. Jeder Plan-Upload wird pro Serverprozess nacheinander
  verarbeitet. Die öffentliche Demo nimmt nur Pläne bis 40 MB ohne neue Modelle an. Bei
  Cloudflare (Free / Pro) werden Anfragen über 100 MB dort abgelehnt.
- **Saalplan importieren** auf der Seite einer Spielstätte legt die Datei als neuen Master-Plan
  an; bestehende Pläne bleiben unverändert.
- Eine ganze Veranstaltung (Einstellungen, Plan, Preise …) lässt sich zwischen Installationen
  übertragen – siehe [EVENT-TRANSFER.de.md](EVENT-TRANSFER.de.md).

## 3D-Platzansicht

Ein Plan kann eine 3D-Szene tragen (Saalmodell, Stuhlmodell, Treppen und 3D-Objekte), damit
Besucher vorab die Aussicht von ihrem Platz ansehen können. Treppen und 3D-Objekte werden in diesem
Editor platziert; Modelle vorbereiten und alles einrichten steht in der
[3D-Platzansicht](SEAT-VIEW-3D.de.md). Jedes Element lässt sich mit **Im 2D-Shop-Plan ausblenden**
im 2D-Plan des Shops verbergen.

## Symbolbibliothek

Die **Symbolbibliothek** enthält die Symbole für Elemente und die Sitzformen (inklusive eines
Sitzes in Draufsicht). Eigene SVG-Symbole kannst du hochladen; sie werden beim Hochladen
bereinigt. Ein Plan kann eine **Standard-Sitzform** festlegen; einzelne Plätze können eine andere
**Sitzform** haben.

## Veranstaltungen ohne Saalplan

Für reine Eintrittsveranstaltungen wählst du beim Anlegen **Nur Eintritt (ohne Saalplan)** (oder
später über **Ändern…**, solange sie ein Entwurf ist). Eine Spielstätte ist optional – ohne sie
zeigt der Shop keine Anschrift, keine Karte, keinen Kalenderort und keinen Ort im Wallet-Pass.

1. Lege im Reiter **Preise & Tarife** mindestens eine Preiskategorie an.
2. Wähle unter **Plätze & Kontingente → Kontingente** **Kontingent hinzufügen**: **Name** (steht
   auf dem Ticket), **Preiskategorie**, **Kapazität** und optional einen **Eingang**.
3. Mehrere Kontingente sind möglich (z. B. „Eintritt“ 500, „Empore“ 80). Es gibt keine
   veranstaltungsweite Obergrenze; jedes Kontingent hat seine eigene Kapazität.

> **Gut zu wissen:** Die Kapazität lässt sich nach dem Veröffentlichen ändern, aber nie unter die
> bereits verkauften, reservierten oder in Warenkörben gehaltenen Plätze. Sobald Plätze verkauft
> oder gehalten sind, ist die Preiskategorie des Kontingents gesperrt.
