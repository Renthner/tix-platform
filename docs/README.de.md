# Dokumentation

[English](README.md) | **Deutsch**

Jedes Dokument gibt es auf Englisch (`NAME.md`) und Deutsch (`NAME.de.md`) nebeneinander. Einen
Überblick gibt die [Projekt-README](../README.de.md).

## Eine Installation betreiben (`operations/`)

| Dokument              | Inhalt                                                                                    | Sprachen                                                                               |
| --------------------- | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Installation          | TIX Schritt für Schritt auf einem Linux-Server installieren, HTTPS-Varianten, Fehlersuche | [DE](operations/INSTALL.de.md) · [EN](operations/INSTALL.md)                           |
| Umstieg auf ein Image | Umstieg vom Drei-Image-Layout auf das einzelne `tix`-Image                                | [DE](operations/MIGRATE-SINGLE-IMAGE.de.md) · [EN](operations/MIGRATE-SINGLE-IMAGE.md) |
| Backup                | Inhalt eines Backups, Zeitplan, externes S3-Ziel, Wiederherstellung                       | [DE](operations/BACKUP.de.md) · [EN](operations/BACKUP.md)                             |
| Dateispeicher         | Speicher-Treiber (Dateisystem oder S3), Aufbau, Wechsel                                   | [DE](operations/STORAGE.de.md) · [EN](operations/STORAGE.md)                           |
| Releases              | Versionsschema, Kanäle (`next`, `stable`), Downloads prüfen, Updates                      | [DE](operations/RELEASES.de.md) · [EN](operations/RELEASES.md)                         |
| Admin-Sicherheit      | Admin-Anmeldung: Passkeys, Zwei-Faktor-Authentifizierung, Rollen                          | [DE](operations/ADMIN-SECURITY.de.md) · [EN](operations/ADMIN-SECURITY.md)             |
| Lasttest              | Lasttest gegen einen echten Server (Lasttest-Modus, Journey-Test), isolierter Stack       | [DE](operations/LOAD-TEST.de.md) · [EN](operations/LOAD-TEST.md)                       |
| Öffentliche Demo      | Öffentlicher Demo-Server mit automatischem Zurücksetzen (Oracle Cloud Always Free)        | [DE](operations/DEMO.de.md) · [EN](operations/DEMO.md)                                 |

## Die Plattform nutzen (`guides/`)

| Dokument                    | Inhalt                                                                                               | Sprachen                                                                         |
| --------------------------- | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Erste Schritte              | Von der frischen Installation zur ersten veröffentlichten Veranstaltung                              | [DE](guides/FIRST-STEPS.de.md) · [EN](guides/FIRST-STEPS.md)                     |
| Saalpläne                   | Saalplan-Editor, Rollstuhl- und Begleitplätze, Sperren, Export/Import, Veranstaltungen ohne Saalplan | [DE](guides/SEATING-PLANS.de.md) · [EN](guides/SEATING-PLANS.md)                 |
| 3D-Platzansicht             | Saal- und Stuhlmodelle (GLB), Kalibrierung, Treppen und 3D-Objekte, Export/Import                    | [DE](guides/SEAT-VIEW-3D.de.md) · [EN](guides/SEAT-VIEW-3D.md)                   |
| Verkauf                     | Warteraum, Zugangscodes, Bestelllimits, Rabattcodes, Warteliste, Reservierungszeit                   | [DE](guides/SALES.de.md) · [EN](guides/SALES.md)                                 |
| Zahlungen                   | PayPal, Vorkasse, Bankabgleich, Klärfälle, Mahnwesen, Erstattungen                                   | [DE](guides/PAYMENTS.de.md) · [EN](guides/PAYMENTS.md)                           |
| Tickets und E-Mails         | Ticket-Designer, Apple/Google Wallet, E-Mail-Vorlagen, Ticket-Selbstservice                          | [DE](guides/TICKETS-AND-EMAILS.de.md) · [EN](guides/TICKETS-AND-EMAILS.md)       |
| Bestellungen und Abendkasse | Bestellverwaltung, Stornierung und Erstattung, Platz- und Tarifwechsel, Abendkasse, DSGVO            | [DE](guides/ORDERS-AND-BOX-OFFICE.de.md) · [EN](guides/ORDERS-AND-BOX-OFFICE.md) |
| Einlass                     | Check-in-App für das Einlasspersonal: Kopplung, offline, Scan-Ergebnisse, LAN-Master                 | [DE](guides/CHECK-IN.de.md) · [EN](guides/CHECK-IN.md)                           |
| Buchhaltung                 | Buchhaltungsexport (DATEV, CSV) und Buchungsregeln                                                   | [DE](guides/ACCOUNTING.de.md) · [EN](guides/ACCOUNTING.md)                       |
| Veranstaltungen übertragen  | Export / Import von Veranstaltungen, Sitzplan eines Entwurfs ersetzen                                | [DE](guides/EVENT-TRANSFER.de.md) · [EN](guides/EVENT-TRANSFER.md)               |

## Referenz für Entwickler und Integratoren (`reference/`)

| Dokument     | Inhalt                                                     | Sprachen                                                             |
| ------------ | ---------------------------------------------------------- | -------------------------------------------------------------------- |
| Architektur  | Aufbau des Repositorys, Dienste, Entwurfsentscheidungen    | [DE](reference/ARCHITECTURE.de.md) · [EN](reference/ARCHITECTURE.md) |
| Datenbank    | PostgreSQL-Schema, Zustände, Constraints                   | [DE](reference/DATABASE.de.md) · [EN](reference/DATABASE.md)         |
| Redis        | Redis-Schlüssel, Lua-Skripte für Sitzsperren und Warteraum | [DE](reference/REDIS.de.md) · [EN](reference/REDIS.md)               |
| Tickets      | Ticket-QR-Format, Ed25519-Signaturen, Testvektor           | [DE](reference/TICKETS.de.md) · [EN](reference/TICKETS.md)           |
| Scanner-API  | Schnittstelle der Check-in-Geräte, Kopplung, Abgleich      | [DE](reference/SCANNER.de.md) · [EN](reference/SCANNER.md)           |
| LAN-Abgleich | LAN-Master-Protokoll der Check-in-App                      | [DE](reference/LAN.de.md) · [EN](reference/LAN.md)                   |

## Weitere Dokumente im Repository

| Dokument              | Inhalt                                                   | Sprachen                                                               |
| --------------------- | -------------------------------------------------------- | ---------------------------------------------------------------------- |
| Check-in-App          | Android-App: Bauen, Architektur, Updates veröffentlichen | [DE](../apps/android/README.de.md) · [EN](../apps/android/README.md)   |
| Deploy-Paket          | README im Deploy-Paket eines Releases                    | [EN](../docker/deploy/README.md) · [DE](../docker/deploy/README.de.md) |
| Mitmachen             | Wie du beitragen kannst                                  | [DE](../.github/CONTRIBUTING.de.md) · [EN](../.github/CONTRIBUTING.md) |
| Sicherheitsrichtlinie | Unterstützte Versionen, Sicherheitslücken melden         | [DE](../.github/SECURITY.de.md) · [EN](../.github/SECURITY.md)         |
| Changelog             | Änderungen je Release (Englisch)                         | [EN](../CHANGELOG.md)                                                  |
