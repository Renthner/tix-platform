<div align="center">

# TIX

**Self-hosted ticketing for concerts, theatre and club events**

Real seating plans, a fair waiting room for busy presales, automatic bank reconciliation and an
offline-capable check-in app. On your own server, without platform fees.

[![Release](https://img.shields.io/github/v/release/Renthner/tix-platform?include_prereleases&label=release)](https://github.com/Renthner/tix-platform/releases)
[![CI](https://img.shields.io/github/actions/workflow/status/Renthner/tix-platform/ci.yml?branch=main&label=CI)](https://github.com/Renthner/tix-platform/actions/workflows/ci.yml)
[![License: AGPL-3.0-only](https://img.shields.io/badge/license-AGPL--3.0--only-blue)](LICENSE)
![Self-hosted](https://img.shields.io/badge/self--hosted-Docker%20Compose-2496ed)
![Platforms](https://img.shields.io/badge/images-linux%2Famd64%20%7C%20linux%2Farm64-lightgrey)
![Android](https://img.shields.io/badge/check--in%20app-Android%208%2B-3ddc84)

**English** · [Deutsch](README.de.md)

**[Live demo →](https://tix-demo.renthner.de)** · resets every 6 hours, the admin login is pre-filled on the
[admin login page](https://tix-demo.renthner.de/admin/login) · please enter made-up data only

[Features](#features) · [Quick start](#quick-start) · [Documentation](#documentation) ·
[Status](#project-status) · [Licence](#licence)

<img src="docs/img/shop-seat-selection.webp" alt="Event page with a seating plan: two seats selected, the selection list with prices and the reservation timer on the right" width="900">

</div>

> **Status:** beta pre-release (`1.0.0-beta.7`) – feature-complete and being field-tested, not yet
> declared stable. Take a backup before every update and read the [CHANGELOG](CHANGELOG.md); update
> with the release's update script ([install guide](docs/operations/INSTALL.md#updating-and-backups)).

## Why TIX

- **Your shop, your data.** One Docker Compose stack on your own server – no ticket fees to a
  platform, no lock-in, customer data stays with you.
- **Built for the rush.** Atomic seat locks in Redis, a configurable waiting room and a load test
  with 1,200 simulated buyers racing for the same seats – without a single double booking.
- **Door-proof.** Every QR code carries an Ed25519 signature, so the Android app checks tickets
  even without any network, and several doors stay in sync over the venue WiFi.
- **Money done properly.** PayPal and bank transfer with automatic matching of bank statements,
  gapless GoBD-compliant invoices, credit notes and a DATEV export.
- **No code needed.** Prices, fees, taxes, seating plans, ticket layout, e-mail texts, queue rules
  and credentials are all set in the admin portal. The `.env` file holds only infrastructure.
- **Bilingual.** Shop, admin, e-mails and documentation in English and German.

## Features

### Shop and seating plans

- Zoomable seating plan in which every seat changes colour for all visitors within a moment;
  keyboard operation and a list view as alternative to the plan.
- **Best available** booking, orphan-seat rule, wheelchair spaces with companion seats, blocked
  seats for technology or press.
- **3D seat view:** a hall model, chair model, stairs and 3D objects (glTF) let visitors preview
  the view from their seat or walk through the whole hall, on desktop and phone. Stage lights with
  light beams, halos and a base-brightness setting are supported; a ZIP export carries the plan
  with its models. See [3D seat view](docs/guides/SEAT-VIEW-3D.md).
- **Admission events** without a seating plan: contingents (floor, lounge, …) in a simple ticket
  list, venue optional.
- One cart for several events, tariffs (reduced, child, …) chosen per seat, discount codes,
  waiting list for sold-out events, guest checkout or optional customer accounts.
- Event pages with a block designer, calendar links, share button, structured data for search
  engines, light and dark theme, your logo, colours and sponsors.

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/img/shop-start.webp" alt="Shop start page with event cards, cover images, dates and starting prices" width="440"><br><sub>Start page with your events</sub></td>
    <td width="50%" valign="top"><img src="docs/img/shop-admission.webp" alt="Admission event with two ticket contingents and the selection box" width="440"><br><sub>Admission event: contingents instead of seats</sub></td>
  </tr>
  <tr>
    <td valign="top"><img src="docs/img/admin-seat-editor.webp" alt="Seating plan editor with stage, blocks, curved rows, tool bar and plan settings" width="440"><br><sub>Visual seating plan editor: blocks, curved rows, tables, symbols</sub></td>
    <td valign="top"><img src="docs/img/admin-pricing.webp" alt="Price categories and tariffs of an event in the admin" width="440"><br><sub>Price categories and tariffs per event</sub></td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/img/shop-3d-seat.webp" alt="3D view from a selected seat towards the stage with lit lamps" width="440"><br><sub>3D view from the selected seat</sub></td>
    <td width="50%" valign="top"><img src="docs/img/shop-3d-hall.webp" alt="3D view of the whole hall with seats, balcony and stage lighting" width="440"><br><sub>3D view of the whole hall</sub></td>
  </tr>
  <tr>
    <td valign="top"><img src="docs/img/shop-3d-mobile.webp" alt="3D view from a seat on a phone" width="220"><br><sub>The 3D view on a phone</sub></td>
    <td valign="top"><img src="docs/img/admin-view3d.webp" alt="3D editor in the admin with hall model, plan mapping and live preview" width="440"><br><sub>3D editor: hall model, plan mapping, live preview</sub></td>
  </tr>
</table>

### Waiting room and fair sales

- **Virtual waiting room**: automatic above a number of active buyers per event (plus an optional
  server-wide cap), scheduled with a pre-registration lobby (first come or lottery), or by access
  code. Position, estimated wait and announcements update live.
- Access codes for presales and VIPs; order limits per order, category, tariff, code and e-mail.
- Cart timer for the whole cart with a **"Keep my seats"** button; the reservation is extended once
  for the payment step.

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/img/waiting-room.webp" alt="Waiting room with queue position, estimated waiting time and progress bar" width="440"><br><sub>Waiting room with live position</sub></td>
    <td width="50%" valign="top"><img src="docs/img/shop-cart.webp" alt="Cart with seats of two events, tariff per seat and discount code field" width="440"><br><sub>One cart for several events, tariff per seat</sub></td>
  </tr>
</table>

### Payments and bank reconciliation

- **PayPal** (Orders API v2) with verified webhooks and automatic refunds.
- **Bank transfer** with a check-digit payment reference, reminders and optional automatic
  cancellation.
- Statements via **FinTS**, **finAPI** (PSD2), file import (camt.052/053/054, MT940/MT942, CSV,
  ZIP) or an IMAP mailbox; matching tolerates typos, unclear payments go to a review queue.
- Gapless, immutable invoices (GoBD), credit notes, accounting export as DATEV batch and CSV.

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/img/shop-checkout.webp" alt="Checkout with customer account box, buyer details and order summary" width="440"><br><sub>Checkout: guest or customer account</sub></td>
    <td width="50%" valign="top"><img src="docs/img/admin-order-detail.webp" alt="Order detail in the admin with buyer, payment reference and tickets" width="440"><br><sub>Order detail with payment reference and tickets</sub></td>
  </tr>
</table>

### Tickets, wallet and e-mail

- **Ticket designer**: your artwork and layout, data fields placed by drag and drop, live PDF
  preview; one PDF per order plus single tickets.
- Optional **Apple Wallet** and **Google Wallet** passes.
- **E-mail templates** in a rich-text editor with placeholders, preview, test mail and overrides
  per event; tickets as PDF attachment or download links.
- Ticket self-service: buyers can change the name on a ticket or pass it on.

<table>
  <tr>
    <td width="40%" align="center" valign="top"><img src="docs/img/ticket-pdf.webp" alt="PDF ticket with event cover, date, seat and signed QR code" width="340"><br><sub>PDF ticket with signed QR code</sub></td>
    <td width="60%" valign="top"><img src="docs/img/admin-ticket-designer.webp" alt="Ticket designer with tool bar, ticket canvas and field properties" width="520"><br><sub>Ticket designer</sub></td>
  </tr>
</table>

<details>
<summary><b>More: e-mail template editor</b></summary>
<br>
<img src="docs/img/admin-email-editor.webp" alt="E-mail template editor with visual mode, template conditions and placeholder list" width="900">
</details>

### Admin portal and box office

- Live **dashboard** (revenue, sold / reserved / free, queue, check-in) and **statistics** with
  timeline, comparison period, filters and buying patterns.
- Orders: resend, change seats, tariff upgrades with additional payment, cancel and refund, notes.
- **Box office** with cash, card and complimentary tickets, plus cash-up.
- Customers and GDPR requests, event duplication, export / import of events and seating plans,
  test purchases, scheduled backups with restore.
- Roles for super admins, event managers, finance and door staff; passkeys and two-factor
  authentication.

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/img/admin-dashboard.webp" alt="Admin overview with revenue tiles and the list of events with sold, reserved and checked-in counts" width="440"><br><sub>Dashboard</sub></td>
    <td width="50%" valign="top"><img src="docs/img/admin-statistics.webp" alt="Statistics page with filters, key figures and revenue and ticket charts" width="440"><br><sub>Statistics</sub></td>
  </tr>
</table>

<details>
<summary><b>More: buying patterns</b></summary>
<br>
<img src="docs/img/admin-statistics-insights.webp" alt="Sales by price category, tariff, payment method and channel, plus a heat map of order times" width="900">
</details>

### Check-in app

- Native **Android app** (8+): continuous camera scanning, full-screen **green / yellow / red**
  result with sound, vibration and optional speech output.
- Works fully **offline** with signature verification; one phone can act as **LAN master** so that
  several doors notice a double entry without internet.
- Manual search, check-out and re-entry; pairing by QR code or code, revocable at any time.
- The app follows your server's version and updates itself. Door reports: occupancy PDF, guest
  list, check-ins per entrance.

<table>
  <tr>
    <td width="25%" align="center" valign="top"><img src="docs/img/app-pairing.webp" alt="App screen for pairing a device with server address and pairing code" width="200"><br><sub>Pairing</sub></td>
    <td width="25%" align="center" valign="top"><img src="docs/img/app-result.webp" alt="Green full-screen result: entry OK with name, category and seat" width="200"><br><sub>Green: entry OK</sub></td>
    <td width="50%" valign="top"><img src="docs/img/admin-checkin.webp" alt="Check-in tab of an event with counts, progress bar and door reports" width="440"><br><sub>Live check-in progress and door reports</sub><br><br><img src="docs/img/admin-scanners.webp" alt="List of paired check-in devices with app version and status" width="440"><br><sub>Paired devices</sub></td>
  </tr>
</table>

### Operations and security

- One `tix` image plus PostgreSQL and Redis; two files to deploy, `tix-update.sh` for updates, an
  automatic database backup before every schema change.
- Backups of database and files on a schedule, optionally to an external S3 target.
- Content Security Policy with nonces, HSTS, rate limits, audit log, health endpoints and a
  Prometheus metrics endpoint.
- Multi-arch images (amd64, arm64) signed with cosign, SBOM and provenance, signed APK.

### Accessibility and performance

- Automated accessibility checks (axe, WCAG 2.2 A/AA) of shop and admin pages in light and dark
  theme, keyboard-operable seating plan, forced-colours support.
- Page cache for anonymous visitors, small shop bundles, seat updates batched per frame.

<table>
  <tr>
    <td width="70%" valign="top"><img src="docs/img/shop-dark.webp" alt="Event page with seating plan in the dark theme" width="620"><br><sub>Dark theme (visitor's choice or fixed)</sub></td>
    <td width="30%" align="center" valign="top"><img src="docs/img/shop-mobile.webp" alt="Shop start page on a phone" width="220"><br><sub>On a phone</sub></td>
  </tr>
</table>

## Quick start

You need a Linux server with Docker Engine and Docker Compose 2.23.1 or newer, and a domain whose
DNS points to the server (ports 80 and 443 open). The full guide with HTTPS variants and
troubleshooting is [docs/operations/INSTALL.md](docs/operations/INSTALL.md).

```bash
# 1. Download the two files of the release
export TIX_VERSION=1.0.0-beta.7
mkdir tix && cd tix
curl -fLO https://github.com/Renthner/tix-platform/releases/download/v$TIX_VERSION/docker-compose.yml
curl -fLO https://github.com/Renthner/tix-platform/releases/download/v$TIX_VERSION/env.example
mv env.example .env

# 2. Fill in the required values (replace tickets.example.org)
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

# 3. HTTPS: put Caddy (or Traefik, nginx, ...) in front - two small files,
#    see step 3 of docs/operations/INSTALL.md

# 4. Start, then create the first admin (the password is printed once)
docker compose up -d
docker compose run --rm tix create-admin --email you@example.org --name "Your Name"
```

Then open `https://tickets.example.org/admin`; the setup checklist on the dashboard guides you
through the rest ([first steps](docs/guides/FIRST-STEPS.md)).

> [!IMPORTANT]
>
> - **Set `TRUSTED_PROXIES` to your reverse proxy** (the quick start does). Left empty, every
>   visitor looks like the proxy, and rate limits and the audit log treat all visitors as one.
> - **Back up `APP_ENCRYPTION_KEYS` from your `.env` outside the server** (password manager).
>   Without it, stored secrets and backups cannot be decrypted – not even on another server.

<details>
<summary>Notes for pre-releases and older installations</summary>

- While there is no stable release, `releases/latest` does not exist and the `stable` image
  channel is empty; the pre-release `.env` uses `TIX_VERSION=next`. From `1.0.0` on you can
  download from `https://github.com/Renthner/tix-platform/releases/latest/download/<file>`.
- **Coming from `1.0.0-alpha.27` or older** (three images, bundled Caddy and MinIO)? Do not replace
  your compose file: [MIGRATE-SINGLE-IMAGE.md](docs/operations/MIGRATE-SINGLE-IMAGE.md) keeps your
  data.
- The check-in app is the `tix-checkin-<version>.apk` on the
  [release page](https://github.com/Renthner/tix-platform/releases); pair it under
  **Admin → Check-in devices** ([check-in guide](docs/guides/CHECK-IN.md)).

</details>

## Documentation

Everything lives in [docs/](docs/README.md), each document in English and German.

| For organisers                                                                                                                  | For operators                                            | For developers                                  |
| ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | ----------------------------------------------- |
| [First steps](docs/guides/FIRST-STEPS.md)                                                                                       | [Install](docs/operations/INSTALL.md)                    | [Architecture](docs/reference/ARCHITECTURE.md)  |
| [Seating plans](docs/guides/SEATING-PLANS.md)                                                                                   | [Backups](docs/operations/BACKUP.md)                     | [Database](docs/reference/DATABASE.md)          |
| [Sales: waiting room, codes, limits](docs/guides/SALES.md)                                                                      | [Releases and verification](docs/operations/RELEASES.md) | [Redis and seat locks](docs/reference/REDIS.md) |
| [Payments and bank](docs/guides/PAYMENTS.md)                                                                                    | [Admin security](docs/operations/ADMIN-SECURITY.md)      | [Ticket QR format](docs/reference/TICKETS.md)   |
| [Tickets and e-mails](docs/guides/TICKETS-AND-EMAILS.md)                                                                        | [File storage](docs/operations/STORAGE.md)               | [Scanner API](docs/reference/SCANNER.md)        |
| [Orders and box office](docs/guides/ORDERS-AND-BOX-OFFICE.md)                                                                   | [Load test](docs/operations/LOAD-TEST.md)                | [LAN sync](docs/reference/LAN.md)               |
| [Check-in](docs/guides/CHECK-IN.md) · [Accounting](docs/guides/ACCOUNTING.md) · [Event transfer](docs/guides/EVENT-TRANSFER.md) | [Changelog](CHANGELOG.md)                                | [Android app](apps/android/README.md)           |

## Architecture and tech stack

```mermaid
flowchart LR
  B[Browser / customer] -->|HTTPS| T[Your reverse proxy: TLS]
  A[Android check-in app] -->|HTTPS, device API| T
  T -->|HTTP :8080| I
  subgraph X[tix container]
    I[built-in proxy] -->|/socket.io| R[realtime gateway]
    I -->|everything else| W[web: shop, admin, API]
    K[worker: mail, PDFs, bank sync, refunds]
  end
  W --> P[(PostgreSQL)]
  W --> D[(Redis)]
  W --> M[(files: volume or S3 / MinIO)]
  R --> D
  K --> P
  K --> D
  K --> M
  A -.-|venue WiFi| L[LAN master phone]
```

| Layer         | Technology                                                                   |
| ------------- | ---------------------------------------------------------------------------- |
| Web and admin | Next.js (App Router), TypeScript, Tailwind CSS, shadcn/ui, next-intl, Konva  |
| Realtime      | Socket.io gateway with Redis adapter                                         |
| Data          | PostgreSQL with Drizzle ORM; Redis with Lua scripts for locks, queue, limits |
| Background    | BullMQ worker: e-mails, PDFs, wallet passes, bank sync, refunds, backups     |
| Check-in app  | Kotlin, Jetpack Compose, Room, CameraX + ML Kit, Ktor                        |
| Delivery      | pnpm + Turbo monorepo, Docker Compose, multi-arch images on GHCR             |

More in [docs/reference/ARCHITECTURE.md](docs/reference/ARCHITECTURE.md).

## Development

Want to work on TIX itself? The local setup in short:

<details>
<summary><b>Development setup</b></summary>
<br>

Requirements: Node.js ≥ 24.7, pnpm 12 (`corepack enable pnpm`), Docker with Compose v2.

```bash
pnpm install
pnpm infra:up               # PostgreSQL, Redis, object storage
pnpm db:migrate && pnpm db:seed
pnpm admin:create --email you@example.org --name "Your Name"
pnpm db:demo                # optional: demo venue + event on sale (/events/demo-concert)
pnpm dev                    # web :3000, realtime gateway :3001, worker
```

Full stack from source: `cp docker/dev.env.example .env`, fill in the secrets, then
`docker compose up -d --build` (shop on `http://localhost:8080`).

| Command                                 | Description                                                                                                                            |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm typecheck`                        | TypeScript across all packages                                                                                                         |
| `pnpm test`                             | Unit tests + PostgreSQL integration tests (needs `TIX_TEST_THROWAWAY=1` + `TEST_DATABASE_URL`/`TEST_REDIS_URL` of a throw-away server) |
| `pnpm db:generate`                      | Generate a migration after changing `packages/db/src/schema`                                                                           |
| `pnpm db:studio`                        | Drizzle Studio                                                                                                                         |
| `node scripts/smoke/shop.mjs <eventId>` | End-to-end check of locking, cart, tariffs, realtime against running servers                                                           |
| `scripts/load/run.ps1 -Vus 1200`        | Load test in an isolated stack, see [docs/operations/LOAD-TEST.md](docs/operations/LOAD-TEST.md)                                       |

Health endpoints: `GET /api/health?probe=live` (liveness), `GET /api/health` (readiness:
PostgreSQL, Redis, live workers), worker `:8081/healthz`, realtime `:3001/healthz`.

</details>

## Project status

TIX is **feature-complete and in beta**: all modules are built, covered by unit, integration and
browser end-to-end tests and load-tested. Every release publishes signed container images, the
signed Android APK, `docker-compose.yml`, `env.example` and checksums
([verification](docs/operations/RELEASES.md)).

Not yet field-tested against real accounts – implemented and tested against simulations, feedback
welcome:

- FinTS with a real bank account and its TAN procedure, and the finAPI live service
- PayPal live payments
- Apple Wallet with a real Pass Type ID certificate and Google Wallet with a real issuer account

The stable `1.0.0` follows once these checks are done. What changed in each release:
[CHANGELOG.md](CHANGELOG.md).

## Contributing and security

Bug reports and ideas are welcome – see [CONTRIBUTING.md](.github/CONTRIBUTING.md). Please report
vulnerabilities privately as described in [SECURITY.md](.github/SECURITY.md).

## Licence

Copyright (C) 2026 TIX Platform contributors

Free software under the [GNU Affero General Public License v3.0 only](LICENSE) (AGPL-3.0-only).
The licence text is binding; in plain words:

| ✔ Allowed, free of charge                                                                           | ☐ Your obligations                                                                                                                                                                                  |
| --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Using TIX for any purpose, including commercially – for your own events or as a service for others. | Keep the copyright and licence notices and pass the licence on with every copy.                                                                                                                     |
| Self-hosting it, or having a contractor install, host or customise it.                              | If you distribute TIX (modified or not, e.g. as images or the app), provide the complete source code under the AGPL-3.0.                                                                            |
| Modifying the code and sharing your changes.                                                        | If you run a **modified** version as a network service (e.g. your ticket shop), offer its complete source code to its users under the AGPL-3.0 – for example with a link in the shop footer (§ 13). |
|                                                                                                     | No warranty and no liability, as far as the law allows.                                                                                                                                             |

The admin account menu, the check-in app's settings and a "Powered by TIX Platform" line in the
shop footer (always shown) link to the source code of the repository the release was built from.
If you run a modified version, point the update repository (Settings → General) at your public
fork – the footer link then leads your shop's visitors to it.
