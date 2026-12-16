# Redis: Sitzplatzsperren, Warteraum und Echtzeit

[English](REDIS.md) | **Deutsch**

Redis hält den gesamten kurzlebigen Zustand, um den viele Anfragen gleichzeitig konkurrieren. PostgreSQL
bleibt die maßgebliche Quelle für Bestellungen und Kontingente; Redis spiegelt nur, was die Sperr-Skripte für
eine atomare Entscheidung brauchen.
Schlüssel-Builder: [`packages/redis/src/keys.ts`](../../packages/redis/src/keys.ts) ·
Skripte: [`seat-engine.ts`](../../packages/redis/src/seat-engine.ts),
[`queue-engine.ts`](../../packages/redis/src/queue-engine.ts) ·
Tests: [`engine.integration.test.ts`](../../packages/redis/test/engine.integration.test.ts).

Server-Einstellungen (das `command:` des Dienstes `redis` in `docker/deploy/docker-compose.yml`; die
Entwicklungsdatei nutzt [`docker/redis/redis.conf`](../../docker/redis/redis.conf)): `maxmemory-policy noeviction`
mit einer `maxmemory`-Obergrenze (`REDIS_MAXMEMORY`, Standard `1gb`; ist sie erreicht, verweigert Redis
Schreibzugriffe, statt Sperren oder Jobs zu verdrängen), AOF mit fsync pro Sekunde und
`aof-load-corrupt-tail-max-size`, damit Redis nach einem Stromausfall wieder startet. Redis wird nicht nach
außen veröffentlicht und läuft im Docker-Netz ohne Passwort (`REDIS_URL` ist standardmäßig
`redis://redis:6379/0`).

## Schlüsselstruktur

Alle Schlüssel einer Veranstaltung teilen sich das Hash-Tag `{ev:<eventId>}` → derselbe Cluster-Slot, sodass
Lua-Skripte mit mehreren Schlüsseln einer Veranstaltung auch auf Redis Cluster gültig bleiben. **Ausnahme:** Die
Skripte der Seat-Engine (`lockSeats`, `holdGeneralAdmission`, `extendCart`, `untrackIfIdle`) berühren zusätzlich
das globale Set `<p>:locks:events` (Veranstaltungen mit aktiven Sperren, für den Sweeper atomar geführt), das in
einem anderen Slot liegt (`extendCart` liest außerdem den Hash `<p>:cart:<sid>` der Sitzung), und die
Warteraum-Skripte (`queueAdmit`, `queueEnterDirectly`, `queueClaim`, `queuePing`, `queueReset`) pflegen das globale
Set `<p>:queue:active:all` (serverweite Obergrenze). Sie brauchen daher ein **Redis mit einem einzelnen Knoten**
(Cluster würde mit `CROSSSLOT` antworten); genau das ist der mitgelieferte Dienst `redis`. `<p>` ist
`REDIS_KEY_PREFIX` (Standard `tix`).

| Schlüssel                                         | Typ    | Inhalt                                                                                                                                                                                                                    |
| ------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<p>:{ev:E}:seat:<seatId>`                        | STRING | Warenkorb-Sitzung, die die Sperre hält, `PXAT` = Ablauf des Warenkorbs                                                                                                                                                    |
| `<p>:{ev:E}:seat:expiries`                        | ZSET   | seatId → Ablauf (Index für den Sweeper)                                                                                                                                                                                   |
| `<p>:{ev:E}:seat:taken`                           | HASH   | seatId → `S` verkauft · `R` reserviert · `B` gesperrt · `X` entfernt (Spiegel der DB)                                                                                                                                     |
| `<p>:{ev:E}:inventory`                            | STRING | Sitzplan-Version, aus der der Spiegel aufgebaut wurde                                                                                                                                                                     |
| `<p>:{ev:E}:cart:<sid>:seats`                     | SET    | von einer Sitzung in dieser Veranstaltung gesperrte Plätze                                                                                                                                                                |
| `<p>:{ev:E}:ga:available`                         | HASH   | Stehplatzbereich → verkaufbare Kapazität (DB)                                                                                                                                                                             |
| `<p>:{ev:E}:ga:held`                              | HASH   | Stehplatzbereich → in Warenkörben gehaltene Plätze                                                                                                                                                                        |
| `<p>:{ev:E}:ga:holds`                             | HASH   | sid → JSON `{section: count}`                                                                                                                                                                                             |
| `<p>:{ev:E}:ga:expiries`                          | ZSET   | sid → Ablauf der Reservierung                                                                                                                                                                                             |
| `<p>:{ev:E}:seatmap:f<format>:v<n>:g<generation>` | STRING | zwischengespeichertes JSON des öffentlichen Sitzplans (1 h); `v` = Sitzplan-Version, `g` = Preis-Generation der Veranstaltung (Preise / Tarife), `format` = `PUBLIC_MAP_FORMAT`, wird erhöht, wenn sich das Format ändert |
| `<p>:cart:<sid>`                                  | HASH   | Warenkorb über mehrere Veranstaltungen: `exp`, `ev:<E>`, Tarif pro Platz `tt:<E>:<seat>`, pro Stehplatz `ga:<E>:<section>`                                                                                                |
| `<p>:{ev:E}:queue:waiting`                        | ZSET   | sid → Wartenummer                                                                                                                                                                                                         |
| `<p>:{ev:E}:queue:lobby`                          | ZSET   | sid → Beitrittszeit (Vorab-Registrierung)                                                                                                                                                                                 |
| `<p>:{ev:E}:queue:admitted`                       | ZSET   | sid → Einlasszeit (Zeitfenster zum Einlösen)                                                                                                                                                                              |
| `<p>:{ev:E}:queue:active`                         | ZSET   | sid → letzter Heartbeat der Pass-Inhaber                                                                                                                                                                                  |
| `<p>:{ev:E}:queue:state`                          | HASH   | `seq`, `cursor`, `drawnAt`, `lastTickAt`                                                                                                                                                                                  |
| `<p>:{ev:E}:queue:pass:<sid>`                     | STRING | ID (jti) des gültigen QueuePassToken, TTL = Einkaufsfenster                                                                                                                                                               |
| `<p>:{ev:E}:queue:code:<sid>`                     | STRING | ID des eingelösten Zugangscodes                                                                                                                                                                                           |
| `<p>:{ev:E}:presence` / `<p>:presence:shop`       | ZSET   | sid → letzter Heartbeat der Besucher auf der Veranstaltung / irgendwo im Shop (nur Admin-Dashboard)                                                                                                                       |
| `<p>:queue:active:all`                            | ZSET   | `<E>:<sid>` → Zeitpunkt, ab dem der Eintrag nicht mehr zählt (aktive + eingelassene Besucher ALLER Veranstaltungen, serverweite Obergrenze)                                                                               |
| `<p>:locks:events` / `<p>:queue:events`           | SET    | Veranstaltungen, die die Worker-Schleifen besuchen müssen                                                                                                                                                                 |
| `<p>:rl:<bucket>:<subject>`                       | STRING | Zähler des Rate-Limits mit festem Zeitfenster                                                                                                                                                                             |

Betriebsschlüssel (außerhalb des zeitkritischen Pfads):

| Schlüssel                                                          | Inhalt                                                                                                                                                                                                       |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `<p>:mutex:<name>`                                                 | Leader-Election und Single-Flight-Sperren der Worker-Schleifen                                                                                                                                               |
| `<p>:idem:<scope>:<key>`                                           | Idempotenz-Einträge wiederholter Anfragen (Bestellabschluss, Webhooks)                                                                                                                                       |
| `<p>:oauth:<provider>:<key>`                                       | zwischengespeichertes OAuth-Access-Token eines Zahlungsanbieters (TTL = Gültigkeit des Tokens)                                                                                                               |
| `<p>:bank:tan:<challengeId>`                                       | Antwort des Admins auf eine FinTS-TAN-Abfrage (verschlüsselt, kurze TTL)                                                                                                                                     |
| `<p>:maintenance`, `<p>:maintenance:restore-incomplete`            | Wartungsflag einer laufenden Wiederherstellung (TTL + Heartbeat) und dauerhafte Markierung einer unvollständigen Wiederherstellung (ohne TTL), siehe [BACKUP.de.md](../operations/BACKUP.de.md)              |
| `<p>:realtime:epoch`                                               | Echtzeit-Epoche, wird bei einer Wiederherstellung gewechselt; Clients, die einen anderen Wert kannten, synchronisieren komplett neu                                                                          |
| `<p>:backup:*`                                                     | Wiederherstellungsauftrag, Live-Status, letzter Fehler, Hinweise zu unlesbaren Geheimnissen und ausstehender Neuverschlüsselung                                                                              |
| `<p>:refunds:reconcile-pending`, `<p>:refunds:reconcile-lock`      | Abgleich der PayPal-Erstattungen nach einer Wiederherstellung (Markierung, Single Flight)                                                                                                                    |
| `<p>:alert-signal:<name>`                                          | Problemsignale, die die Prüfungen der Admin-Warnungen lesen                                                                                                                                                  |
| `<p>:workers:*`, `<p>:realtime:heartbeats`, `<p>:realtime:hb:<id>` | Heartbeats der Worker und der Realtime-Gateways (Admin → System)                                                                                                                                             |
| `<p>:loadtest:*`                                                   | Zustand des zeitlich begrenzten Lasttest-Modus                                                                                                                                                               |
| `<p>:bull:<queue>:…`                                               | BullMQ-Queues: `maintenance`, `seat-locks`, `bank-sync`, `dunning`, `documents`, `email`, `refunds`, `backups`, `privacy`, `media`, `alerts`, `waitlist` ([`queues.ts`](../../packages/redis/src/queues.ts)) |

## Lua-Skripte (alle atomar, alles oder nichts)

| Skript                                                                                                      | Garantien                                                                                                                                                                                                                                                                            |
| ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `lockSeats`                                                                                                 | Lehnt ab, wenn ein Platz belegt/gesperrt oder von einer anderen Sitzung gesperrt ist oder die Sitzung ihr Limit pro Veranstaltung (Plätze + Stehplätze) überschreiten würde. Sonst `SET … PXAT` für jeden Platz. Test: 300 gleichzeitige Sitzungen auf einen Platz → genau 1 Sperre. |
| `releaseSeats`                                                                                              | Gibt nur Sperren frei, die dem Aufrufer gehören.                                                                                                                                                                                                                                     |
| `extendCart`                                                                                                | Verschiebt alle Sperren und Stehplatz-Reservierungen einer Sitzung auf einen neuen Ablauf: den späteren Wert aus übergebenem Zeitpunkt und `exp` im Warenkorb-Hash, sodass die Sperren immer auf den Ablauf des Warenkorbs zulaufen.                                                 |
| `sweepSeats`                                                                                                | Entnimmt abgelaufene Einträge aus dem Ablauf-Index → freigegebene Platz-IDs zum Verteilen.                                                                                                                                                                                           |
| `holdGeneralAdmission`                                                                                      | `held + delta ≤ available`, Limit pro Sitzung; erhöht/verringert atomar. Test: 50 gleichzeitige Reservierungen bei Kapazität 5 → genau 5.                                                                                                                                            |
| `commitGeneralAdmission`                                                                                    | Macht aus den Stehplatz-Reservierungen einer Sitzung bestellte Plätze: verringert Reservierung und gespiegelte Kapazität in einem Schritt (schlägt fehl, wenn eine Reservierung kleiner als angefordert ist).                                                                        |
| `untrackIfIdle`                                                                                             | Entfernt eine Veranstaltung aus `<p>:locks:events`, sobald sie keine Platzsperren und keine Stehplatz-Reservierungen mehr hat.                                                                                                                                                       |
| `sweepGeneralAdmission`                                                                                     | Gibt abgelaufene Stehplatz-Reservierungen an den Bestand zurück.                                                                                                                                                                                                                     |
| `queueJoin` / `queueDraw` / `queueAdmit` / `queueClaim` / `queueEnterDirectly` / `queuePing` / `queueReset` | Warteraum: idempotenter Beitritt, einmalige Auslosung der Lobby (kryptografisch gemischte Reihenfolge aus Node), Einlass in Gruppen, begrenzt durch die Schwelle aktiver Käufer pro Veranstaltung und die optionale serverweite Obergrenze, Zeitfenster zum Einlösen.                |
| `queueActiveAllCount`                                                                                       | Entfernt abgelaufene Einträge aus `<p>:queue:active:all` und liefert die serverweite Anzahl.                                                                                                                                                                                         |
| `rateLimit`                                                                                                 | `INCR` + `PEXPIRE` mit festem Zeitfenster.                                                                                                                                                                                                                                           |

## Pub/Sub-Kanäle

| Kanal                   | Inhalt                                                                           |
| ----------------------- | -------------------------------------------------------------------------------- |
| `<p>:ch:ev:<E>:seats`   | Änderungen an Sitz- und Stehplätzen einer Veranstaltung                          |
| `<p>:ch:ev:<E>:queue`   | Cursor-Ticks der Warteschlange und Durchsagen des Veranstalters                  |
| `<p>:ch:ev:<E>:checkin` | Check-in-Fortschritt für das Live-Dashboard                                      |
| `<p>:ch:sid:<sid>`      | Nachrichten an eine einzelne Browser-Sitzung (z. B. „eingelassen")               |
| `<p>:ch:config`         | im Admin geänderte Einstellungen → Prozesse verwerfen ihre Konfigurations-Caches |
| `<p>:ch:cache`          | Tag-Invalidierungen des Shop-Datencaches                                         |

## Sitzplatzstatus aus Sicht des Browsers

`seatmap` (statisch, zwischengespeichert pro Sitzplan-Version und Preis-Generation) + `availability`-Snapshot
(`taken`, `locked`, `mine`, verbleibende Stehplätze) + Live-Deltas. Deltas werden auf `<p>:ch:ev:<E>:seats`
veröffentlicht; jede Instanz des Realtime-Gateways abonniert per Muster, **fasst die Deltas pro Veranstaltung
100 ms lang zusammen** und sendet einen `seats:delta`-Frame an ihre lokalen Sockets im Raum `seats:<E>`. Das
Speichern eines Sitzplans veröffentlicht eine neue `version`, worauf die Clients den Plan neu laden.

## Ablauf im Warteraum

1. `POST /api/events/:id/enter` → `GRANTED` (Pass-Cookie) · `QUEUED` · `LOBBY` · `CODE_REQUIRED` · `NOT_STARTED` · `CLOSED`.
2. Der Worker (Schleife mit Leader-Election, 1 s) lost die Lobby bei T-0 aus und lässt alle
   `admissionIntervalSeconds` eine Gruppe ein, begrenzt durch `activeSessionThreshold − active − admitted`
   **dieser Veranstaltung** (die globale Warteraum-Konfiguration gilt für jede Veranstaltung einzeln) und, wenn
   die Einstellung `queueCapacity.maxActiveShoppers` gesetzt ist, durch `Obergrenze − active+admitted aller
Veranstaltungen`.
3. Eingelassene Sitzungen erhalten eine `session:message {type: admitted}` und `POST /claim` → Pass-Cookie
   (signiert, HttpOnly, gebunden an Sitzung + Veranstaltung + jti in Redis → widerrufbar).
4. Clients berechnen ihre Position aus dem verteilten `cursor` (`number − cursor`), sodass während des Wartens
   keine Nachrichten pro Benutzer nötig sind; ein Abruf alle 20 s dient als Rückfallebene.
5. Jede Änderung am Warenkorb braucht einen gültigen Pass; das Freigeben von Plätzen nie.

**Pro Veranstaltung vs. serverweit.** `activeSessionThreshold` zählt die aktiven Käufer (Pass-Inhaber mit
Heartbeat in den letzten 2 Minuten + eingelassene Besucher, die noch nicht eingelöst haben) einer Veranstaltung:
Bei 6 Veranstaltungen und einer Schwelle von 300 können bis zu 1.800 Käufer in den Shops sein, bevor jemand
warten muss. Die optionale serverweite Obergrenze (Einstellungen → Warteraum, nur Super-Admins, leer = aus)
zählt dieselbe Größe über alle Veranstaltungen in `<p>:queue:active:all` (Element `<E>:<sid>`, Score = letzter
Heartbeat + 2 min bzw. Einlass + Zeitfenster zum Einlösen; jedes Skript entfernt zuerst abgelaufene Elemente,
sodass sich ein verwaister Platz innerhalb dieses Fensters selbst bereinigt; das Zurücksetzen einer
Veranstaltung entfernt deren Elemente). Ist sie gesetzt, brauchen direkter Zutritt (`AUTO_THRESHOLD`,
`SCHEDULED_PRE_REGISTRATION` nach der Auslosung) und der Einlass in Gruppen zusätzlich einen freien globalen
Platz; Besucher darüber hinaus warten in der Warteschlange ihrer Veranstaltung. Das Einlösen eines Einlasses
prüft die Obergrenze nie erneut (der Platz wurde beim Einlass reserviert; das Zeitfenster zum Einlösen endet
genau dort, wo der globale Platz entfernt wird). Der Modus `OFF`, `VIP_CODE_ONLY` und Zugangscodes, die die
Warteschlange überspringen, werden mitgezählt, aber nie abgewiesen; Super-Admins werden weder gezählt noch
abgewiesen. Das Löschen einer Veranstaltung und die Wiederherstellung eines Backups entfernen ebenfalls die
Elemente der Veranstaltung bzw. alle Elemente des Sets.

**Fairness zwischen Veranstaltungen.** Der Ticker wechselt bei jedem Tick die Veranstaltung, mit der er beginnt,
sodass Plätze, die unter der Obergrenze frei werden, über aufeinanderfolgende Ticks auf die Warteschlangen
mehrerer Veranstaltungen verteilt werden. Eine strikte Reihenfolge über Veranstaltungen hinweg gibt es nicht:
Ein Neuankömmling einer Veranstaltung mit leerer Warteschlange kann einen frei gewordenen Platz direkt vor dem
nächsten Tick einer anderen Veranstaltung übernehmen, und Einträge mit Umgehung belegen Plätze, ohne je
abgewiesen zu werden.

**Weiche Grenze.** Die Obergrenze ist eine weiche Grenze: Ein Pass-Inhaber, dessen Heartbeat ausgesetzt hat
(entfernt nach dem 2-minütigen Aktivitätsfenster), wird mit seinem nächsten Heartbeat (`queuePing`) ohne
Prüfung der Obergrenze erneut eingetragen, sodass die Anzahl die Obergrenze kurz überschreiten kann, bis andere
Einträge ablaufen.
