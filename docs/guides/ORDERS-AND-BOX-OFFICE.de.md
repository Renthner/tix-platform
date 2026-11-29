# Bestellungen, Abendkasse und Kunden

[English](ORDERS-AND-BOX-OFFICE.md) | **Deutsch**

Diese Anleitung behandelt die tägliche Arbeit mit Bestellungen: finden und ändern, bezahlte
Bestellungen stornieren und erstatten, an der Abendkasse verkaufen und mit Kundendaten umgehen
(DSGVO). Aktionen für die ganze Veranstaltung wie Verschieben oder Absagen stehen am Ende.

## Bestellungen finden

**Bestellungen** listet alle Bestellungen. Suche nach Bestellnummer, Name, E-Mail oder
Verwendungszweck und filtere nach Status, Zahlungsart, Veranstaltung, **Vertriebskanal**,
Zeitraum, **Nur überfällige Überweisungen** und **Testbestellungen**.

| Status                                  | Bedeutung                                                           |
| --------------------------------------- | ------------------------------------------------------------------- |
| **Zahlung ausstehend**                  | PayPal-Zahlung begonnen, aber nicht abgeschlossen                   |
| **Überweisung ausstehend**              | Vorkasse-Bestellung, Plätze reserviert bis Zahlung oder Stornierung |
| **Bezahlt**                             | Tickets und Rechnung ausgestellt                                    |
| **Storniert** / **Abgelaufen**          | Plätze freigegeben                                                  |
| **Erstattet** / **Teilweise erstattet** | Nach Stornierung bezahlter Tickets                                  |

Sammelaktionen für ausgewählte Bestellungen: **Zahlungserinnerung senden**, **Reserviert halten**,
**Reservierungssperre aufheben**, **Tickets erneut senden**, **Unbezahlte stornieren**.

![Bestelldetails](../img/admin-order-detail.webp)

## Aktionen an einer Bestellung

| Aktion                         | Wofür                                                                                                                       |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| **Zahlung erfassen**           | Eine nicht automatisch zugeordnete Zahlung buchen (Überweisung ohne Referenz, bar). Ausgeblendet, wenn vollständig bezahlt. |
| **Reserviert halten**          | **Nie automatisch stornieren** – bei angekündigten späten Zahlungen.                                                        |
| **Bestellung stornieren**      | Storniert eine unbezahlte Bestellung und gibt die Plätze sofort frei.                                                       |
| **E-Mail erneut senden**       | Sendet die E-Mail zum aktuellen Stand erneut (Zahlungsanweisung, Bestätigung oder Stornierung).                             |
| **Tickets erneut senden**      | Sendet die Tickets einer bezahlten Bestellung mit PDF-Anhang erneut.                                                        |
| **Interne Notiz**              | Nur für Admins sichtbar.                                                                                                    |
| **Zugriffslinks zurücksetzen** | Macht alle bisher verschickten Bestelllinks ungültig (z. B. bei einem geleakten Link). Danach die E-Mail erneut senden.     |
| **Ausgestellte Tickets**       | Einzel-PDFs oder **Alle Tickets (PDF)** herunterladen; Einlass-Status sehen.                                                |

## Bezahlte Bestellungen stornieren und erstatten

1. Öffne an einer bezahlten Bestellung **Stornieren & erstatten**.
2. Wähle die Tickets aus (oder alle).
3. Entscheide über **Gebühren erstatten** (die Vorbelegung kommt aus **Einstellungen → Warenkorb &
   Plätze → Gebühren bei Stornierung bezahlter Bestellungen standardmäßig erstatten**).
4. Optional **Kunden per E-Mail benachrichtigen** ankreuzen, bestätigen und absenden.

Die Tickets werden ungültig, die Plätze gehen zurück in den Verkauf, und es entsteht eine
Gutschrift.

- **PayPal**-Zahlungen werden automatisch erstattet.
- **Überweisungen** werden zur offenen Aufgabe unter **Erstattungen**: Überweise das Geld selbst
  und klicke dann **Als erstattet markieren**.

Details in [PAYMENTS.de.md](PAYMENTS.de.md#erstattungen).

## Plätze ändern

**Plätze ändern** verschiebt Tickets einer Bestellung auf andere Plätze **mit gleichem Preis**:

1. Veranstaltung wählen (bei Bestellungen mit mehreren Veranstaltungen).
2. Rechts ein Ticket auswählen, dann einen freien Platz im Plan anklicken. Ein Klick auf einen
   anderen Platz derselben Bestellung tauscht die beiden Tickets. **Gesperrte Plätze erlauben**
   macht Presse-/VIP-/Technikplätze wählbar.
3. Grund eintragen und speichern.

Bezahlte Tickets bekommen einen neuen QR-Code; die alten werden ungültig. Weicht der Preis ab,
storniere das Ticket und verkaufe ein neues.

## Tarif anheben (Nachzahlung)

Hat ein Kunde ein ermäßigtes Ticket ohne Berechtigung gekauft, stellt **Tarif ändern** Tickets
auf einen teureren Tarif um (z. B. ermäßigt → normal):

1. Neuen Tarif pro Ticket wählen (oder **Aktuellen Tarif behalten**) und einen **Grund (wird dem Kunden angezeigt)** eintragen.
2. **Nachzahlung anfordern** – der Kunde bekommt eine E-Mail mit altem und neuem Preis.
3. Der Kunde bestätigt auf der Bestellseite zahlungspflichtig und zahlt per PayPal oder
   Überweisung.

Die Tickets **bleiben in der Zwischenzeit gültig**; der Scanner zeigt den Hinweis **Nachzahlung
offen**. Eine unbezahlte Anforderung bekommt eine Erinnerung (**Erinnerung bei Nachzahlungen
(Tage)** unter Einstellungen → Vorkasse), danach einen Hinweis im Admin-Bereich. Du kannst die Anforderung mit **Tarif zurücksetzen** (**Anforderung stornieren**) zurücknehmen oder das Ticket stornieren. Gebühren werden
bei einer Tarifänderung nicht neu berechnet. Geht die Zahlung ein, wird die Rechnung korrigiert
(Gutschrift + neue Rechnung über den vollen Betrag).

## Abendkasse

**Abendkasse** verkauft Tickets am Schalter:

1. **Veranstaltung wählen**. Bei Veranstaltungen mit Saalplan Plätze im Plan anklicken; bei
   Stehbereichen und Eintrittsveranstaltungen eine Anzahl pro Ticketart wählen. **Gesperrte Plätze
   freigeben** macht gesperrte Plätze wählbar.
2. **Ticketart** (Tarif) pro Ticket wählen. **Preis (optional)** ändert einen Preis – ein Grund ist
   Pflicht.
3. **Zahlung**: **Bar** (mit Wechselgeld-Rechner), **Karte** oder **Freikarte**.
4. Optional **Käuferdaten erfassen**. Oberhalb der Kleinbetragsgrenze (**Einstellungen →
   Rechnungen**, Standard 250 €) braucht die Rechnung Name und vollständige Anschrift des
   Käufers. **Tickets per E-Mail senden** braucht eine E-Mail-Adresse.
5. **# Tickets verkaufen** – danach **Tickets drucken (PDF)**, **Rechnung (PDF)** oder **Nächster
   Verkauf**.

Ausgewählte Plätze werden während der Arbeit mit der normalen Reservierungszeit gehalten.

> **Gut zu wissen:** Freikarten kosten nichts, haben keine Gebühren und bekommen keine Rechnung.
> Gebühren ohne Einschränkung des Verkaufskanals gelten nur online – Gebühren an der Abendkasse
> müssen ausdrücklich gesetzt werden (**Gebühren & Steuern**). Tarife werden an der Abendkasse nur
> angeboten, wenn ihre **Verkaufskanäle** **Abendkasse** enthalten.

**Kassenabschluss** listet die Schalterverkäufe pro Zahlungsart und Verkäufer für einen Tag oder
Zeitraum.

## Kunden und DSGVO

**Kunden** listet die Kundendatensätze (Gäste und Konten). Auf der Seite eines Kunden kannst du:

- das **Profil** bearbeiten – beim Ändern der E-Mail-Adresse kannst du die **Bestellungen auch auf
  die neue Adresse umstellen** (der Kunde bekommt eine zusammenfassende E-Mail);
- das **Konto** verwalten: Bestätigungs-E-Mail erneut senden, Link zum Zurücksetzen des Passworts
  senden, entsperren, Konto-Zugang entfernen (der Kunde wird wieder Gast);
- **Daten exportieren (DSGVO Art. 15)**;
- **Kunde anonymisieren (Art. 17)** – möglich, sobald es keine offenen Bestellungen, keine gültigen
  Tickets für künftige Veranstaltungen und keine offenen Erstattungen mehr gibt. Rechnungen und
  Gutschriften bleiben für die gesetzliche Aufbewahrungsfrist erhalten.

Datenexport und Anonymisierung stehen der Rolle Finanzen zur Verfügung. Aufbewahrungsfristen
stellst du unter **Einstellungen → Datenschutz & Aufbewahrung** ein.

## Veranstaltung verschieben oder absagen

Reiter **Status & Lebenszyklus** der Veranstaltung:

- **Veranstaltung verschieben**: Tickets bleiben gültig; optional informierst du alle Käufer und
  Inhaber weitergegebener Tickets über den neuen Termin.
- **Veranstaltung absagen…**: storniert alle Bestellungen der Veranstaltung, erstattet bezahlte
  Tickets (optional mit Servicegebühren) und informiert jeden Käufer und Ticketinhaber. Passe bei
  Bedarf vorher die E-Mail-Vorlage **Veranstaltung abgesagt** an. Der Lauf lässt sich wiederholen
  (**Erneut ausführen**), um übrig gebliebene Bestellungen zu erfassen.

Im Reiter **Kommunikation** schickst du eine **Nachricht an Käufer** der Veranstaltung.

Buchhaltungsexporte (DATEV, CSV) beschreibt [ACCOUNTING.de.md](ACCOUNTING.de.md).
