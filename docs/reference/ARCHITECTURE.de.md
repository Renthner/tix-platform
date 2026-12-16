# Architektur

[English](ARCHITECTURE.md) | **Deutsch**

## Aufbau des Monorepos

```text
apps/
  web/        Next.js 16 (App Router, next-intl) – Shop, Admin-Bereich, Route-Handler
  realtime/   Socket.io-Gateway – Live-Sitzplatz-Deltas, Warteraum-Updates (zustandslos, skalierbar)
  worker/     BullMQ-Jobs + Schleifen mit Leader-Election (Lock-Sweeper, Warteraum-Ticker)
  android/    Offline-fähige Check-in-App (Kotlin)
  e2e/        Playwright-Browsertests
packages/
  shared/     Isomorph: Enums, Zod-Schemas, Settings-Registry, Sitzplanregeln, Preise, Geometrie
  db/         Drizzle-Schema, Migrationen, Client, Transaktions-Helfer, Seed & CLIs
  redis/      Verbindungsrollen, Key-Schema, Lua-Engines (Sitzplatz-Locks, Warteraum, Rate-Limit)
  core/       Serverseitige Domain-Services für web/worker: Warenkorb, Warteraum, Sitzplan
              speichern/klonen, Inventar-Spiegel, öffentlicher Sitzplan-Cache, Realtime-Publishing,
              Checkout/Bestellungen/Zahlungen (PayPal), Mahnwesen, Banking, E-Mail, Rechnungen,
              Tickets, Scanner, Backups
  tsconfig/   Gemeinsame TypeScript-Basiskonfigurationen
docker/       Supervisor und eingebauter Proxy des Einzel-Images, Redis-Dev-Konfiguration, Dev-MinIO-Bootstrap
scripts/      E2E- und Lasttest-Runner, Release-Werkzeuge, Smoke-Tests, Test-Helfer
```

Interne Pakete werden als TypeScript-Quelltext eingebunden (`exports` → `src/*.ts`): Next.js
transpiliert sie (`transpilePackages`), Worker und Realtime-Gateway bündelt esbuild zu
eigenständigen ESM-Dateien, deshalb brauchen die Runtime-Images keine Workspace-`node_modules`.

## Laufzeit-Topologie (`docker/deploy/docker-compose.yml`)

Drei Services. Die Anwendung ist **ein Image** (`ghcr.io/<owner>/tix`, docker/Dockerfile Target `app`):

| Service    | Image                | Aufgabe                                                                     |
| ---------- | -------------------- | --------------------------------------------------------------------------- |
| `tix`      | `tix`                | Supervisor + web + realtime + worker in einem Container (siehe unten)       |
| `postgres` | `postgres:18-alpine` | Primärer Datenspeicher (ACID-Bestellungen, Rechnungen)                      |
| `redis`    | `redis:8.10-alpine`  | Sitzplatz-Locks, Warteraum, Rate-Limits, BullMQ, Pub/Sub. `noeviction`, AOF |

Im `tix`-Container startet der Supervisor (`docker/supervisor`) als getrennte Node-Prozesse:

| Prozess    | Aufgabe                                                                                                    |
| ---------- | ---------------------------------------------------------------------------------------------------------- |
| supervisor | PID 1 unter tini: liest die Umgebung einmal ein, führt Migrationen + Seed aus, startet Kindprozesse neu    |
| proxy      | Der öffentliche HTTP-Eingang auf :8080: `/socket.io` → realtime, Rest → web; Regeln für die Client-Adresse |
| `web`      | Next.js standalone: Shop + Admin-Bereich + API (`TIX_WEB_PROCESSES` = mehrere Prozesse)                    |
| `realtime` | Socket.io-Gateway; Fan-out über Redis Pub/Sub, Delta-Bündelung alle 100 ms                                 |
| `worker`   | Hintergrund-Jobs, Lock-Sweeper + Warteraum-Ticker, Heartbeat                                               |

Der Web-Teil kann als mehrere Prozesse laufen (`TIX_WEB_PROCESSES`, 1-16 oder `auto`; Standard 1), jeder
ein eigenes verwaltetes Kind auf einem Loopback-Port (`TIX_WEB_PORT`, dann aufwärts unter Auslassung der
Realtime-/Worker-/öffentlichen Ports) mit eigenem Restart-Backoff. Der Proxy hält einen Upstream-Pool
(`docker/supervisor/pool.mjs`): die wenigsten laufenden Requests zuerst, bei Gleichstand Round-Robin; ein
Kind, das Verbindungen ablehnt, wird für 1-5 s übersprungen; GET/HEAD/OPTIONS-Requests ohne Body, die auf ein
totes Kind treffen, werden auf einem anderen wiederholt, Requests mit Body nie; die Seite „Starting“ erscheint
nur, wenn alle Kinder down sind. WebSocket-Upgrades gehen nur an realtime.
Nichts in der Anwendung setzt einen einzelnen Web-Prozess voraus: gemeinsamer Zustand liegt in Redis
(Sitzplatz-Locks, Warteschlange, Rate-Limits, Lasttest-Modus, Cache-Invalidierung über Pub/Sub), der
Next.js-Build ist in jedem Prozess identisch (kein ISR/Data-Cache und kein `next/image`; die
Server-Action-Keys stammen aus dem Build), und prozesslokale Caches sind kurzlebig oder werden über Redis
invalidiert. Prozesslokale Werte (System-Seite, Speicher und Uptime in `/api/metrics`) stammen vom Prozess,
der gerade antwortet. Das Datenbank-Pool-Budget (20) wird durch die Prozesszahl geteilt
(`docker/supervisor/sizing.mjs`).

TLS übernimmt der Reverse-Proxy des Betreibers (nicht Teil des Images); `TRUSTED_PROXIES` legt fest, welche
Gegenstellen dem eingebauten Proxy die Besucheradresse melden dürfen. Dateien liegen im Volume `tix-data`
(`STORAGE_DRIVER=fs`) oder in einem S3-kompatiblen Speicher ([STORAGE.md](../operations/STORAGE.md));
`TIX_ROLE` kann web / worker / realtime auf mehrere Container verteilen. Die Entwicklungsdatei
`docker-compose.yml` im Repository baut dasselbe Image aus dem Quelltext.

Sitzplatz-Locking, Warteraum und Realtime-Datenfluss: siehe [REDIS.de.md](REDIS.de.md).

## Ablauf eines Klicks auf einen Sitzplatz

1. Browser `POST /api/events/:id/seats` (Session-Cookie + QueuePassToken-Cookie).
2. Web prüft Pass und Rate-Limits, lädt den gecachten öffentlichen Sitzplan, stellt sicher, dass der
   Redis-Inventar-Spiegel aktuell ist, und führt das Lua-Skript `lockSeats` aus (alles oder nichts).
3. Web veröffentlicht `[seatId, 'L']` über Redis Pub/Sub; jede Realtime-Instanz sammelt Deltas 100 ms
   lang und schickt einen Frame an alle Browser, die die Veranstaltung beobachten.
4. Nicht übernommene Locks laufen ab (`PXAT` = Ablauf des Warenkorbs); der Sweeper des Workers meldet
   die Freigabe.
5. Beim Checkout hat der partielle Unique-Index in PostgreSQL das letzte Wort.

## Shop-Datencache

Vorverkaufs-Traffic (> 1.000 Käufer, die zu T-0 die Veranstaltungsseite öffnen) darf nicht zu
tausenden identischen Datenbankabfragen werden, während alles, was für einen Kauf zählt, live bleibt.
Zwei Ebenen helfen: Die **Daten** hinter den Shopseiten werden in jedem Web-Prozess gecacht (dieser
Abschnitt), und anonyme Besucher teilen sich zusätzlich für einige Sekunden gerendertes HTML (siehe
[Shop-Seitencache](#shop-seitencache)).

**Was gecacht wird** (`packages/core/src/shop-data.ts`, `seatmaps/public.ts`, `events.ts`):
Veranstaltung + Spielstätte + Titelbild + Infobox-Symbole nach Slug, die Veranstaltungsliste der
Startseite (mit „ab“-Preisen), Anzeigetexte und Durchsagen des Warteraums, der öffentliche Sitzplan
(Geometrie, Kategorien, Tarife, Preise) als versandfertiges JSON pro Sprache mit ETag, die Zeile des
Medienkatalogs und die Veranstaltungszeile für die Sitzplatz-/Warenkorb-API (`getEventCached`).
Einstellungen haben einen eigenen kleinen Cache (`settings.ts`), der ebenfalls Invalidierungen anderer
Instanzen folgt.

**Was nie gecacht wird:** Sitzplatzstatus und Zähler (Redis / Realtime), Warenkörbe,
Warteschlangenpositionen und Pässe, Kunden-/Admin-Sessions, Rate-Limits. Nichts Zeitabhängiges wird beim
Laden ausgewertet: Verkaufsstatus (`computeSaleState`), „Veranstaltung hat begonnen“ und das Ablaufen von
Durchsagen werden beim Rendern aus den gecachten Zeitstempeln entschieden; eine gecachte Liste verfällt
von selbst, wenn ihre erste Veranstaltung beginnt.

**Mechanismus** (`packages/core/src/cache/`): prozessinterner LRU (`TagCache`) mit Single-Flight-Laden,
Tags, einer Sicherheits-TTL (60 s; 10 s für die Veranstaltungszeile der Sitzplatz-API) und Redis Pub/Sub
für die instanzübergreifende Invalidierung (Kanal `<prefix>:ch:cache`; Einstellungen nutzen
`<prefix>:ch:config`). `invalidateShopCache(ctx, tags)` entfernt lokal sofort und veröffentlicht; jede
Web-Instanz und der Worker abonnieren (`startShopCacheSync`). Ein Ladevorgang, während dessen einer seiner
Tags invalidiert wurde, wird nie gespeichert. Solange das Abonnement nicht steht, leben Einträge nur 2 s
(gleichzeitige Fehlzugriffe teilen sich trotzdem einen Ladevorgang, es gibt also keinen Ansturm), und
jedes (erneute) Abonnieren leert den Cache, sodass eine verpasste Nachricht nie unbemerkt bleibt.
Prozesse ohne Abonnement (CLI, Tests) begrenzen die TTL auf 3 s. Next.js `use cache` wird nicht
verwendet: Sein Standard-Handler ist prozesslokal und kann nicht über Replikate hinweg invalidiert werden.

**Tags:** `event:<id>` (eine Veranstaltung: Zeile, Kategorien, Tarife, Matrix, Plan, Infoboxen),
`events` (Katalog: Slugs, Status, Reihenfolge, Sichtbarkeit, Liste), `venues`, `media`, `symbols`,
`queue`. `eventTags(id)` = `events` + `event:<id>` ist nach jeder Änderung an einer Veranstaltung die
sichere Wahl.

**Regeln für neue Funktionen**

1. Gecachte Daten müssen für jeden Besucher identisch sein und dürfen weder Live-Zustand noch die
   aktuelle Uhrzeit enthalten.
2. Jeder Codepfad, der gecachte Daten ändert, ruft `invalidateShopCache` auf (oder im Web-Admin
   `refreshShop` aus `server/admin/shop-refresh.ts`), und zwar **nach** dem Commit seiner Transaktion –
   nie darin, sonst kann eine andere Instanz die alte Zeile neu laden und cachen.
3. Invalidiere bevorzugt in der Core-Funktion, die schreibt (deckt jeden Aufrufer ab, auch den
   Worker); Admin-Server-Actions, die direkt schreiben, rufen `refreshShop(eventTags(eventId))` auf.
   **Preise sind die Ausnahme von „invalidieren nach dem Commit“:** Die Cache-Keys des öffentlichen
   Plans enthalten `seat_maps.version` und `events.public_map_generation` (von Datenbank-Triggern auf
   Kategorien, Tarifen, der Preismatrix und der Währung in der Transaktion des Schreibers hochgezählt),
   und jeder Geldpfad (Warenkorb, Angebot, Checkout, Abendkasse) liest diesen Stempel aus der Datenbank
   (`getPublicSeatMap(..., { fresh: true })`). Nach einem Commit wird deshalb nie ein veralteter
   Snapshot nachgeschlagen, egal was mit der Invalidierung passiert.
4. Neues gecachtes Lesemodell = neuer Loader in `shop-data.ts` mit Tags; ergänze die passende
   Invalidierung bei jedem Schreiber der gelesenen Tabellen (`grep` nach `.update(<table>)`).
5. Eine Backup-Wiederherstellung leert alles (`invalidateShopCache(ctx, 'all')`).

Die System-Seite im Admin-Bereich und `/api/metrics` zeigen Hit-/Miss-/Bypass-Zähler des antwortenden
Prozesses (`tix_shop_cache_*`). Der Sitzplan-Endpunkt antwortet mit `Cache-Control: no-cache` und einem
starken ETag: Browser prüfen bei jedem Laden neu (304 ohne Body), sodass ein Browser-Cache nie eine
Preisänderung verdeckt. Messungen: [LOAD-TEST.de.md](../operations/LOAD-TEST.de.md#daten-cache-der-shopseiten).

## Shop-Seitencache

Zu Beginn eines Vorverkaufs rendern hunderte Besucher innerhalb einer Sekunde dieselbe
Veranstaltungsseite, und jedes Rendern ist CPU-gebundenes SSR. Der Proxy
(`apps/web/src/server/page-cache-proxy.ts`, Logik in `page-cache.ts`) hält deshalb für **anonyme**
Besucher der Startseite und der öffentlichen Veranstaltungsseiten einen HTML-Mikrocache für ganze
Seiten: ein Rendering pro Web-Prozess und Key, für einige Sekunden geteilt, mit Single-Flight-Befüllung
(gleichzeitige Fehlzugriffe warten auf ein internes Rendering).

- **Lebensdauer:** `TIX_PAGE_CACHE_TTL_MS` (Standard 5000, höchstens 60000, `0` = aus; unter
  `next dev` aus), Speicherbudget `TIX_PAGE_CACHE_MAX_MB` (Standard 32) pro Prozess.
- **Nonce:** Zwei anonyme Renderings unterscheiden sich nur durch die CSP-Nonce. Der gespeicherte Body
  wird deshalb an seiner Nonce aufgeteilt und mit der Nonce des Requests, an den er ausgeliefert wird,
  wieder zusammengesetzt. CSP und die übrigen requestbezogenen Header werden bei jedem Hit neu gesetzt.
- **Key:** Host sowie weitergeleiteter Host / Protokoll, Sprache, Standardsprache, Pfad, Theme-Cookie und
  Cookie-Hinweis-Cookie. **Umgangen** wird der Cache für angemeldete Besucher (Admin- oder Kunden-Cookies),
  Bots, Requests mit Query-String, RSC-/Router-Requests und HEAD.
- **Aktualität:** Einträge verfallen mit jeder Invalidierung des Shop-Datencaches und jeder Änderung an
  den Einstellungen, werden nie gespeichert, solange das Invalidierungs-Abonnement nicht bestätigt ist,
  überleben nie die nächste Verkaufsstatus-Grenze einer Veranstaltung auf der Seite (eine Seite, die
  keine meldet, wird nicht gespeichert), und Renderings mit einer Fehler-Boundary werden nie gespeichert.
- Jede infrage kommende Antwort trägt `X-Tix-Page-Cache: hit | miss | bypass`; `/api/metrics` exportiert
  die Zähler des antwortenden Prozesses. Sitzplatzstatus, Warenkörbe und Warteschlangenpositionen sind
  nie Teil des HTML-Snapshots – der Browser lädt sie live.

## Hintergrund-Jobs

Der Worker betreibt BullMQ-Queues (`QUEUE_NAMES` in `packages/redis/src/queues.ts`) und zwei Schleifen
mit Leader-Election, die jede Sekunde laufen (`apps/worker/src/loops.ts`: Sitzplatz-Lock-Sweeper und
Warteraum-Ticker). Wiederkehrende Jobs sind BullMQ-Job-Scheduler, die beim Start registriert werden.

| Queue         | Jobs                                                                                                  |
| ------------- | ----------------------------------------------------------------------------------------------------- |
| `maintenance` | Bereinigung abgelaufener Sessions, Tokens und Kopplungscodes                                          |
| `seat-locks`  | Verzögerter Neuaufbau des Redis-Inventar-Spiegels einer Veranstaltung nach Plan-/Kontingent-Speichern |
| `bank-sync`   | Abruf über FinTS / finAPI / IMAP und Import von Kontoauszügen                                         |
| `dunning`     | Vorkasse-Erinnerungen und Auto-Storno, Ablauf abgebrochener PayPal-Bestellungen (alle 5 Minuten)      |
| `documents`   | `order-paid` (Rechnung, Tickets, E-Mail), Ticket-PDFs, Wallet-Pässe, Ticket-Backfill                  |
| `email`       | Versand transaktionaler E-Mails und Outbox-Sweeper                                                    |
| `refunds`     | PayPal-Erstattungen und Sweeper für hängengebliebene                                                  |
| `backups`     | Geplante Backups, Prüfung, Wiederherstellung                                                          |
| `privacy`     | DSGVO-Aufbewahrung (Bereinigung des E-Mail-Protokolls, Löschung abgelaufener Bestelldaten)            |
| `media`       | AVIF-/WebP-Varianten hochgeladener Bilder (Backfill alle 10 Minuten)                                  |
| `alerts`      | Auswertung der Admin-Warn-E-Mails                                                                     |
| `waitlist`    | Verfügbarkeitsprüfungen und Benachrichtigungen der Warteliste                                         |

## Checkout, Bestellungen & Zahlungen

```text
cart (Redis locks) ──"Proceed to checkout"──▶ +payment grace once (two-stage TTL)
   │
   └─"Place binding order" (POST /api/checkout)
        quote per payment method (tariffs, fees, VAT) – rejected if the total changed
        re-checks: sale state, held locks, orphan / companion rules, companion seat bought
        alone → wheelchair space must be SOLD to the same e-mail, per-customer limit,
        access-code quota (row locks on customer + code)
        ┌ one transaction: customer upsert (lower(email)), gapless order number, items
        │ (partial unique index), fees, GA capacity, history, outbox e-mail
        └ after commit: Redis "taken" = R, locks removed, GA holds committed, cart cleared
   ├─ BANK_TRANSFER → AWAITING_PAYMENT: reference PREFIX-YYYY-NNNNNN-C (Luhn), due date
   │    (business days, regional holidays), reminder + auto-cancel dates, order page shows
   │    bank details; bank sync / manual entry → recordPayment
   └─ PAYPAL → PENDING: order page → PayPal Orders v2 (server-side redirect flow)
        → /api/paypal/return captures → recordPayment; webhooks (signature verified via
        PayPal's API, idempotent inbox `webhook_events`) cover buyers who never return

recordPayment: fully paid → PAID, items CONFIRMED, Redis "taken" = S, `documents` job
`order-paid` (invoice PDF + payment confirmation e-mail).
Dunning job (`dunning` queue, every 5 min): one reminder, auto-cancel overdue Vorkasse orders
unless "keep reserved" or partially paid, expire abandoned PayPal orders after asking PayPal
(approved → captured; money arriving for an expired order is refunded automatically).
```

Kurz zum Diagramm: Beim Wechsel zur Kasse wird der Warenkorb einmal um die Zahlungs-Kulanzzeit
verlängert. „Zahlungspflichtig bestellen“ prüft Preise und Regeln erneut und legt die Bestellung in
einer Transaktion an. Vorkasse erhält einen Verwendungszweck mit Luhn-Prüfziffer und Fälligkeit in
Werktagen, PayPal läuft als serverseitiger Redirect-Flow mit Capture bei der Rückkehr und verifizierten
Webhooks. `recordPayment` setzt eine voll bezahlte Bestellung auf PAID und stößt Rechnung und
Bestätigungsmail an; der Mahnlauf erinnert, storniert überfällige Vorkasse-Bestellungen und klärt
abgebrochene PayPal-Bestellungen direkt mit PayPal.

Bestell-E-Mails nutzen eine transaktionale Outbox: Die Zeile in `email_messages` wird in derselben
Transaktion wie die Statusänderung geschrieben, der BullMQ-Job nach dem Commit eingereiht, und der Worker
reiht gespeicherte, aber nicht versendete Nachrichten erneut ein.

## Testbestellungen

Ein angemeldeter **SUPER_ADMIN** (und nur diese Rolle; die Rolle wird bei jedem Request aus der Datenbank
gelesen, und die Einrichtung der Zwei-Faktor-Anmeldung muss abgeschlossen sein) darf Testkäufe machen.
Core bleibt unabhängig von der Authentifizierung: Die Web-Schicht leitet einen `ShopActor` ab
(`apps/web/src/server/shop-actor.ts`) und übergibt ihn an `requireShopAccess`, `enterShop`, `queueStatus`
und `placeOrder`; der Verkaufsstatus für diesen Akteur ist `shopSaleState`
(`packages/core/src/shop-actor.ts`), `computeSaleState` selbst bleibt unverändert (es steuert auch den
Warteraum-Ticker, Badges und strukturierte Daten).

- **Entwürfe** (`status = DRAFT`) existieren nur für Super-Admins: Die Veranstaltungsseite lädt sie mit
  `getDraftEventBySlug` – nie über den öffentlichen Shop-Cache –, und jede Route `/api/events/<id>/…`
  antwortet allen anderen mit 404 (`loadShopEvent`). Antworten zu Entwürfen sind `private, no-store`, die
  Seite ist `noindex` und hat keine strukturierten Daten; Entwürfe stehen weder in der Startseitenliste
  noch in der Sitemap.
- **Verkaufszeitraum**: Der Bypass ERWEITERT den Zugang immer nur. Wann immer Kunden kaufen könnten
  (`ON_SALE`), können es auch Super-Admins; zusätzlich kommen sie durch die geschlossenen Zeiträume – ein
  Entwurf, Vorverkauf, „noch nicht gestartet“, Pause und ein abgelaufenes Verkaufsende –, aber nur bis
  die Veranstaltung selbst beginnt (dann `ENDED`; Verkauf an der Tür ist Sache der Abendkasse).
  CANCELLED / ARCHIVED bleiben geschlossen. Bestelllimits bleiben unverändert.
- **Warteraum**: Super-Admins erhalten einen signierten Pass, dessen ID nie in Redis gespeichert wird,
  und `requireShopAccess` verzichtet für sie auf den Pass: kein Platz in der Warteschlange, kein Eintrag
  als aktiver Käufer. Das Staff-Cookie `tix_admin_queue_test` (gesetzt durch
  `POST /api/admin/queue-test`) schaltet den Bypass ab.
- **Testbestellungen**: `is_test` wird **beim Checkout** entschieden: Eine Bestellung, deren
  Veranstaltungen alle DRAFT sind, erhält `orders.is_test = true` und eine Nummer aus einem eigenen
  Nummernkreis (`TEST-<year>-<seq>`; der echte Bestell- und Rechnungsnummernkreis bleibt lückenlos, wenn
  Testbestellungen gelöscht werden). Das ändert sich danach nie: Wird eine PUBLISHED-Veranstaltung zurück
  auf DRAFT gesetzt, bleiben ihre bestehenden Bestellungen echt (berechnet, gezählt), und eine
  Testbestellung bleibt nach dem Veröffentlichen eine Testbestellung. Ein Warenkorb, der Entwürfe und
  veröffentlichte Veranstaltungen mischt, wird abgelehnt. Bestellungen für veröffentlichte
  Veranstaltungen außerhalb des Verkaufszeitraums sind normale Bestellungen. Der Checkout setzt außerdem
  `events.had_test_orders` (wird nie zurückgesetzt) in der Bestelltransaktion und lehnt ab, wenn die
  Veranstaltung nicht mehr DRAFT ist (dieses UPDATE serialisiert mit dem Veröffentlichen, siehe unten).
  Testbestellungen erhalten **keine Rechnung** (`issueInvoiceInTransaction` gibt null zurück – es wird
  keine Nummer aus dem GoBD-Nummernkreis verbraucht, auch nicht mit `force`), ein TEST-Wasserzeichen auf
  Ticket-PDFs, ein Betreff-Präfix `[TEST]` + Banner in jeder E-Mail (`renderEmail`) und **keine
  Wallet-Pässe** (Buttons und Links entfallen, `ensureApplePass` / `ensureGoogleSaveUrl` lehnen mit
  `WALLET_TEST_ORDER` ab). Sie sind von Statistiken, Dashboard-KPIs, Kundenhistorie und Umsatz
  ausgenommen. Zahlungen (PayPal wie konfiguriert – möglicherweise live –, Überweisung) funktionieren
  normal; das Geld ist echt.
- **Bankabgleich**: Testbestellungen werden nie als Kandidaten angeboten, und eine Überweisung mit dem
  exakten Verwendungszweck einer Testbestellung landet in der Prüfung (`ORDER_NOT_PAYABLE`,
  Kandidatengrund `TEST_ORDER`) und wird nie automatisch erfüllt. Eine manuelle Zuordnung braucht eine
  ausdrückliche Bestätigung (`confirmTestOrder`).
- **Geldregeln** (Buchhaltung). Eine Testbestellung, die **nie Geld erhalten hat**, wird vollständig
  gelöscht (`deleteTestOrder`, SUPER_ADMIN): Positionen, Tickets, Zahlungen, Anpassungen,
  E-Mail-Outbox-Zeilen, gespeicherte Ticket-PDFs, die Zugangscode-Einlösungen der Shop-Session
  (Code-Zähler werden gesenkt, Einmalcodes wieder nutzbar) und die Bestellung in den Prüfkandidaten
  jeder Banktransaktion; Sitzplätze und Stehplatzkapazität werden freigegeben, und ein Audit-Eintrag
  `order.test.delete` wird geschrieben. Offene PayPal-Versuche werden zuerst bei PayPal geprüft
  (`reconcilePayPalOrder`, außerhalb der Transaktion); ein Versuch, der offen bleibt, hält die Bestellung
  (`PAYMENT_OPEN`). Hatte die gelöschte Bestellung bereits Tickets, wird die **Sync-Epoche** des Scanners
  rotiert (`rotateSyncEpoch`): Der xid-Horizont-Feed kann keine Löschungen ausdrücken, und eine neue
  Epoche lässt jedes Gerät seine synchronisierten Tickets verwerfen und neu synchronisieren (nicht
  gesendete Scans bleiben). Testbestellungen ohne Tickets lassen die Epoche unverändert. Sobald echtes
  Geld **eingezogen** wurde (eine Zahlung mit `captured_at` oder eine Bankzuordnung – auch wenn
  inzwischen erstattet), ist die Bestellung ein Finanzbeleg und **kann nicht gelöscht werden**
  (`MONEY_CAPTURED`): `cancelAndHideTestOrder` storniert sie über den normalen Ablauf (PayPal wird
  automatisch erstattet, Überweisungen werden zu einer offenen Erstattung; keine Rechnung → keine
  Gutschrift) und blendet sie (`orders.test_hidden_at`) in der Standard-Bestellliste aus; über die Suche
  und den Testfilter bleibt sie auffindbar. Ihre Zahlungen, Erstattungen, Rückbuchungen und
  Abschreibungen bleiben im Buchhaltungsexport (CSV-Spalte `test` = `TEST`, DATEV-Buchungstext mit
  Präfix `TEST `, Beleg = Bestellnummer), nie mit einer Rechnungs- oder Gutschriftsnummer. Das
  Massenlöschen löscht die geldfreien Bestellungen und meldet die anderen als „nur stornieren“. Eine
  Testbestellung über mehrere Veranstaltungen wird vollständig gelöscht, einschließlich ihrer Positionen
  bei den anderen Entwurfs-Veranstaltungen.
- **Veröffentlichen** (`changeEventStatus`, der einzige Schreiber von `events.status`): Live-Schalten
  (DRAFT / ARCHIVED → PUBLISHED / POSTPONED) wird abgelehnt (`TEST_ORDERS_PRESENT`), solange eine
  Testbestellung der Veranstaltung existiert, die nicht storniert & ausgeblendet ist (stornierte &
  ausgeblendete sind wirkungslos: ungültige Tickets, freigegebene Plätze; sie bleiben für die
  Buchhaltung). Hatte die Veranstaltung jemals Testbestellungen (`had_test_orders`), werden alle ihre
  Signaturschlüssel widerrufen und in derselben Transaktion ein neuer erstellt – Scanner führen
  widerrufene Schlüssel ohne Schlüsselmaterial, sodass alte Test-QR-Codes nach dem nächsten
  Manifest-Sync ROT sind („ungültige Signatur“), auch offline. Abgelehnt
  (`TEST_KEY_ROTATION_REAL_TICKETS`), wenn echte Tickets existieren. Die Veranstaltungszeile wird
  `FOR UPDATE` gesperrt, das UPDATE von `had_test_orders` im Test-Checkout nimmt dieselbe Sperre.
- **Offener Punkt (nicht behoben)**: Das Realtime-Gateway hat keine Datenbank und tritt Socket-Räumen
  nur nach Veranstaltungs-ID bei. Ein Socket, der die ID einer DRAFT-Veranstaltung kennt, erhält deshalb
  deren Sitzplatz-Deltas (opake Sitzplatz-IDs und Lock-Zustände von Testkäufen; die ID ist nicht zu
  erraten und wird nur im Admin-Bereich angezeigt). Das abzusichern braucht den Veranstaltungsstatus an
  jeder der ~14 Aufrufstellen von `publishSeatDelta` (viele davon haben keine Veranstaltungszeile: Jobs,
  Fulfilment) plus einen Super-Admin-Claim im `rt`-Token – bisher gibt es dafür keinen günstigen,
  veraltungssicheren Weg.
- Laufende Ticket-PDF-Jobs überspringen gelöschte Bestellungen und hinterlassen nie ein Objekt.

## Internationalisierung

`next-intl` mit Englisch als Standard (ohne URL-Präfix) und Deutsch unter `/de`. Die Texte liegen in
`apps/web/messages/<locale>/<namespace>.json`; `pnpm --filter @tix/web test` prüft, dass alle Sprachen
identische Keys und ICU-Platzhalter haben. Eine Sprache hinzufügen = neuer Nachrichtenordner + Eintrag
in `SUPPORTED_LOCALES` (`packages/shared/src/i18n.ts`).

## Security-Header

- **CSP** (`apps/web/src/server/csp.ts`, pro Request in `proxy.ts` gesetzt, sodass auch Treffer des
  Seitencaches sie bekommen): Nonce pro Request + `'strict-dynamic'` + `'report-sample'` für Skripte;
  `img-src` und `media-src` erlauben `'self'` und `https:` – der Sanitizer der eigenen Startseite
  (`packages/core/src/custom-html.ts`) erlaubt genau relative und https-Medien-URLs (`http://` wird
  hochgestuft); `upgrade-insecure-requests` und die Reporting API nur bei Auslieferung über https
  (`APP_URL` https oder `X-Forwarded-Proto: https`, dieselbe Regel wie für Cookies). Die statischen
  Begleit-Header (HSTS ohne Preload, nosniff, Frame-Options, COOP, Referrer- und Permissions-Policy)
  stehen in `apps/web/next.config.ts`.
- **Reporting:** `report-uri /api/csp-report` immer; über https zusätzlich
  `Reporting-Endpoints: csp="/api/csp-report"` + `report-to csp` (Chromium nutzt die Reporting API nur in
  sicheren Kontexten und ignoriert dann `report-uri`). Die Route (`app/api/csp-report`) braucht keine
  Authentifizierung, ist auf 16 KB pro Body und 60 Bodies pro Client-Adresse und Minute begrenzt,
  reduziert jeden Bericht auf das Nötigste (`lib/csp-report.ts`: Direktive, blockierter Ursprung oder
  Schlüsselwort, Dokument-/Quellpfad ohne Query und mit maskierten ID-artigen Segmenten, Sample mit 40
  Zeichen – nie die Policy, den Referrer, den User-Agent oder ein Trusted-Types-Sample) und protokolliert
  ihn über pino, dedupliziert pro 10 Minuten und begrenzt auf 30 Zeilen pro Minute und Prozess. Es wird
  nichts gespeichert.
- **Trusted Types** sind nicht aktiviert, nicht einmal im Report-only-Modus: Ein Versuch
  (`require-trusted-types-for 'script'` report-only) meldete auf jeder Seite einen `trusted-types-sink`
  aus den eigenen Client-Chunks von Next.js; bis es eine benannte Policy gibt, würde das nur Rauschen
  erzeugen.
- **Cookies** erhalten `Secure`, wenn die App über https ausgeliefert wird: `APP_URL` ist https oder der
  `X-Forwarded-Proto` des Requests ist https (der eingebaute Proxy überschreibt diesen Header und reicht
  https nur von `TRUSTED_PROXIES` durch; `apps/web/src/lib/secure-cookies.ts`). Vom Client geschriebene
  Cookies folgen dem Protokoll der Seite. Installationen mit reinem http funktionieren ohne das Flag.
- **Abmelden** sendet `Clear-Site-Data: "cache"` (`lib/clear-site-data.ts`): Die Abmelde-Action setzt
  ein kurzlebiges Flag-Cookie, die nächste Seite schickt einen POST an
  `/api/session/clear-site-data`, das mit dem Header antwortet. Nicht `"cookies"` (würde die
  Warenkorb-Session, die andere unabhängige Anmeldung und die Präferenzen für die gesamte registrierbare
  Domain beenden) und nicht `"storage"` (keine personenbezogenen Daten im Web Storage; es würde eine
  Barrierefreiheits-Präferenz und offene Abendkassen-Tab-IDs verwerfen).
- **Rich Text** (Beschreibungen, Infoboxen, Footer, Startseiten-Text) und das **eigene
  Startseiten-HTML** werden beim Speichern und erneut beim Rendern bereinigt. Eigene `<style>`-Blöcke
  werden beim Bereinigen auf `.tix-start-custom` begrenzt, indem jedem Selektor ein Präfix vorangestellt
  wird (`@scope (…)` ist noch nicht „Baseline widely available“). Im Zweifel wird verworfen: Selektoren,
  die aus dem Block herausschauen könnten (`:has()`, `:root`/`html`/`body` darin, Kombinatoren innerhalb
  funktionaler Pseudoklassen, `of` in `:nth-*`, Geschwister-Kombinatoren nach dem Block, Escapes, `&`),
  verlieren ihre Regel, verschachtelte Regeln werden verworfen, Kommentare entfernt, und ein Stylesheet
  mit skriptartigem CSS an irgendeiner Stelle wird als Ganzes verworfen – das serialisierte CSS wird nie
  als Text bearbeitet. Eigene `@keyframes`- und `@font-face`-Namen bekommen einen Namensraum
  (`tix-start-…`, Verwendungen werden umgeschrieben), At-Regeln außerhalb einer Allowlist werden
  verworfen. Der Block sitzt in einem isolierten Rahmen mit Layout- und Paint-Containment.

## Wichtige Entscheidungen

| Entscheidung                                      | Begründung                                                                                                                                                                                                                                     |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Drizzle ORM** (nicht Prisma)                    | Partielle Unique-Indizes, CHECK-Constraints, zusammengesetzte FKs, `NULLS NOT DISTINCT` und Ausdrucks-Indizes sind vollwertig unterstützt – der Schutz vor Doppelbuchungen lebt im Schema. Kein Query-Engine-Binary.                           |
| **PostgreSQL 18**                                 | Natives `uuidv7()`, Daten-Checksummen standardmäßig                                                                                                                                                                                            |
| **Sitzplan-Kopie pro Veranstaltung**              | Der Saalplan der Spielstätte wird pro Veranstaltung kopiert; die Kopie bleibt bearbeitbar (z. B. Plätze für eine Kamera entfernen), ohne die Vorlage oder andere Veranstaltungen zu berühren. Plätze mit Bestellhistorie werden weich entfernt |
| **Bestellungen über mehrere Veranstaltungen**     | Der Warenkorb umfasst mehrere Veranstaltungen; die Veranstaltung steht an jeder Bestellposition. Tarife werden pro Platz im Warenkorb gewählt; Ermäßigungen werden am Einlass geprüft, nicht online                                            |
| **Gastbestellung + optionale Konten**             | Ein Kundendatensatz pro E-Mail; die Registrierung ergänzt ein Passwort. Bestellungen werden erst nach der E-Mail-Bestätigung angezeigt                                                                                                         |
| **Globale Gebühren, pro Veranstaltung anpassbar** | Globale Gebühren PER_TICKET / PER_EVENT / PER_ORDER; Veranstaltungen überschreiben oder erlassen sie einzeln                                                                                                                                   |
| **Zweistufiger Sitzplatzschutz**                  | Redis-Lua-Locks für schnelle UX (unter 1 ms, TTL) + partieller Unique-Index in PostgreSQL als letzte Instanz                                                                                                                                   |
| **Redis-Hash-Tags `{ev:<id>}`**                   | Alle Keys einer Veranstaltung teilen sich einen Slot; die Skripte der Sitzplatz-Engine greifen zusätzlich auf das globale Set `locks:events` zu, deshalb ist **ein Single-Node-Redis Pflicht** (ein Cluster scheitert mit `CROSSSLOT`)         |
| **Verbindungsrollen**                             | Getrennte Verbindungen für Befehle (Auto-Pipelining), Publisher, Subscriber und BullMQ                                                                                                                                                         |
| **Geheimnisse verschlüsselt in der DB**           | Zero-Hardcoding: Zugangsdaten werden im Admin-Bereich gepflegt; nur Infrastruktur steht in der Umgebung                                                                                                                                        |
| **Node-eigenes Argon2id**                         | `crypto.argon2` (Node ≥ 24.7) – kein natives Addon zu kompilieren                                                                                                                                                                              |
| **Gebündelter Worker / Realtime**                 | Eine ESM-Datei pro Einstiegspunkt (worker, migrate, seed, create-admin, realtime); ein Runtime-Image                                                                                                                                           |
| **S3-Abstraktion**                                | Beliebiges S3-kompatibles Backend; Standard ist der Dateisystem-Treiber; das optionale MinIO-Beispiel nutzt einen gepflegten Community-Build, weil das MinIO-Projekt keine Images mehr veröffentlicht                                          |
| **SVG-Symbolbibliothek in der DB**                | Sitzformen und Element-Icons werden als bereinigte SVG-Fragmente gespeichert (nur erlaubte Form-Tags, keine Skripte/Links/Styles) und einmal pro Plan als `<symbol>` + `<use>` eingebettet                                                     |
| **Rich Text als bereinigtes HTML**                | Veranstaltungsbeschreibungen werden mit TipTap bearbeitet und als HTML mit Allowlist gespeichert; beim Speichern erneut bereinigt, damit der Shop sie direkt rendern kann                                                                      |

## Medien: Originale und responsive Varianten

Uploads (`POST /api/admin/media`, `uploadMediaAsset`) werden mit `sharp` dekodiert (nicht dekodierbare
Dateien werden mit `MEDIA_UNDECODABLE` abgelehnt), automatisch ausgerichtet und von EXIF / XMP
(GPS-Position, Kameradaten) befreit, sofern vorhanden; saubere PNG-/JPEG-Dateien werden Byte für Byte
gespeichert, WebP-Uploads immer in JPEG (deckend) oder PNG (transparent) umgewandelt. Dieses **Original /
Master** (PNG oder JPEG – ältere Assets können noch WebP sein, Key
`media/<kind>/<year>/<sha>-<rand>.<ext>`) bleibt die Datei, die Ticket-PDFs, Wallet-Pässe und E-Mails
verwenden (`/api/media/<id>` ohne Parameter).

Öffentliche Arten (`PUBLIC_MEDIA_KINDS`) erhalten zusätzlich **AVIF- (q55) und WebP-Varianten (q75)** in
320 / 640 / 960 / 1280 / 1920 / 2560 px plus der Quellbreite (nie hochskaliert), gespeichert neben dem
Original als `<original key without extension>.w<width>.<format>` und in `media_asset_variants`
erfasst. Eine fehlgeschlagene Umwandlung lässt nie einen Upload scheitern: Der Worker-Job
`media-backfill-variants` (Queue `media`, Concurrency 1, alle 10 Minuten und beim Start) erzeugt
Varianten für jedes öffentliche Asset, das noch keine hat, sodass bestehende Assets automatisch
umgewandelt werden. `/api/media/<id>?w=<width>&f=avif|webp` liefert die kleinste Variante, die
mindestens so breit ist (die breiteste, wenn die Quelle schmaler ist), mit Immutable-Caching; `w` und
`f` sind per Allowlist geprüft (sonst 400), und Assets ohne Varianten antworten mit dem Original (nur 5
Minuten gecacht). Der Shop rendert sie mit `<MediaImage>` (`<picture>` mit AVIF- und WebP-Quellen,
Original als `<img>`). Varianten werden mit ihrem Asset gelöscht; sie liegen im Assets-Bucket und
gehören damit zu den Backups, und fehlen sie nach einer Wiederherstellung, erzeugt der Backfill sie neu.

## Scanner-API für den Check-in

Die Android-App spricht mit `/api/scanner/v1/*` (Kopplung, Manifest, Delta-Sync, Online-Scan,
Offline-Batch-Upload, Suche, App-Download). Sie nutzt ausschließlich Bearer-Gerätetokens (keine Cookies /
CSRF), hat einen eigenen JSON-/Fehler-Helfer (`apps/web/src/server/scanner-api.ts`) und ihre Logik in
`packages/core/src/scanner`; die Entscheidungstabelle liegt in `packages/shared/src/scanner`. Den
vollständigen Vertrag, die Sync-Semantik und die Offline-Merge-Regeln beschreibt
[SCANNER.de.md](SCANNER.de.md).

## Umgebung vs. Konfiguration in der Datenbank

Über Umgebungsvariablen wird nur Infrastruktur konfiguriert (siehe `docker/dev.env.example`): Endpunkte
und Zugangsdaten von Datenbank / Redis / S3, der Verschlüsselungs-Schlüsselring und das Geheimnis zum
Signieren der Cookies. Alles andere – Preise, Gebühren, Steuersätze, TTLs, Warteraumregeln,
Zahlungsanbieter, Bankverbindungen, SMTP, Wallet-Zertifikate, Vorlagen, Branding – liegt in PostgreSQL
und wird im Admin-Bereich verwaltet.
