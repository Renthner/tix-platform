# LAN-Sync (Check-in-App, Protokollversion 1)

[English](LAN.md) | **Deutsch**

Scanner im selben WLAN der Spielstätte teilen Check-ins über EIN Master-Gerät, damit ein Ticket nicht an
Tür A und Tür B eingelassen werden kann, während das Internet ausgefallen ist. Es gibt keine
Personal-Anmeldung: Das veranstaltungsbezogene `lan.secret` aus dem Manifest ([SCANNER.de.md](SCANNER.de.md),
base64url, 32 Bytes, identisch für alle der Veranstaltung zugewiesenen Geräte, vom Server rotiert, wenn ein
Gerät gesperrt oder von der Veranstaltung entfernt wird) ist die einzige Zugangsberechtigung. Was das
bedeutet, steht unten unter „Sicherheitsmodell“.

Code: `:core`-Paket `org.tix.checkin.core.lan` (Protokoll, Kryptografie, Master-Handler, Client-Logik, ein
kleiner Socket-HTTP-Server/-Client – alles mit Unit-Tests auf der JVM), `:app`-Paket `org.tix.checkin.lan`
(NSD, Foreground-Service, Verdrahtung).

## Sicherheitsmodell (lies das, bevor du dich auf LAN verlässt)

- **Die Authentifizierung ist das gemeinsame Veranstaltungsgeheimnis und sonst nichts.** Jedes der
  Veranstaltung zugewiesene Gerät besitzt es (es ist Teil des Manifests). Wer es hat – ein Gerät des
  Personals, ein gerootetes Handy, ein gesperrtes Gerät, das noch das alte Geheimnis besitzt –, kann den
  gesamten LAN-Verkehr dieser Veranstaltung lesen, Requests als BELIEBIGE Geräte-ID senden (die Geräte-ID
  in einem Request ist eine Bezeichnung innerhalb des authentifizierten Umschlags, keine eigene
  Berechtigung) und als Master antworten, wenn es unter der Adresse des Masters erreichbar ist. Der
  Umschlag schützt vor Außenstehenden im WLAN der Spielstätte und vor Manipulation/Replay, nicht vor
  Besitzern des Geheimnisses.
- **Ein gesperrtes Gerät behält LAN-Zugang, bis der Master das rotierte Manifest abgerufen hat** (der
  Server rotiert das Geheimnis bei der Sperre). Solange das Internet ausgefallen ist, kann der Master es
  nicht abrufen: Das gesperrte Gerät bleibt im LAN vertrauenswürdig, bis die Verbindung zurück ist und der
  Master synchronisiert. Danach gibt es keine Übergangsfrist für alte Geheimnisse: Nur das AKTUELLE
  Geheimnis wird akzeptiert.
- Umgesetzte Gegenmaßnahmen:
  - Die Geräte-ID des Antwortenden ist authentifiziert (Teil der Response-AAD) und muss der beworbenen /
    bekannten Master-ID entsprechen; ein Hello, dessen ID vom authentifizierten Header oder der beworbenen
    ID abweicht, ist kein gültiger Master.
  - Der Master protokolliert Geräte-ID und Pfad jedes authentifizierten Requests (begrenztes Protokoll im
    Speicher, `LanPeers.recentRequests`, nur IDs, keine Ticketdaten), sodass eine unerwartete Geräte-ID
    sichtbar wird.
  - Der Master entscheidet nur innerhalb der Veranstaltung des authentifizierten Umschlags: Ein Ticket
    einer anderen Veranstaltung ist ROT (`REJECTED_WRONG_EVENT`), eine Zeile einer anderen Veranstaltung
    wird nie ersetzt.
  - Nur Quellen im lokalen Netz (Loopback, privates IPv4, Link-Local, IPv6 Unique-Local) bekommen eine
    Verbindung; eine globale IPv6-Adresse, die das Handy über Mobilfunk erreicht, wird verworfen, bevor sie
    einen Slot belegt.
  - Verbindungsobergrenzen und harte Fristen (siehe „Transport“).
- Zwei Master für eine Veranstaltung sind möglich, wenn zwei Geräte den Master-Modus einschalten. Beide
  durchsuchen DNS-SD, zeigen eine deutliche Warnung, wenn ein anderer Master eine ihrer Veranstaltungen
  bedient, und Clients, die beide sehen, wählen deterministisch einen aus (siehe „Master-Auswahl“). Lass
  genau einen Master eingeschaltet.

## Rollen und Vorrang

- **Server online**: Jedes Gerät spricht direkt mit dem Server. LAN ruht (Clients pingen nur den Master).
- **Server nicht erreichbar, Master erreichbar**: Ein Client schickt den Scan an den Master, der entscheidet.
- **Beide nicht erreichbar**: Das Gerät entscheidet allein (wie bisher) und meldet den Scan später an den
  Master.
- Der **Master** (Einstellungen -> LAN, nur möglich, wenn der Server ein LAN-Geheimnis geliefert hat) nutzt
  seine normale Kette (Server -> lokal) und bedient zusätzlich LAN-Requests aus derselben lokalen
  Datenbank. Jedes Read-Modify-Write von Ticketzeilen (eigene Scans, LAN-Requests, Serverantworten,
  Delta-Seiten, Upload-Ergebnisse, LAN-Zustände) läuft unter einer Sperre (`dbLock`, immer vor der
  Room-Transaktion genommen), und eine Entscheidung und ihr Schreiben geschehen in einem kritischen
  Abschnitt, sodass sie nicht kollidieren können (z. B. kann eine Stornierung aus einer Delta-Seite nie von
  einer Entscheidung überschrieben werden, die das Ticket einen Moment vorher als gültig gelesen hat).
- Pro Scan auf einem Client: Server (falls nutzbar und das Ticket keinen ungesendeten lokalen Zustand hat)
  -> LAN-Master -> lokal. Ausnahme: Macht der eigene ungesendete Zustand dieses Geräts die Antwort bereits
  ROT (z. B. das Ticket ist hier eingecheckt und der Check-in noch nicht gemeldet), wird der Master nicht
  gefragt – er könnte es nicht wissen und würde den Gast erneut einlassen.
- Der Master „leitet nicht an den Server weiter“: Jeder Scan wird von dem Gerät hochgeladen, das ihn
  gemacht hat, mit dessen eigener Geräte-ID und `clientScanId` (Journalzeile `decidedBy = LAN`,
  `uploaded = false`), sodass das Server-Journal korrekt und idempotent bleibt. Der Master schreibt nur
  den Ticketzustand (keine Journalzeile).
- Fehlerbehandlung: Scan-Timeout 800 ms als harte Frist pro LAN-Aufruf (eine Gegenstelle, die Bytes
  tröpfeln lässt, kann sie nicht überschreiten; der Socket wird beim Timeout geschlossen, und der Scan
  fällt auf eine lokale Entscheidung zurück); bei einem Fehler wird der Master 5 s lang übersprungen (kein
  Hängen), ein 401 für eine Veranstaltung sperrt nur diese Veranstaltung für 15 s.

## Erkennung und Master-Auswahl

DNS-SD-Servicetyp `_tixscan._tcp`, TXT: `v` (Protokoll), `id` (Geräte-ID des Masters), `n` (Name, <= 40),
`ev` (kommagetrennte 8-Hex-Hashes `sha256("tix-lan-ev:" + eventId)[0..4]`, <= 20). Keine Geheimnisse,
keine Veranstaltungs-IDs. Der Hash filtert nur vor; das verschlüsselte `hello` entscheidet. Fallback:
manuell `host:port` in den Einstellungen (auch `[v6]:port`; sowohl gefundene als auch manuelle Adressen
müssen `ServerUrlPolicy` bestehen: nur privat / Link-Local / Loopback). Während des Bewerbens/Suchens wird
ein WifiManager-Multicast-Lock gehalten. Die Bewerbung wird neu registriert, sobald sich die Menge der
bedienten LAN-Veranstaltungen oder der Gerätename ändert.

Ein **gültiges Hello** setzt voraus, dass die Antwort sich entschlüsseln lässt (das beweist das
Geheimnis), dass die enthaltene Geräte-ID dem authentifizierten Response-Header entspricht und – sofern
aus der Bewerbung bekannt – der beworbenen Geräte-ID.

**Auswahlregel (eine Regel, auf jedem Client gleich):**

1. Der aktuelle Master bleibt, solange er antwortet (kein Hin- und Herspringen).
2. Andernfalls werden ALLE Kandidaten (bis zu 16) parallel mit 600 ms Timeout abgefragt, und unter den
   gültigen Antworten gewinnt der **zuletzt erfolgreiche Master**, wenn er antwortet, sonst der mit der
   **niedrigsten Geräte-ID**.
3. Die Warnung vor doppelten Mastern auf einem Client stammt aus der Live-DNS-SD-Liste (mehr als ein
   Master bewirbt eine seiner Veranstaltungen) und verschwindet, wenn der zweite Master abgeschaltet
   wird. Der Master selbst durchsucht DNS-SD (solange der Master-Modus an ist) und zeigt dieselbe Warnung,
   wenn ein anderes Gerät eine seiner Veranstaltungen bewirbt.

## Transport

HTTP/1.1, ein Request pro Verbindung, nur `POST`, Bodies mit `Content-Length` (kein Chunked Encoding),
Standardport 47800 (konfigurierbar). Request- und Response-Bodies sind auf 1 MiB begrenzt; Puffer wachsen
mit den tatsächlich ankommenden Bytes (keine Allokation nach der angekündigten Länge). Der Body ist
Ciphertext + Tag (die Nonce reist in einem Header); sämtliches JSON steckt im Umschlag. Einfache
`java.net`-Sockets (kein Ktor-Server, kein OkHttp: Das Server-Token geht nie an eine Gegenstelle).

Server-Limits: höchstens 32 Verbindungen (8 davon reserviert für Quellen, die sich in den letzten 5
Minuten erfolgreich authentifiziert haben, damit nicht authentifizierte Gegenstellen den Server nicht
füllen können), höchstens 4 pro Quelle (IPv6-Gegenstellen werden pro /64-Präfix gezählt); jede Phase einer
Verbindung (Request lesen, Antwort schreiben) hat eine harte Frist von 3 s, die ein Timer durch Schließen
des Sockets durchsetzt (Slow-Loris-sicher); ein Handler-Fehler antwortet mit 500 und gibt den Slot immer
frei. Bricht der Listener weg, schließt der Server seinen Socket (`isRunning` wird false), und der
Status-Ticker im App-Scope (alle 2 s, auch mit der App im Hintergrund) startet ihn neu; die sichtbare
Activity startet ihn ebenfalls neu.

## Umschlag (AES-256-GCM)

- Schlüssel: `HKDF-SHA256(ikm = lanSecret of the event, salt = empty, info = "tix-lan-v1", 32 bytes)`.
- Pro Nachricht eine zufällige 96-Bit-Nonce; Body = `ciphertext || 16-byte tag`.
- Request-Header (im Klartext): `X-Tix-Event`, `X-Tix-Device`, `X-Tix-Ts` (ms, serverkorrigierte Uhr),
  `X-Tix-Nonce` (base64url), `X-Tix-Key` (Key-ID = base64url(SHA-256(secret)[0..8])).
- Request-AAD: `"tix-lan-v1\n" + method + "\n" + path + "\n" + eventId + "\n" + ts + "\n" + deviceId`.
- Response-Header: `X-Tix-Event`, `X-Tix-Device` (Master), `X-Tix-Ts`, `X-Tix-Nonce`.
  Response-AAD: `"tix-lan-v1\nRESPONSE\n" + path + "\n" + eventId + "\n" + ts + "\n" + masterDeviceId + "\n" + requestNonce`
  (an den Request gebunden, sodass eine alte Antwort nicht auf einen neuen Request wiederholt werden kann).
- Prüfungen des Empfängers: Veranstaltung bekannt (hat ein Geheimnis), Key-ID, `|ts - now| <= 60 s`,
  GCM-Tag, Nonce noch nicht gesehen (begrenzter LRU mit Key `deviceId:nonce`, erst nach erfolgreicher
  Entschlüsselung befüllt). Der Cache liegt nur im Speicher, daher kann er in den ersten 60 s nach dem
  Start des Master-Servers nicht wissen, was vor dem Neustart bedient wurde: In diesem Fenster werden nur
  Requests mit einem Zeitstempel _nach_ dem Start akzeptiert (sonst ein nacktes `401`; ein legitimer
  Client wiederholt einfach mit frischem Zeitstempel), sodass ein vor dem Neustart mitgeschnittener
  Umschlag nicht wiederholt werden kann.
- Jedes Authentifizierungsproblem ist ein nacktes `401` ohne Body. Zwei Fälle ergänzen `X-Tix-Error`
  (keiner verrät etwas Verwertbares): `key-mismatch` (die Key-ID ist ein Hash-Präfix; die App zeigt
  „LAN-Schlüssel veraltet - mit Server synchronisieren“) und `clock` (der Zeitstempel liegt außerhalb des
  60-s-Fensters, geprüft vor jeder Entschlüsselung; die App zeigt „Uhrzeit weicht vom Master ab -
  Zeiteinstellungen prüfen“). Nur das AKTUELLE Geheimnis wird akzeptiert; es gibt keine Übergangsfrist
  für alte Geheimnisse.
- `404` unbekannter Pfad / `400` fehlerhafter Body / `500` interner Fehler werden nach der
  Authentifizierung gesendet.

## Nachrichten (JSON, `ScannerJson`, alle unter `/lan/v1`)

Alle sind `POST` (ein GET mit Body wäre nicht standardkonform; auch `hello` ist ein POST).

| Pfad     | Request                                              | Response                                                                                        |
| -------- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `/hello` | `{deviceName}`                                       | `{protocol, deviceId, deviceName, events[]}`                                                    |
| `/scan`  | `{scan: ScanRequest, deviceName}`                    | `{clientScanId, result, notice, warnings, warningTexts, ticket, firstScan, state, provisional}` |
| `/sync`  | `{eventId, cursor, limit}`                           | `{changes: LanTicketState[], nextCursor, hasMore, maxCursor, epoch}`                            |
| `/scans` | `{deviceName, scans: [{scan: ScanRequest, result}]}` | `{results: [{clientScanId, applied}]}`                                                          |

- `/scan`: Der Master prüft die Signatur selbst und wendet dieselbe `decideScan`-Tabelle mit dem Eingang
  und dem Namen des scannenden Geräts an (`firstCheckedInDeviceName` = der Client). Die Entscheidung ist an
  die Veranstaltung des authentifizierten Umschlags gebunden (siehe „Sicherheitsmodell“). Die
  Check-out-Berechtigung prüft der Client vor der Anfrage UND der Master mit seinem eigenen, vom Server
  gelieferten Flag dieser Veranstaltung (`allowCheckOut`): Ein `CHECK_OUT`, den die
  Veranstaltungskonfiguration des Masters verbietet, wird mit `REJECTED_CHECK_OUT_NOT_ALLOWED` (ROT)
  beantwortet und ändert nichts, sodass ein Client mit veralteter Konfiguration nie dort auschecken kann,
  wo der Server es verbietet. Idempotent pro `(deviceId, clientScanId)` (ein Client, der in den Timeout
  lief und mit derselben ID lokal entschied, erhält bei der Wiederholung dieselbe Antwort; ein anderes
  Gerät mit derselben ID nicht). Die Antwort wird gespeichert (Room-Tabelle `lan_scan_answers`, die
  neuesten 5000 bleiben, in derselben Transaktion wie der Ticketzustand geschrieben), sodass eine
  Wiederholung nach einem Neustart des Masters die gespeicherte Antwort erhält statt ROT „bereits
  eingecheckt“. `state` enthält die Check-in-Felder des Tickets, damit der Client sie spiegelt (auch bei
  ROTEN Ergebnissen, z. B. bereits eingecheckt).
- `/sync`: Änderungsfeed der Tickets, deren Zustand sich auf dem Master geändert hat (Scans, gemeldete
  Scans und Status-/Check-in-Änderungen, die er vom Server erfahren hat); `cursor` ist eine Position
  (`tickets.lanSeq`). `epoch` benennt die Generation des Zählers des Masters: Ein Client, dessen
  gespeicherte Epoche für diesen Master abweicht, verwirft seinen Cursor und beginnt bei 0 (ein Master,
  dessen Daten gelöscht wurden / der neu gekoppelt wurde, zählt wieder ab 1, was ein reiner Cursor nicht
  erkennen kann). Ein Client-Cursor über `maxCursor` (ein älterer Master ohne Epoche) wird ebenfalls bei 0
  neu gestartet. Clients ziehen nur, solange der Server nicht nutzbar ist.
- `/scans`: Offline-Scans, die der Client allein entschieden hat (`decidedBy = LOCAL`, älteste zuerst). Die
  Marke „gemeldet bis“ wird pro (Master, Veranstaltung) geführt und zählt lokale Journalzeilen
  (Anfügeposition), nicht Scanzeiten: Ein neuer Master erhält jeden Scan, den er nicht bestätigt hat, und
  eine Uhrkorrektur kann keinen Scan verstecken. Der Master übernimmt akzeptierte Scans mit der
  Veraltungsregel des Servers (`Merge.afterReportedScan`): Ein Scan, der älter ist als der letzte Scan des
  Tickets, ändert nie den Zustand; ein veralteter Check-in, der älter ist als der erste Einlass, verschiebt
  nur die Angaben zum ersten Einlass; Duplikate (gleiches Gerät und `clientScanId`) werden ignoriert. Ein
  gemeldeter `CHECK_OUT` wird nur übernommen, wenn das eigene Veranstaltungs-Flag `allowCheckOut` des
  Masters gesetzt ist (wie bei `/scan`); andernfalls wird er mit `applied = false` beantwortet und ändert
  nichts. Der Client behandelt `applied = false` als endgültig (jedes Ergebnis des Batches wird bestätigt
  und die Marke rückt weiter, sodass nichts ewig wiederholt wird). Ein Scan gilt erst als erledigt, wenn
  sein Commit erfolgreich war.

## Zustandsregeln

- `tickets.lanDirty` markiert Check-in-Felder, die aus dem LAN gelernt bzw. dafür entschieden wurden und
  die der Server womöglich noch nicht kennt. Eine Delta-Zeile vom Server überschreibt sie erst, wenn ihr
  `lastScanAt` (geparst, nicht als String verglichen) unseren Wert erreicht; ein Tombstone gewinnt immer.
  `localDirty` behält seine alte Bedeutung (eigene ungesendete Journalzeilen). Ein erzwungener Resync /
  Epochenwechsel löscht nur Zeilen, die weder `localDirty` noch `lanDirty` sind, und leert im selben Reset
  die LAN-Cursor (und Epochen) aller Master.
- `lanSeq` nummeriert Zustandsänderungen auf dem Master. Es stammt aus einem persistenten Zähler
  (einzeilige Tabelle `lan_state`), der in derselben Transaktion wie die Änderung erhöht wird, sodass eine
  Position nie wiederverwendet wird – auch nicht, nachdem Zeilen gelöscht wurden. Die Tabelle enthält
  außerdem die `epoch` des Zählers (mit der Zeile angelegt; das Löschen der Datenbank beginnt eine neue).
- Auch vom Server gelernte Änderungen erhalten eine Position: Eine Delta-Zeile, die den Status oder ein
  Check-in-Feld ändert, erhöht `lanSeq`, sodass Stornierungen und anderswo gemachte Check-ins die
  LAN-Clients über den Feed erreichen.
- Ein Client übernimmt einen Nicht-VALID-Status vom Master (ein Tombstone, geprüft vor der Zeitregel, vom
  LAN nie wiederbelebt) und legt für ein ungültiges Ticket, das er noch nicht kennt, eine Tombstone-Zeile
  an, sodass ein Scan davon ROT ist.
- Room-Schema: v1 (Basis des Release 0.1.0) enthält `tickets.lanDirty` / `lanSeq`, `lan_state`, `scan_journal.seq`
  und `lan_scan_answers` (nie destruktiv; exportiertes Schema in `app/schemas`; jede spätere Änderung braucht Migration + Test).

## Android

- Master: Foreground-Service `LanMasterService`, Typ `connectedDevice` (Netzwerk-/Peer-Service; seine
  vorausgesetzte Berechtigung ist `CHANGE_WIFI_MULTICAST_STATE`). `dataSync` wird nicht verwendet
  (Zeitlimit ab Android 15). Berechtigungen: `ACCESS_WIFI_STATE`, `CHANGE_WIFI_MULTICAST_STATE`,
  `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_CONNECTED_DEVICE`, `POST_NOTIFICATIONS` (angefragt, wenn der
  Schalter eingeschaltet wird; der Service läuft auch ohne, nur die Benachrichtigung ist ausgeblendet). NSD
  braucht kein `NEARBY_WIFI_DEVICES`.
- Der Service wird aus der sichtbaren App gestartet (Schalter in den Einstellungen, `MainActivity`;
  Hintergrund-Startbeschränkungen ab Android 12) und ist `START_STICKY`: Nachdem der Prozess beendet wurde,
  startet ihn das System neu, und er wartet, bis die gekoppelte Konfiguration geladen ist, bevor er den
  Server startet (er fährt den Master nie herunter, nur weil die Konfiguration noch nicht geladen ist).
  Solange der Master-Modus an ist, betreibt der Service auch die Server-Sync-Schleife, sodass der Master
  Tickets und Stornierungen auch mit der App im Hintergrund weiter abruft (sie wird mit der eigenen
  Schleife der Activity zusammengelegt).
- Lehnt das System `startForeground` ab (z. B. `ForegroundServiceStartNotAllowedException` nach einem
  Sticky-Neustart im Hintergrund), beendet sich der Service selbst und setzt ein dauerhaftes Flag; der
  Scanner-Bildschirm zeigt eine rote Zeile, bis das Personal sie wegtippt (oder den Master-Modus
  umschaltet). Der Master läuft wieder, sobald die sichtbare App ihn startet.
- NSD (Client-Seite): Eine aufgelöste Adresse wird nur akzeptiert, wenn `LanSourcePolicy.isLanSource` sie
  erlaubt (privat, Link-Local, Loopback, ULA), so wie die Server-Seite es für Gegenstellen tut. Vor
  Android 14 kann ein hängendes `resolveService` die einzige Resolve-Warteschlange dauerhaft blockieren:
  Jedes Resolve bekommt einen Timeout von 5 s, der das Flag zurücksetzt und weitermacht.
- Ein Ergebnis, das das Gerät allein entschieden hat, weil ein nutzbarer Master nicht rechtzeitig
  antwortete (oder ablehnte), trägt `lanFallback`, und der Ergebnisbildschirm zeigt dezent die Zeile „Auf
  diesem Gerät entschieden (LAN-Master zu langsam oder nicht erreichbar)“. „Kein Master bekannt“ ist der
  normale Offline-Fall und zeigt nichts an.
- Solange der Master-Modus an ist, hält der Service WifiLocks (der WLAN-Chip würde sonst bei
  ausgeschaltetem Bildschirm in den Energiesparmodus gehen und anderen Türen mit Sekunden Verzögerung
  antworten): `WIFI_MODE_FULL_LOW_LATENCY` ab API 29 (die Plattform wendet ihn nur an, solange der
  Bildschirm an ist und die App im Vordergrund läuft) plus `FULL_HIGH_PERF` auf API 28-33 (funktioniert
  bei ausgeschaltetem Bildschirm; ab API 34 veraltet und wirkungslos, dort bleibt nur Low Latency) und
  einen partiellen Wake-Lock (der Foreground-Service hält den Prozess am Leben, nicht die CPU: Bei
  ausgeschaltetem Bildschirm darf die CPU schlafen, und der Server-Thread liefe nur, wenn etwas anderes
  sie weckt). Beide sind nicht referenzgezählt (`MasterLocks`), werden in `onStartCommand` erworben (ein
  Sticky-Neustart stapelt sie nicht) und in `onDestroy` in einem `finally` freigegeben (auch wenn der Start
  scheitert und der Service sich selbst beendet); der Wake-Lock hat zusätzlich einen Sicherheits-Timeout
  von 12 h, den der Service stündlich erneuert (`acquire(timeout)` auf einem gehaltenen, nicht
  referenzgezählten Lock startet den Timeout neu); ein Prozessende gibt alles frei.
  **Betriebsempfehlung:** Lass den Master am Ladekabel und für die zuverlässigsten Antworten mit
  eingeschaltetem Bildschirm (der Scanner-Bildschirm hält ihn an) und die App von der Akku-Optimierung
  ausgenommen; ab API 34 gibt die Plattform überhaupt keine WLAN-Garantie bei ausgeschaltetem Bildschirm.
  Zusätzliche Berechtigungen: `WAKE_LOCK`, `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`. Einstellungen -> LAN
  zeigt einen Hinweis und einen Button für einen Tipp (`ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`,
  Fallback auf die Liste der Akku-Einstellungen), solange die App nicht von der Akku-Optimierung
  ausgenommen ist; die App wird per Sideload installiert, daher gilt die Play-Richtlinie zu dieser
  Berechtigung nicht.
- Der Server-Socket lauscht auf allen Interfaces: Jeder Request muss den Quellfilter und den Umschlag
  bestehen, und eine wechselnde WLAN-Adresse braucht kein neues Binden.
- Backup: `allowBackup=false` plus `dataExtractionRules` (ab API 31) und `fullBackupContent` (älter), die
  jede Domain vom Cloud-Backup UND von der Übertragung von Gerät zu Gerät ausschließen (die Datenbank
  enthält das an den Keystore gebundene Gerätetoken und das Scan-Journal).

## Bekannte Einschränkungen

- Solange der Master online ist, erreichen Scans, die Online-Clients direkt an den Server schicken, den
  Master erst mit seinem nächsten Delta-Sync (er ruft dafür kein `/scan` auf: Das würde einen zweiten Scan
  unter der Geräte-ID des Masters erfassen).
- Scans, die ein Client an den Server geschickt hat, werden nicht an den Master gemeldet (der Master
  erfährt sie vom Server).
- LAN-Clients ziehen alle 10 s; das LAN-Protokoll ist die Tickettabelle selbst (keine eigene
  Protokolltabelle).
- Ein gesperrtes Gerät behält LAN-Zugang, bis der Master das rotierte Manifest abgerufen hat (siehe
  „Sicherheitsmodell“).
- Nicht auf echten Geräten getestet (NSD, Multicast-Lock, Foreground-Service, Sticky-Neustart,
  Keystore-Fehler).
