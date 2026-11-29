# Erste Schritte nach der Installation

[English](FIRST-STEPS.md) | **Deutsch**

Diese Anleitung führt dich vom frisch installierten Shop bis zur ersten veröffentlichten
Veranstaltung. Sie folgt der Checkliste **Erste Schritte** auf der Admin-**Übersicht**, die jeden
Schritt abhakt, sobald er erledigt ist. Die Installation des Servers selbst beschreibt
[INSTALL.de.md](../operations/INSTALL.de.md).

![Admin-Übersicht](../img/admin-dashboard-de.webp)

## Überblick

| Schritt der Checkliste              | Wo im Admin-Bereich                                             | In dieser Anleitung                                    |
| ----------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------ |
| Veranstalterdaten                   | **Einstellungen → Veranstalter**                                | [Schritt 2](#2-veranstalterdaten-und-branding)         |
| Impressum und Datenschutzerklärung  | **Einstellungen → Rechtliche Seiten**                           | [Schritt 2](#2-veranstalterdaten-und-branding)         |
| E-Mail-Versand                      | **Einstellungen → E-Mail (SMTP)**                               | [Schritt 3](#3-e-mail-versand)                         |
| Zahlungsart                         | **Einstellungen → PayPal** / **Vorkasse**, **Bank & Klärfälle** | [Schritt 4](#4-zahlungsarten)                          |
| Server-Adresse für die Check-in-App | **Einstellungen → Scanner-App**                                 | [Schritt 5](#5-sicherheit-backups-und-scanner-adresse) |
| Spielstätte mit Sitzplan            | **Spielstätten & Saalpläne**                                    | [Schritt 6](#6-spielstätte-und-saalplan)               |
| Veröffentlichte Veranstaltung       | **Veranstaltungen**                                             | [Schritte 7–10](#7-veranstaltung-anlegen)              |
| Automatische Backups                | **Sicherungen**                                                 | [Schritt 5](#5-sicherheit-backups-und-scanner-adresse) |
| Zwei-Faktor-Authentifizierung       | **Mein Konto**                                                  | [Schritt 5](#5-sicherheit-backups-und-scanner-adresse) |

Jeder Eintrag der Checkliste hat einen Knopf **Einrichten**, der die passende Seite öffnet. Du
kannst die Checkliste einklappen oder **Ausblenden**; unter **Einstellungen → Allgemein** holst du
sie wieder zurück.

## 1. Allgemeine Einstellungen

Öffne **Einstellungen → Allgemein** und prüfe Shopname, Standardsprache, Währung und Zeitzone.
Zeiten einer Veranstaltung gibst du immer in ihrer Zeitzone ein – stelle die Zeitzone also ein,
bevor du Veranstaltungen anlegst.

## 2. Veranstalterdaten und Branding

1. **Einstellungen → Veranstalter**: rechtlicher Name, Anschrift, E-Mail und – falls vorhanden –
   USt-IdNr. oder Steuernummer. Diese Angaben stehen auf Rechnungen und im Fuß der E-Mails.
2. **Einstellungen → Branding**: Logo und Favicon hochladen, Markenfarbe wählen und festlegen, ob
   Besucher zwischen hellem und dunklem Farbschema wechseln dürfen.
3. **Einstellungen → Rechtliche Seiten**: Ein öffentlicher Shop braucht Impressum und
   Datenschutzerklärung (die Checkliste „Erste Schritte“ erinnert daran). Wähle je Seite
   (Impressum, Datenschutz, AGB) eine **eingebaute Seite** oder einen **Link auf eine externe
   Seite**. Eine eingebaute Seite schreibst du im Texteditor je Sprache (Sprachen ohne Text zeigen
   den Text der Standardsprache); **Vorlage einfügen** füllt einen Starttext aus deinen
   Veranstalterdaten und den eingeschalteten Funktionen. Die Vorlagen sind ein Ausgangspunkt und
   **keine Rechtsberatung**: ersetze jeden `[Platzhalter]` und lass den Text prüfen. Fußzeile,
   Checkbox in der Kasse, Cookie-Seite und E-Mail-Fuß verlinken auf deine Auswahl; eingebaute
   Seiten liegen unter `/imprint`, `/privacy` und `/terms`.
4. Optional: **Einstellungen → Startseite**, **Veranstaltungsliste**, **Sponsoren** und
   **Saalplan-Farben** ändern das Aussehen des Shops.

## 3. E-Mail-Versand

Ohne funktionierenden Mailserver erreichen keine Bestätigungen und Tickets deine Kunden.

1. Öffne **Einstellungen → E-Mail (SMTP)**.
2. Trage **SMTP-Server**, **Port** und **Verschlüsselung** ein (STARTTLS auf Port 587 oder
   SSL/TLS auf 465), dazu **Benutzername** und **Passwort**.
3. Setze die **Absenderadresse**. Sie muss über diesen Server versenden dürfen (SPF/DKIM).
4. Speichern, dann **Test-E-Mail senden**. Schlägt es fehl, nennt die Meldung die Ursache (Login,
   Verbindung, TLS …).

> **Gut zu wissen:** Wäre eine Ticket-E-Mail mit Anhängen größer als **Maximale E-Mail-Größe
> (MB)** (Standard 25), geht sie ohne Ticket-PDF raus – die Download-Links in der E-Mail
> funktionieren weiterhin.

## 4. Zahlungsarten

Du brauchst mindestens eine Zahlungsart. Details stehen in [PAYMENTS.de.md](PAYMENTS.de.md).

- **PayPal:** **Einstellungen → PayPal**. Beginne mit der Umgebung **Sandbox (Test)**, trage
  Client-ID, Client-Secret und Webhook-ID ein und klicke **Verbindung testen**. Die Seite enthält
  eine Schritt-für-Schritt-Anleitung.
- **Vorkasse (Überweisung):** Lege unter **Bank & Klärfälle → Konten & Verbindungen** ein
  Empfängerkonto an und markiere es als **Standardkonto für Vorkasse**. Prüfe dann Zahlungsfrist,
  Erinnerung und Stornierung unter **Einstellungen → Vorkasse**.

## 5. Sicherheit, Backups und Scanner-Adresse

1. **Zwei-Faktor-Authentifizierung:** Öffne **Mein Konto** und richte eine Authenticator-App (oder
   einen Passkey) ein. Ist die Zwei-Faktor-Authentifizierung Pflicht (**Einstellungen → Sicherheit**), braucht ein Super-Admin sie für Testkäufe (Schritt 9). Siehe
   [ADMIN-SECURITY.de.md](../operations/ADMIN-SECURITY.de.md).
2. **Backups:** Öffne **Sicherungen** und schalte einen Zeitplan ein. Richte zusätzlich ein
   externes S3-Ziel ein, damit eine Kopie außerhalb dieses Servers liegt – siehe
   [BACKUP.de.md](../operations/BACKUP.de.md).
3. **Scanner-Adresse:** Setze unter **Einstellungen → Scanner-App** die **Serveradresse für die
   App** auf eine Adresse, die die Smartphones erreichen (nicht `localhost`). Sie steht im
   Kopplungs-QR-Code – siehe [CHECK-IN.de.md](CHECK-IN.de.md).

## 6. Spielstätte und Saalplan

Für Veranstaltungen ohne nummerierte Plätze (nur Eintritt) überspringst du diesen Schritt – siehe
Schritt 7.

1. **Spielstätten & Saalpläne → Neue Spielstätte**: Name, Anschrift, Zeitzone und optional
   Koordinaten (für Karten und Wallet-Pässe) sowie ein Google-Maps-Link.
2. Lege nach dem Speichern über **Neuer Master-Plan** einen Plan an und öffne den Editor – oder nutze
   **Saalplan importieren** für eine `.tixplan.json`-Datei.
3. Zeichne Blöcke, Reihen und Plätze und weise Preiskategorien zu. Den Editor erklärt
   [SEATING-PLANS.de.md](SEATING-PLANS.de.md).

## 7. Veranstaltung anlegen

1. **Veranstaltungen → Neue Veranstaltung**.
2. Gib **Titel**, optional **Untertitel**, **Beginn**, **Einlass** und **Ende** ein.
3. Wähle die **Bestuhlung**:
   - **Mit Saalplan** – wähle **Spielstätte** und **Saalplan**. Der Plan wird in die
     Veranstaltung kopiert; du kannst die Kopie ändern, ohne andere Veranstaltungen zu berühren.
   - **Nur Eintritt (ohne Saalplan)** – du verkaufst Tickets aus Kontingenten; eine Spielstätte
     ist optional.
4. Wähle den **Steuersatz** (Steuersätze verwaltest du unter **Gebühren & Steuern**) und ob die
   **Einzelplatz-Regel** gilt.
5. **Veranstaltung anlegen**. Neue Veranstaltungen starten als **Entwurf** und sind im Shop nicht
   sichtbar.

> **Gut zu wissen:** **Duplizieren** (an einer Veranstaltung) kopiert Einstellungen, Saalplan,
> Preise, Gebühren und Designs in einen neuen Entwurf – praktisch für Reihen. Bestellungen und
> Zugangscodes werden nicht kopiert.

## 8. Preise und Verkaufszeitraum

1. Reiter **Preise & Tarife**:
   - **Preiskategorien** – z. B. „Kat 1“, „Kat 2“, mit Farbe und **Grundpreis**.
   - **Tarife** – z. B. „Normal“, „Ermäßigt“. Ein Tarif kann eine Ermäßigung haben (prozentual,
     fester Abzug, Festpreis) und **Nachweis beim Einlass erforderlich** – dann zeigt der Scanner
     einen gelben Hinweis. Kunden wählen den Tarif pro Platz im Warenkorb.
   - **Verfügbarkeit & Preise** – welcher Tarif in welcher Kategorie **Angeboten** wird, mit der
     **Preisregel** **Tarif-Standard**, **Festpreis**, **Rabattbetrag** oder **Rabatt in %**.
2. Reiter **Plätze & Kontingente**: Prüfe, dass jeder Platz und jeder Stehbereich eine
   Preiskategorie hat (die Seite listet Plätze ohne). Für Veranstaltungen ohne Saalplan legst du
   hier **Kontingente** an.
3. Reiter **Verkaufseinstellungen**: Setze **Vorverkauf beginnt**, **Öffentlicher Verkauf
   beginnt** und **Online-Verkauf endet**. Ohne Beginn des öffentlichen Verkaufs ist die
   Veranstaltung ab der Veröffentlichung im Verkauf. Limits, Platzauswahl und Warteliste erklärt
   [SALES.de.md](SALES.de.md).
4. Optionale Reiter: **Shop-Seite** (Aufbau und Infoboxen), **Gebühren**, **Ticket-Design**,
   **Warteraum**, **Zugangscodes**.

## 9. Testkauf (Super-Admin)

Ein Super-Admin kann Tickets für einen Entwurf (ist die Zwei-Faktor-Authentifizierung Pflicht, erst nach ihrer Einrichtung)
kaufen:

1. Öffne an der Veranstaltung **Im Shop testen**.
2. Kaufe wie ein Kunde (PayPal-Sandbox oder Vorkasse). Die Bestellung ist als Testbestellung
   markiert: keine Rechnung, keine Wallet-Pässe, nicht in der Statistik.
3. Prüfe die E-Mails, das Ticket-PDF und – wenn du magst – scanne das Ticket mit der Check-in-App.

> **Gut zu wissen:** Ein Entwurf mit Testbestellungen lässt sich nicht veröffentlichen. Beim
> Veröffentlichen bekommst du **Testbestellungen löschen & veröffentlichen** angeboten; die
> Veranstaltung erhält dann einen neuen Ticket-Schlüssel, Testtickets funktionieren nicht mehr.
> Testbestellungen mit echtem Geldeingang lassen sich nicht löschen – storniere sie zuerst auf
> ihrer Bestellseite (**Testbestellung stornieren & ausblenden**). Testkäufe lassen sich nicht mit
> veröffentlichten Veranstaltungen in einem Warenkorb kombinieren.

## 10. Veröffentlichen

1. Öffne den Reiter **Status & Lebenszyklus**.
2. Die Checkliste zeigt, was noch fehlt (Saalplan oder Kontingent, eine aktive Preiskategorie,
   ein online angebotener Tarif in einer Kategorie, Plätze mit Preiskategorie).
3. Setze den **Status** auf **Veröffentlicht** und klicke **Status übernehmen**.

Die Veranstaltung erscheint jetzt im Shop. Prüfe sie mit **Im Shop ansehen**. Verschieben oder
Absagen erledigst du ebenfalls unter **Status & Lebenszyklus** – siehe
[ORDERS-AND-BOX-OFFICE.de.md](ORDERS-AND-BOX-OFFICE.de.md).
