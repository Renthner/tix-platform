# Veranstaltungen exportieren / importieren und Saalplan austauschen

[English](EVENT-TRANSFER.md) | **Deutsch**

## Veranstaltungsdatei (`*.tixevent.json`)

**Admin → Veranstaltungen** hat pro Veranstaltung einen Knopf _Exportieren_ (auch auf der Seite der
Veranstaltung) und einen Knopf _Veranstaltung importieren_. Die Datei ist ein einzelnes
JSON-Dokument (`format: "tix-event"`, `version: 1`, höchstens 40 MB).

Enthalten: Einstellungen und Texte der Veranstaltung (inklusive Übersetzungen), die Bestuhlungsart
(`seatingMode`: `SEATED` oder `ADMISSION` für Veranstaltungen ohne Saalplan; Dateien aus der Zeit vor
diesem Feld gelten als `SEATED`), Termine und Verkaufszeitraum, Überschreibungen globaler
Einstellungen, SEO-Schalter, Layout der Veranstaltungsseite und Infoboxen (mit ihren Symbolen), der
Saalplan (im Format der Saalplan-Datei eingebettet; bei einer Veranstaltung ohne Saalplan enthält
er die Kontingente), Preiskategorien, Tarife, die Preismatrix, Gebühren der Veranstaltung, die
Konfiguration des Warteraums, Ticket-Designs der Veranstaltung, E-Mail-Überschreibungen der
Veranstaltung und die dabei verwendeten Bilder (Titelbild, Ticket-Grafik, Bilder im Plan – als
Base64 eingebettet).

Nie enthalten: Bestellungen, Tickets, Kunden, Zugangs- und Rabattcodes, Warteliste,
Check-in-Daten, Signaturschlüssel, Testbestellungen sowie das Apple-/Google-Wallet-Design.

Ein Import legt immer eine **neue Veranstaltung im Status DRAFT** an:

- überall neue IDs und ein **neuer Signaturschlüssel für Tickets**; der Slug wird aus dem Titel
  abgeleitet (bei Kollision mit Zahlenanhang) oder ausdrücklich angegeben (wird abgelehnt, wenn er
  vergeben ist);
- der Admin wählt die **Spielstätte** (Spielstätten sind nicht Teil der Datei; Pflicht für
  Veranstaltungen mit Saalplan, optional für Veranstaltungen ohne Saalplan) und kann Titel und Beginn
  ändern. Ohne geänderten Beginn sind alle Termine genau die aus der Datei; mit neuem Beginn
  verschieben sich die übrigen Termine um denselben Wanduhr-Abstand in der Zeitzone der
  Veranstaltung (die lokalen Uhrzeiten bleiben erhalten);
- Steuersätze werden über **Name und Satz** zugeordnet (nur aktive Sätze), globale Gebühren über den
  Namen. Ein Steuersatz ohne exakt passenden aktiven Satz fällt auf den Standardsatz zurück, eine
  Anpassung einer globalen Gebühr, die es nicht gibt, wird übersprungen; beides wird als Warnung
  gemeldet;
- **E-Mail-Überschreibungen werden nur von SUPER_ADMIN exportiert und importiert** (die einzige
  Rolle, die E-Mail-Vorlagen bearbeitet). Bei anderen Rollen fehlen sie im Export; beim Import werden
  sie mit der Warnung `EMAIL_TEMPLATE_SKIPPED` übersprungen. Bei SUPER_ADMIN durchläuft jede Zeile die
  Aufbereitung und Prüfung des Editors (bekannter Schlüssel und bekannte Sprache, bereinigtes HTML,
  Betreff ohne Zeilenumbrüche, Betreff und Text nicht leer, ausgeglichene Template-Abschnitte);
  ungültige Zeilen werden mit Warnung übersprungen;
- nichts in der Datei gilt als vertrauenswürdig: strikte Zod-Prüfung (versioniertes Format,
  Größengrenzen, Konsistenzprüfungen analog zu den Datenbank-Constraints), sämtliches HTML
  (Beschreibung, Infoboxen, Übersetzungen, E-Mail-Texte) wird bereinigt, Bilder durchlaufen die
  normale Upload-Pipeline mit der zur Verwendung passenden Medienart, Symbole werden erneut
  bereinigt; ein fehlgeschlagener Import speichert nichts und entfernt die bereits hochgeladenen
  Bilder.

## Bestuhlungsart, Spielstätte oder Saalplan einer Entwurfs-Veranstaltung ändern

Der Reiter **Plätze & Kontingente** der Veranstaltung hat dafür zwei Karten. Beide sind nur für eine
Veranstaltung im Status **DRAFT** erlaubt, die **keine Bestellpositionen (egal in welchem Status,
Testbestellungen eingeschlossen), keine Tickets und keine aktiven Warenkorb-Reservierungen** hat;
lösche Testkäufe also vorher. Nach dem Veröffentlichen bleiben die Plankopie (mit Saalplan) bzw. die
Kontingente (ohne Saalplan) bearbeitbar, der Plan selbst lässt sich aber nicht mehr austauschen.

| Karte                          | Was sie tut                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Spielstätte & Bestuhlung**   | Ändert Bestuhlungsart, Spielstätte und Plan in einem Schritt. _Mit Saalplan_: Spielstätte erforderlich, der Plan ist eine Kopie eines Hauptplans der Spielstätte oder ein leerer Plan. _Nur Eintritt (ohne Saalplan)_: Spielstätte optional, ein leerer verborgener Plan; die Kontingente legst du danach an.                                     |
| **Anderen Saalplan verwenden** | Nur bei Veranstaltungen mit Saalplan: ersetzt die Plankopie durch eine Kopie eines anderen Hauptplans **der Spielstätte der Veranstaltung** oder durch eine Saalplan-Datei (`*.tixplan.json`, direkt in die Veranstaltung importiert – es entsteht kein Hauptplan). Veranstaltungen ohne Saalplan lehnen Plandateien ab (`EVENT_ADMISSION_ONLY`). |

Was beim Austausch passiert:

- Die aktuelle Plankopie (mit allen Änderungen, gesperrten Plätzen, Stehplatzbereichen oder
  Kontingenten) wird gelöscht. Preiskategorien, Tarife und Preise der Veranstaltung bleiben.
- Kategorien des Plans werden den Preiskategorien **über den Namen** zugeordnet. Unbekannte Namen
  werden zu neuen Kategorien **ohne Preis und deaktiviert** (ein Preis von 0 würde sonst genau so
  verkauft). Gibt der Admin einer solchen Kategorie später unter **Preise & Tarife** einen Preis über
  0, wird sie aktiviert und automatisch in allen Tarifen der Veranstaltung angeboten (nur fehlende
  Matrixzeilen, in derselben Transaktion; absichtlich deaktivierte Kategorien, die schon einen Preis
  hatten, bleiben unberührt). Dasselbe gilt für Plankategorien einer importierten Veranstaltung, die
  nicht zu ihren Preiskategorien gehören. Plätze ohne passende Kategorie bleiben ohne Zuordnung.
- Eingangszuordnungen der Scanner für diese Veranstaltung (Geräte, Kopplungscodes) zeigten auf
  Eingänge des alten Plans und werden geleert; das Ergebnis meldet, wie viele.
- Der Austausch ist eine Transaktion mit gesperrter Veranstaltungszeile; der Audit-Eintrag wird darin
  geschrieben. Der neue Plan beginnt bei _alte Version + 1_, damit das Inventar-Abbild in Redis und
  zwischengespeicherte öffentliche Pläne des alten Plans nicht weiterverwendet werden können. Die
  Folgeschritte (Cache, Neuaufbau des Inventars, Live-Aktualisierung) erfolgen nach bestem Bemühen
  und werden protokolliert.

Audit-Aktionen: `event.export`, `event.import`, `event.seatplan.replace`, `event.seating.change`.
