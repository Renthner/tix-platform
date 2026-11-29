# Mitwirken

[English](https://github.com/Renthner/tix-platform/blob/main/.github/CONTRIBUTING.md) | **Deutsch**

Danke für deine Hilfe! Fehlerberichte, Korrekturen an der Dokumentation und Pull Requests sind
willkommen.

## Lizenz

TIX ist freie Software unter der [GNU Affero General Public License v3.0 only](https://github.com/Renthner/tix-platform/blob/main/LICENSE)
(AGPL-3.0-only). Inbound = Outbound: Mit deinem Beitrag stimmst du zu, dass er ebenfalls unter der
AGPL-3.0-only lizenziert wird. Lies bitte zuerst die Zusammenfassung in einfachen Worten in der
[README](https://github.com/Renthner/tix-platform/blob/main/README.de.md#lizenz).

Wer eine **veränderte** Version als Netzwerkdienst betreibt (z. B. den eigenen Ticketshop), muss den
Nutzerinnen und Nutzern des Shops den vollständigen Quellcode anbieten (AGPL-3.0 § 13). Das
Kontomenü im Admin-Portal verlinkt das Update-Repository (Einstellungen → Allgemein, leer = das
Repository, aus dem das Release gebaut wurde); trage dort dein öffentliches Fork ein und verlinke es
zusätzlich im Shop-Footer.

## Entwicklungsumgebung

Siehe [Entwicklung in der README](https://github.com/Renthner/tix-platform/blob/main/README.de.md#entwicklung): Node.js 24.7+, pnpm, Docker, dann
`pnpm install`, `pnpm infra:up`, `pnpm db:migrate && pnpm db:seed`, `pnpm dev`. Die Android-App
(`apps/android`) ist ein eigener Gradle-Build, siehe
[apps/android/README.de.md](https://github.com/Renthner/tix-platform/blob/main/apps/android/README.de.md).

## Bevor du einen Pull Request öffnest

- `pnpm typecheck` und `pnpm test` laufen durch. Die Integrationstests für Datenbank und Redis
  laufen nur mit `TIX_TEST_THROWAWAY=1` sowie `TEST_DATABASE_URL` und `TEST_REDIS_URL`, die auf
  einen Wegwerf-Server zeigen; sonst werden sie übersprungen.
- Änderungen an Shop, Kasse oder Admin-Oberfläche: `pnpm test:e2e` ausführen (siehe unten).
- `pnpm prettier --check` auf die geänderten Dateien anwenden (`pnpm prettier --write` korrigiert
  sie).
- **Jeder sichtbare Text existiert auf Englisch und Deutsch.** Die Texte liegen in
  `apps/web/messages/en/*.json` und `apps/web/messages/de/*.json`; `pnpm test` prüft, dass beide
  dieselben Schlüssel haben. In der Android-App gilt dieselbe Regel für `values/` und
  `values-de/`.
- Datenbankänderungen brauchen eine Migration (`pnpm db:generate`). Eine veröffentlichte Migration
  wird nie mehr geändert. Constraints auf großen Tabellen werden als `NOT VALID` angelegt und später
  mit `VALIDATE CONSTRAINT` geprüft; große Index-Builds kommen in eine eigene Migrationsdatei (der
  Runner nutzt eine Transaktion, `CONCURRENTLY` erfordert daher zuerst eine Änderung am Runner).
  Details in [docs/reference/DATABASE.de.md](https://github.com/Renthner/tix-platform/blob/main/docs/reference/DATABASE.de.md#regeln-für-migrationen).
- Nichts Organisationsspezifisches im Repository: keine echten Namen, Domains, Bankdaten oder
  Geheimnisse. Fachliche Einstellungen gehören in den Admin-Bereich, nicht in den Code.
- Wenn sich Verhalten ändert: Dokumentation aktualisieren und eine Zeile unter `[Unreleased]` in
  [CHANGELOG.md](https://github.com/Renthner/tix-platform/blob/main/CHANGELOG.md) ergänzen (auf Englisch).

## End-to-End-Tests

`pnpm test:e2e` startet die Playwright-Suite in `apps/e2e/` (Shop, Admin, CSP,
Barrierefreiheitsprüfungen mit axe und mehr) gegen einen isolierten Docker-Stack: Das Skript baut
das `tix`-Image aus deinem Arbeitsstand, startet es als Compose-Projekt `tix-e2e` auf Port 18090
(sonst wird auf deinem Rechner nichts angefasst), legt einen Admin an, spielt die
Demo-Veranstaltung ein, führt die Tests aus und räumt den Stack wieder ab. Voraussetzungen: Docker,
`pnpm install` und einmalig der Browser: `npx playwright install chromium`.

| Variable           | Wirkung                                                                          |
| ------------------ | -------------------------------------------------------------------------------- |
| `E2E_SKIP_BUILD=1` | Verwendet das Image des letzten Laufs wieder (`tix-e2e/tix:local`).              |
| `E2E_KEEP=1`       | Lässt den Stack danach laufen; gibt Admin-Zugang und den Befehl zum Stoppen aus. |
| `E2E_PORT`         | Ändert den HTTP-Port (Standard 18090).                                           |

Einzelne Tests startest du mit `pnpm test:e2e -- shop.spec.ts` (die Argumente gehen an
Playwright). Die Playwright-Projekte in `apps/e2e/playwright.config.ts` führen ihre Spec-Dateien
explizit auf (`testMatch`): **Eine neue Spec-Datei musst du dort eintragen**, sonst läuft sie nie.
In der CI werden HTML-Report und Traces bei Fehlern hochgeladen.

## Pull Requests

- Klein und fokussiert halten: ein Thema pro Pull Request.
- Kurze Commit-Nachrichten im Imperativ, auf Englisch („Fix seat release on cart expiry").
- Beschreiben, was sich geändert hat, warum, und wie du es getestet hast.
- Bei größeren Änderungen zuerst ein Issue öffnen, damit wir uns auf den Ansatz einigen können.

## Sicherheitsprobleme

Bitte nicht in öffentlichen Issues melden; siehe [SECURITY.de.md](https://github.com/Renthner/tix-platform/blob/main/.github/SECURITY.de.md).
