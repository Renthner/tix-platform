# Tickets, Wallet-Pässe und E-Mails

[English](TICKETS-AND-EMAILS.md) | **Deutsch**

Sobald eine Bestellung bezahlt ist, erstellt der Shop die Tickets (ein PDF pro Bestellung mit einer
Seite pro Ticket, dazu Einzel-PDFs), die Rechnung und die Ticket-E-Mail. Diese Anleitung zeigt,
wie du Tickets gestaltest, Apple-/Google-Wallet-Pässe anbietest, E-Mails bearbeitest und Kunden
ihre Tickets selbst ändern lässt.

## Ticket-Designer

![Ticket-Designer](../img/admin-ticket-designer.webp)

**Ticket-Designs** (Admin-Menü) enthält wiederverwendbare Layouts. Ein Ticket nutzt das Design
seiner **Preiskategorie**, sonst das seiner **Veranstaltung**, sonst das globale Standard-Design,
sonst das eingebaute Design.

1. Lege ein Design an oder öffne eines.
2. Wähle die **Seitengröße** – Tickets sind an kein Papierformat gebunden (20–2000 mm). **An das
   Veranstaltungs-Cover anpassen** ergibt ein 16:9-Band plus Datenbereich.
3. Optionales **Hintergrundbild**: füllt die ganze Seite hinter allen Elementen.
4. Elemente **Hinzufügen**:

   | Element                  | Zweck                                                                                                                                                                    |
   | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
   | **Datenfeld**            | Titel, Datum, Beginn/Einlass, Spielstätte, Block/Reihe/Platz, Eingang, Preiskategorie, Tarif, Preis, Käufer- oder Besuchername, Bestellnummer, Ticket-Code, Veranstalter |
   | **Freitext**             | Beliebiger Text; darf Platzhalter enthalten, die mit Ticketdaten gefüllt werden                                                                                          |
   | **Veranstaltungs-Cover** | Das Titelbild der Veranstaltung                                                                                                                                          |
   | **Bild / Logo**          | Ein hochgeladenes Bild                                                                                                                                                   |
   | **Rechteck**, **Linie**  | Formen                                                                                                                                                                   |
   | **QR-Code**              | Größe, Fehlerkorrektur, Ruhezone und Farben                                                                                                                              |

5. Elemente per Drag & Drop oder mit genauen Millimeterwerten platzieren. Die Live-Vorschau zeigt
   das echte PDF. **Design speichern**.

Für eine einzelne Veranstaltung öffnest du den Reiter **Ticket-Design**: Wähle das **Design für
diese Veranstaltung** und optionale **Überschreibungen je Preiskategorie** (z. B. VIP-Motiv), dann
**Zuordnung speichern**. **Neues Design für diese Veranstaltung** legt eine Kopie an, die nur zu
dieser Veranstaltung gehört.

> **Gut zu wissen:** Halte den QR-Code mindestens 25 mm groß und kontrastreich, damit er
> zuverlässig scannt. Die PDFs nutzen die eingebettete Schrift Noto Sans, Namen in nicht-lateinischen
> Schriften werden also korrekt gedruckt. Der QR-Code ist pro Veranstaltung signiert – sein Format
> beschreibt [TICKETS.de.md](../reference/TICKETS.de.md).

## Apple Wallet und Google Wallet (optional)

Beide Wallets sind optional. Ohne sie funktionieren Bestellung, PDFs und E-Mails ganz normal.

| Einstellungs-Reiter | Inhalt                                                                                                                                                             |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Apple Wallet**    | Pass-Type-ID, Team-ID, Zertifikate und Schlüssel (PEM). Braucht ein kostenpflichtiges Apple-Developer-Konto; die Seite enthält eine Schritt-für-Schritt-Anleitung. |
| **Google Wallet**   | Daten des Aussteller-Kontos. Ein Google-Pay-&-Wallet-Ausstellerkonto ist kostenlos; die Seite enthält eine Anleitung.                                              |
| **Wallet-Design**   | Farben und Bilder der Pässe.                                                                                                                                       |

Pro Veranstaltung passt der Reiter **Wallet** das Design an. Pässe enthalten die Koordinaten der
Spielstätte, wenn sie hinterlegt sind. Testbestellungen bekommen keine Wallet-Pässe.

> **Gut zu wissen:** Apple-Wallet-Pässe lassen sich nicht aus der Ferne aktualisieren – nach einer
> Namensänderung behält ein vorhandener Apple-Pass den alten Namen, bis er neu hinzugefügt wird.
> Google-Wallet-Pässe werden aktualisiert.

## E-Mail-Vorlagen

**E-Mail-Vorlagen** (Admin-Menü) listet jede Transaktions-E-Mail pro Sprache (Englisch und
Deutsch), z. B.:

| Vorlage                             | Wird gesendet, wenn                                                |
| ----------------------------------- | ------------------------------------------------------------------ |
| Bestellbestätigung (Vorkasse)       | nach einer Bestellung mit Vorkasse: Bankdaten und Verwendungszweck |
| Zahlung erhalten & Tickets          | eine Bestellung bezahlt ist: Rechnung und Ticket-PDFs              |
| Zahlungserinnerung                  | eine unbezahlte Vorkasse-Bestellung den Erinnerungstag erreicht    |
| Bestellung storniert                | eine Bestellung storniert wird oder abläuft                        |
| Erstattungsbestätigung              | eine Erstattung oder Gutschrift ausgestellt wurde                  |
| Tickets erneut gesendet             | ein Admin oder der Kunde die Tickets erneut anfordert              |
| Warteliste: …                       | Bestätigung, Tickets verfügbar, entfernt                           |
| Veranstaltung abgesagt / verschoben | aus dem Reiter **Status & Lebenszyklus** der Veranstaltung         |
| Ticket an dich weitergegeben, …     | Ticket-Selbstservice (siehe unten)                                 |

Eine Vorlage bearbeiten:

1. **Bearbeiten** klicken, Sprache wählen.
2. **Betreff** und **Nachricht** im Modus **Visuell** oder im **HTML-Quelltext** bearbeiten.
   Vorlagenlogik (Bedingungen) erscheint im visuellen Editor als nicht bearbeitbare Chips.
3. **Platzhalter** aus der Seitenleiste einfügen – sie werden automatisch maskiert. Bedingungen
   zeigen Text nur, wenn ein Wert existiert: `{{#if company}}…{{/if}}`.
4. **Vorschau** prüfen (mit Beispieldaten), dann **Vorlage speichern**.
5. **Auf Standard zurücksetzen** stellt den ausgelieferten Text wieder her.

Häufige Platzhalter:

| Gruppe              | Beispiele                                                                                             |
| ------------------- | ----------------------------------------------------------------------------------------------------- |
| Shop & Veranstalter | `{{shopName}}`, `{{supportEmail}}`, `{{organizerName}}`, `{{imprintUrl}}`                             |
| Kunde / Bestellung  | `{{firstName}}`, `{{fullName}}`, `{{orderNumber}}`, `{{amount}}`, `{{amountDue}}`, `{{orderUrl}}`     |
| Vorkasse            | `{{paymentReference}}`, `{{paymentDueDate}}`, `{{iban}}`, `{{bic}}`, `{{bankAccountHolder}}`          |
| Veranstaltung       | `{{eventTitle}}`, `{{eventDate}}`, `{{eventVenue}}`                                                   |
| Tickets             | `{{ticketLinks}}`, `{{walletLinks}}`, `{{calendarLinks}}`, `{{ticketsPdfUrl}}`, `{{ticketsAttached}}` |

Die Seitenleiste zeigt genau, welche Platzhalter eine Vorlage unterstützt.

**Veranstaltungs-Überschreibungen:** Auf der Seite einer Vorlage gibt **Überschreibung anlegen**
einer Veranstaltung einen eigenen Text (er startet als Kopie der globalen Vorlage).

> **Gut zu wissen:** Das farbige Band mit Logo oben in jeder E-Mail stellst du unter
> **Einstellungen → E-Mail-Kopf** ein. Die deutschen Texte sprechen Kunden mit „du“ an.

## Ticket-Selbstservice (Namensänderung und Weitergabe)

Kunden können auf ihrer Bestellseite den Namen auf einem Ticket ändern oder es an jemand anderen
weitergeben.

- Global: **Einstellungen → Ticket-Selbstservice** – **Kunden dürfen Tickets ändern**, **Namen auf
  dem Ticket ändern**, **An jemand anderen weitergeben**, **Erlaubt bis (Stunden vor
  Veranstaltungsbeginn)** (Standard 24) und **Höchstens Änderungen pro Platz**.
- Pro Veranstaltung: Reiter **Verkaufseinstellungen → Ticket-Änderungen durch Kunden**.

| Aktion          | Was passiert                                                                                                                                         |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Name ändern** | Der neue Name steht auf dem Ticket; der QR-Code bleibt gleich.                                                                                       |
| **Weitergeben** | Der Empfänger bekommt das Ticket per E-Mail mit **neuem QR-Code**; der alte wird am Einlass abgewiesen. Bestellung und Rechnung bleiben beim Käufer. |

Nach einer Weitergabe darf nur noch der Empfänger das Ticket weitergeben; der Käufer kann es nicht
mehr nutzen. Admins können Tickets jederzeit ändern und ein Ticket an den Käufer zurückgeben.
