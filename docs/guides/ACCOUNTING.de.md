# Buchhaltungsexport (Steuerberatung / Kassenwart)

[English](ACCOUNTING.md) | **Deutsch**

Admin → **Buchhaltung** (`/admin/accounting`, Rolle FINANCE; SUPER_ADMIN besteht jede
Rollenprüfung). Die Seite exportiert die Buchhaltungsdaten eines Zeitraums als

- **DATEV-Buchungsstapel** (EXTF 700, Datenkategorie 21) und
- drei **einfache CSV-Dateien**: Rechnungen & Gutschriften, Zahlungen, Erstattungen.

> **Alle Kontonummern sind nur Vorschläge.** Die SKR03-/SKR04-Nummern unten sind gängige
> Standardkonten und dienen als Startwerte. Der Shop kann nicht wissen, wie deine Organisation
> steuerlich behandelt wird (steuerbegünstigte Bereiche eines gemeinnützigen Vereins,
> Kleinunternehmerregelung, wirtschaftlicher Geschäftsbetrieb, …). **Lass Kontenrahmen, Konten,
> Steuerschlüssel und Dateiformat vor dem ersten echten Import von deiner Steuerberatung
> bestätigen** (ein Testimport in DATEV ist empfehlenswert).

## Was exportiert wird

| Daten        | Auswahl nach                                                             | Quelltabellen                              |
| ------------ | ------------------------------------------------------------------------ | ------------------------------------------ |
| Rechnungen   | Ausstellungsdatum (`invoices.issued_at`)                                 | `invoices`, `invoice_lines`                |
| Gutschriften | Ausstellungsdatum; Beträge werden **negativ** gespeichert und exportiert | `invoices` (`type = CREDIT_NOTE`)          |
| Zahlungen    | Eingangsdatum (`payments.captured_at`)                                   | `payments` (eingegangen, später erstattet) |
| Erstattungen | Ausführungsdatum (`refunds.processed_at`), Status SUCCEEDED              | `refunds`                                  |

- Die Grenzen des Zeitraums sind **lokale Datumsangaben in der Zeitzone des Shops**
  (Einstellungen → Allgemein), jeweils einschließlich: von `00:00` des ersten Tags bis
  (ausschließlich) `00:00` des Tags nach dem letzten Tag. Eine Rechnung vom 31. Dezember, 23:30
  UTC, gehört in Deutschland also zum 1. Januar.
- Stornierte Bankzuordnungen (Zahlung `CANCELLED`): Die ursprüngliche Zahlung **bleibt im Zeitraum
  ihres Eingangs** (früher bereits importierte Dateien bleiben also korrekt), und eine
  **Gegenbuchung zum Datum der Stornierung** (`bank_transaction_allocations.reversed_at`)
  korrigiert sie im Zeitraum der Stornierung. In der Zahlungs-CSV ist das eine negative Zeile mit
  dem Vermerk `PAYMENT_REVERSED`.
- Abgeschriebene Fehlbeträge (Eintrag `shortfall_written_off` in `order_history`, Unterzahlung per
  Überweisung innerhalb der Toleranz bei der Zuordnung): gebucht zum Zahlungsdatum, und zum Datum der
  Stornierung zurückgebucht, wenn die Zuordnung später storniert wird. In der Zahlungs-CSV tragen sie
  den Vermerk `SHORTFALL_WRITE_OFF` / `SHORTFALL_WRITE_OFF_REVERSED` (kein Geldeingang – beim
  Summieren der Einnahmen weglassen).
- Nicht exportiert werden: andere `CANCELLED`-Zahlungen (nie eingegangen), Freikarten-Zahlungen
  (`COMPLIMENTARY`) und Nullbeträge sowie Erstattungen, die noch ausstehen oder fehlgeschlagen sind.
- Erstattungen von Zahlungen, die zu keiner Bestellposition gehören (verspätete Zahlungen nach einer
  Stornierung), werden ebenfalls exportiert – das Geld hat das Konto tatsächlich verlassen.
- Eine Zahlung wird auf die **aktuelle Rechnungsnummer** der Bestellung gebucht (die neueste
  Rechnung, die keine Gutschrift vollständig aufgehoben hat), damit die offenen Posten in DATEV
  zusammenpassen; ohne Rechnung wird die Bestellnummer verwendet.
- Jeder Export schreibt einen Audit-Eintrag (`accounting.export`: Art, Zeitraum, Zeilenzahl – keine
  personenbezogenen Daten). Exporte werden im Speicher erzeugt; sie sind für Monate oder Jahre eines
  Shops in Vereinsgröße gedacht.
- Die Einnahmen der Abendkasse pro Zahlungsart und Verkäufer (zum Zählen der Kasse) gehören nicht zu
  diesem Export: siehe Admin → **Kassenabschluss** (`/admin/cash-up`, eigener CSV-Export).

## Rabattcodes

Ein Rabattcode (Admin → Rabattcodes) senkt die Bruttopreise der Tickets einer Bestellung
(optional auch die Gebühren).

- **Berechnung (ganze Cent).** PERCENT: `kaufmännisch gerundet(berechtigte Basis × Basispunkte /
10 000)`; FIXED: `min(Betrag, berechtigte Basis)`, damit keine Zeile und keine Summe negativ wird.
  Der Rabatt wird im Verhältnis der Preise auf die berechtigten Zeilen verteilt, nach dem
  **Verfahren der größten Reste** (übrige Cent gehen an den größten Nachkommarest, bei Gleichstand an
  die frühere Zeile): Die Teile ergeben exakt den Rabatt, und keine Zeile erhält mehr als ihren
  eigenen Preis. Jede Zeile behält ihren Steuersatz und wird aus ihrem reduzierten Bruttopreis in
  Netto und Steuer zerlegt; die Umsatzsteuer pro Satz ist dadurch konstruktionsbedingt exakt.
  Kombinierbare Codes werden nacheinander angewendet, jeder auf die Preise, die der vorige übrig
  gelassen hat.
- **Rechnung (GoBD).** Ein rabattiertes Ticket wird mit seinem Bruttopreis **vor** dem Code
  berechnet, gefolgt von einer eigenen negativen Zeile „Rabattcode X" mit demselben Steuersatz und
  dem Ticket als Bezug. Die Rabattzeile nennt nur die Codes, die bei diesem Ticket tatsächlich etwas
  abgezogen haben (`order_items.code_discount_codes`). Netto und Steuer der Rabattzeile sind die
  Differenz der beiden Zerlegungen, Ticketzeile + Rabattzeile ergeben also die gespeicherten
  reduzierten Beträge. Rechnungssumme und Steueraufstellung pro Satz verstehen sich damit **nach
  Rabatt**. Eine rabattierte Gebühr erscheint mit ihrem reduzierten Betrag (eine auf 0 reduzierte
  Gebühr wird nicht aufgeführt); wurden mehrere Einheiten einer Gebühr reduziert, wird sie als
  **eine Zeile mit dem berechneten Betrag** abgerechnet (Menge in der Beschreibung), damit
  Einzelpreis × Menge immer die Zeilensumme ergibt – auch auf den Gutschriften von
  Teilstornierungen. Eine Bestellung über 0 EUR (100-%-Code, kostenlose Tickets) wird mit der
  Zahlungsart `FREE` gespeichert: Sie wird wie jede bezahlte Bestellung abgerechnet (0 EUR), in der
  Statistik aber nicht als PayPal oder Überweisung gezählt.
- **Gutschriften / Erstattungen** wiederholen die Ticketzeile **und** ihre Rabattzeile; ein
  storniertes Ticket wird also mit dem rabattierten Betrag gutgeschrieben (und erstattet), nie mit
  dem Bruttopreis. Ein FIXED-Code wird bei der Bestellung anteilig auf die Tickets verteilt, beim
  Stornieren eines Tickets wird also dessen Anteil gutgeschrieben. Mit Code gekaufte Tickets lassen
  sich nicht in einen anderen Tarif umbuchen (Nachzahlungs-Ablauf); ein Platztausch behält den
  Code-Anteil.
- **DATEV / CSV.** Wie bisher pro Beleg und Steuersatz auf das Erlöskonto gebucht. Da die
  Rabattzeile denselben Satz hat, versteht sich die Erlösbuchung pro Satz **nach Rabatt** (die
  negative Zeile geht in der Satzgruppe auf) – ein eigenes Rabattkonto ist nicht nötig, die
  Debitorenbuchung entspricht der Rechnungssumme. Die einfache Beleg-CSV zeigt die Rechnungssummen
  pro Satz (ebenfalls netto nach Rabatt).
- **Volle Rabatte (Bestellungen über 0,00) – Entscheidung des Veranstalters.** Ob ein kostenloses
  Ticket steuerliche oder buchhalterische Folgen hat (etwa als _unentgeltliche Wertabgabe_) und wie
  es gebucht wird, **muss jeder Veranstalter mit der eigenen Steuerberatung klären**; die Software
  legt keine Antwort fest, sondern bietet Schalter (alle standardmäßig mit dem ursprünglichen
  Verhalten):
  - _Einstellungen → Warenkorb & Plätze → Rabattcodes_ (Einstellung `checkout`): **Volle Rabatte
    (Bestellungen über 0,00)** `ALLOW` (Standard), `ALLOW_WITH_NOTE` (erlaubt; der unten genannte
    Rechnungshinweis wird auf die Rechnung einer Bestellung gedruckt, die ein Code auf 0,00 reduziert
    hat) oder `DISALLOW` (ein Code, der weniger als den Mindestzahlbetrag übrig ließe, wird
    abgelehnt – beim Eingeben im Warenkorb **und** erneut beim Bestellen). **Mindestbestellwert nach
    Rabatten** (Cent, Standard 0 = unbeschränkt; mit `DISALLOW` gilt immer mindestens 0,01, ein
    höherer Wert gilt bei jeder Richtlinie). **Höchstprozentsatz eines Codes (%)** (Standard 100):
    Prozentcodes darüber lassen sich nicht speichern und werden im Shop abgelehnt (FIXED-Codes sind
    nicht betroffen; mehrere kombinierbare Codes können zusammen trotzdem mehr ergeben). Bei
    kombinierten Codes werden die letzten Codes so lange weggelassen, bis das Minimum eingehalten
    ist. Abgelehnt werden nur Rabattcodes: Eine Bestellung, die ohne Code kostenlos ist (kostenlose
    Tarife), ist nie betroffen. Das Formular für Rabattcodes warnt bei 100-%-Codes und Festbeträgen,
    wenn die Richtlinie nicht `ALLOW` ist.
  - _Einstellungen → Rechnungen_ (Einstellung `invoicing`): **Rechnung bei Bestellungen über 0,00**
    (Zahlungsart `FREE`) – `INVOICE` (Standard: eine Rechnung über 0,00 wie bei jeder bezahlten
    Bestellung) oder `NO_INVOICE` (keine Rechnung und keine Nummer aus dem lückenlosen Nummernkreis;
    das Stornieren einer solchen Bestellung erzeugt keine Gutschrift; Freikarten der Abendkasse
    erhalten ohnehin nie eine Rechnung). **Rechnungshinweis** pro Sprache (fehlende Sprache =
    Standardsprache des Shops, leer = kein Hinweis): ein vom Veranstalter formulierter Freitext, der
    als zusätzlicher rechtlicher Hinweis auf die Rechnung einer Bestellung gedruckt wird, die ein
    Rabattcode auf 0,00 reduziert hat, wenn die Richtlinie `ALLOW_WITH_NOTE` ist – und mit **Hinweis
    auf jeder rabattierten Rechnung drucken** auf jeder Rechnung, die einen Rabattcode enthält. Der
    Hinweis wird beim Ausstellen der Rechnung in `invoices.legal_notes` eingefroren (GoBD): Eine
    spätere Textänderung verändert nie eine ausgestellte Rechnung, und das PDF wird aus dem
    gespeicherten Text erzeugt.
  - _Admin → Buchhaltung_ (Einstellung `accounting`, Feld `zeroValueDocuments`): **Rechnungen über
    0,00 in der Beleg-CSV** `INCLUDE` (Standard) oder `EXCLUDE`. Ohne sie sieht es in der CSV so aus,
    als hätten die Rechnungsnummern Lücken (die Nummern existieren, sie werden nur nicht
    aufgeführt). Der DATEV-Stapel ist nicht betroffen: Er enthält nie Buchungen über 0,00 (siehe
    Buchungen), und eine Rechnung über 0,00 bucht so oder so nichts.
- **Zählung der Einlösungen.** Eine Einlösung ist eine `order_discounts`-Zeile einer
  Nicht-Testbestellung im Status PENDING / AWAITING_PAYMENT / PAID / PARTIALLY_REFUNDED;
  stornierte, abgelaufene und vollständig erstattete Bestellungen geben sie wieder frei. Die Limits
  werden beim Bestellen unter einer Zeilensperre auf den Code erneut geprüft.
- Die **Statistik** zeigt den Umsatz nach Rabatten sowie die gewährten Rabatte insgesamt und pro
  Code.

## Einfache CSV

UTF-8 **mit BOM**, Trennzeichen `;`, **Dezimalkomma** (ohne Tausendertrennzeichen), CRLF – öffnet
sich in einem deutschsprachigen Excel direkt. Textzellen, die mit `= + - @` beginnen, erhalten ein
vorangestelltes `'`, damit eine Tabellenkalkulation nie Text von Käufern auswertet; Beträge werden
nie verändert. Datumsangaben im Format `YYYY-MM-DD` in der Zeitzone des Shops. Die Spaltenköpfe
folgen der Sprache des Admin-Bereichs; Aufzählungswerte (`INVOICE`, `CREDIT_NOTE`,
`BANK_TRANSFER`, …) sind sprachneutral.

- **Belege**: eine Zeile pro Beleg und Steuersatz (aus der Steueraufstellung der Rechnung): Nummer,
  Art, Datum, korrigierte Rechnung, Bestellung, Name/Firma des Käufers, Netto, Steuersatz %, Steuer,
  Brutto, Währung, Zahlungsart, Bestellstatus.
- **Zahlungen**: Datum, Bestellung, Rechnung, Zahlungsart, Betrag, Währung, Verwendungszweck,
  Capture-ID des Anbieters / End-to-End-ID der Bank.
- **Erstattungen**: Datum, Bestellung, Zahlungsart, Betrag, Währung, Gutschrift, Art
  (AUTOMATIC / MANUAL), Status.

## DATEV-Buchungsstapel

Format: **EXTF, Version 700, Datenkategorie 21 „Buchungsstapel", Formatversion 13**. Dateiname
`EXTF_Buchungsstapel_<von>_<bis>.csv`. Zeile 1 ist der Kopfsatz (31 Felder), Zeile 2 enthält die
**125 offiziellen Spaltenüberschriften** (Formatversion 13; ohne Anführungszeichen), danach folgt
ein Satz pro Buchung, aufgefüllt auf alle 125 Spalten. Textfelder in `"` (innen verdoppelt), Zahlen
ohne Anführungszeichen, Trennzeichen `;`, CRLF, **Windows-1252** (Zeichen außerhalb davon werden zu
`?`), Beträge mit Dezimalkomma und ohne Tausendertrennzeichen. `Festschreibung` ist 0 (nicht
festgeschrieben), Währung EUR (andere Währungen brechen den Export ab), ein Wirtschaftsjahr pro
Datei (ein Zeitraum über das Ende des Wirtschaftsjahrs hinaus wird abgelehnt).

Kopffelder (ab 1 gezählt): 1 `"EXTF"`, 2 `700`, 3 `21`, 4 `"Buchungsstapel"`, 5 Formatversion
(`13`), 6 erzeugt am (`yyyyMMddHHmmssSSS`, Zeitzone des Shops), 7 importiert (leer), 8 Herkunft
(2 Zeichen), 9 exportiert von (≤ 25), 10 importiert von (leer), **11 Beraternummer**, **12
Mandantennummer**, **13 Beginn des Wirtschaftsjahrs** (`yyyyMMdd`), **14 Sachkontenlänge**,
**15/16 Datum von / bis**, 17 Bezeichnung (≤ 30), 18 Diktatkürzel (leer), 19 Buchungstyp `1`
(Finanzbuchführung), 20 Rechnungslegungszweck `0`, 21 Festschreibung `0`, 22 `"EUR"`, 27
Kontenrahmen (`"03"` / `"04"`), 31 Anwendungsinformation (leer). Formatversion 12 (116 Spalten) ist
das Minimum, das DATEV noch annimmt; 13 ergänzt neun Spalten am Ende (`Fälligkeit` …
`Abw. Skontokonto`).

Befüllte Buchungsspalten: 1 Umsatz (positiv, Komma), 2 Soll/Haben, 3 WKZ, **7 Konto**, **8
Gegenkonto**, 9 BU-Schlüssel, 10 Belegdatum (`DDMM`, Zeitzone des Shops), **11 Belegfeld 1** (≤ 36
Zeichen aus `A-Z a-z 0-9 $ & % * + - /`, alles andere wird zu `-`), 14 Buchungstext (≤ 60). Alle
übrigen Spalten bleiben leer. An DATEV werden keine Kundennamen exportiert.

Quellen (das DATEV-Entwicklerportal wird per JavaScript gerendert und ließ sich nicht automatisch
lesen; Spaltenliste und Kopfaufbau wurden mit dem Open-Source-Ruby-Gem ledermann/datev abgeglichen,
das die DATEV-Dokumente 1036228 / developer.datev.de „DATEV-Format" umsetzt und eine Beispieldatei
der Formatversion 13 mit 125 Spalten mitliefert):

- DATEV-Entwicklerportal, DATEV-Format (Header, Buchungsstapel):
  https://developer.datev.de/datev/platform/en/dtvf und
  https://developer.datev.de/datev/platform/en/dtvf/formate/header (Minimum: Hauptversion 700,
  Buchungsstapel-Formatversion 12; aktuelle Beispiele nutzen 13).
- DATEV Hilfe-Center, Dok.-Nr. 1036228 „DATEV-Format – Beschreibung Buchungsstapel".
- https://github.com/ledermann/datev (`lib/datev/base/header.rb`, `booking.rb`,
  `examples/EXTF_Buchungsstapel.csv`): Feldreihenfolge, Grenzen, Spaltenüberschriften, CRLF,
  Windows-1252.

### Buchungen

Ein **Sammeldebitor** (Standard `10000`) trägt alle Kunden.

| Beleg                | Konto (S/H)                     | Gegenkonto                  | Belegfeld 1                         |
| -------------------- | ------------------------------- | --------------------------- | ----------------------------------- |
| Rechnung             | Debitor **S**                   | Erlöskonto des Steuersatzes | Rechnungsnummer                     |
| Gutschrift           | Debitor **H** (Storno)          | Erlöskonto des Steuersatzes | Gutschriftnummer                    |
| Zahlung              | Geldkonto der Zahlungsart **S** | Debitor                     | aktuelle Rechnungs- / Bestellnummer |
| Erstattung           | Geldkonto der Zahlungsart **H** | Debitor                     | Gutschrift- / Bestellnummer         |
| Storno einer Zahlung | Geldkonto der Zahlungsart **H** | Debitor                     | aktuelle Rechnungs- / Bestellnummer |
| Abschreibung         | Debitor **H**                   | Abschreibungskonto          | aktuelle Rechnungs- / Bestellnummer |

- Rechnungen werden **brutto** pro Steuersatz gebucht (Tickets und Gebühren mit gleichem Satz und
  Konto werden zusammengefasst; ein eigenes _Gebührenkonto_ pro Satz ist optional).
  Nullbuchungen werden übersprungen (DATEV lehnt `0,00` ab). Ein Beleg, dessen Zeilen nicht seine
  Summe ergeben, bricht den Export ab.
- Standard (**Automatikkonten** für Erlöse): kein BU-Schlüssel – DATEV leitet die Steuer aus dem
  Konto ab. Pro Satz lässt sich ein expliziter BU-Schlüssel setzen; auf einem Automatikkonto aber
  **keinen** setzen (die Steuer würde doppelt gebucht).
- Ein Steuersatz, der auf einem Beleg vorkommt, aber in den Einstellungen keine Zeile hat, bricht
  den Export ab und listet die fehlenden Sätze auf (kein stilles Ausweichen). Verwende eine Zeile
  mit **0 %** für steuerfreie Umsätze und für die Befreiung als Kleinunternehmer oder gemeinnützige
  Organisation.
- Eine Bankzuordnung, die nach dem Export der Zahlung storniert wurde, korrigiert eine Gegenbuchung
  zum Datum der Stornierung (Geldkonto **H** / Debitor **S**, Text „Payment reversed"); frühere
  Dateien werden nie geändert.
- Eine Unterzahlung per Überweisung, die als „Fehlbetrag abgeschrieben" ausgeglichen wurde, wird zum
  Zahlungsdatum gebucht: Debitor **H** / Abschreibungskonto **S** (Einstellung für abgeschriebene
  Fehlbeträge; Standard SKR03 8730 / SKR04 4730 „Gewährte Skonti", alternativ ein Konto für
  Forderungsverluste – **von der Steuerberatung zu bestätigen**, ebenso eine etwaige
  Umsatzsteuerkorrektur). Eine stornierte Zuordnung bucht sie zurück (Debitor S /
  Abschreibungskonto H).
- Ein eigenes Konto „Verbindlichkeiten aus Erstattungen" gibt es nicht: Gutschrift (Debitor H) und
  Auszahlung der Erstattung (Debitor S) laufen beide über den Sammeldebitor, der das Guthaben trägt,
  bis das Geld abgeflossen ist.
- Konten werden darauf geprüft, dass sie genau die eingestellte Sachkontenlänge haben (Debitoren:
  eine Stelle mehr); Vorgaben werden bei größerer Kontenlänge mit Nullen am Ende verlängert.

### Standardkonten (von der Steuerberatung zu bestätigen)

| Zweck                        | SKR03 | SKR04 |
| ---------------------------- | ----- | ----- |
| Erlöse 19 % (Automatikkonto) | 8400  | 4400  |
| Erlöse 7 % (Automatikkonto)  | 8300  | 4300  |
| Steuerfreie Erlöse (0 %)     | 8100  | 4100  |
| Bank (Überweisung)           | 1200  | 1800  |
| PayPal (Geldtransit)         | 1360  | 1460  |
| Kasse                        | 1000  | 1600  |
| Karte (Geldtransit)          | 1360  | 1460  |
| Sammeldebitor                | 10000 | 10000 |
| Abgeschriebene Fehlbeträge   | 8730  | 4730  |

## Einstellungen

Gespeichert als Systemeinstellung `accounting` (Zod-Schema `accountingSchema` in
`packages/shared/src/schemas/accounting.ts`): Kontenrahmen (SKR03 / SKR04 / eigener), Berater- und
Mandantennummer, Beginn des Wirtschaftsjahrs (`MM-DD`), Sachkontenlänge, Konten pro Steuersatz
(Erlös, optional Gebührenkonto, optional BU-Schlüssel), Sammeldebitor, Geldkonten pro Zahlungsart,
Abschreibungskonto. Ein Knopf auf der Seite trägt die Standardwerte des gewählten Kontenrahmens
ein. Änderungen werden als `settings.update` protokolliert.

## Tests

`packages/core/test/accounting.test.ts` (Unit: Positionen der Kopffelder, Buchungszeilen gegen eine
von Hand geprüfte Vorlage, Maskierung, Windows-1252, CSV, Vorgaben, Logik des Wirtschaftsjahrs) und
`packages/core/test/accounting.integration.test.ts` (Wegwerf-Datenbank: Auswahl des Zeitraums in
der Zeitzone des Shops, Gutschriften negativ, stornierte / ausstehende Beträge ausgeschlossen).
