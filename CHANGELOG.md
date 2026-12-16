# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html). While the major version is
`0` the project is in initial development: every `0.x` release is published as a GitHub pre-release,
`0.Y.0` may contain breaking changes, and the `stable` / `latest` image tags start with `1.0.0`.
Pre-release tags (`alpha.N`, `beta.N`, `rc.N`) remain available. See
[docs/operations/RELEASES.md](docs/operations/RELEASES.md).

## [Unreleased]

## [0.1.0] - 2026-12-16

First release of TIX. It is feature-complete, covered by unit, integration
and browser end-to-end tests and load-tested, but not yet field-tested against real bank, PayPal
live and wallet accounts. Database migration `0000_init` creates the complete schema.

### Added

**Shop and seating plans**

- Public shop with event pages (block designer, subtitle, venue and map link, share button, calendar
  links, structured data for search engines), start page builder or custom HTML, light / dark / system
  theme, logo, colours, sponsors, header and footer, cookie notice, English and German UI.
- Zoomable seating plan with live seat updates for all visitors (Socket.io gateway), keyboard
  operation and a list view; seat selection with atomic Redis locks, orphan-seat rule,
  best-available booking (per category), wheelchair spaces with companion seats and blocked seats.
- **3D seat view**: hall model, chair model, stairs and 3D objects (glTF), view from the selected seat
  or a walk through the whole hall on desktop and phone, stage light effects, base brightness, sounds
  on click; plan export / import carries the models.
- **Admission events** without a seating plan (contingents), venue optional.
- One cart across several events, tariffs (reduced, child, ...) chosen per seat, price matrix per
  category and tariff, fees and tax rates (global and per event), discount codes, waiting list for
  sold-out events, guest checkout or optional customer accounts, cart timer with "Keep my seats".
- Virtual waiting room: automatic above a threshold, scheduled with a pre-registration lobby (first
  come or lottery), by access code; live position and announcements. Access codes and order limits
  per order, category, tariff, code and e-mail.

**Payments and bank reconciliation**

- PayPal (Orders API v2) with verified webhooks, reconciliation of abandoned orders and automatic
  refunds.
- Bank transfer with a check-digit payment reference, reminders and optional automatic cancellation.
- Bank statements via FinTS 3.0, finAPI (PSD2), file import (camt.052 / 053 / 054, MT940 / MT942, CSV,
  ZIP) or an IMAP mailbox; fuzzy matching of payment references and amounts, review queue for unclear
  payments, reversal of wrong allocations.
- Gapless, immutable invoices (GoBD), credit notes, accounting export as DATEV batch and CSV.

**Tickets, wallet and e-mail**

- Tickets with Ed25519-signed QR codes (per-event keys), one PDF per order, visual ticket designer
  with live preview, optional Apple Wallet and Google Wallet passes.
- E-mail templates with a rich-text and HTML editor, placeholders, preview, test mail and per-event
  overrides; transactional outbox and queue-based delivery with SMTP settings.
- Ticket self-service: change the name on a ticket or pass it on.

**Admin portal and box office**

- Dashboard with live telemetry, statistics, system page and admin warning e-mails.
- Order management: resend, change seats, tariff upgrades with additional payment, cancel and refund
  (credit notes, open-refund to-do for bank transfers), notes, GDPR export and erasure.
- Box office with cash, card and complimentary tickets and cash-up; test purchases for super admins.
- Event duplication, event and seating plan export / import, symbol library, media library
  (AVIF / WebP variants), roles (super admin, event manager, finance, door staff), passkeys and
  two-factor authentication, audit log.
- Scheduled backups of database and files with optional external S3 target and restore from the
  admin, maintenance mode, update notice.

**Check-in**

- Scanner API with device pairing (QR code or code), revocable devices, sync cursors and a documented
  contract.
- Native Android check-in app (Android 8+): continuous camera scanning with full-screen green /
  yellow / red results, offline signature verification, manual search, check-out and re-entry, LAN
  master mode for several doors, in-app updates from GitHub Releases or the own server.

**Operations and security**

- One `tix` container image (shop, admin, realtime gateway, worker) plus PostgreSQL and Redis; two
  files to deploy (`docker-compose.yml`, `env.example`) and `tix-update.sh` for updates with a
  pre-update backup.
- Content Security Policy with nonces, HSTS, rate limits, SSRF guards, encrypted secrets, health and
  metrics endpoints, structured logging.
- Release pipeline: multi-arch images (amd64, arm64) signed with cosign, SBOM and provenance,
  attestations for APK and deploy bundle, signed APK, Trivy scan, moving channel tags (`next`, `0.Y`,
  stage tags; `stable` / `latest` from `1.0.0`).
- Documentation in English and German: install guide, operations, guides, references; public demo
  mode with automatic reset.

[Unreleased]: https://github.com/Renthner/tix-platform/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/Renthner/tix-platform/releases/tag/v0.1.0
