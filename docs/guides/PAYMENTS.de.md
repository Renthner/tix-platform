# Zahlungen: PayPal, Vorkasse und Abgleich

[English](PAYMENTS.md) | **Deutsch**

Der Shop bietet zwei Zahlungsarten: **PayPal** und **Vorkasse (Überweisung)**. Beide werden global
eingeschaltet und lassen sich pro Veranstaltung abschalten. Diese Anleitung erklärt die
Einrichtung, wie eingehende Überweisungen Bestellungen zugeordnet werden, was mit unbezahlten
Bestellungen passiert und wie Erstattungen funktionieren.

## PayPal

**Einstellungen → PayPal**. Die Seite enthält eine Schritt-für-Schritt-Anleitung (**Anleitung:
PayPal einrichten und mit der Sandbox testen**). Kurz:

1. Lege auf developer.paypal.com unter **Apps & Credentials** eine App an (zuerst in der
   **Sandbox**).
2. Kopiere **Client-ID** und **Client-Secret** ins Formular.
3. Lege in der PayPal-App einen Webhook mit der **auf der Einstellungsseite angezeigten
   Webhook-URL** und den Ereignissen „Checkout order approved“ und „Payment capture completed /
   denied / refunded / reversed“ an. Kopiere seine **Webhook-ID** ins Formular.
4. Wähle die **Umgebung** **Sandbox (Test)**, schalte **PayPal anbieten** ein, speichere und
   klicke **Verbindung testen**.
5. Mach einen Testkauf mit einem Sandbox-Käuferkonto (siehe
   [FIRST-STEPS.de.md](FIRST-STEPS.de.md#9-testkauf-super-admin)).
6. Live gehen: Lege eine Live-App mit eigenem Webhook an, trage die Live-Werte ein und stelle die
   Umgebung auf **Live**.

| Feld                                      | Bedeutung                                                                                                  |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| **Name bei PayPal**                       | Optional; Standard ist der Shopname.                                                                       |
| **Zeitlimit für die Freigabe (Sekunden)** | Nicht rechtzeitig bei PayPal freigegebene Bestellungen verfallen, die Plätze werden frei (Standard 1.800). |

> **Gut zu wissen:** Der Kunde wird von der Bestellseite zu PayPal weitergeleitet, die Zahlung wird
> bei der Rückkehr eingezogen. Webhooks werden bei PayPal verifiziert. Kommt Geld für eine schon
> verfallene Bestellung an, wird es automatisch erstattet.

## Vorkasse (Überweisung)

### Empfängerkonto

1. **Bank & Klärfälle → Konten & Verbindungen → Neues Konto**: interner Name, **Kontoinhaber**,
   IBAN, BIC, Bankname, Währung.
2. Kreuze **Standardkonto für Vorkasse** an – dieses Konto steht in der Bestellbestätigung.

### Zahlungsbedingungen

**Einstellungen → Vorkasse** (globale Standards; Veranstaltungen können Zahlungsfrist, Erinnerungs-
und Stornotage sowie den Vorlauf vor der Veranstaltung überschreiben):

| Einstellung                                         | Standard | Bedeutung                                                                                                |
| --------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------- |
| **Überweisung anbieten**                            | an       | Plätze bleiben reserviert, bis das Geld da ist oder storniert wird.                                      |
| **Präfix des Verwendungszwecks**                    | `TIX`    | 2–6 Großbuchstaben. Referenzen sehen aus wie `TIX-2026-000123-7`; die letzte Ziffer ist eine Prüfziffer. |
| **Zahlungsfrist (Tage)**                            | 5        | Fälligkeit, die der Kunde sieht.                                                                         |
| **Nur Werktage zählen** / **Feiertage**             | an       | Wochenenden und Feiertage (optional eines Bundeslandes) zählen nicht.                                    |
| **Erinnerung nach (Tagen)**                         | 4        | Eine Zahlungserinnerung.                                                                                 |
| **Stornierung nach (Tagen)**                        | 8        | Unbezahlte Bestellungen werden storniert, die Plätze frei. Leer = nie automatisch.                       |
| **Nicht verfügbar ab (Tage vor der Veranstaltung)** | 7        | Kurz vor der Veranstaltung keine Vorkasse. 0 = bis zum Beginn.                                           |
| **Toleranz bei der Zuordnung**                      | 0,00     | Erlaubte Abweichung beim automatischen Abgleich.                                                         |

Pro Veranstaltung: Reiter **Verkaufseinstellungen → Zahlungsarten & Vorkasse-Fristen**. Dort
schaltest du PayPal und Vorkasse ein oder aus und überschreibst Zahlungsfrist, Erinnerung,
**Automatische Stornierung unbezahlter Bestellungen** (erben, eigene Tageszahl, keine automatische
Stornierung) und den Vorlauf.

> **Gut zu wissen:** In einem Warenkorb mit mehreren Veranstaltungen gilt der strengste Wert. Eine
> Unterzahlung innerhalb der Toleranz begleicht die Bestellung; die Differenz wird als
> abgeschrieben protokolliert.

## Umsätze in die Plattform holen

**Bank & Klärfälle → Konten & Verbindungen**: Konto öffnen und **Verbindung hinzufügen**. Mehrere
Verbindungen lassen sich kombinieren – Doppelte werden erkannt.

| Verbindung                                    | So funktioniert sie                                                                                    |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| **FinTS (Online-Banking)**                    | Ruft Umsätze direkt vom FinTS-Server deiner Bank mit dem Online-Banking-Login ab.                      |
| **PSD2 über finAPI**                          | Kontozugriff über den lizenzierten Anbieter finAPI; die Bankanmeldung läuft im Webformular von finAPI. |
| **Datei-Import (camt / MT940 / MT942 / CSV)** | Du lädst Kontoauszugs-Exporte von Hand hoch (**Kontoauszugs-Importe**).                                |
| **E-Mail-Postfach (IMAP)**                    | Überwacht ein Postfach auf Kontoauszugs-E-Mails und importiert die Anhänge.                            |

### FinTS

1. Trage die **FinTS-Server-URL** deiner Bank (von der Bank veröffentlicht), **Bankleitzahl
   (BLZ)**, **Anmeldename / Alias**, **PIN** und – falls deine Bank eine nutzt – **Kunden-ID** ein.
2. Trage deine **FinTS-Produktregistrierungsnummer** ein. Jede FinTS-Installation braucht eine
   eigene (kostenlose) Registrierung bei der Deutschen Kreditwirtschaft.
3. Führe einen ersten Abruf aus und wähle dann das **TAN-Verfahren**, das die Bank anbietet.
4. Setze **Automatischer Abruf alle … Minuten** (leer = nur manuell).
5. Verlangt die Bank eine TAN, erscheint im Admin-Bereich **TAN erforderlich**. Freigaben per App
   bestätigst du in deiner Banking-App – das wird automatisch erkannt.

> **Gut zu wissen:** chipTAN optisch (Flickercode) wird nicht unterstützt.

### Dateien und IMAP

- **Kontoauszugs-Importe**: Ziehe camt.052/053/054-, MT940/MT942-, CSV- oder ZIP-Dateien hinein.
  Übliche CSV-Exporte deutscher Online-Bankings werden automatisch erkannt; sonst ordnest du die
  Spalten im Abschnitt **CSV-Format** der Verbindung zu.
- **IMAP**: Server, Ordner und das Feld **Erlaubte Absender** (Pflicht) eintragen. Zahlungen aus
  E-Mails werden nur automatisch gebucht, wenn dein Mailserver den Absender bestätigt
  (**Vertrauenswürdiger Mailserver (authserv-id)**).

## Automatischer Abgleich

Jeder eingehende Umsatz wird nach einem Verwendungszweck durchsucht. Die Suche verzeiht
Leerzeichen, fehlende Bindestriche und `O` statt `0`; die Prüfziffer fängt Tippfehler ab.

- **Referenz + exakter Betrag** (oder innerhalb der Toleranz): Die Bestellung wird **Bezahlt**,
  Rechnung und Tickets werden erstellt und verschickt.
- Alles andere landet unter **Bank & Klärfälle → Klärfälle**.

## Klärfälle

Jeder Fall zeigt den Grund und Vorschläge:

| Grund                          | Bedeutung                                                                                 |
| ------------------------------ | ----------------------------------------------------------------------------------------- |
| **Kein Verwendungszweck**      | Der Überweisungstext enthält keine Referenz.                                              |
| **Unbekannte Referenz**        | Eine Referenz wurde gefunden, aber keine Bestellung hat sie.                              |
| **Unterzahlung**               | Weniger als der offene Betrag.                                                            |
| **Überzahlung**                | Mehr als offen, oder die Bestellung war schon bezahlt.                                    |
| **Bestellung nicht bezahlbar** | Die Bestellung ist storniert, abgelaufen oder erstattet – das Geld muss eventuell zurück. |
| **Mehrdeutig**                 | Mehrere Bestellungen genannt, der Betrag passt nicht zu ihrer Summe.                      |
| **Nur Namensübereinstimmung**  | Keine Referenz, aber der Absender ähnelt einem Käufer mit offener Bestellung.             |

Aktionen:

- Einen Vorschlag mit einem Klick **Zuordnen** oder unter **Einer anderen Bestellung zuordnen**
  suchen. Mit einem kleineren Wert im Feld **Zuzuordnender Betrag** teilst du eine Sammelüberweisung auf.
- **Verwerfen** für Überweisungen, die zu keiner Bestellung gehören (z. B. andere Einnahmen).
- **Als erledigt markieren**, sobald eine Überzahlung erstattet ist.
- **Abgleich erneut ausführen** nach einer Korrektur.

> **Gut zu wissen:** Eine falsche Zuordnung machst du an der Bestellung mit **Zuordnung aufheben**
> rückgängig. Eine Zuordnung zu einer Nachzahlung (Tarifänderung) lässt sich nicht aufheben –
> erstatte dem falschen Zahler von Hand.

## Erinnerungen und automatische Stornierung

- Nach **Erinnerung nach (Tagen)** bekommt der Kunde eine **Zahlungserinnerung**.
- Nach **Stornierung nach (Tagen)** wird die Bestellung storniert, die Plätze gehen zurück in den
  Verkauf.
- An einer Bestellung verhindert **Reserviert halten → Nie automatisch stornieren** das, z. B. wenn
  der Kunde eine späte Zahlung angekündigt hat.
- In der Bestellliste kannst du gesammelt **Zahlungserinnerung senden** oder **Unbezahlte
  stornieren**.

## Erstattungen

Wenn du eine bezahlte Bestellung stornierst (**Stornieren & erstatten** an der Bestellung, siehe
[ORDERS-AND-BOX-OFFICE.de.md](ORDERS-AND-BOX-OFFICE.de.md)):

- **PayPal**-Zahlungen werden automatisch über PayPal erstattet. Fehlgeschlagene Versuche lassen
  sich wiederholen.
- **Überweisungen** werden **nicht** automatisch erstattet. Sie erscheinen unter
  **Erstattungen** als offene Aufgabe mit Betrag und – falls bekannt – der IBAN des Zahlers
  (**IBAN kopieren**). Überweise das Geld in deinem Online-Banking und klicke dann **Als erstattet
  markieren**.

Für jede Stornierung einer Bestellung mit Rechnung entsteht eine Gutschrift. Buchhaltungsexporte
beschreibt [ACCOUNTING.de.md](ACCOUNTING.de.md).
