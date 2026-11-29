# Tickets und signierte QR-Codes

[English](TICKETS.md) | **Deutsch**

Tickets werden ausgestellt, sobald eine Bestellung PAID wird (auch kostenlose 0-EUR-Bestellungen): ein
VALID-Ticket pro CONFIRMED-Bestellposition. Jedes Ticket trägt einen QR-Payload, der mit einem
**veranstaltungsspezifischen Ed25519-Schlüssel** signiert ist, sodass ein Scanner die Echtheit offline
nur mit dem öffentlichen Schlüssel der Veranstaltung prüfen kann.

Code: `packages/shared/src/tickets/qr.ts` (Format, isomorph), `packages/shared/src/server/ed25519.ts`
(Node-Signierhilfen), `packages/core/src/tickets/{keys,issue}.ts` (Schlüssel, Ausstellung, Backfill).

## QR-Payload-Format „tix v1“

```
tix://v1/{keyId}.{eventId}.{ticketId}.{seatInfo}.{signature}
```

Die Segmente werden durch einen literalen `.` getrennt; kein Segment enthält einen `.` (alle sind
base64url oder die Key-ID).

| Segment     | Kodierung                                                                                                  |
| ----------- | ---------------------------------------------------------------------------------------------------------- |
| `keyId`     | `[A-Za-z0-9_-]{1,16}` (der Server erzeugt 8 Zeichen). Wählt den öffentlichen Schlüssel (Rotation/Widerruf) |
| `eventId`   | UUID -> ihre 16 Rohbytes -> base64url ohne Padding (22 Zeichen)                                            |
| `ticketId`  | wie `eventId`                                                                                              |
| `seatInfo`  | UTF-8-String (max. 80 Bytes, darf leer sein) -> base64url ohne Padding                                     |
| `signature` | 64-Byte-Ed25519-Signatur (RFC 8032, reines Ed25519, kein Prehash/Kontext) -> base64url, ohne Padding       |

base64url = Alphabet aus RFC 4648 Abschnitt 5 (`A-Z a-z 0-9 - _`), **kein `=`-Padding**. Decoder müssen
Padding, andere Zeichen und nicht kanonische Restbits ablehnen (der neu kodierte Wert muss der Eingabe
entsprechen).

**Signierte Bytes:** die UTF-8-Bytes des Payload-Strings bis ausschließlich zum **letzten** `.` – also
`tix://v1/{keyId}.{eventId}.{ticketId}.{seatInfo}` einschließlich des Präfixes `tix://v1/`. Das
Signatursegment ist alles nach dem letzten `.`.

**Inhalt von seatInfo** (informativ, durch die Signatur authentifiziert; die Blockbezeichnung entfällt,
wenn `show_label_on_ticket` des Blocks ausgeschaltet ist):

- Sitzplätze: `{block}|{row}|{seat}` (ausgeblendete/leere Teile behalten ihr `|`, z. B. `|R5|12`)
- Stehplatzbereiche: `GA:{block}`
- `|` innerhalb von Bezeichnungen wird durch `/` ersetzt; der String wird an einer Codepoint-Grenze auf
  80 UTF-8-Bytes gekürzt.

**Prüfung (Scanner):**

1. Präfix und genau 5 durch `.` getrennte Segmente prüfen;
2. `eventId`/`ticketId` zu je 16 Bytes und die Signatur zu 64 Bytes dekodieren (striktes base64url);
3. **WRONG_EVENT:** Die `eventId` des Payloads muss der Veranstaltung entsprechen, für die der Scanner
   eincheckt (`verifyTicketPayload(payload, expectedEventId, resolver)`); andernfalls ablehnen, noch vor
   jeder Schlüsselsuche;
4. den 32-Byte-Public-Key über **`(eventId, keyId)`** nachschlagen (Resolver müssen beides verwenden;
   Key-IDs sind nur pro Veranstaltung eindeutig) – ein unbekannter oder REVOKED-Schlüssel bedeutet
   ungültig, RETIRED-Schlüssel sind weiterhin gültig;
5. die Ed25519-Signatur über die signierten Bytes prüfen. Prüfer müssen **Signaturen ablehnen, deren
   Skalar-Hälfte `S` >= der Gruppenordnung L ist** (RFC 8032 Abschnitt 5.1.7; die letzten 32 Bytes der
   Signatur, Little Endian), damit eine Signatur nicht in eine zweite gültige Schreibweise umgeformt werden
   kann. Der WebCrypto-/Node-Prüfer tut das; der Kotlin-Scanner muss es explizit prüfen, falls seine
   Bibliothek es nicht tut.

Eine gültige Signatur beweist nur die Echtheit; Stornierung (`status != VALID`) und Mehrfach-Scans
werden anhand der synchronisierten Ticketliste entschieden. **Mehrfach-Scans über die `ticketId`
erkennen, nie über den Payload-String** (ein neu ausgestelltes Ticket hat eine neue ID; dasselbe Ticket
kann nie als anderer Payload vorgezeigt werden, aber ein String-Vergleich ist fehleranfällig). Tickets,
die nach dem letzten Sync gekauft wurden, werden allein über die Signatur geprüft.

Größe: Ein typischer Payload hat etwa 160-175 Zeichen (der Vektor unten hat 163).

### Testvektor

Seed (privater Schlüssel, 32 Bytes): `000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f`

Öffentlicher Schlüssel (base64url): `A6EHv_POEL4dcN0Y50vAmWfk1jCbpQ1fHdyGZBJVMbg`

| Feld     | Wert                                   |
| -------- | -------------------------------------- |
| keyId    | `k1`                                   |
| eventId  | `00000000-0000-4000-8000-000000000001` |
| ticketId | `00000000-0000-4000-8000-000000000002` |
| seatInfo | `Parkett\|R5\|12`                      |

Signierte Bytes:

```
tix://v1/k1.AAAAAAAAQACAAAAAAAAAAQ.AAAAAAAAQACAAAAAAAAAAg.UGFya2V0dHxSNXwxMg
```

Payload (163 Zeichen):

```
tix://v1/k1.AAAAAAAAQACAAAAAAAAAAQ.AAAAAAAAQACAAAAAAAAAAg.UGFya2V0dHxSNXwxMg.rtTDrMv6GaEmTIQMvUPkOC7LGLnEOSzp816oE6eIZdLaTuccet2SFH1H-UxDjs-uXuucamvw30cb6SeM4bMkBA
```

Ed25519 ist deterministisch, eine konforme Implementierung muss die Signatur also exakt reproduzieren.
Der Vektor wird in `packages/shared/test/tickets.test.ts` geprüft.

## Signaturschlüssel

Tabelle `event_signing_keys` (eine Zeile pro Schlüssel, genau ein ACTIVE pro Veranstaltung):

- Der private Schlüssel ist der 32-Byte-Seed, gespeichert als Secret-Box-JSON `{"seed": "<base64url>"}`
  mit der AAD `signing-key:<event_signing_keys.id>` (UUID der Zeile), sodass ein Ciphertext nicht in eine
  andere Zeile verschoben werden kann.
- `ensureEventSigningKey` legt den ACTIVE-Schlüssel bei Bedarf an; Anlage und Rotation werden pro
  Veranstaltung mit einem Advisory Lock serialisiert (der partielle Unique-Index ist die Absicherung).
- **Nebenläufigkeit:** Der ACTIVE-Schlüssel wird während der Ausstellung `FOR SHARE` gelesen, während
  Widerruf (`FOR UPDATE`) und Rotation (`UPDATE`) Zeilensperren nehmen. Die Ausstellung wartet daher auf
  einen laufenden Widerruf / eine laufende Rotation, und Widerruf/Rotation warten auf laufende
  Ausstellungen (sodass `affectedTickets` gleichzeitig ausgestellte Tickets enthält). Nach dem Warten
  wird die ACTIVE-Prüfung neu ausgewertet; ist der Schlüssel weg, fällt die Ausstellung auf den Pfad mit
  Advisory Lock zurück und nutzt den neuen ACTIVE-Schlüssel. Eine Kollision der Key-ID (zufällige 48-Bit-ID)
  wird wiederholt; ein gespeicherter Public Key, der nicht zu seinem entschlüsselten Seed passt, bricht
  das Signieren ab.
- `rotateEventSigningKey`: alter Schlüssel -> RETIRED (bestehende Tickets bleiben prüfbar), neuer
  ACTIVE-Schlüssel.
- `revokeEventSigningKey`: -> REVOKED (ein neuer ACTIVE-Schlüssel wird angelegt, wenn er aktiv war); damit
  signierte Tickets müssen neu ausgestellt werden (`reissueTicketsOfRevokedKeys`).
- `eventPublicKeys(ctx, eventId, { excludeRevoked? })` gibt `{ keyId, publicKey, status }[]` zurück. Der
  Scanner-Sync sollte `excludeRevoked: true` übergeben, damit widerrufene Schlüssel nie ausgeliefert
  werden; der Standard enthält sie mit der Markierung `REVOKED` (Admin-Ansichten), und ihnen darf nicht
  vertraut werden.

## Ausstellung

- `ensureOrderTickets(ctx, orderId)`: idempotent, pro Bestellung serialisiert (Advisory Lock
  `order-tickets:<id>`), alles oder nichts in einer Transaktion. Ticketcode: 10 Zeichen Crockford-Base32
  (ohne I, L, O, U), angezeigt als `XXXXX-XXXXX` (`formatTicketCode`, `normalizeTicketCode`).
  Teilnehmername: der Name der Position, sonst der Käufer. Nur **PAID**-Bestellungen erhalten Tickets
  (andere Status liefern keine Tickets); die Bestellzeile wird `FOR SHARE` gelesen. Erstattungs-,
  Stornierungs- und Platzwechsel-Abläufe sperren die Bestellzeile `FOR UPDATE`, um mit der Ausstellung zu
  serialisieren. Schlüssel pro Veranstaltung werden in sortierter Reihenfolge der Veranstaltungs-IDs
  geholt (Deadlock-Vermeidung).
- `processPaidOrder` (Job `order-paid` der Queue `documents`) stellt Tickets nach der Rechnung und
  **vor** der Bestätigungsmail aus; ein Fehler wiederholt den ganzen (idempotenten) Job.
- `reissueTicket`: altes Ticket -> REPLACED (`replaced_by_ticket_id`), neue ID/neuer Code/neue Signatur
  aus dem aktuellen Snapshot der Bestellposition. Der Check-in-Zustand (`check_in_state`, Zeit/Gerät des
  ersten Check-ins, Anzahl, letzter Scan) wird **auf das neue Ticket kopiert**, sodass der neue QR-Code
  eines eingecheckten Gasts eingecheckt bleibt; die alte Zeile behält ihre Historie.
- Das Stornieren einer Bestellung macht ihre VALID-Tickets ungültig (`voidTicketsForItems`, Status
  CANCELLED/REFUNDED); Erstattungen bezahlter Bestellungen rufen denselben Helfer auf.
- `reissueTicketsOfRevokedKeys` überspringt Tickets, die sich gleichzeitig geändert haben
  (`TICKET_NOT_VALID` / `TICKET_CONFLICT`), zählt nur Erfolge, gibt `{ reissued, orderIds }` zurück und
  reiht eine E-Mail `TICKETS_RESENT` pro betroffener Bestellung ein (Outbox-Zeile, nach dem Commit
  versendet).
- **Backfill:** Die Queue `documents` führt den geplanten Job `ensure-missing-tickets` aus (alle 10
  Minuten und kurz nach dem Start des Workers), der `backfillMissingTickets` aufruft:
  - PAID-Bestellungen mit fehlenden Tickets, die **in den letzten 48 Stunden bezahlt** wurden und keine
    Zeile `PAYMENT_RECEIVED_TICKETS` in `email_messages` haben, werden an den Job `order-paid`
    zurückgegeben (erneut eingereiht mit der jobId `order-paid-<id>`; BullMQ dedupliziert, solange diese
    Job-ID existiert), sodass Tickets, Rechnung und E-Mail über den normalen Weg rausgehen;
  - ältere Bestellungen (und Läufe ohne Job-Queue) erhalten Tickets **still, ohne E-Mail**, damit
    historische Bestellungen nie unerwartet angeschrieben werden;
  - VALID-Tickets, deren Signaturschlüssel REVOKED ist, werden neu ausgestellt (mit den oben genannten
    `TICKETS_RESENT`-Mails).

## Self-Service (Namensänderung, Weitergabe)

Code: `packages/core/src/tickets/self-service.ts`; Einstellungen `ticketSelfService` (global,
Einstellungen → Kundenkonten) mit Überschreibung pro Veranstaltung (Veranstaltungs-Tab „Verkauf“:
übernehmen / eigene Werte / aus). **Standardmäßig ausgeschaltet.** Kunden handeln auf der
Bestellseite (Zugriffstoken der Bestellung oder angemeldete Eigentümer); Admins können beides ohne
Richtlinie von der Bestellseite im Admin-Bereich aus. Jede Änderung wird in `ticket_changes`
gespeichert, in die Bestellhistorie und (Admin) ins Audit-Log geschrieben und ist ratenbegrenzt.

- **Richtlinie:** aktiviert, Namensänderung erlauben, Weitergabe erlauben, Frist (Stunden vor Beginn der
  Veranstaltung, 0 = bis zum Beginn), optionale Höchstzahl an Kundenänderungen pro Platz (gezählt über die
  gesamte Neuausstellungs-Kette einer Bestellposition; eine Veranstaltung kann den globalen Wert
  übernehmen, einen eigenen setzen oder „0 = unbegrenzt“, um ein globales Limit für diese Veranstaltung
  aufzuheben). Gesperrt für unbezahlte / stornierte / erstattete Tickets und für bereits eingecheckte
  Tickets. Testbestellungen und Abendkassen-Bestellungen folgen derselben Richtlinie (Freikarten der
  Abendkasse sind nicht ausgenommen; schalte die Funktion pro Veranstaltung aus, wenn sie es sein sollen).
- **Namensänderung:** Nur `tickets.attendee_name` ändert sich. Der Name ist **nicht** Teil des signierten
  QR-Payloads (`tix://v1/{keyId}.{eventId}.{ticketId}.{seatInfo}.{sig}`), Ticket-ID und QR-Code bleiben
  also. Der Tickets-Trigger erhöht `sync_version` / `sync_xid`: Scanner zeigen den neuen Namen nach ihrem
  nächsten Sync. Gespeicherte Bestell-PDFs und der gecachte Apple-Pass werden verworfen und bei Bedarf neu
  gerendert; ein bestehendes Google-Wallet-Objekt wird direkt aktualisiert. Apple-Pässe lassen sich ohne
  APNs nicht aktualisieren: Ein bereits hinzugefügter Apple-Pass behält den alten Namen, bis er erneut
  hinzugefügt wird.
- **Weitergabe:** Das alte Ticket wird `REPLACED` (Scanner-Entscheidung `REJECTED_TICKET_VOID`, ROT), für
  dieselbe Bestellposition wird ein neues Ticket (neue ID, neuer Code, neue Signatur) mit dem Empfänger als
  Teilnehmer und gesetztem `holder_email` erstellt. Bestellung, Rechnung und Zahlungen bleiben beim
  Käufer. Bestell-PDF / Wallet-Buttons / E-Mails des Käufers enthalten das Ticket nicht mehr.
- **Wer ein weitergegebenes Ticket ändern darf (Projektentscheidung):** Sobald ein Ticket
  weitergegeben wurde, kann der ursprüngliche **Käufer es nicht mehr ändern** (keine Umbenennung, keine
  erneute Weitergabe; die Bestellseite zeigt nur „weitergegeben an ...“). Nur der aktuelle **Inhaber** darf
  es weitergeben, auf seiner Ticketseite (`/tickets/{id}?t=...`, `POST /api/tickets/{id}/transfer`) mit
  derselben Frist, denselben Limits und derselben Richtlinie; der Inhaber kann es nicht umbenennen (der
  Name ist der, den der Weitergebende eingetragen hat). **Admins können jederzeit eingreifen**,
  einschließlich der **Rückgabe des Tickets an den Käufer**: Eine Admin-„Weitergabe“ an die eigene
  Adresse des Käufers (E-Mail der Bestellung oder E-Mail des besitzenden Kundenkontos) hebt die Weitergabe
  auf – kein `holder_email`, Teilnehmer = Name des Käufers, der bisherige Inhaber erfährt, dass das Ticket
  weg ist, und der Käufer erhält die Tickets erneut (`TICKETS_RESENT`). Für Kunden werden die Adressen des
  Käufers abgelehnt (`SELF_TRANSFER`).
- **Harte Obergrenzen gegen Missbrauch als E-Mail-Relay** (nur Kunden, unabhängig von den
  Einstellungen, auch bei „unbegrenzt“): höchstens 10 Weitergaben pro Platz insgesamt, 20 pro Bestellung
  und 5 pro Empfängeradresse innerhalb von 24 Stunden (Letzteres über alle Bestellungen hinweg). Bei
  Überschreitung kommt `TRANSFER_LIMIT_REACHED` (429) zurück bzw. der Button wird mit „Limit erreicht“
  gesperrt. Admins sind nicht begrenzt. Die Mail an den Empfänger hat einen neutralen Betreff (kein
  Käufername), die Nachricht des Absenders wird HTML-escaped und mit ihren Zeilenumbrüchen angezeigt, und
  Namen im Text werden gekürzt.
- **Benachrichtigung der Inhaber:** Der Inhaber eines weitergegebenen Tickets erhält
  `TICKET_HOLDER_UPDATED`, wenn das Ticket für ihn neu ausgestellt wird (Platz- oder Tarifwechsel,
  Rotation des Signaturschlüssels, erneute Bezahlung nach Rückbuchung einer Bankzuordnung; ein Platzwechsel
  berücksichtigt „Kunde benachrichtigen“), und `TICKET_HOLDER_CANCELLED`, wenn es ungültig wird
  (Stornierung, Erstattung, Rückbuchung, Neuzuweisung durch einen Admin). Beide enthalten nur das Ticket,
  nie Bestelldaten. **Erstattungen gehen immer an den Käufer** – der Inhaber erhält nichts zurück und wird
  darüber informiert. Mitteilungen zur Veranstaltung erreichen auch Inhaber: Der Absage-Assistent (mit
  „benachrichtigen“) sendet `EVENT_CANCELLED_HOLDER` statt `TICKET_HOLDER_CANCELLED` (eine pro Bestellung
  und Inhaberadresse, mit dem Hinweis, dass das Geld an den Käufer geht und der Inhaber sich mit ihm
  einigt), und Verschiebungsmitteilungen / Veranstaltungs-Mailings nehmen Inhaber gültiger weitergegebener
  Tickets mit ihrem Ticketseiten-Link statt des Bestelllinks in den Empfängerkreis auf. Eine
  Inhaberadresse, die der des Käufers entspricht, erhält nur die Käufermail. Nach einer Rückbuchung einer
  Bankzuordnung und einer neuen Zahlung behält das neu ausgestellte Ticket Inhaber und Teilnehmernamen
  (das jüngste frühere Ticket des Platzes trägt sie).
- **Google Wallet:** Das Objekt eines ersetzten / stornierten / erstatteten Tickets wird auf `INACTIVE`
  gesetzt (nach bestem Bemühen, vom Ticket-Backfill-Job wiederholt; Fehler werden protokolliert und
  blockieren die Änderung nie).
- **Zugang des Empfängers:** Die E-Mail `TICKET_TRANSFER_RECEIVED` (ohne Bestelldaten) verlinkt auf
  `/{locale}/tickets/{ticketId}?t=<holder token>`; `/api/tickets/{id}/{pdf|pkpass|google}` akzeptieren nur
  dieses HMAC-Token (Typ `ticket`, an die Ticket-Kette gebunden; Bestell-Tokens werden nicht akzeptiert).
  Der Link folgt Neuausstellungen für denselben Inhaber (Platzwechsel, Schlüsselrotation) und zeigt
  „weitergegeben“ / „nicht mehr gültig“, sobald das Ticket erneut weitergegeben, storniert oder erstattet
  wurde. `TICKET_TRANSFER_SENT` bestätigt dem Käufer die Weitergabe.
- **Datenschutz:** Name / E-Mail / Nachricht des Empfängers liegen in `tickets` und `ticket_changes`;
  beide gehören zum DSGVO-Export und werden mit den Bestelldaten des Kunden gelöscht. Die Mails an Inhaber
  haben keinen Bestelllink, tragen die Bestell-ID daher im Mail-Umschlag (`sourceOrderId`) und werden mit
  dem Käufer gelöscht. Die Inhaberadresse eines noch **gültigen** Tickets bleibt erhalten (ein Dritter
  behält sein Ticket); bei ungültigen Tickets wird sie gelöscht.

## Ticket-PDFs und der Designer

Code: `packages/core/src/tickets/{pdf,render,template-admin}.ts`, Layout-Schema
`packages/shared/src/schemas/ticket-template.ts`, eingebautes Design
`packages/shared/src/tickets/default-layout.ts`, Admin-Oberfläche
`apps/web/src/components/admin/ticket-designer/`.

**Auflösung der Vorlage** (pro Ticket): Überschreibung der Preiskategorie
(`price_categories.ticket_template_id`) -> Vorlage der Veranstaltung (`events.ticket_template_id`) ->
globaler Standard (`ticket_templates.is_default`, als „Standard ticket“ angelegt, nur beim ersten Mal) ->
eingebautes Design (keine DB-Zeile). Eine Vorlage, deren gespeichertes Layout nicht mehr validiert, wird
übersprungen. Vorlagen einer Veranstaltung (`event_id` gesetzt) können nur innerhalb dieser
Veranstaltung zugewiesen werden; das Löschen einer Vorlage lässt Veranstaltungen/Kategorien auf die
nächste Ebene zurückfallen; der Standard kann nicht gelöscht werden.

**Größe:** Vorlagen speichern jede Seitengröße von 20 bis 2000 mm – Tickets sind an kein DIN-Format
gebunden. Das eingebaute Design ist 150 mm breit, mit einem vollbreiten 16:9-Kopfband für das Titelbild
der Veranstaltung (damit ein empfohlenes Titelbild nicht beschnitten wird) und darunter Datenblock +
QR-Code (etwa 150 x 150 mm; die Höhe ergibt sich aus dem Seitenverhältnis des Titelbilds, siehe
`defaultTicketDesign`). Der Designer bietet Voreinstellungen und „an das Titelbild anpassen“, was das Band
in der Größe ändert und alles darunter verschiebt.

**Layout-Elemente:** Textfelder (`TICKET_FIELD_KEYS`, `STATIC_TEXT` mit `{{placeholders}}` und den
lokalisierten Bezeichnungen `{{label.date}}` ...), Bilder, Formen, `cover` (Titelbild der Veranstaltung,
`hero_image_asset_id`), die QR-Box und ein optionaler Seitenhintergrund. Sämtlicher Text wird in der
mitgelieferten **Noto Sans** gesetzt (Regular / Bold, eingebettet, sodass auch nicht lateinische Namen
korrekt gedruckt werden); ältere Layouts, die Helvetica, Times oder Courier nennen, drucken ebenfalls in
Noto Sans (Standard-Helvetica ist nur der Fallback, wenn die Schriftdateien fehlen). Langer Text bricht um
und schrumpft (bis auf 40 % der Größe, mindestens 4 pt), bis er in seine Box passt. Datumsangaben nutzen
die Zeitzone der Veranstaltung und die Sprache der Bestellung. Ist `show_label_on_ticket` aus, ist die
Blockbezeichnung in jedem Feld/Platzhalter leer (die Sitzplatzangabe im QR-Code lässt sie bereits weg).
Tickets von Testbestellungen tragen ein diagonales TEST-Wasserzeichen.

**Speicherung:** ein PDF pro Bestellung, eine Seite pro VALID-Ticket, unter
`tickets/<yyyy>/<orderNumber>.pdf` im Bucket `documents`. Es wird bei jedem Rendern überschrieben, sodass
das gespeicherte Objekt immer den aktuellen Tickets entspricht; `tickets.pdf_object_key` der enthaltenen
Tickets zeigt darauf. Downloads für Kunden und Admins werden frisch gerendert (ohne Schreiben);
Einzeltickets werden bei Bedarf gerendert und nicht gespeichert.

**Zustellung:** Der E-Mail-Anhangstyp `{ type: 'tickets', orderId }` wird beim Versand der Mail
aufgelöst. `PAYMENT_RECEIVED_TICKETS` enthält Rechnung + Ticket-PDF, `TICKETS_RESENT` das Ticket-PDF
(Admin „Tickets erneut senden“ an der Bestellung). Ein Renderfehler wird mit dem Backoff des E-Mail-Jobs
wiederholt (etwa 1 h, dann FAILED – der Admin kann erneut senden); eine Mail, deren Tickets inzwischen
ungültig wurden, geht ohne das PDF raus. Eine Mail, die `smtp.maxMessageSizeMb` (Standard 25)
überschreiten würde, geht ohne das Ticket-PDF raus (die Rechnung bleibt angehängt; die Mail verlinkt jedes
Ticket einzeln).
Routen: `/api/orders/[id]/tickets[/<ticketId>]` (Gast-Token oder Kundenkonto, wie bei Rechnungen) und
`/api/admin/orders/[id]/tickets[/<ticketId>]`.

**Vorschau:** `POST /api/admin/ticket-templates/preview` rendert einen ungespeicherten Entwurf mit
Beispieldaten oder den Daten einer gewählten Veranstaltung; der QR-Code ist ein Platzhalter und nie eine
gültige Signatur.

## Design-Export / -Import

Ein Ticket-Design lässt sich als eine Datei zwischen Systemen übertragen (`*.tixticket.json`, Format
`tix-ticket-design`, Version 1): Admin „Ticket-Designs“ (Zeilenaktion in der Liste / Kopfzeile des Editors:
Exportieren; Karte „Design importieren“ in der Liste und im Ticket-Tab der Veranstaltung). Die Datei
enthält Seitengröße, Layout (Felder, QR, Formen, Bildelemente) und die eingebetteten Bilder (Hintergrund,
Bildelemente; base64, PNG / JPEG / WebP) – keine Datenbank-IDs, Veranstaltungen, Kategorien oder
Bestellungen. Bildelemente verweisen über einen lokalen Key (`imageKey`) auf die eingebetteten Bilder.
Routen: `GET /api/admin/ticket-templates/[id]/export`, `POST /api/admin/ticket-templates/import`
(Multipart `file`, `mode` preview|import, optional `eventId`, `name`, `assignTo` = `event` | `none` |
ID einer Preiskategorie).

Der Import legt immer eine NEUE Vorlage an (in der Bibliothek oder im Besitz der Veranstaltung) und ändert
nie eine bestehende. Die Datei wird vollständig neu validiert (Zod, Obergrenze 40 MB, max. 200 Elemente,
30 Bilder); Bilder durchlaufen die normale Upload-Pipeline (Typerkennung, Größen- und
Abmessungsgrenzen, Normalisierung) und werden als private `TICKET_BACKGROUND`-Assets gespeichert; Assets,
die ein fehlgeschlagener Import angelegt hat, werden wieder entfernt. Das Titelbild der Veranstaltung wird
nicht exportiert (es stammt von der Veranstaltung, für die das Design verwendet wird).
