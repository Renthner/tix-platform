<div align="center">

# TIX

**Ticketsystem zum Selbst-Hosten für Konzerte, Theater und Vereinsveranstaltungen**

Echte Sitzpläne, ein fairer Warteraum für gefragte Vorverkäufe, automatischer Bankabgleich und eine
offline-fähige Check-in-App. Auf deinem eigenen Server, ohne Plattformgebühren.

[![Release](https://img.shields.io/github/v/release/Renthner/tix-platform?include_prereleases&label=release)](https://github.com/Renthner/tix-platform/releases)
[![CI](https://img.shields.io/github/actions/workflow/status/Renthner/tix-platform/ci.yml?branch=main&label=CI)](https://github.com/Renthner/tix-platform/actions/workflows/ci.yml)
[![Lizenz: AGPL-3.0-only](https://img.shields.io/badge/lizenz-AGPL--3.0--only-blue)](LICENSE)
![Selbst gehostet](https://img.shields.io/badge/selbst%20gehostet-Docker%20Compose-2496ed)
![Plattformen](https://img.shields.io/badge/images-linux%2Famd64%20%7C%20linux%2Farm64-lightgrey)
![Android](https://img.shields.io/badge/check--in--app-Android%208%2B-3ddc84)

[English](README.md) · **Deutsch**

**[Live-Demo →](https://tix-demo.renthner.de)** · wird alle 6 Stunden zurückgesetzt, der Admin-Zugang ist auf der
[Admin-Anmeldeseite](https://tix-demo.renthner.de/admin/login) vorausgefüllt · bitte nur ausgedachte Daten eingeben

[Funktionen](#funktionen) · [Schnellstart](#schnellstart) · [Dokumentation](#dokumentation) ·
[Status](#projektstatus) · [Lizenz](#lizenz)

<img src="docs/img/shop-seat-selection.webp" alt="Veranstaltungsseite mit Sitzplan: zwei Plätze ausgewählt, rechts die Auswahlliste mit Preisen und der Reservierungstimer" width="900">

</div>

> **Status:** Beta-Vorabversion (`1.0.0-beta.7`) – Funktionsumfang vollständig, wird im Praxiseinsatz
> getestet, noch nicht als stabil freigegeben. Mach vor jedem Update ein Backup und lies das
> [CHANGELOG](CHANGELOG.md) (auf Englisch); aktualisiere mit dem Update-Skript des Releases
> ([Installationsanleitung](docs/operations/INSTALL.de.md#updates-und-backups)).

## Warum TIX

- **Dein Shop, deine Daten.** Ein Docker-Compose-Stack auf deinem eigenen Server – keine
  Ticketgebühren an eine Plattform, keine Abhängigkeit, die Kundendaten bleiben bei dir.
- **Gebaut für den Ansturm.** Atomare Sitzsperren in Redis, ein einstellbarer Warteraum und ein
  Lasttest mit 1.200 simulierten Käufern, die um dieselben Plätze kämpfen – ohne eine einzige
  Doppelbuchung.
- **Sicher am Einlass.** Jeder QR-Code trägt eine Ed25519-Signatur; die Android-App prüft Tickets
  also auch ganz ohne Netz, und mehrere Eingänge bleiben über das WLAN vor Ort abgeglichen.
- **Sauber abgerechnet.** PayPal und Vorkasse mit automatischem Abgleich der Kontoauszüge,
  lückenlose GoBD-konforme Rechnungen, Gutschriften und DATEV-Export.
- **Ohne Programmieren.** Preise, Gebühren, Steuern, Sitzpläne, Ticket-Layout, E-Mail-Texte,
  Warteraum-Regeln und Zugangsdaten stellst du im Admin-Bereich ein. Die `.env` enthält nur
  Infrastruktur.
- **Zweisprachig.** Shop, Admin, E-Mails und Dokumentation auf Deutsch und Englisch.

## Funktionen

### Shop und Sitzpläne

- Zoombarer Sitzplan, in dem jeder Platz für alle Besucher sofort die Farbe wechselt; Bedienung
  per Tastatur und eine Listenansicht als Alternative zum Plan.
- **Bestplatzbuchung**, Einzelplatz-Regel, Rollstuhlplätze mit Begleitplätzen, gesperrte Plätze
  für Technik oder Presse.
- **3D-Platzansicht:** Saalmodell, Stuhlmodell, Treppen und 3D-Objekte (glTF) zeigen Besuchern
  vorab die Aussicht von ihrem Platz oder lassen sie durch den ganzen Saal gehen, am Rechner und am
  Telefon. Bühnenlichter mit Lichtkegeln, Höfen und einer Grundhelligkeit werden unterstützt; ein
  ZIP-Export nimmt den Plan samt Modellen mit. Siehe [3D-Platzansicht](docs/guides/SEAT-VIEW-3D.de.md).
- **Veranstaltungen ohne Sitzplan**: Kontingente (Stehplatz, Lounge, …) in einer einfachen
  Ticketliste, Spielstätte optional.
- Ein Warenkorb für mehrere Veranstaltungen, Tarife (ermäßigt, Kind, …) pro Platz, Rabattcodes,
  Warteliste für ausverkaufte Termine, Gastbestellung oder optionales Kundenkonto.
- Veranstaltungsseiten mit Block-Designer, Kalender-Links, Teilen-Knopf, strukturierten Daten für
  Suchmaschinen, hellem und dunklem Design, deinem Logo, deinen Farben und Sponsoren.

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/img/shop-start.webp" alt="Startseite des Shops mit Veranstaltungskarten, Titelbildern, Terminen und Ab-Preisen" width="440"><br><sub>Startseite mit deinen Veranstaltungen</sub></td>
    <td width="50%" valign="top"><img src="docs/img/shop-admission.webp" alt="Veranstaltung ohne Sitzplan mit zwei Ticket-Kontingenten und dem Auswahlkasten" width="440"><br><sub>Ohne Sitzplan: Kontingente statt Plätze</sub></td>
  </tr>
  <tr>
    <td valign="top"><img src="docs/img/admin-seat-editor.webp" alt="Sitzplan-Editor mit Bühne, Blöcken, gebogenen Reihen, Werkzeugleiste und Plan-Einstellungen" width="440"><br><sub>Visueller Sitzplan-Editor: Blöcke, gebogene Reihen, Tische, Symbole</sub></td>
    <td valign="top"><img src="docs/img/admin-pricing.webp" alt="Preiskategorien und Tarife einer Veranstaltung im Admin-Bereich" width="440"><br><sub>Preiskategorien und Tarife pro Veranstaltung</sub></td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/img/shop-3d-seat.webp" alt="3D-Blick von einem gewählten Platz zur Bühne mit beleuchteten Lampen" width="440"><br><sub>3D-Blick vom gewählten Platz</sub></td>
    <td width="50%" valign="top"><img src="docs/img/shop-3d-hall.webp" alt="3D-Ansicht der ganzen Halle mit Sitzen, Balkon und Bühnenlicht" width="440"><br><sub>3D-Ansicht der ganzen Halle</sub></td>
  </tr>
  <tr>
    <td valign="top"><img src="docs/img/shop-3d-mobile.webp" alt="3D-Blick von einem Platz auf dem Telefon" width="220"><br><sub>Die 3D-Ansicht auf dem Telefon</sub></td>
    <td valign="top"><img src="docs/img/admin-view3d.webp" alt="3D-Editor im Admin mit Hallenmodell, Planzuordnung und Live-Vorschau" width="440"><br><sub>3D-Editor: Hallenmodell, Planzuordnung, Live-Vorschau</sub></td>
  </tr>
</table>

### Warteraum und fairer Verkauf

- **Virtueller Warteraum**: automatisch ab einer Zahl aktiver Käufer pro Veranstaltung (plus
  optionale serverweite Obergrenze), geplant mit Vorab-Lobby (der Reihe nach oder per Los) oder
  per Zugangscode. Position, geschätzte Wartezeit und Durchsagen aktualisieren sich live.
- Zugangscodes für Vorverkauf und VIPs; Bestellgrenzen pro Bestellung, Kategorie, Tarif, Code und
  E-Mail-Adresse.
- Ein Timer für den ganzen Warenkorb mit Knopf **„Plätze behalten“**; für den Bezahlschritt wird
  die Reservierung einmal verlängert.

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/img/waiting-room.webp" alt="Warteraum mit Position in der Warteschlange, geschätzter Wartezeit und Fortschrittsbalken" width="440"><br><sub>Warteraum mit Live-Position</sub></td>
    <td width="50%" valign="top"><img src="docs/img/shop-cart.webp" alt="Warenkorb mit Plätzen aus zwei Veranstaltungen, Tarif pro Platz und Rabattcode-Feld" width="440"><br><sub>Ein Warenkorb für mehrere Veranstaltungen, Tarif pro Platz</sub></td>
  </tr>
</table>

### Zahlungen und Bankabgleich

- **PayPal** (Orders API v2) mit geprüften Webhooks und automatischen Erstattungen.
- **Vorkasse** mit Verwendungszweck samt Prüfziffer, Zahlungserinnerungen und optionaler
  automatischer Stornierung.
- Kontoumsätze per **FinTS**, **finAPI** (PSD2), Datei-Import (camt.052/053/054, MT940/MT942, CSV,
  ZIP) oder IMAP-Postfach; die Zuordnung verzeiht Tippfehler, unklare Zahlungen landen in den
  Klärfällen.
- Lückenlose, unveränderliche Rechnungen (GoBD), Gutschriften, Buchhaltungsexport als
  DATEV-Buchungsstapel und CSV.

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/img/shop-checkout.webp" alt="Kasse mit Kundenkonto-Kasten, Käuferdaten und Bestellübersicht" width="440"><br><sub>Kasse: als Gast oder mit Kundenkonto</sub></td>
    <td width="50%" valign="top"><img src="docs/img/admin-order-detail.webp" alt="Bestelldetails im Admin-Bereich mit Käufer, Verwendungszweck und Tickets" width="440"><br><sub>Bestelldetails mit Verwendungszweck und Tickets</sub></td>
  </tr>
</table>

### Tickets, Wallet und E-Mail

- **Ticket-Designer**: dein Hintergrundbild und Layout, Datenfelder per Drag & Drop, PDF-Vorschau
  live; ein PDF pro Bestellung plus Einzeltickets.
- Optionale Pässe für **Apple Wallet** und **Google Wallet**.
- **E-Mail-Vorlagen** im Rich-Text-Editor mit Platzhaltern, Vorschau, Test-Mail und
  Überschreibungen pro Veranstaltung; Tickets als PDF-Anhang oder Download-Links.
- Ticket-Selbstservice: Käufer können den Namen auf einem Ticket ändern oder es weitergeben.

<table>
  <tr>
    <td width="40%" align="center" valign="top"><img src="docs/img/ticket-pdf.webp" alt="PDF-Ticket mit Titelbild, Datum, Platz und signiertem QR-Code" width="340"><br><sub>PDF-Ticket mit signiertem QR-Code</sub></td>
    <td width="60%" valign="top"><img src="docs/img/admin-ticket-designer.webp" alt="Ticket-Designer mit Werkzeugleiste, Ticket-Fläche und Feld-Eigenschaften" width="520"><br><sub>Ticket-Designer</sub></td>
  </tr>
</table>

<details>
<summary><b>Mehr: E-Mail-Vorlagen-Editor</b></summary>
<br>
<img src="docs/img/admin-email-editor.webp" alt="E-Mail-Vorlagen-Editor mit visueller Ansicht, Vorlagen-Bedingungen und Platzhalter-Liste" width="900">
</details>

### Admin-Bereich und Abendkasse

- Live-**Dashboard** (Umsatz, verkauft / reserviert / frei, Warteschlange, Einlass) und
  **Statistik** mit Zeitverlauf, Vergleichszeitraum, Filtern und Kaufverhalten.
- Bestellungen: erneut senden, Plätze tauschen, Tarif-Upgrade mit Nachzahlung, stornieren und
  erstatten, Notizen.
- **Abendkasse** mit Bar, Karte und Freikarten, dazu Kassenabschluss.
- Kunden und DSGVO-Anfragen, Veranstaltungen duplizieren, Export / Import von Veranstaltungen und
  Sitzplänen, Testkäufe, geplante Backups mit Wiederherstellung.
- Rollen für Super-Admins, Veranstaltungsleitung, Finanzen und Einlasspersonal; Passkeys und
  Zwei-Faktor-Anmeldung.

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/img/admin-dashboard-de.webp" alt="Übersicht im Admin-Bereich mit Umsatz-Kacheln und der Liste der Veranstaltungen mit verkauften, reservierten und eingelassenen Plätzen" width="440"><br><sub>Dashboard</sub></td>
    <td width="50%" valign="top"><img src="docs/img/admin-statistics.webp" alt="Statistik-Seite mit Filtern, Kennzahlen und Diagrammen zu Umsatz und Tickets" width="440"><br><sub>Statistik</sub></td>
  </tr>
</table>

<details>
<summary><b>Mehr: Kaufverhalten</b></summary>
<br>
<img src="docs/img/admin-statistics-insights.webp" alt="Verkäufe nach Preiskategorie, Tarif, Zahlungsart und Kanal, dazu eine Heatmap der Bestellzeiten" width="900">
</details>

### Check-in-App

- Native **Android-App** (ab 8): fortlaufendes Scannen mit der Kamera, Vollbild-Ergebnis in
  **grün / gelb / rot** mit Ton, Vibration und optionaler Sprachausgabe.
- Funktioniert komplett **offline** mit Signaturprüfung; ein Handy kann **LAN-Master** sein, damit
  mehrere Eingänge Doppeleinlass auch ohne Internet bemerken.
- Manuelle Suche, Check-out und Wiedereinlass; Kopplung per QR-Code oder Code, jederzeit
  widerrufbar.
- Die App folgt der Version deines Servers und aktualisiert sich selbst. Listen für den Einlass:
  Belegungs-PDF, Gästeliste, Einlässe pro Eingang.

<table>
  <tr>
    <td width="25%" align="center" valign="top"><img src="docs/img/app-pairing.webp" alt="App-Bildschirm zum Koppeln eines Geräts mit Serveradresse und Kopplungscode" width="200"><br><sub>Kopplung</sub></td>
    <td width="25%" align="center" valign="top"><img src="docs/img/app-result.webp" alt="Grünes Vollbild-Ergebnis: Einlass OK mit Name, Kategorie und Platz" width="200"><br><sub>Grün: Einlass OK</sub></td>
    <td width="50%" valign="top"><img src="docs/img/admin-checkin.webp" alt="Check-in-Reiter einer Veranstaltung mit Zählern, Fortschrittsbalken und Listen für den Einlass" width="440"><br><sub>Einlass-Fortschritt live und Listen für den Einlass</sub><br><br><img src="docs/img/admin-scanners.webp" alt="Liste der gekoppelten Einlass-Geräte mit App-Version und Status" width="440"><br><sub>Gekoppelte Geräte</sub></td>
  </tr>
</table>

### Betrieb und Sicherheit

- Ein `tix`-Image plus PostgreSQL und Redis; zwei Dateien zum Installieren, `tix-update.sh` für
  Updates, automatisches Datenbank-Backup vor jeder Schemaänderung.
- Backups von Datenbank und Dateien nach Zeitplan, optional auf ein externes S3-Ziel.
- Content Security Policy mit Nonces, HSTS, Ratenbegrenzung, Audit-Log, Health-Endpunkte und ein
  Prometheus-Metrik-Endpunkt.
- Multi-Arch-Images (amd64, arm64) mit cosign-Signatur, SBOM und Provenance, signierte APK.

### Barrierefreiheit und Tempo

- Automatische Barrierefreiheits-Prüfungen (axe, WCAG 2.2 A/AA) von Shop- und Admin-Seiten im
  hellen und dunklen Design, per Tastatur bedienbarer Sitzplan, Unterstützung für erzwungene
  Farben.
- Seiten-Cache für anonyme Besucher, kleine Shop-Bundles, Platz-Updates gebündelt pro Frame.

<table>
  <tr>
    <td width="70%" valign="top"><img src="docs/img/shop-dark.webp" alt="Veranstaltungsseite mit Sitzplan im dunklen Design" width="620"><br><sub>Dunkles Design (wählbar oder fest eingestellt)</sub></td>
    <td width="30%" align="center" valign="top"><img src="docs/img/shop-mobile.webp" alt="Startseite des Shops auf dem Handy" width="220"><br><sub>Auf dem Handy</sub></td>
  </tr>
</table>

## Schnellstart

Du brauchst einen Linux-Server mit Docker Engine und Docker Compose ab Version 2.23.1 sowie eine
Domain, deren DNS auf den Server zeigt (Ports 80 und 443 offen). Die ausführliche Anleitung mit
HTTPS-Varianten und Fehlersuche ist [docs/operations/INSTALL.de.md](docs/operations/INSTALL.de.md).

```bash
# 1. Die zwei Dateien des Releases herunterladen
export TIX_VERSION=1.0.0-beta.7
mkdir tix && cd tix
curl -fLO https://github.com/Renthner/tix-platform/releases/download/v$TIX_VERSION/docker-compose.yml
curl -fLO https://github.com/Renthner/tix-platform/releases/download/v$TIX_VERSION/env.example
mv env.example .env

# 2. Die Pflichtwerte eintragen (tickets.example.org ersetzen)
DOMAIN=tickets.example.org
KEYLINE=$(docker run --rm ghcr.io/renthner/tix:$TIX_VERSION keygen)
sed -i \
  -e "s|^APP_URL=.*|APP_URL=https://$DOMAIN|" \
  -e "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(openssl rand -hex 24)|" \
  -e "s|^APP_ENCRYPTION_KEYS=.*|$KEYLINE|" \
  -e "s|^# *HTTP_PORT=.*|HTTP_PORT=127.0.0.1:8081|" \
  -e "s|^# *TRUSTED_PROXIES=.*|TRUSTED_PROXIES=private_ranges|" \
  .env
unset TIX_VERSION

# 3. HTTPS: Caddy (oder Traefik, nginx, ...) davor setzen - zwei kleine Dateien,
#    siehe Schritt 3 in docs/operations/INSTALL.de.md

# 4. Starten, dann den ersten Admin anlegen (das Passwort wird nur einmal angezeigt)
docker compose up -d
docker compose run --rm tix create-admin --email du@example.org --name "Dein Name"
```

Danach öffne `https://tickets.example.org/admin`; die Einrichtungs-Checkliste auf dem Dashboard
führt dich durch den Rest ([Erste Schritte](docs/guides/FIRST-STEPS.de.md)).

> [!IMPORTANT]
>
> - **Setze `TRUSTED_PROXIES` auf deinen Reverse-Proxy** (der Schnellstart tut es). Bleibt es leer,
>   sieht jeder Besucher aus wie der Proxy, und Ratenbegrenzung und Audit-Log behandeln alle
>   Besucher als einen.
> - **Sichere `APP_ENCRYPTION_KEYS` aus deiner `.env` außerhalb des Servers** (Passwortmanager).
>   Ohne sie lassen sich gespeicherte Geheimnisse und Backups nicht entschlüsseln – auch nicht auf
>   einem anderen Server.

<details>
<summary>Hinweise zu Vorabversionen und älteren Installationen</summary>

- Solange es keine stabile Version gibt, existiert `releases/latest` nicht und der Image-Kanal
  `stable` ist leer; die `.env` einer Vorabversion nutzt `TIX_VERSION=next`. Ab `1.0.0` kannst du
  von `https://github.com/Renthner/tix-platform/releases/latest/download/<Datei>` laden.
- **Du kommst von `1.0.0-alpha.27` oder älter** (drei Images, mitgelieferter Caddy und MinIO)?
  Ersetze deine Compose-Datei nicht:
  [MIGRATE-SINGLE-IMAGE.de.md](docs/operations/MIGRATE-SINGLE-IMAGE.de.md) behält deine Daten.
- Die Check-in-App ist die `tix-checkin-<Version>.apk` auf der
  [Release-Seite](https://github.com/Renthner/tix-platform/releases); koppel sie unter
  **Admin → Einlass-Geräte** ([Anleitung Einlass](docs/guides/CHECK-IN.de.md)).

</details>

## Dokumentation

Alles liegt in [docs/](docs/README.de.md), jedes Dokument auf Deutsch und Englisch.

| Für Veranstalter                                                                                                                                  | Für den Betrieb                                          | Für Entwickler                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | --------------------------------------------------- |
| [Erste Schritte](docs/guides/FIRST-STEPS.de.md)                                                                                                   | [Installation](docs/operations/INSTALL.de.md)            | [Architektur](docs/reference/ARCHITECTURE.de.md)    |
| [Sitzpläne](docs/guides/SEATING-PLANS.de.md)                                                                                                      | [Backups](docs/operations/BACKUP.de.md)                  | [Datenbank](docs/reference/DATABASE.de.md)          |
| [Verkauf: Warteraum, Codes, Grenzen](docs/guides/SALES.de.md)                                                                                     | [Releases und Prüfung](docs/operations/RELEASES.de.md)   | [Redis und Sitzsperren](docs/reference/REDIS.de.md) |
| [Zahlungen und Bank](docs/guides/PAYMENTS.de.md)                                                                                                  | [Admin-Sicherheit](docs/operations/ADMIN-SECURITY.de.md) | [Ticket-QR-Format](docs/reference/TICKETS.de.md)    |
| [Tickets und E-Mails](docs/guides/TICKETS-AND-EMAILS.de.md)                                                                                       | [Dateispeicher](docs/operations/STORAGE.de.md)           | [Scanner-API](docs/reference/SCANNER.de.md)         |
| [Bestellungen und Abendkasse](docs/guides/ORDERS-AND-BOX-OFFICE.de.md)                                                                            | [Lasttest](docs/operations/LOAD-TEST.de.md)              | [LAN-Abgleich](docs/reference/LAN.de.md)            |
| [Einlass](docs/guides/CHECK-IN.de.md) · [Buchhaltung](docs/guides/ACCOUNTING.de.md) · [Veranstaltungs-Transfer](docs/guides/EVENT-TRANSFER.de.md) | [Changelog](CHANGELOG.md) (Englisch)                     | [Android-App](apps/android/README.de.md)            |

## Architektur und Technik

```mermaid
flowchart LR
  B[Browser / Kunde] -->|HTTPS| T[Dein Reverse-Proxy: TLS]
  A[Android-Check-in-App] -->|HTTPS, Geräte-API| T
  T -->|HTTP :8080| I
  subgraph X[tix-Container]
    I[eingebauter Proxy] -->|/socket.io| R[Realtime-Gateway]
    I -->|alles andere| W[web: Shop, Admin, API]
    K[worker: Mail, PDFs, Bank-Abgleich, Erstattungen]
  end
  W --> P[(PostgreSQL)]
  W --> D[(Redis)]
  W --> M[(Dateien: Volume oder S3 / MinIO)]
  R --> D
  K --> P
  K --> D
  K --> M
  A -.-|WLAN vor Ort| L[LAN-Master-Handy]
```

| Ebene         | Technik                                                                           |
| ------------- | --------------------------------------------------------------------------------- |
| Web und Admin | Next.js (App Router), TypeScript, Tailwind CSS, shadcn/ui, next-intl, Konva       |
| Echtzeit      | Socket.io-Gateway mit Redis-Adapter                                               |
| Daten         | PostgreSQL mit Drizzle ORM; Redis mit Lua-Skripten für Sperren, Warteraum, Limits |
| Hintergrund   | BullMQ-Worker: E-Mails, PDFs, Wallet-Pässe, Bank-Abgleich, Erstattungen, Backups  |
| Check-in-App  | Kotlin, Jetpack Compose, Room, CameraX + ML Kit, Ktor                             |
| Auslieferung  | pnpm- und Turbo-Monorepo, Docker Compose, Multi-Arch-Images auf GHCR              |

Mehr in [docs/reference/ARCHITECTURE.de.md](docs/reference/ARCHITECTURE.de.md).

## Entwicklung

Du willst an TIX selbst arbeiten? Die lokale Umgebung in Kürze:

<details>
<summary><b>Entwicklungsumgebung</b></summary>
<br>

Voraussetzungen: Node.js ≥ 24.7, pnpm 12 (`corepack enable pnpm`), Docker mit Compose v2.

```bash
pnpm install
pnpm infra:up               # PostgreSQL, Redis, Objektspeicher
pnpm db:migrate && pnpm db:seed
pnpm admin:create --email du@example.org --name "Dein Name"
pnpm db:demo                # optional: Demo-Saal + Veranstaltung im Verkauf (/events/demo-concert)
pnpm dev                    # web :3000, Realtime-Gateway :3001, Worker
```

Gesamter Stack aus dem Quellcode: `cp docker/dev.env.example .env`, Geheimnisse eintragen, dann
`docker compose up -d --build` (Shop unter `http://localhost:8080`).

| Befehl                                  | Beschreibung                                                                                                                         |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm typecheck`                        | TypeScript über alle Pakete                                                                                                          |
| `pnpm test`                             | Unit- und PostgreSQL-Integrationstests (braucht `TIX_TEST_THROWAWAY=1` + `TEST_DATABASE_URL`/`TEST_REDIS_URL` eines Wegwerf-Servers) |
| `pnpm db:generate`                      | Migration erzeugen, nachdem `packages/db/src/schema` geändert wurde                                                                  |
| `pnpm db:studio`                        | Drizzle Studio                                                                                                                       |
| `node scripts/smoke/shop.mjs <eventId>` | Ende-zu-Ende-Test von Sperren, Warenkorb, Tarifen, Realtime gegen laufende Server                                                    |
| `scripts/load/run.ps1 -Vus 1200`        | Lasttest in einem isolierten Stack, siehe [docs/operations/LOAD-TEST.de.md](docs/operations/LOAD-TEST.de.md)                         |

Health-Endpunkte: `GET /api/health?probe=live` (Liveness), `GET /api/health` (Bereitschaft:
PostgreSQL, Redis, laufende Worker), Worker `:8081/healthz`, Realtime `:3001/healthz`.

</details>

## Projektstatus

TIX ist **funktional vollständig und in der Beta-Phase**: Alle Module sind gebaut, durch Unit-,
Integrations- und Browser-Ende-zu-Ende-Tests abgedeckt und unter Last getestet. Jedes Release
enthält signierte Container-Images, die signierte Android-APK, `docker-compose.yml`, `env.example`
und Prüfsummen ([Prüfung](docs/operations/RELEASES.de.md)).

Noch nicht mit echten Zugängen im Praxiseinsatz geprüft – umgesetzt und gegen Simulationen
getestet, Rückmeldungen willkommen:

- FinTS mit einem echten Bankkonto und dessen TAN-Verfahren sowie der finAPI-Live-Dienst
- PayPal-Zahlungen im Live-Betrieb
- Apple Wallet mit einem echten Pass-Type-ID-Zertifikat und Google Wallet mit einem echten
  Herausgeber-Konto

Die stabile Version `1.0.0` folgt, sobald diese Prüfungen erledigt sind. Was sich je Release
geändert hat: [CHANGELOG.md](CHANGELOG.md) (Englisch).

## Mitmachen und Sicherheit

Fehlerberichte und Ideen sind willkommen – siehe [CONTRIBUTING.de.md](.github/CONTRIBUTING.de.md).
Melde Sicherheitslücken bitte vertraulich, wie in [SECURITY.de.md](.github/SECURITY.de.md)
beschrieben.

## Lizenz

Copyright (C) 2026 TIX Platform contributors

Freie Software unter der [GNU Affero General Public License v3.0 only](LICENSE) (AGPL-3.0-only).
Maßgeblich ist der Lizenztext; in einfachen Worten:

| ✔ Erlaubt, kostenlos                                                                                             | ☐ Deine Pflichten                                                                                                                                                                                                                |
| ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TIX für jeden Zweck nutzen, auch kommerziell – für eigene Veranstaltungen oder als Dienst für andere.            | Copyright- und Lizenzhinweise erhalten und die Lizenz mit jeder Kopie weitergeben.                                                                                                                                               |
| Selbst hosten oder von einer Dienstleisterin bzw. einem Dienstleister installieren, hosten oder anpassen lassen. | Wenn du TIX weitergibst (verändert oder nicht, z. B. als Images oder App), den vollständigen Quellcode unter der AGPL-3.0 bereitstellen.                                                                                         |
| Den Code ändern und deine Änderungen weitergeben.                                                                | Wenn du eine **veränderte** Version als Netzwerkdienst betreibst (z. B. deinen Ticketshop), ihren Nutzerinnen und Nutzern den vollständigen Quellcode unter der AGPL-3.0 anbieten – zum Beispiel per Link im Shop-Footer (§ 13). |
|                                                                                                                  | Keine Gewährleistung und keine Haftung, soweit gesetzlich zulässig.                                                                                                                                                              |

Das Kontomenü im Admin-Portal, die Einstellungen der Check-in-App und die Zeile „Betrieben mit TIX
Platform“ im Shop-Footer (immer sichtbar) verlinken den Quellcode des Repositorys, aus dem das
Release gebaut wurde. Betreibst du eine veränderte Version, trage dein öffentliches Fork als
Update-Repository ein (Einstellungen → Allgemein) – der Footer-Link führt die Besucherinnen und
Besucher deines Shops dann dorthin.
