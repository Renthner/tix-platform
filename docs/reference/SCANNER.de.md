# Scanner-API (Android-Check-in-App)

[English](SCANNER.md) | **Deutsch**

Serverseite des Check-in-Scanners: Gerätekopplung, Manifest, Delta-Sync, Online-Scans, Offline-Upload und
manuelle Suche. Die Kotlin-App implementiert den Client; dieses Dokument ist der Vertrag.
Maschinenlesbare Schemas: `packages/shared/src/scanner/contract.ts` (zod). Die Entscheidungstabelle ist
einmal in `packages/shared/src/scanner/decision.ts` (`decideScan`) implementiert und muss von der App für
Offline-Entscheidungen gespiegelt werden.

- Basispfad: `/api/scanner/v1` (API-Versionskonstante `SCANNER_API_VERSION = 1`).
- Nur JSON, UTF-8. Zeitstempel sind ISO 8601 mit Offset (`2026-11-10T18:00:00+01:00` oder `Z`).
- Jede Antwort trägt `Cache-Control: no-store`.
- Authentifizierung: `Authorization: Bearer <device token>`. Keine Cookies, keine CSRF-/Origin-Prüfungen.
  Der optionale Header `X-Scanner-App-Version: 1.2.3` wird als App-Version des Geräts gespeichert.
- Fehler: `{ "error": "<CODE>", "message": "<English text>", "details"?: {...} }`.

## Kopplung

Der Admin-Bereich (Einlass-Geräte, `/admin/scanners`) erzeugt einen einmaligen Kopplungscode: 10 Zeichen
Crockford-Base32 (`ABCDE-FGHJK`; Groß-/Kleinschreibung, Bindestriche und die Aliase `O`/`I`/`L` werden
toleriert). Er ist `scanner.pairingCodeTtlMinutes` lang gültig (Standard 15) und wird nur als SHA-256
gespeichert. Er enthält die Veranstaltungen, die das Gerät scannen darf, den Eingang pro Veranstaltung und
ob Check-out pro Veranstaltung erlaubt ist.

QR-Inhalt:

```
tixscan://pair?v=1&u=<url-encoded server base URL>&c=<CODE>
```

`u` ist `scanner.serverUrl` (Admin-Einstellung, z. B. `http://192.168.1.20:8080`) oder, wenn leer, die
öffentliche Shop-URL. Endpunkte sind `<u>/api/scanner/v1/...`. Die App lehnt andere `v`-Werte ab.

`POST /pair` (ohne Authentifizierung, 10 Requests/Minute/IP)

```json
{
  "code": "ABCDE-FGHJK",
  "deviceName": "Pixel 8",
  "platform": "android",
  "appVersion": "1.0.0",
  "deviceModel": "Google Pixel 8"
}
```

201:
`{ "apiVersion": 1, "deviceId": "<uuid>", "deviceName": "...", "token": "tixd_...", "serverTime": "..." }`.
Das Token wird **einmal** angezeigt; der Server behält nur seinen SHA-256. Der Gerätename ist die
Bezeichnung des Admins, falls eine eingegeben wurde, sonst `deviceName`. Der Code wird durch ein
atomares bedingtes UPDATE verbraucht, sodass zwei gleichzeitige Einlösungen nicht beide gelingen können.
400 `INVALID_PAIRING_CODE` für unbekannte, abgelaufene oder benutzte Codes.

## Statuscodes (alle Geräte-Endpunkte)

| Status         | Code(s)                                  | Verhalten der App                                                                            |
| -------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------- |
| 401            | `INVALID_TOKEN`, `DEVICE_REVOKED`        | Entkoppeln: Token und lokale Daten löschen, Kopplungsbildschirm zeigen                       |
| 403            | `EVENT_NOT_ASSIGNED`                     | Diese Veranstaltung lokal entfernen (Zuweisung im Admin-Bereich geändert)                    |
| 409            | -                                        | Für Konflikte reserviert                                                                     |
| 413            | `PAYLOAD_TOO_LARGE`                      | Batch aufteilen                                                                              |
| 415/400        | `UNSUPPORTED_MEDIA_TYPE`, `INVALID_JSON` | Fehler im Client                                                                             |
| 422            | `VALIDATION_FAILED` (`details.issues`)   | Fehler im Client                                                                             |
| 429            | `RATE_LIMITED` + `Retry-After`           | `Retry-After` Sekunden zurückhalten                                                          |
| 503            | `MAINTENANCE` + `Retry-After`            | In den Offline-Modus wechseln, später erneut versuchen (eine Backup-Wiederherstellung läuft) |
| 503            | `BUSY` + `Retry-After`                   | Vorübergehende Überlast: lokal entscheiden, nach `Retry-After` erneut versuchen              |
| 5xx / Netzwerk | -                                        | Offline-Modus; lokale Scan-Warteschlange behalten                                            |

Langsames Netz an der Tür (Verhalten des Clients, keine Serveränderung): Ein Scan versucht den Server mit
einem Timeout von 1,5 s. Ein Timeout oder Verbindungsfehler versetzt die Verbindung in DEGRADED; Scans
überspringen dann den Server (LAN-Master, sonst lokale Entscheidung, gleiche Regeln wie offline), damit
kein Scan wartet. Eine Hintergrundprobe (bedingtes `GET /manifest`, Antwort innerhalb von 1,5 s) stellt
ONLINE wieder her; ihr Backoff beginnt bei 30 s, verdoppelt sich pro fehlgeschlagener Probe bis 5 min und
wird bei Erfolg zurückgesetzt. Ein langsamer Sync-Request, der gelingt, stellt die Verbindung nicht wieder
her. Uploads lokaler Scans laufen wie gewohnt weiter.

Rate-Limits (pro Gerät, pro Minute, ein Bucket pro Route): scan 600, batch 60, lookup 240, manifest 120,
sync 120, app/latest 30. Fehlgeschlagene Authentifizierungen werden zusätzlich pro Client-Adresse
begrenzt: Das Budget (30 Fehlschläge pro Minute) wird vor der Token-Suche geprüft und nur bei 401
belastet; ist es erschöpft, wird jeder Request dieser Adresse mit 429 beantwortet. `/pair` und
`/app/download` sind pro Client-Adresse begrenzt (10 bzw. 20 pro Minute).

Alle UUIDs in Requests sind unabhängig von Groß-/Kleinschreibung; der Server normalisiert sie auf
Kleinbuchstaben (Antworten sind kleingeschrieben).

## Endpunkte

### `GET /manifest`

Alles, was zum Scannen der zugewiesenen Veranstaltungen nötig ist, auch offline. Unterstützt
`If-None-Match` (ETag = Inhalts-Hash; 304 bei unverändertem Inhalt). Abrufen beim Start, nach der Kopplung
und in jedem Sync-Intervall.

```jsonc
{
  "apiVersion": 1,
  "serverVersion": "1.0.0",
  "serverTime": "...",
  "etag": "...",
  "syncEpoch": "<opaque string>",
  "device": { "id": "<uuid>", "name": "Door A" },
  "settings": {
    "offlineModeAllowed": true,
    "lanSyncEnabled": true,
    "syncIntervalSeconds": 30,
    "resultColors": {
      "accepted": "#16A34A",
      "rejected": "#DC2626",
      "discountProof": "#FACC15",
      "seatFeature": "#14B8A6",
      "wrongEntrance": "#2563EB",
      "additionalPaymentOpen": "#F97316",
    },
    "appUpdate": {
      "source": "GITHUB",
      "githubRepository": "owner/repo",
      "defaultChannel": "stable",
      "allowChannelOverride": true,
    },
    "warningPriority": [
      "DISCOUNT_PROOF_REQUIRED",
      "WRONG_ENTRANCE",
      "ADDITIONAL_PAYMENT_OPEN",
      "SEAT_FEATURE",
    ],
  },
  "events": [
    {
      "id": "<uuid>",
      "title": "...",
      "subtitle": null,
      "startsAt": "...",
      "doorsOpenAt": null,
      "endsAt": null,
      "timeZone": "Europe/Berlin",
      "venueName": "...",
      "entranceId": "<uuid>|null", // entrance this device is stationed at
      "allowCheckOut": true, // scanner.allowCheckOut AND the device's permission for this event
      "keys": [
        {
          "keyId": "ab12cd34",
          "status": "ACTIVE|RETIRED|REVOKED",
          "publicKey": "<base64url 32 bytes>|null",
        },
      ],
      "ticketTypes": [
        {
          "id": "...",
          "name": "...",
          "requiresProof": true,
          "scannerWarning": "Bitte Ermäßigungsnachweis prüfen!",
        },
      ],
      "categories": [{ "id": "...", "name": "...", "color": "#336699" }],
      "entrances": [{ "id": "...", "name": "North", "code": "N" }],
      "sections": [{ "id": "...", "name": "Stalls", "entranceId": "<uuid>|null" }],
      "lan": { "enabled": true, "secret": "<base64url 32 bytes>|null" },
    },
  ],
}
```

- **Schlüssel.** ACTIVE- und RETIRED-Schlüssel prüfen Tickets (siehe [TICKETS.de.md](TICKETS.de.md)). Ein
  REVOKED-Schlüssel wird mit `publicKey: null` aufgeführt: Lösche ihn aus dem lokalen Speicher; damit
  signierte Tickets sind ungültig (der Server stellt sie mit dem aktiven Schlüssel neu aus, und sie kommen
  über den Delta-Sync). Der Server legt den Schlüssel der Veranstaltung an, bevor das erste Ticket verkauft
  wird, daher enthält das Manifest immer einen ACTIVE-Schlüssel.
- **Veränderliche Veranstaltungsdaten stehen hier, nicht in den Ticketzeilen**: Tickettypen
  (Nachweis-Flag + Warntext), Zuordnung Block → Eingang und Kategorien. Werden sie im Admin-Bereich
  bearbeitet, ändert sich das Manifest, nicht die Tickets – ruf das Manifest also regelmäßig neu ab.
- **LAN-Geheimnis.** 32 zufällige Bytes pro Veranstaltung, identisch für alle der Veranstaltung
  zugewiesenen Geräte, nur hier ausgeliefert. Zweck: Die Geräte an einer Spielstätte verschlüsseln und
  authentifizieren damit ihre Peer-to-Peer-Nachrichten (LAN) (AES-256-GCM-Umschlag, Schlüssel per
  HKDF-SHA256 abgeleitet), sodass fremde Geräte im WLAN der Spielstätte Check-ins weder lesen noch
  einschleusen können. `lan.enabled` spiegelt `scanner.lanSyncEnabled`; ist es aus, ist `secret` `null`.
  Das Peer-Protokoll ist in [LAN.de.md](LAN.de.md) beschrieben. **Das Geheimnis rotiert**, wenn ein der
  Veranstaltung zugewiesenes Gerät gesperrt oder von der Veranstaltung entfernt wird (das `etag` des
  Manifests ändert sich): Ruf das Manifest regelmäßig neu ab und ersetze das gespeicherte Geheimnis.
- **`syncEpoch`.** Kennzeichnet die Generation der Serverdatenbank. Eine Backup-Wiederherstellung
  rotiert sie. Trägt das Manifest oder eine Sync-Antwort eine andere Epoche als die gespeicherte,
  **löscht die App ihre lokalen Tickets und Cursor** und synchronisiert von vorn (der Check-in-Zustand der
  wiederhergestellten Datenbank kann älter sein als das, was die Geräte haben). Ausstehende Offline-Scans
  bleiben in der Warteschlange und werden hochgeladen. Zeilen, die wegen eines ungesendeten Scans (oder
  im LAN gelernten Zustands) behalten werden, bekommen lokal `syncVersion = 0`, damit spätere Serverzeilen
  der neuen Epoche (deren Versionszähler niedriger neu beginnen kann) in sie übernommen statt als „älter“
  ignoriert werden; der ungesendete Check-in selbst bleibt erhalten, bis der Server ihn entschieden hat.

### `GET /sync?eventId=<uuid>&cursor=<opaque>&limit=<1..1000, default 500>`

Eine Seite der Ticketänderungen einer Veranstaltung (403 für Veranstaltungen, die dem Gerät nicht
zugewiesen sind). `cursor` ist für einen vollständigen Sync leer oder fehlt.

```jsonc
{
  "tickets": [
    {
      "id": "<uuid>",
      "ticketCode": "ABCDEFGHJK",
      "status": "VALID|CANCELLED|REFUNDED|REPLACED",
      "eventId": "<uuid>",
      "keyId": "ab12cd34",
      "sectionId": "<uuid>",
      "sectionLabel": "Stalls",
      "rowLabel": "B",
      "seatLabel": "7",
      "seatFeature": "WHEELCHAIR_SPACE|COMPANION_SEAT|null",
      "categoryId": "<uuid>",
      "categoryName": "Cat 1",
      "ticketTypeId": "<uuid>",
      "attendeeName": "Max Muster", // falls back to the buyer name
      "orderNumber": "TIX-2026-000123", // optional (additive): offline search by order number
      "checkInState": "NONE|CHECKED_IN|CHECKED_OUT",
      "firstCheckedInAt": "...|null",
      "firstCheckedInDeviceName": "Door A|null",
      "checkInCount": 1,
      "lastScanAt": "...|null",
      "additionalPaymentOpen": false,
      "syncVersion": 12345,
    },
  ],
  "nextCursor": "c1....",
  "hasMore": false,
  "syncEpoch": "<opaque string>",
  "serverTime": "...",
}
```

Semantik:

- **Cursor.** Opaker String (nie parsen; das Format kann sich ändern). Beginne mit einem leeren Cursor,
  folge `hasMore`, indem du `nextCursor` als `cursor` sendest, bis `hasMore=false`, speichere das letzte
  `nextCursor` und sende es beim nächsten Sync-Lauf. Ein Cursor einer anderen Epoche oder ein nicht
  parsbarer Cursor wird mit einem vollständigen Sync (und der neuen `syncEpoch`) beantwortet.
- **Upsert nach `id`, die höchste `syncVersion` behalten.** Tickets können mehrfach geliefert werden
  (über Läufe hinweg und wenn eine spätere Transaktion committet hat). Übernimm ein empfangenes Ticket nur,
  wenn seine `syncVersion` größer oder gleich der gespeicherten ist.
- **Keine verlorenen Updates.** Intern ist der Cursor ein Transaktions-ID-Horizont (`pg_snapshot_xmin`):
  Der nächste Lauf liest alles erneut, was von Transaktionen geschrieben wurde, die beim Start des
  vorherigen Laufs noch liefen, sodass eine spät committende Änderung (eine lange Stornierung mit
  Lock-Wartezeiten) nie übersprungen wird. Es gibt keine Verzögerung, bis eine Änderung erscheint.
- Jede Ticketänderung erhöht `syncVersion` (Datenbank-Trigger): Check-ins, Ungültigmachen,
  Neuausstellung, Teilnehmername und alles, was der Scanner anzeigt und außerhalb von `tickets` liegt – eine
  Nachzahlung (Tarifwechsel), die angelegt, bestätigt, bezahlt oder storniert wird, Änderungen am Snapshot
  von Sitzplatz / Tarif / Kategorie der Bestellposition sowie Rollstuhl-/Begleitplatz-Flags des Platzes.
  Verweise auf erzeugte Dateien (PDF, Wallet-Pässe) erhöhen sie nicht.
- **Tombstones.** Ungültig gemachte Tickets bleiben mit `status != VALID` (`CANCELLED`, `REFUNDED`,
  `REPLACED`) im Delta. Die App muss sie behalten und das Ticket als ungültig ablehnen (ROT). Ein neu
  ausgestelltes Ticket kommt als neue `VALID`-Zeile, das alte als `REPLACED` (ein mit einem widerrufenen
  Schlüssel signiertes Ticket wird daher weiterhin abgelehnt).
- Das Synchronisieren aktualisiert das im Admin-Bereich angezeigte `lastSyncAt` des Geräts.

### `POST /scan` (Online-Scan)

```jsonc
{
  "clientScanId": "<uuid generated on the device, one per scan>",
  "eventId": "<uuid>", // event the operator is scanning
  "action": "CHECK_IN|CHECK_OUT",
  "source": "CAMERA|MANUAL",
  "payload": "tix://v1/...", // camera: raw QR text   } exactly one of
  "ticketId": "<uuid>",
  "ticketCode": "ABCDEFGHJK", // manual: from lookup } these three
  "scannedAt": "2026-11-10T18:00:00+01:00", // device clock
  "entranceId": "<uuid>|null", // entrance in use (default: the device assignment)
}
```

Antwort (`ScanOutcome`):

```jsonc
{
  "clientScanId": "...",
  "result": "ACCEPTED",
  "color": "GREEN|YELLOW|RED",
  "warnings": ["DISCOUNT_PROOF_REQUIRED"],
  "warningTexts": { "DISCOUNT_PROOF_REQUIRED": "Bitte Ermäßigungsnachweis prüfen!" },
  "duplicate": false, // true: this clientScanId was recorded before; the original decision is returned
  "recorded": true, // false: not journaled (event not assigned to the device)
  "ticket": {
    "id": "...",
    "ticketCode": "...",
    "status": "VALID",
    "attendeeName": "...",
    "categoryName": "...",
    "ticketTypeName": "...",
    "sectionLabel": "...",
    "rowLabel": "B",
    "seatLabel": "7",
    "seatFeature": null,
    "checkInState": "CHECKED_IN",
  }, // state AFTER the scan
  "firstScan": { "at": "...", "deviceName": "Door A" }, // first check-in of the ticket, if any
}
```

Bei `REJECTED_ALREADY_CHECKED_IN` `firstScan.at` und `firstScan.deviceName` anzeigen. `payload` wird auf
dem Server geprüft (Syntax, Veranstaltung, Ed25519-Signatur; REVOKED-Schlüssel bestehen die Prüfung nie).
Manuelle Scans (`ticketId` / `ticketCode`) werden nicht auf ihre Signatur geprüft: Das Personal hat ein
Ticket aus der Suche ausgewählt. Einen Request mit derselben `clientScanId` zu wiederholen ist immer sicher
(idempotent pro Gerät).

### `POST /scans/batch` (Offline-Upload)

`{ "sentAt": "<device clock now>", "scans": [ <scan request>, ... up to 200 ] }` – jedes Element hat die
Form von `/scan`. `sentAt` (optional, immer senden) lässt den Server die Abweichung der Geräteuhr
korrigieren: Jedes `scannedAt` des Batches wird um `serverNow - sentAt` verschoben. Korrigierte Zeiten
sind auf den Zeitpunkt des Requests begrenzt (5 s Toleranz) und können nicht älter sein als der
Ausstellungszeitpunkt des Tickets (Journalmeldung `SCAN_BEFORE_ISSUE`). Antwort:
`{ "results": [ <ScanOutcome>, ... ], "serverTime": "..." }`, **ein Ergebnis pro Scan in der Reihenfolge
des Requests**. Idempotent pro `(device, clientScanId)`; das erneute Hochladen eines Batches liefert die
erfassten Entscheidungen mit `duplicate: true`. Die App entfernt einen Scan aus ihrer Warteschlange,
sobald dafür ein Ergebnis (egal welches) zurückkam, und erfährt aus dem Ergebnis, was der Server
entschieden hat (z. B. ein offline „grüner“ Scan, den der Server als bereits eingecheckt abgelehnt hat –
dem Personal einen Hinweis zeigen / das Ticket lokal markieren).

### `GET /lookup?eventId=<uuid>&q=<text>&limit=<1..50, default 20>`

Manuelle Suche (mind. 2 Zeichen) über Teilnehmername, Käufername, Ticketcode (tippfehlertolerant:
`o`->`0`, `i`/`l`->`1`), Bestellnummer und Platz (`Block A Reihe 3 Platz 5`, `A 3 5`, `stalls b 7`: Jedes
Wort muss einem ganzen Wort der Block-/Reihen-/Platzbezeichnung entsprechen). VALID-Tickets zuerst.
Antwort `{ "tickets": [ { ...ScanTicketDisplay, "orderNumber", "buyerName", "firstCheckedInAt" } ] }`.
Verwende die Ticket-`id` für den anschließenden manuellen `/scan`.

### Geräteuhr

Die App ermittelt ihren Versatz zum Server aus `serverTime` von Manifest / Sync und sendet `scannedAt` und
`sentAt` auf dieser versatzkorrigierten Uhr. Die Korrektur pro Batch auf dem Server
(`serverNow - sentAt`) ist dann nahe null und fängt nur die Drift seit der letzten Versatzmessung ab (sie
bleibt auch für Geräte korrekt, die rohe Uhrzeiten senden). Einmal ermittelt, verankert die App den
Versatz an einer monotonen Uhr (`serverTimeAtLearn + elapsedRealtime delta`), sodass eine spätere Änderung
der Wanduhr des Geräts (manuelle Änderung, Zeitzone, NTP-Sprung) `scannedAt` nicht verschiebt.

### Kamerabilder

Ein Kamerabild bucht höchstens ein Ticket: Zeigt ein Bild zwei oder mehr verschiedene QR-Codes, wird nichts
gebucht, und das Personal sieht „Mehrere QR-Codes im Bild – scanne bitte ein Ticket nach dem anderen“; derselbe Code zweimal in einem Bild zählt
einmal. Ein Code, der im Bild bleibt, wird für ein kurzes Zeitfenster nicht erneut gebucht (Debounce, auch
über Drehungen hinweg); nach einem Ergebnis gibt es bewusst keine Sperrzeit – ein zweiter Scan desselben
Tickets ist ein neuer Scan und ROT.

### App-Updates (Versionsabgleich, Quelle)

**Die App-Version muss der Serverversion entsprechen.** Das Manifest trägt `serverVersion` (die
Release-Version des Servers, z. B. `1.0.0-alpha.5`; additiv, ein älterer Server lässt sie weg). Sie ist
Teil des ETag-Inhalts, sodass ein Server-Upgrade das ETag ändert und Apps es neu lesen. Die App vergleicht
sie mit ihrer eigenen Version (SemVer, derselbe Parser wie für die Release-Tags):

- gleich: aktuell;
- Server neuer: Ziel ist **genau** die Version des Servers (nie „das Neueste eines Kanals“);
- App neuer als der Server: Es wird nichts angeboten. Android kann ohne Deinstallation kein Downgrade, und
  die würde die Offline-Daten löschen, daher zeigt die App nur „Server aktualisieren“. Ein Unterschied
  blockiert nie das Scannen;
- `serverVersion` fehlt oder ist nicht parsbar (älterer Server): Die Kanal-Logik unten gilt unverändert.

Das Manifest sagt der App außerdem, wo sie nach Updates suchen soll (`settings.appUpdate`, additiv; ein
älterer Server lässt es weg, was „eigener Server“ bedeutet; das ETag des Manifests ändert sich mit diesen
Einstellungen):

```jsonc
"appUpdate": { "source": "GITHUB" | "SERVER", "githubRepository": "owner/repo", "defaultChannel": "stable" | "next", "allowChannelOverride": true }
```

Admin: Einstellungen -> Scanner -> „App-Updates“ (`scanner.appUpdateSource` Standard `GITHUB`,
`githubRepository` Standard leer = „das in die App eingebaute Repository verwenden“ (der Release-Build
erhält es aus der Gradle-Property `tix.updateRepository`, CI übergibt
`-Ptix.updateRepository=$GITHUB_REPOSITORY`; ein lokaler Build ohne diese Property hat keins), hier kann
ein Fork eingetragen werden, `defaultUpdateChannel` Standard `stable`, `allowChannelOverride` Standard
true). Das Manifest sendet den Serverwert unverändert (`""`, wenn leer); die App verwendet
`githubRepository`, wenn es nicht leer ist, sonst ihr eingebautes Repository, und meldet „kein Repository
konfiguriert“, wenn beide leer sind. Das Repository muss `owner/repo` ohne `.`- oder `..`-Segmente sein.

**Quelle `SERVER`:** `GET /app/latest` und die unten beschriebenen hochgeladenen APKs. Mit einer
`serverVersion` bietet die App die hochgeladene APK nur an, wenn deren `versionName` gleich
`serverVersion` ist; andernfalls zeigt sie „für Version X ist auf dem Server keine App hochgeladen“. Die
Geräteliste im Admin-Bereich markiert Geräte, deren gemeldete `appVersion` vom Server abweicht.

**Quelle `GITHUB`:** Die App spricht direkt mit GitHub und sendet das Gerätetoken nie dorthin. Apps mit
GitHub-Unterstützung rufen in diesem Modus `GET /app/latest` nicht auf. Für ältere Apps (ohne
GitHub-Unterstützung) antwortet der Endpunkt weiterhin mit dem neuesten **hochgeladenen** Release, falls
vorhanden (damit sie einmal aufsteigen können), sonst mit **404 `UPDATE_SOURCE_GITHUB`**.

**Einmaliger Schritt, wenn ein Server auf GitHub umstellt (Upgrade):** Lade die neue APK einmal hoch
(Einlass-Geräte -> Scanner-App, „Als aktuelle Version veröffentlichen“), damit alte Apps sie über `/app/latest`
installieren können; danach folgt die neue App dem Manifest. Die APK muss mit **demselben Keystore** wie
die installierte App signiert sein (Android lehnt einen anderen Schlüssel ab), auch für die
GitHub-Releases.

- Ziel: Mit einer `serverVersion` wählt die App aus der gecachten Release-Liste genau das Release mit dem
  Tag `v<serverVersion>` (Entwürfe übersprungen, Vorabversionen erlaubt; kein zusätzlicher Request). Fehlt
  dieser Tag in der Liste (oder fehlen ihm die Assets), meldet die App „kein App-Release für Serverversion
  X“. Alle Prüfungen unten gelten weiterhin.
- Kanäle (nur Fallback für Server ohne `serverVersion`): `stable` = neuestes Release, das weder Entwurf
  noch Vorabversion ist (GitHub-Flag und SemVer-Pre-Release-Teil); `next` = neuestes Release
  einschließlich Vorabversionen (alpha/beta/rc). Entwürfe werden nie verwendet. Das Personal kann den Kanal
  in den App-Einstellungen wechseln, wenn `allowChannelOverride` true ist, sonst gilt `defaultChannel`.
  Der Admin-Bereich zeigt diese beiden Einstellungen nicht mehr; die gespeicherten Werte bleiben und werden
  für ältere Apps weiterhin im Manifest gesendet.
- Release-Liste: `GET https://api.github.com/repos/<owner>/<repo>/releases?per_page=30` mit
  `Accept: application/vnd.github+json`, `X-GitHub-Api-Version: 2022-11-28`,
  `User-Agent: tix-checkin/<version>` und `If-None-Match`. Nicht authentifizierte Requests sind auf 60 pro
  Stunde **pro IP-Adresse** begrenzt, und auch ein 304 zählt dazu; alle Geräte hinter einem NAT/WLAN der
  Spielstätte teilen sich dieses Budget, daher der Cache von einer Stunde und das Hintergrundintervall von
  6 Stunden (plus zufällige 0-30 Minuten Jitter pro Gerät). Der Body der Liste wird mit einer Obergrenze
  von 2 MB gelesen, die Prüfsummendatei mit 64 KB (begrenztes Lesen). Das Ergebnis wird eine Stunde lang
  gecacht (eine Datei pro Repository; automatische Prüfungen: Öffnen der Einstellungen,
  Hintergrund-Sync-Worker höchstens alle 6 Stunden); der Button „Nach Update suchen“ sendet immer einen
  bedingten Request. Nach 403/429 (`X-RateLimit-Remaining: 0`, `X-RateLimit-Reset`, `Retry-After`) wird
  bis zum Reset-Zeitpunkt nichts gesendet, und die App zeigt ihn an.
- Tags sind `v<semver>` (`MAJOR.MINOR.PATCH[-(alpha|beta|rc).N]`); Releases werden nach SemVer sortiert,
  nie nach Datum. Erforderliche Assets: `tix-checkin-<version>.apk` und `SHA256SUMS.txt` (Zeilen
  `<sha256>  <filename>`); Releases, denen eines davon fehlt, werden übersprungen. Die
  `browser_download_url` beider Assets muss mit
  `https://github.com/<repository>/releases/download/<tag>/` beginnen (jede andere URL überspringt das
  Release). `versionCode = MAJOR*1_000_000 + MINOR*10_000 + PATCH*100 + stage` (alpha.N -> N (1-49),
  beta.N -> 50+N, rc.N -> 70+N (1-19), final -> 99; `scripts/release/version.mjs`, gespiegelt in
  `:core` `AppVersion`).
- Download: Die `browser_download_url` des Assets leitet auf `*.githubusercontent.com` weiter.
  Weiterleitungen werden nur für diese Quelle verfolgt, nur https, höchstens 5 Sprünge, zu `github.com`,
  `api.github.com` und `*.githubusercontent.com`.
- Prüfung vor dem Installer: SHA-256 der Datei gegen `SHA256SUMS.txt`, Paketname, `versionCode` höher als
  der installierte und gleich dem aus dem Tag abgeleiteten versionCode, und das Signaturzertifikat:
  dasselbe wie das der installierten App oder (ein Signierer) eine Vorwärts-Schlüsselrotation, bei der die
  Zertifikatskette der neuen APK den installierten Signierer enthält (mehrere Signierer: exakte
  Gleichheit). Andernfalls ein klarer Fehler; Android erzwingt das ebenfalls.
- Admin: Der Download-Link/QR-Code für das Personal auf /admin/scanners zeigt auf die
  GitHub-Release-Seite der Serverversion (`https://github.com/<owner>/<repo>/releases/tag/v<serverVersion>`),
  wenn der Server ein Repository hat; ohne Repository fällt er auf den signierten Link der hochgeladenen
  APK zurück oder (auch ohne Upload) der Admin sieht einen Hinweis, das Repository einzutragen. Uploads
  sind die Quelle im Modus `SERVER` und der einmalige Fallback oben.

### `GET /app/latest` (Geräte-Authentifizierung; Quelle SERVER oder GITHUB für ältere Apps)

Aktuelles App-Release: `{ versionName, versionCode, sha256, sizeBytes, notes, downloadUrl, downloadUrlTtlSeconds }`;
404 `NO_RELEASE`, wenn keins veröffentlicht wurde. `downloadUrl` ist immer absolut (`scanner.serverUrl`,
sonst die Shop-`APP_URL`; 503 `SERVER_URL_MISSING`, wenn keins von beiden gesetzt ist) und ein signierter
Link, der eine Stunde gültig ist; vergleiche `versionCode` mit dem installierten und prüfe `sha256` nach
dem Download.

### `GET /app/download?t=<signed token>` (ohne Authentifizierung)

Streamt die APK. Das signierte, zeitlich begrenzte Token ist die Berechtigung. Handys des Personals ohne
Kopplung nutzen einen im Admin-Bereich erzeugten Link (24 h, „Download-Link und QR-Code“). 403
`INVALID_LINK`, wenn ungültig oder abgelaufen.

## Entscheidungstabelle (GRÜN / GELB / ROT)

Von oben nach unten ausgewertet; implementiert in `decideScan`:

| #   | Bedingung                                              | Ergebnis (Farbe)                                          | Neuer Zustand |
| --- | ------------------------------------------------------ | --------------------------------------------------------- | ------------- |
| 1   | Kein Ticketdatensatz                                   | `REJECTED_UNKNOWN_TICKET` (ROT)                           | -             |
| 2   | `status != VALID`                                      | `REJECTED_TICKET_VOID` (ROT)                              | -             |
| 3   | CHECK_OUT, Check-out nicht erlaubt                     | `REJECTED_CHECK_OUT_NOT_ALLOWED` (ROT)                    | -             |
| 4   | CHECK_OUT, Zustand != CHECKED_IN                       | `REJECTED_NOT_CHECKED_IN` (ROT)                           | -             |
| 5   | CHECK_OUT sonst                                        | `ACCEPTED` (GRÜN)                                         | CHECKED_OUT   |
| 6   | CHECK_IN, Zustand == CHECKED_IN                        | `REJECTED_ALREADY_CHECKED_IN` (ROT, ersten Scan anzeigen) | -             |
| 7   | CHECK_IN, eine der Warnungen unten trifft zu           | `ACCEPTED_WITH_WARNING` (GELB)                            | CHECKED_IN    |
| 8   | CHECK_IN sonst (NONE oder CHECKED_OUT = Wiedereinlass) | `ACCEPTED` (GRÜN)                                         | CHECKED_IN    |

Veraltete Scans (siehe Offline-Merge-Regeln; Eingaben `stale`, `scannedBeforeFirstEntry`, `exitBetween`
von `decideScan`) nutzen dieselbe Tabelle, ändern aber nie den Zustand: Ein veralteter Check-in ist
`REJECTED_ALREADY_CHECKED_IN` (doppelter Einlass), außer `exitBetween` (ein Check-out des Tickets im selben
Upload zwischen ihm und dem ersten Einlass) macht ihn zu einem echten zweiten Einlass (dann wird er
akzeptiert, ohne Zustandsänderung), und ein veralteter Check-out wird nur nach dem ersten Einlass
akzeptiert.

Signatur-/Veranstaltungsprobleme werden vor der Tabelle entschieden (ROT, keine Zustandsänderung):
`REJECTED_MALFORMED` (kein `tix://v1`-Payload), `REJECTED_WRONG_EVENT` (Veranstaltung im Payload weicht
von der gescannten Veranstaltung ab), `REJECTED_INVALID_SIGNATURE` (unbekannte Key-ID, widerrufener
Schlüssel oder falsche Signatur). Ein Ticket mit gültiger Signatur, aber ohne lokalen Datensatz wird online
als #1 entschieden; offline darf die App es allein aufgrund der Signatur einlassen (es wird später
hochgeladen und zusammengeführt).

Warnungen (nur CHECK_IN, in dieser Reihenfolge gesammelt, blockieren nie den Einlass):

| Warnung                   | Bedingung                                                                    | Text                            |
| ------------------------- | ---------------------------------------------------------------------------- | ------------------------------- |
| `DISCOUNT_PROOF_REQUIRED` | Tickettyp mit `requiresProof`                                                | `scannerWarning` des Tickettyps |
| `WRONG_ENTRANCE`          | Eingang des Geräts und Eingang des Blocks sind beide gesetzt und verschieden | App-Text                        |
| `SEAT_FEATURE`            | Platz ist ein Rollstuhlplatz / Begleitplatz                                  | App-Text (`seatFeature`)        |
| `ADDITIONAL_PAYMENT_OPEN` | eine Nachzahlung aus einem Tarifwechsel ist offen (PROPOSED / CONFIRMED)     | App-Text                        |

### Ergebnisfarben

Die Bildschirmfarben sind Admin-Einstellungen (Einstellungen -> Scanner -> Ergebnisfarben) und werden im
Manifest als `settings.resultColors` ausgeliefert (Hex `#RRGGBB`, additives Feld; das `etag` des Manifests
ändert sich mit ihnen). Standardwerte: `accepted` #16A34A (grün), `rejected` #DC2626 (rot),
`discountProof` #FACC15 (gelb), `seatFeature` #14B8A6 (türkis), `wrongEntrance` #2563EB (blau),
`additionalPaymentOpen` #F97316 (orange).

| Scan                      | Bildschirmfarbe         |
| ------------------------- | ----------------------- |
| `REJECTED_*`              | `rejected`              |
| `ACCEPTED` ohne Warnungen | `accepted`              |
| `DISCOUNT_PROOF_REQUIRED` | `discountProof`         |
| `WRONG_ENTRANCE`          | `wrongEntrance`         |
| `ADDITIONAL_PAYMENT_OPEN` | `additionalPaymentOpen` |
| `SEAT_FEATURE`            | `seatFeature`           |

Bei mehreren Warnungen ist die Bildschirmfarbe die der ersten Warnung in `settings.warningPriority`
(`DISCOUNT_PROOF_REQUIRED` > `WRONG_ENTRANCE` > `ADDITIONAL_PAYMENT_OPEN` > `SEAT_FEATURE`); die übrigen
Warnungen erscheinen als Chips in ihrer eigenen Farbe. Die App darf Reihenfolge und Farben nicht fest
einbauen (nur auf die Standardwerte oben zurückfallen, wenn dem Manifest die Felder fehlen, z. B. bei
einem alten Server). Text auf einer Farbe: schwarz oder weiß nach Luminanz.

Check-out ist erlaubt, wenn `scanner.allowCheckOut` UND `allow_check_out` des Geräts für die Veranstaltung
gesetzt sind.

### Ticket-Weitergaben und Namensänderungen

Ein weitergegebenes Ticket liefert der Sync als Tombstone (`status: REPLACED`, Entscheidung
`REJECTED_TICKET_VOID`, ROT) und die neue Ticket-ID als neue VALID-Zeile. Ein Offline-Gerät akzeptiert
den alten QR-Code bis zu seinem nächsten erfolgreichen Sync (oder LAN-Update); dieses Fenster ist die
maximale Zeit, in der ein weitergegebenes Ticket noch gescannt werden kann. Eine Namensänderung
aktualisiert nur `attendeeName` desselben Tickets (Delta-Sync); der QR-Code ändert sich nicht.

## Offline-Merge-Regeln

Offline-Scans werden mit `POST /scans/batch` hochgeladen (`wasOffline = true` im Journal), sobald der
Server wieder erreichbar ist.

0. **Online-Scans** (`POST /scan`) werden zum Empfangszeitpunkt auf dem Server entschieden; das
   `scannedAt` des Geräts wird nicht verwendet.
1. **Append-only-Journal.** Jeder Scan wird eine Zeile in `check_in_logs` mit seinem (um die
   Uhrabweichung korrigierten) `scannedAt`. Das Journal wird nie umgeschrieben. Ohne `sentAt` wird eine
   Geräteuhr, die mehr als 5 Minuten vorgeht, auf den Empfangszeitpunkt begrenzt (Meldung
   `DEVICE_CLOCK_AHEAD`). Der rohe Payload wird nur für abgelehnte Scans gespeichert.
2. **Verarbeitungsreihenfolge.** Die Scans eines Requests werden in `scannedAt`-Reihenfolge angewendet
   (bei Gleichstand: Reihenfolge im Request). Jeder Scan wird mit `decideScan` gegen den **aktuellen**
   Serverzustand des Tickets entschieden, nachdem vorherige Scans (online oder von anderen Geräten)
   angewendet wurden.
3. **Veraltete Scans ändern nie den Zustand.** Ein Scan ist _veraltet_, wenn sein Zeitpunkt älter ist als
   `last_scan_at` des Tickets (der letzte zustandsändernde Scan). Er wird ins Journal geschrieben (Meldung
   `STALE_SCAN`), ändert aber nie `check_in_state`, `check_in_count` oder `last_scan_at`. Sein Ergebnis ist
   wie folgt definiert:
   - veralteter `CHECK_IN` älter als `first_checked_in_at`: `first_checked_in_at` / Gerät wandern zu
     diesem Scan (der früheste Einlass besitzt den Aufenthalt), und das Ergebnis ist
     `REJECTED_ALREADY_CHECKED_IN` mit der Journalmeldung `DUPLICATE_ENTRY` – genau ein Check-in pro
     Aufenthalt wird akzeptiert, egal in welcher Reihenfolge hochgeladen wird. Ausnahme: Enthält derselbe
     Upload einen `CHECK_OUT` dieses Tickets zwischen diesem Scan und dem alten ersten Einlass, waren beide
     Einlässe echt (der Gast ist gegangen und wiedergekommen), und der Scan ist `ACCEPTED` /
     `ACCEPTED_WITH_WARNING` (Meldung `STALE_SCAN_FIRST_ENTRY`),
   - jeder andere veraltete `CHECK_IN`: `REJECTED_ALREADY_CHECKED_IN`,
   - veralteter `CHECK_OUT` nach dem ersten Einlass: `ACCEPTED` (historischer Ausgang), davor:
     `REJECTED_NOT_CHECKED_IN`,
   - Ergebnisse „ungültig“ / „unbekannt“ / „Check-out nicht erlaubt“ bleiben unverändert.

   Jeder offline hochgeladene `CHECK_IN`, der mit `REJECTED_ALREADY_CHECKED_IN` beantwortet wird, wird als
   `DUPLICATE_ENTRY` ins Journal geschrieben (zwei Einlässe ohne Check-out: möglicherweise kopiertes
   Ticket); der Admin-Bereich zählt sie und markiert sie im Scan-Protokoll. Folgen: Ein später Check-in
   eines anderen Geräts kann einen Check-out nicht rückgängig machen, ein später Check-out kann einen
   neueren Check-in nicht umkehren, und ein Gast kann nach dem letzten erfassten Ausgang immer wieder
   hinein. In jedem Fall wird jeder `CHECK_IN`, der älter ist als `first_checked_in_at`, zum ersten
   Einlass, sodass „wer zuerst gescannt hat“ stimmt.

4. **Nebenläufigkeit.** Die Ticketzeilen eines Requests werden `FOR UPDATE ORDER BY id` gesperrt, sodass
   gleichzeitige Uploads und Online-Scans pro Ticket ohne Deadlocks serialisiert werden; von zwei
   gleichzeitigen Check-ins wird genau einer akzeptiert.
5. **Idempotenz.** `(device, clientScanId)` ist eindeutig: Wiederholungen liefern die erfasste
   Entscheidung (`duplicate: true`) und ändern den Zustand nie zweimal.
6. Scans für Veranstaltungen, die dem Gerät nicht zugewiesen sind, werden mit `REJECTED_WRONG_EVENT` und
   `recorded: false` beantwortet.
7. Ein Batch scheitert nie an einem einzelnen fehlerhaften Scan: Eine unbekannte `entranceId` (Eingang im
   Editor gelöscht) fällt auf die Zuweisung des Geräts zurück, und ein `payload` mit bis zu 2048 Zeichen
   wird angenommen (alles, was kein gültiger Ticket-Payload ist, z. B. länger als 400 Zeichen, ist
   `REJECTED_MALFORMED`; nur die ersten 512 Zeichen kommen ins Journal). Nur strukturelle Fehler (422)
   lehnen einen ganzen Request ab.
8. Die Wiederholung eines Batches, der noch verarbeitet wird, ist sicher: Das Journal wird nach dem
   Sperren der Ticketzeilen erneut gelesen, und der eindeutige Insert auf `(device, clientScanId)`
   entscheidet, welcher Request einen Scan anwendet.

## Admin-Bereich

- `/admin/scanners` (EVENT_MANAGER, SUPER_ADMIN verwalten; DOOR_STAFF nur lesend): gekoppelte Geräte,
  Kopplungsdialog (QR + Code, fragt ab, bis das Gerät gekoppelt ist), Bearbeiten (Name, Veranstaltungen,
  Eingang, Check-out), Sperren, App-Download (Link + QR), APK hochladen / veröffentlichen / löschen
  (SUPER_ADMIN), Check-in-Übersicht pro Veranstaltung.
- Veranstaltungs-Tab „Check-in“: Live-Statistiken (einschließlich „möglicherweise kopierte Tickets“) und das
  Scan-Journal mit Filtern (Ergebnis, Gerät), Suche und Seitenaufteilung.
- Web-Einlass `/admin/door`: Gästeliste mit manuellem Check-in / Check-out für einen Tisch oder ein
  Tablet. Er nutzt dieselbe Entscheidungslogik `processScans`, dasselbe Journal und denselben
  Ticketzustand wie die App; jeder Admin-Benutzer handelt über eine private, dauerhaft archivierte
  Gerätezeile, daher zeigt das Journal `Web (<name>)` als Gerät (`packages/core/src/scanner/web-door.ts`).
- Einstellungen -> Scanner: `serverUrl`, `allowCheckOut`, `offlineModeAllowed`, `lanSyncEnabled`,
  `syncIntervalSeconds`, `pairingCodeTtlMinutes`. Ein Handy kann `localhost` nicht erreichen: Setze
  `serverUrl` auf die Adresse des Servers im Netz der Spielstätte, sonst zeigt die Kopplungsseite eine
  Warnung.
- Das Sperren eines Geräts macht sein Token sofort ungültig (der nächste Request ist
  `401 DEVICE_REVOKED`) und rotiert das LAN-Geheimnis seiner Veranstaltungen (auch wenn ein Gerät von einer
  Veranstaltung entfernt wird).
- Eine Warnung erscheint, wenn die Scanner-Serveradresse reines `http://` zu einem öffentlichen Host ist
  (Tokens würden unverschlüsselt übertragen); private Netzadressen (10.x, 172.16-31.x, 192.168.x,
  `.local`) sind in Ordnung.
- Eine Backup-Wiederherstellung rotiert `syncEpoch` (siehe oben) und schreibt `sync_xid` aller Tickets
  auf die Wiederherstellungstransaktion um, damit wiederhergestellte Zeilen nicht endlos neu geliefert
  werden; die Geräte löschen und synchronisieren neu.
- APKs werden privat im Bucket `documents` unter `scanner-apk/` gespeichert (Größenlimit 150 MB,
  ZIP-Magic geprüft; Versionsname / -code gibt der Admin ein, das binäre Manifest wird nicht geparst) und
  sind damit Teil der Dokument-Backups.
