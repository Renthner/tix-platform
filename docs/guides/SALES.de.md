# Verkauf: Warteraum, Codes, Limits und Platzauswahl

[English](SALES.md) | **Deutsch**

Diese Anleitung behandelt alles, was steuert, **wer wann wie viel kaufen kann**: Warteraum,
Zugangscodes, Bestelllimits, Rabattcodes, Warteliste und die Regeln der Platzauswahl.

Die meisten Optionen gibt es zweimal: als globalen Standard unter **Einstellungen** und als
Überschreibung pro Veranstaltung (Reiter **Verkaufseinstellungen**, **Warteraum**,
**Zugangscodes**). Ein leeres Feld an der Veranstaltung heißt „globale Einstellung verwenden“.

## Verkaufszeiträume

Reiter **Verkaufseinstellungen → Verkaufszeiträume**:

| Feld                             | Bedeutung                                                                      |
| -------------------------------- | ------------------------------------------------------------------------------ |
| **Vorverkauf beginnt**           | Ab hier können nur Besucher mit einem Zugangscode mit Vorverkaufsrecht kaufen. |
| **Öffentlicher Verkauf beginnt** | Alle können kaufen. Leer = im Verkauf, sobald veröffentlicht.                  |
| **Online-Verkauf endet**         | Leer = bis zum Beginn der Veranstaltung.                                       |
| **Verkauf pausieren**            | Not-Aus: Niemand kann den Shop dieser Veranstaltung betreten oder bestellen.   |

## Warteraum (Warteschlange)

Globale Standards: **Warteraum** im Admin-Menü (und **Einstellungen → Warteraum**). Pro
Veranstaltung: Reiter **Warteraum** – schalte **Globale Standards verwenden** aus, um ihn einzeln
einzustellen.

![Warteraum](../img/waiting-room.webp)

| Modus                              | Verhalten                                                                                                                                                    |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Aus**                            | Alle betreten den Shop direkt.                                                                                                                               |
| **Automatisch**                    | Besucher warten nur, solange die Zahl aktiver Käufer der Veranstaltung die Schwelle erreicht.                                                                |
| **Geplant mit Lobby**              | Vor Verkaufsstart öffnet eine Lobby; zu T-0 bekommen alle in der Lobby einen Platz (Reihenfolge des Eintreffens oder Los) und werden in Gruppen eingelassen. |
| **Nur mit Zugangscode**            | Nur Besucher mit gültigem Zugangscode kommen hinein.                                                                                                         |
| **Warteschlange mit Code-Vorrang** | Alle ohne Code warten; gültige Zugangscodes überspringen die Warteschlange.                                                                                  |

Wichtige Felder:

| Feld                                                      | Bedeutung                                                                           |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| **Max. aktive Käufer pro Veranstaltung**                  | Schwelle für den automatischen Modus, pro Veranstaltung gezählt.                    |
| **Einlass pro Gruppe** / **Gruppen-Intervall (Sekunden)** | Wie viele Besucher wie oft eingelassen werden.                                      |
| **Einkaufszeitfenster (Sekunden)**                        | Wie lange ein eingelassener Besucher einkaufen darf, bevor er wieder anstehen muss. |
| **Lobby öffnet (Minuten vorher)**                         | Nur im geplanten Modus.                                                             |
| **Lobby-Reihenfolge zum Verkaufsstart**                   | **Wer zuerst kommt** oder **Losverfahren (zufällige Reihenfolge)**.                 |
| **Max. Länge der Warteschlange**                          | Leer = unbegrenzt.                                                                  |
| **Einlass pausieren**                                     | Lässt niemanden mehr hinein; die Reihenfolge bleibt erhalten.                       |

Die Seite zeigt außerdem den **Live-Status** (wartend, in der Lobby, aktive Käufer), erlaubt
**Ankündigungen**, die live im Warteraum erscheinen (Info, Warnung, Kritisch), und im Notfall
**Warteschlange zurücksetzen**.

> **Gut zu wissen:** Ein Super-Admin kann im globalen Warteraum-Formular **Max. aktive Käufer
> serverweit (alle Veranstaltungen)** setzen – eine Grenze für das, was der Server verkraftet.
> Darüber warten die Besucher aller Veranstaltungen.

## Zugangscodes (Vorverkauf / VIP)

Reiter **Zugangscodes**:

1. **Einzelner Code** oder **Mehrere erzeugen** (mit optionalem **Präfix**, z. B. PRESSE).
2. **Art** wählen: **Einmalcode** (an den ersten Besucher gebunden, der ihn einlöst) oder
   **Mehrfachcode** mit **Max. Einlösungen**.
3. Optionale Limits: **Max. Tickets pro Bestellung**, **Max. Tickets insgesamt**, **Gültig ab** /
   **Gültig bis**.
4. Rechte: **Überspringt den Warteraum** und/oder **Berechtigt zum Vorverkauf**.

Codes lassen sich deaktivieren und wieder aktivieren. Beim Duplizieren oder Exportieren einer
Veranstaltung werden Zugangscodes nie mitkopiert.

## Bestelllimits

| Limit                                        | Wo                                                                                                                                                   |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Max. Tickets pro Bestellung**              | Einstellungen → Warenkorb & Plätze (Standard 10, leer = unbegrenzt); Reiter **Verkaufseinstellungen**                                                |
| **Max. Tickets pro Kunde und Veranstaltung** | Einstellungen → Warenkorb & Plätze; an der Veranstaltung **Max. Tickets pro Kunde** – an der Kasse über alle aktiven Bestellungen der E-Mail geprüft |
| **Max. pro Bestellung** je Preiskategorie    | **Preise & Tarife → Preiskategorien**                                                                                                                |
| **Max. pro Bestellung** je Tarif             | **Preise & Tarife → Tarife**                                                                                                                         |
| Je Zugangscode                               | **Max. Tickets pro Bestellung** / **Max. Tickets insgesamt** des Codes                                                                               |

## Rabattcodes

**Rabattcodes** im Admin-Menü (nicht pro Veranstaltung – der Geltungsbereich steht am Code):

1. **Neuer Rabattcode**: **Einzelner Code** oder **Einmal-Codes erzeugen**.
2. **Art**: **Prozent der berechtigten Ticketpreise** oder **Fester Betrag pro Bestellung**.
3. **Wo der Code gilt**: alle oder ausgewählte Veranstaltungen, optional auf Preiskategorien und
   Tarife beschränkt.
4. Optional: Gültigkeit, **Max. Einlösungen gesamt**, **Max. Einlösungen pro Kunden-E-Mail**,
   **Mindestwert der berechtigten Tickets**, **Auch auf Gebühren anwenden**, **Mit anderen Codes
   kombinierbar**.

Kunden geben den Code im Warenkorb ein. Die Rechnung zeigt den vollen Ticketpreis und eine
negative Rabattzeile. Erzeugte Codes lassen sich als CSV exportieren.

Regeln unter **Einstellungen → Warenkorb & Plätze → Rabattcodes**:

| Einstellung                                | Optionen                                                                    |
| ------------------------------------------ | --------------------------------------------------------------------------- |
| **Volle Rabatte (Bestellungen über 0,00)** | **Erlauben**, **Erlauben und Rechnungshinweis drucken**, **Nicht erlauben** |
| **Mindestbestellwert nach Rabatten**       | Ein Code, der die Summe darunter drücken würde, wird abgelehnt.             |
| **Höchstprozentsatz eines Codes (%)**      | Codes darüber lassen sich nicht speichern. 100 = keine Grenze.              |

> **Gut zu wissen:** Ob Freikarten über einen 100-%-Code steuerliche Folgen haben, klärst du mit
> deiner Steuerberatung. **Zugangscodes** für Vorverkauf/VIP und **Rabattcodes** sind zwei
> verschiedene Dinge – ein Zugangscode öffnet den Shop, ein Rabattcode senkt den Preis.

## Warteliste

Ist eine Veranstaltung ausverkauft, können Besucher ihre E-Mail-Adresse hinterlassen und werden
benachrichtigt, sobald wieder Tickets verfügbar sind.

- Global: **Einstellungen → Warteliste** – **Warteliste für ausverkaufte Veranstaltungen
  anbieten**, wann sie erscheint (**Nur bei Ausverkauf** oder **Sobald nichts mehr wählbar
  ist**), Prüfintervall, Gültigkeit der Bestätigung, Limits.
- Pro Veranstaltung: Reiter **Verkaufseinstellungen → Warteliste**. Die Position des Blocks auf
  der Veranstaltungsseite legst du im Reiter **Shop-Seite** fest.
- Besucher bestätigen zuerst ihre Adresse (Double-Opt-in). Alle auf der Liste werden **gleichzeitig**
  benachrichtigt – wer zuerst kommt, kauft zuerst; es werden keine Plätze reserviert.
- Die Einträge stehen unter dem Verkaufsformular der Veranstaltung: **CSV exportieren**, **Jetzt
  benachrichtigen**, **Entfernen**.

## Regeln der Platzauswahl

Globale Standards unter **Einstellungen → Warenkorb & Plätze**, pro Veranstaltung unter
**Verkaufseinstellungen → Platzauswahl**:

| Option                                   | Wirkung                                                                        |
| ---------------------------------------- | ------------------------------------------------------------------------------ |
| **Plätze im Saalplan wählen**            | Kunden klicken Plätze im Saalplan an.                                          |
| **Bestplatzbuchung**                     | Kunden wählen Kategorie und Anzahl; der Shop sucht die Plätze aus.             |
| **Einzelplatz-Regel**                    | Verhindert, dass ein einzelner freier Platz in einer Reihe übrig bleibt.       |
| **Begleitplätze nur mit Rollstuhlplatz** | Siehe [SEATING-PLANS.de.md](SEATING-PLANS.de.md#rollstuhl--und-begleitplätze). |

Die **Bestplatzbuchung** sucht zuerst nebeneinanderliegende Plätze in einer Reihe, dann Blöcke in
direkt aufeinanderfolgenden Reihen, dann die besten übrigen Plätze – in den Ausweichfällen sieht
der Kunde einen Hinweis. Niedrigere Werte bei **Reihenfolge** und **Priorität Bestplatzbuchung**
im Editor werden zuerst angeboten. Pro Preiskategorie lässt sich **Bestplatzbuchung anbieten**
abschalten.

Die **Einzelplatz-Regel** wählst du beim Anlegen der Veranstaltung; geprüft wird sie, wenn der
Kunde auf **Weiter zum Warenkorb** klickt.

**3D-Blick vom Platz:** Hat der Saalplan der Veranstaltung ein Hallenmodell, schalte in den
**Verkaufseinstellungen** **3D-Ansicht vom Sitzplatz anbieten** ein. Dann hat jeder gewählte Platz
eine Schaltfläche **Blick von diesem Platz** (und es gibt **3D-Ansicht der Halle**). Einrichtung und
Modelle: [3D-Platzansicht](SEAT-VIEW-3D.de.md).

## Reservierungszeit und „Plätze weiter reservieren“

| Einstellung (Einstellungen → Warenkorb & Plätze)  | Standard | Bedeutung                                                                                              |
| ------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------ |
| **Reservierungszeit im Warenkorb (Sekunden)**     | 600      | Startet für den **ganzen Warenkorb** neu, sobald ein Platz dazukommt; Entfernen startet sie nicht neu. |
| **Zusatzzeit an der Kasse (Sekunden)**            | 600      | Wird einmal beim Öffnen der Kasse addiert (der Timer im Kopf springt hoch).                            |
| **Maximale Lebensdauer des Warenkorbs (Minuten)** | aus      | Neue Plätze verlängern nie über so viele Minuten nach dem ersten Platz hinaus.                         |

Etwa zwei Minuten vor Ablauf der Reservierung zeigt der Shop einen Hinweis mit **Plätze weiter
reservieren**. Der Knopf startet den Timer des ganzen Warenkorbs neu, als käme ein Platz dazu –
begrenzt durch die maximale Lebensdauer und nie über ein Einkaufszeitfenster des Warteraums
hinaus.

Nach **Zahlungspflichtig bestellen** hält die Bestellung die Plätze: bei Vorkasse bis zur
Stornofrist, bei PayPal bis zum Zeitlimit für die Freigabe – siehe
[PAYMENTS.de.md](PAYMENTS.de.md).
