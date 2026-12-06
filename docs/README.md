# Documentation

**English** | [Deutsch](README.de.md)

Every document exists in English (`NAME.md`) and German (`NAME.de.md`) side by side. Start with the
[project README](../README.md) for an overview.

## Running an installation (`operations/`)

| Document             | Content                                                                         | Languages                                                                              |
| -------------------- | ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Install              | Install TIX on a Linux server step by step, HTTPS variants, troubleshooting     | [EN](operations/INSTALL.md) · [DE](operations/INSTALL.de.md)                           |
| Migrate single image | Move an installation from the three-image layout to the single `tix` image      | [EN](operations/MIGRATE-SINGLE-IMAGE.md) · [DE](operations/MIGRATE-SINGLE-IMAGE.de.md) |
| Backup               | What a backup contains, schedule, external S3 target, restore                   | [EN](operations/BACKUP.md) · [DE](operations/BACKUP.de.md)                             |
| Storage              | File storage drivers (filesystem or S3), layout, switching                      | [EN](operations/STORAGE.md) · [DE](operations/STORAGE.de.md)                           |
| Releases             | Version scheme, channels (`next`, `stable`), verifying downloads, updates       | [EN](operations/RELEASES.md) · [DE](operations/RELEASES.de.md)                         |
| Admin security       | Admin sign-in: passkeys, two-factor authentication, roles                       | [EN](operations/ADMIN-SECURITY.md) · [DE](operations/ADMIN-SECURITY.de.md)             |
| Load test            | How the load test works and how to run it (journey test, load test mode, stack) | [EN](operations/LOAD-TEST.md) · [DE](operations/LOAD-TEST.de.md)                       |
| Public demo          | Public demo server with automatic reset (Oracle Cloud Always Free), demo mode   | [EN](operations/DEMO.md) · [DE](operations/DEMO.de.md)                                 |

## Using the platform (`guides/`)

| Document              | Content                                                                                   | Languages                                                                        |
| --------------------- | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| First steps           | From a fresh installation to the first published event                                    | [EN](guides/FIRST-STEPS.md) · [DE](guides/FIRST-STEPS.de.md)                     |
| Seating plans         | Venue editor, wheelchair and companion seats, blocking, export/import, admission events   | [EN](guides/SEATING-PLANS.md) · [DE](guides/SEATING-PLANS.de.md)                 |
| 3D seat view          | Hall and chair models (GLB), calibration, stairs, 3D objects, stage lights, export/import | [EN](guides/SEAT-VIEW-3D.md) · [DE](guides/SEAT-VIEW-3D.de.md)                   |
| Sales                 | Waiting room, access codes, order limits, discount codes, waiting list, cart timer        | [EN](guides/SALES.md) · [DE](guides/SALES.de.md)                                 |
| Payments              | PayPal, bank transfer, bank reconciliation, clarification cases, dunning, refunds         | [EN](guides/PAYMENTS.md) · [DE](guides/PAYMENTS.de.md)                           |
| Tickets and e-mails   | Ticket designer, Apple/Google Wallet, e-mail templates, ticket self-service               | [EN](guides/TICKETS-AND-EMAILS.md) · [DE](guides/TICKETS-AND-EMAILS.de.md)       |
| Orders and box office | Order management, cancellation and refunds, seat and tariff changes, box office, GDPR     | [EN](guides/ORDERS-AND-BOX-OFFICE.md) · [DE](guides/ORDERS-AND-BOX-OFFICE.de.md) |
| Check-in              | Check-in app for door staff: pairing, offline, scan results, LAN master                   | [EN](guides/CHECK-IN.md) · [DE](guides/CHECK-IN.de.md)                           |
| Accounting            | Accounting export (DATEV, CSV) and bookkeeping rules                                      | [EN](guides/ACCOUNTING.md) · [DE](guides/ACCOUNTING.de.md)                       |
| Event transfer        | Event export / import and replacing the seat plan of a draft                              | [EN](guides/EVENT-TRANSFER.md) · [DE](guides/EVENT-TRANSFER.de.md)               |

## Reference for developers and integrators (`reference/`)

| Document     | Content                                                    | Languages                                                            |
| ------------ | ---------------------------------------------------------- | -------------------------------------------------------------------- |
| Architecture | Monorepo layout, services, design decisions                | [EN](reference/ARCHITECTURE.md) · [DE](reference/ARCHITECTURE.de.md) |
| Database     | PostgreSQL schema, states, constraints                     | [EN](reference/DATABASE.md) · [DE](reference/DATABASE.de.md)         |
| Redis        | Redis keys, Lua scripts for seat locks, queue, rate limits | [EN](reference/REDIS.md) · [DE](reference/REDIS.de.md)               |
| Tickets      | Ticket QR format, Ed25519 signatures, test vector          | [EN](reference/TICKETS.md) · [DE](reference/TICKETS.de.md)           |
| Scanner API  | Check-in device API, pairing, sync rules                   | [EN](reference/SCANNER.md) · [DE](reference/SCANNER.de.md)           |
| LAN sync     | LAN master protocol of the check-in app                    | [EN](reference/LAN.md) · [DE](reference/LAN.de.md)                   |

## Elsewhere in the repository

| Document        | Content                                              | Languages                                                              |
| --------------- | ---------------------------------------------------- | ---------------------------------------------------------------------- |
| Check-in app    | Android app: build, architecture, publishing updates | [EN](../apps/android/README.md) · [DE](../apps/android/README.de.md)   |
| Deploy bundle   | README shipped in the release deploy bundle          | [EN](../docker/deploy/README.md) · [DE](../docker/deploy/README.de.md) |
| Contributing    | How to contribute                                    | [EN](../.github/CONTRIBUTING.md) · [DE](../.github/CONTRIBUTING.de.md) |
| Security policy | Supported versions, reporting vulnerabilities        | [EN](../.github/SECURITY.md) · [DE](../.github/SECURITY.de.md)         |
| Changelog       | Changes per release                                  | [EN](../CHANGELOG.md)                                                  |
