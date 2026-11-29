# Backups und Wiederherstellung

[English](BACKUP.md) | **Deutsch**

Admin-Bereich: **Sicherungen** (nur SUPER_ADMIN). Dort ist alles einstellbar; nichts ist fest im Code verdrahtet.

## Was gesichert wird

Ein verschlüsseltes Archiv pro Backup:

- die PostgreSQL-Datenbank (`pg_dump -Fc`, erstellt innerhalb eines exportierten Snapshots, damit Zeilenzahlen und
  Dump übereinstimmen),
- jedes Objekt der Buckets **assets** und **documents** (Bilder samt AVIF-/WebP-Varianten, Rechnungen, Tickets,
  Kontoauszüge).

Nicht Teil eines Backups: der Backup-Bucket selbst, Redis (Warenkörbe, Sperren und Queues werden neu aufgebaut)
und das Schema `retained` (das DSGVO-Löschregister, siehe unten).

Die Archive liegen in einem eigenen lokalen Speicher, abhängig vom [Speicher-Treiber](STORAGE.de.md): beim
Standard-Treiber **Dateisystem** im Verzeichnis `<STORAGE_DIR>/backups` (Standard `/data/storage/backups`), beim
Treiber **S3** im Bucket `S3_BUCKET_BACKUPS` (Standard `tix-backups`, versioniert, wenn du MinIO betreibst).
Optional wird jedes Backup zusätzlich auf ein externes S3-kompatibles Ziel kopiert (Einstellungen auf der Seite
**Sicherungen**; das bleibt bei beiden Treibern S3). Der Katalog ist der Speicher selbst
(`backups/<time>-<kind>-<id>/` mit `archive.tixbak`, `manifest.json`, `state.json`).

> **Lokale Backups sind keine externen Backups.** Mit dem Dateisystem-Treiber liegen die Backups auf demselben
> Volume wie die Dateien (und meist auf derselben Platte und demselben Server wie die Datenbank). Sie überstehen
> Container-Updates, aber nicht den Verlust der Platte. Die Seite **Sicherungen** zeigt deshalb eine Warnung,
> solange der Dateisystem-Treiber genutzt wird und kein externes Ziel aktiv ist; richte das externe Ziel ein.

Arten: `MANUAL`, `SCHEDULED`, `PRE_RESTORE` (Sicherheitskopie, die vor jeder Wiederherstellung automatisch
erstellt wird) und `PRE_UPDATE` (reines Datenbank-Backup vor Migrationen, siehe
[Backups vor Updates](#backups-vor-updates)).

## Verschlüsselung und Schlüsselbund

Die Archive sind mit AES-256-GCM in Blöcken zu 1 MiB verschlüsselt (STREAM-Konstruktion; Blockindex und
Abschluss-Flag sind authentifiziert, sodass Umsortieren, Abschneiden und Bitfehler erkannt werden). Der
Dateischlüssel wird per HKDF aus einem Schlüssel von `APP_ENCRYPTION_KEYS` abgeleitet; die Schlüssel-ID steht im
Header des Archivs.

**Um ein Backup eines anderen Systems wiederherzustellen, brauchst du dessen `APP_ENCRYPTION_KEYS`** (mindestens
den Schlüssel mit der im Backup angezeigten ID; der Datenbankinhalt darin ist mit demselben Schlüsselbund
verschlüsselt). Starte das neue System entweder mit demselben Schlüsselbund oder gib ihn bei der
Wiederherstellung ein (siehe „Ein Backup aus einem anderen System wiederherstellen"). Bewahre eine Kopie des
Schlüsselbunds außerhalb dieses Systems auf – ohne ihn lässt sich ein Backup nicht lesen.

> **Warnung:** Bewahre den Schlüsselbund (`APP_ENCRYPTION_KEYS` in `.env` und `/data/secrets`, falls du das
> erzeugte `SESSION_SECRET` nutzt) **getrennt von den Backups** auf – nie nur im Volume `tix-data`, auf dem Server
> oder auf dem externen Ziel, das auch die Backups hält. Wer diesen Ort verliert, verliert Backup und Schlüssel
> zugleich.

## Zeitplan, Aufbewahrung, Prüfung

- Zeitplan: täglich oder wöchentlich (Wochentag + Uhrzeit), in der Zeitzone des Shops, sicher bei
  Sommerzeitwechseln. Ein Termin, der um mehr als sechs Stunden verpasst wurde, wird übersprungen und als Warnung
  angezeigt. Ein fehlgeschlagener geplanter Lauf (oder ein fehlgeschlagener externer Upload) erscheint im
  Dashboard und geht optional an eine Alarm-E-Mail-Adresse.
- Aufbewahrung: Die neuesten N geplanten Backups bleiben erhalten. Manuelle und Sicherheitskopien bleiben, bis sie
  gelöscht werden, außer „Manuelle und Sicherheitskopien löschen nach (Tagen)" ist gesetzt (Backups enthalten
  personenbezogene Daten – siehe DSGVO unten). Das neueste Backup mit erfolgreicher Prüfung wird weder
  automatisch noch von Hand gelöscht.
- **Prüfen** entschlüsselt das ganze Archiv, kontrolliert Prüfsumme und Dateianzahlen, spielt den Dump in eine
  temporäre Datenbank `tix_verify_<stack tag>_<id>` ein, vergleicht die Zeilenzahlen mit dem Manifest und löscht
  die Datenbank wieder. Dafür braucht es eine Datenbankrolle, die Datenbanken anlegen darf (das
  Standard-Docker-Setup hat eine).

### Automatische Probe-Wiederherstellung

Ein Backup, das nie wiederhergestellt wurde, ist nur eine Hoffnung. Die Einstellung „Automatische
Probe-Wiederherstellung" auf der Seite **Sicherungen** (Standard **aus**; eingeschaltet: wöchentlich, Sonntag
05:00 Shop-Zeit, täglich ist möglich) lässt den Worker regelmäßig das **neueste** Backup (jeder Art) prüfen – mit
demselben Code wie „Prüfen" plus zusätzlichen Kontrollen.

> **Schalte sie bewusst ein.** Eine Probe stellt die ganze Datenbank in eine zweite wieder her; der
> Datenbankserver braucht also freien Plattenplatz von etwa **der doppelten Datenbankgröße** (und die Rolle muss
> Datenbanken anlegen dürfen). Deshalb ist sie standardmäßig aus, und bestehende Installationen starten nicht von
> selbst eine Wiederherstellung. Schalte sie ein, sobald dieser Spielraum gesichert ist.

1. Prüfsumme, vollständiger Entschlüsselungsdurchlauf, Dateianzahlen (wie bei „Prüfen");
2. Einspielen des Dumps in eine Wegwerf-Datenbank `tix_probe_<stack tag>_<random>` und Vergleich der Zeilenzahlen
   mit dem Manifest;
3. Plausibilitätsprüfungen an dieser Kopie: Die Migrationstabelle ist vorhanden und passt zum Manifest, danach
   wird die Kopie **auf die aktuelle Struktur migriert** (genau wie bei einer echten Wiederherstellung) und muss
   bei der neuesten Migration des laufenden Codes enden, und `events`, `orders`, `tickets` müssen lesbar sein
   (die Anzahlen werden festgehalten). Ein Backup einer älteren Version ist also erwartungsgemäß „im Rückstand"
   und wird aktualisiert; ein Backup einer _neueren_ Version schlägt mit `MIGRATION_NEWER` fehl.

Sicherheitsregeln:

- Der Name der Zieldatenbank muss `tix_(verify|probe)_<stack tag>_...` entsprechen und darf nie die
  Live-Datenbank sein (sonst Abbruch). Der Stack-Tag wird aus dem Namen der Live-Datenbank und dem
  Schlüsselpräfix abgeleitet, sodass Stacks, die sich einen PostgreSQL-Server teilen, nie die Datenbanken des
  anderen löschen. Die Datenbank wird danach gelöscht, auch nach einem Fehler; Reste eines abgestürzten Laufs
  (nur dieses Stacks) werden beim Worker-Start und zu Beginn der nächsten Probe gelöscht, immer unter der Sperre
  für Backup-Operationen.
- Nur ein Lauf gleichzeitig dank der Sperre für Backup-Operationen. Eine Probe startet nicht, solange ein Backup,
  eine Prüfung, ein Import oder eine Wiederherstellung läuft, der Wartungsmodus an ist oder ein
  Wiederherstellungsauftrag ansteht. Ist die Sperre belegt, wird bei einer späteren Kontrolle (alle 10 Minuten)
  erneut versucht; nichts wird pausiert und keine Sitzung der Live-Datenbank beendet. Ein verpasster Termin wird
  nachgeholt; eine fehlgeschlagene Probe wird nach 6 Stunden wiederholt, außer bei dauerhaften Fehlern
  (`CREATEDB_MISSING`, `MIGRATION_NEWER`), die auf den nächsten regulären Termin warten; die Warnung bleibt, bis
  eine Probe besteht.
- Das Archiv wird zweimal gelesen (Prüfdurchlauf + Wiederherstellung); eine Probe kostet also etwa die I/O von
  zwei Downloads plus eine Wiederherstellung auf dem Datenbankserver – plane sie außerhalb der Spitzenzeiten.
- Dateien werden über ihre Anzahl im Archiv geprüft, nicht gegen die Live-Buckets (die sich nach dem Backup
  legitim ändern).

Das Ergebnis (Zeit, Backup, Dauer, Status, Fehler, Anzahlen, angewendete Migrationen) wird auf der Seite
**Sicherungen** angezeigt (Kennzeichen der letzten Probe, Verlauf der letzten 10 Läufe, **Probe jetzt starten**
für Super-Admins), im Prüfstatus des Backups gespeichert (eine bestandene Probe schützt es also wie ein manuelles
„Prüfen") sowie in der Verlaufsdatei `backups/probe-history.json` im Backup-Bucket (letzte 50 Läufe, übersteht
eine Datenbank-Wiederherstellung) und ins Audit-Log geschrieben (`backup.probe`, Akteur SYSTEM;
`backup.probe.requested` für die manuelle Schaltfläche). Eine fehlgeschlagene Probe löst die Admin-Warnung
„Sicherung fehlgeschlagen" aus (Variante „Testwiederherstellung fehlgeschlagen", Einstellungen →
Admin-Warnungen), bis eine spätere Probe besteht; solange die Probe ausgeschaltet ist oder noch kein Backup
existiert, wird sie nicht ausgelöst.

## Backups vor Updates

Bevor der Container `tix` ausstehende Datenbank-Migrationen auf eine Installation anwendet, die bereits Daten hat,
schreibt er ein reines Datenbank-Backup im selben verschlüsselten Format (Art „Vor Update", auf der Seite
**Sicherungen** gelistet, wiederherstellbar wie jedes andere; die Wiederherstellung ersetzt die Datenbank und
lässt alle Dateien unberührt). Die neuesten 3 bleiben erhalten (`PRE_UPDATE_BACKUP_KEEP`), und sie zählen nicht
zur Aufbewahrung der geplanten / manuellen Backups. Ist der Backup-Bucket nicht erreichbar, wird das Archiv als
Datei in das Ausweichverzeichnis `PRE_UPDATE_BACKUP_DIR` geschrieben, sofern das ein eingebundenes Volume ist
(Installationen älterer Releases nutzten das Volume `pre-update-backups`; lade so eine Datei auf der Seite
**Sicherungen** hoch, um sie wiederherzustellen). Kann gar kein Backup geschrieben werden, wird die Migration
nicht angewendet (`SKIP_PRE_UPDATE_BACKUP=1` schaltet den Schritt ab). Frische Installationen überspringen ihn.

Mit dem Dateisystem-Treiber ist der „Backup-Bucket" `<STORAGE_DIR>/backups`. Der Migrationsschritt nutzt ihn nur,
wenn dieses Verzeichnis in einem **eingebundenen Volume** liegt (geprüft in `/proc/self/mountinfo`: ein Mount an
oder oberhalb des Verzeichnisses, der weder die Root-Schicht des Containers noch ein Speicher-Dateisystem ist);
sonst würde das Archiv mit dem Container verschwinden, und das Verzeichnis gilt als „nicht verfügbar"
(Ausweichziel: `PRE_UPDATE_BACKUP_DIR`, wenn eingebunden, sonst bricht das Update ab). Er protokolliert eine
Warnung, dass das Backup auf derselben Platte wie die Dateien liegt.

Das Backup enthält deine **Daten** von vor dem Update. Es wiederherzustellen ersetzt die Datenbank (Dateien
bleiben unberührt; seither hochgeladene Dateien bleiben verwaist im Speicher liegen, was harmlos ist) und führt
die Migrationen der gerade laufenden Version erneut aus: Du bleibst auf der **neuen** Version. Zurück zu einer
älteren Anwendungsversion geht nicht mehr, sobald ein neueres Schema angewendet wurde (ältere Versionen können
weder das neuere Schema noch die Backup-Art „Vor Update" lesen). Eine Compose-Datei eines älteren Releases kann
keine Backups vor Updates erstellen (das neue Image warnt dann und migriert ohne): Nutze die Compose-Datei des
laufenden Releases oder `tix-update.sh`. Das einzelne Image `tix` gilt immer als neue Compose-Datei (der
Supervisor setzt `TIX_COMPOSE_VERSION` auf die Image-Version, wenn sie nicht gesetzt ist), sodass das Backup nie
stillschweigend übersprungen wird.

## Wiederherstellung

Voraussetzungen: SUPER_ADMIN, frisch eingegebenes Passwort, ein zweiter Faktor (Authenticator- /
Wiederherstellungscode oder eine Passkey-Bestätigung; standardmäßig verlangt, Einstellung „Wiederherstellen
erfordert Zwei-Faktor-Authentifizierung", siehe
[ADMIN-SECURITY.de.md](ADMIN-SECURITY.de.md#wege-zur-wiederherstellung-des-zugangs)) und eine ausdrückliche
Bestätigung. Der Dialog zeigt, was verloren ginge: Bestellungen, Rechnungen, Zahlungen und Erstattungen, die nach
dem Backup angelegt wurden, sowie seither geänderte Zeilen.

Schritte (der Fortschritt wird live angezeigt):

1. Prüfung gegen das **authentifizierte** Manifest im Archiv: Migrationsstand nicht neuer als diese Software,
   Schlüssel vorhanden, Prüfsumme, jeder Block lässt sich entschlüsseln.
2. Wartungsmodus an (Redis-Flag mit Heartbeat). Der Shop antwortet mit 503 und einer Wartungsseite,
   PayPal-Webhooks erhalten 503 (PayPal wiederholt), neue Echtzeitverbindungen werden abgelehnt, alle Worker-Queues
   und -Schleifen pausieren. Auf laufende Jobs wird gewartet.
3. Sicherheitskopie des aktuellen Stands.
4. Andere Datenbanksitzungen werden beendet (und bleiben beendet).
5. **Eine Transaktion**: `DROP SCHEMA public` + Wiederherstellung + Zähler und Sequenzen auf
   `GREATEST(live, restored)` angehoben + dauerhafte Markierung `RESTORE_INCOMPLETE` + `COMMIT`. Ein Fehler vor dem
   Commit rollt alles zurück und lässt die Live-Datenbank unberührt.
6. Migrationen laufen vorwärts, erfasste Löschungen werden erneut angewendet, Dateien werden ersetzt
   (überzählige Dateien wandern nach `restore-quarantine/<id>/` im Backup-Bucket und werden nie gelöscht),
   Redis-Spiegel werden bereinigt.
7. Markierung und Wartungsflag werden entfernt.

Schlägt ein Schritt nach dem Commit fehl, **bleibt das System im Wartungsmodus**, und die Seite **Sicherungen**
bietet „Wiederherstellung erneut ausführen" oder „Sicherheitskopie wiederherstellen" an. Admin-Anmeldung und die
Seite **Sicherungen** bleiben erreichbar.

Nummern (Bestellungen, Rechnungen, Gutschriften, Sync-Versionen der Tickets) werden nie wiederverwendet: Die
Zähler behalten die höheren Live-Werte, die Folge kann nach einer Wiederherstellung also Lücken enthalten.

### Unvollständige Wiederherstellung: manuelle Reparatur

Die Markierung ist der Redis-Schlüssel `<REDIS_KEY_PREFIX>:maintenance:restore-incomplete` (ohne TTL). Der
normale Ausweg ist, die Wiederherstellung erneut auszuführen (oder die Sicherheitskopie wiederherzustellen) – auf
der Seite **Sicherungen**. Lässt sich die Seite selbst nicht nutzen, behebe die Ursache und lösche den Schlüssel
dann von Hand (`redis-cli DEL <prefix>:maintenance:restore-incomplete`) – aber erst, nachdem du geprüft hast, dass
Datenbank, Dateien und Migrationen in einem konsistenten Zustand sind, denn das Löschen der Markierung öffnet den
Shop sofort wieder. Solange die Markierung existiert, sind nur die Anmeldung und die Seite **Sicherungen**
erreichbar, und `/admin` leitet auf die Seite **Sicherungen** um.

### Ein Backup aus einem anderen System wiederherstellen

Ein Backup einer anderen Installation ist mit deren Schlüsselbund verschlüsselt, und die in ihrer Datenbank
gespeicherten Geheimnisse (Bank-PINs, API-Schlüssel, Ticket-Signaturschlüssel, geheime Einstellungen,
TOTP-Geheimnisse) nutzen dieselben Schlüssel. So stellst du es auf einem System mit anderem
`APP_ENCRYPTION_KEYS` wieder her:

> **Standardmäßig abgeschaltet (`TIX_ALLOW_FOREIGN_BACKUP_KEYS`).** Eine Wiederherstellung leitet den Dump des
> Archivs über `pg_restore` in `psql` – **als Datenbankbenutzer**, der im Standard-PostgreSQL-Image ein Superuser
> ist. Ein Archiv kann daher `COPY ... TO PROGRAM` oder Ähnliches enthalten und Befehle im Datenbank-Container
> ausführen. Mit den eigenen Schlüsseln dieses Systems kann so ein Archiv nur bauen, wer sie ohnehin besitzt; die
> Funktion „Schlüssel eines anderen Systems" lässt einen SUPER_ADMIN aber einen eigenen Schlüssel liefern. Deshalb
> muss der Betreiber zustimmen: Ergänze die Zeile `TIX_ALLOW_FOREIGN_BACKUP_KEYS=1` (oder `true`) in `.env`, wende
> sie mit `docker compose up -d` an (ein einfaches `docker compose restart` liest `.env` **nicht** neu), migriere,
> entferne die Zeile dann wieder und führe erneut `docker compose up -d` aus. **Mit eingeschaltetem Schalter hat
> ein SUPER_ADMIN die Macht des Datenbank-Superusers.** Solange er aus ist, ersetzt ein Hinweis mit genau dieser
> Zeile und diesem Befehl den Schlüsselbereich der Upload- und Wiederherstellungsdialoge (auch dort, wo ein Upload
> oder eine Wiederherstellung abgelehnt wurde, weil das Archiv von einem anderen System stammt), und der Server
> lehnt zwischengespeicherte Schlüssel, Schlüsselprüfungen, Uploads mit Schlüssel-Token und Wiederherstellungen
> mit Schlüsseln ab (Web-Aktionen, Upload-Route und Worker gleichermaßen). Schlüssel, die eine frühere
> Wiederherstellung bereits in der Datei der zusätzlichen Schlüssel abgelegt hat, funktionieren weiter.

1. **Hochladen**: die `.tixbak`-Datei hochladen (**Sicherungen** > **Sicherungsdatei hochladen**, SUPER_ADMIN,
   gestreamt, begrenzt durch die Einstellung „Größter Upload (MB)"). Im selben Dialog den vollständigen Wert
   `APP_ENCRYPTION_KEYS` des Quellsystems einfügen (alle Einträge, `id:base64`, durch Kommas oder Zeilen getrennt;
   ein mit eingefügtes Präfix `APP_ENCRYPTION_KEYS=` ist kein Problem). Die Datei wird vollständig geprüft (jeder
   Block authentifiziert, Prüfsumme, Manifest), bevor sie in der Liste erscheint; ohne den Schlüssel wird der
   Import abgelehnt und die Datei gelöscht (das Statusfeld sagt dann, dass dieses Backup von einem anderen System
   stammt und wo sein Schlüssel einzugeben ist – lade die Datei mit dem Schlüssel erneut hoch). In diesem Schritt
   wird nichts dauerhaft gespeichert.
2. **Wiederherstellen**: den Wiederherstellungsdialog des Backups öffnen (können die eigenen Schlüssel dieses
   Systems das Archiv nicht lesen, öffnet sich der Schlüsselbereich von selbst und nennt den Grund), den
   Schlüssel erneut einfügen und **Schlüssel prüfen** wählen. Die Prüfung liest nur den Header des Archivs und
   den ersten verschlüsselten Block und meldet „passt" / „Schlüssel-ID nicht unter den eingegebenen Schlüsseln" /
   „passt nicht (oder Datei beschädigt)"; sie startet und speichert nichts. Sie testet nur die eingefügten
   Schlüssel; können die eigenen Schlüssel dieses Systems (inklusive gespeicherter zusätzlicher Schlüssel) das
   Archiv bereits lesen, sagt sie das („bereits mit den eigenen Schlüsseln lesbar") statt „passt". Sie beweist
   nur den Archivschlüssel: Füge den vollständigen Schlüsselbund ein, denn Geheimnisse in der Datenbank können
   ältere Schlüssel-IDs des Quellbunds nutzen. Die Wiederherstellung selbst braucht die übliche Bestätigung
   (Passwort, 2FA oder Passkey, Bestätigung) – unverändert. Lass **Danach alle Geheimnisse mit dem Schlüssel
   dieses Systems neu verschlüsseln** angehakt (Standard), außer du willst den Quellschlüssel vorerst
   weiterverwenden.
3. **Nach der Wiederherstellung** bleiben die eingegebenen Einträge als **zusätzliche, nur entschlüsselnde
   Schlüssel** in `<TIX_SECRETS_DIR, Standard /data/secrets>/extra-encryption-keys` verfügbar (Überschreibung:
   `TIX_EXTRA_KEYS_FILE`; ein `id:base64` pro Zeile, Modus 0600, auf dem Datenvolume). Der gemeinsame Lader des
   Schlüsselbunds liest die Datei zusammen mit `APP_ENCRYPTION_KEYS` (der konfigurierte Schlüssel bleibt der erste
   und als einziger zum Verschlüsseln neuer Daten genutzt); laufende Web- und Worker-Prozesse lesen die Datei bei
   Bedarf ein (kein Neustart; die Datei wird neu gelesen, wenn ein Umschlag eine unbekannte Schlüssel-ID nennt,
   höchstens alle 5 s). Die Seite **Sicherungen** zeigt die IDs der zusätzlichen Schlüssel. Die Schlüssel werden
   VOR dem Ersetzen der Datenbank geschrieben (ein Fehler bricht die Wiederherstellung ohne Änderung ab); eine
   zurückgerollte Wiederherstellung kann sie zurücklassen, was harmlos ist. Die Datei wird absturzsicher ersetzt:
   in eine eindeutige, exklusiv angelegte temporäre Datei daneben geschrieben (einem Symlink unter diesem Namen
   wird nie gefolgt), mit fsync gesichert, über das Ziel umbenannt und das Verzeichnis per fsync gesichert;
   danach wird sie von der Platte zurückgelesen und mit dem Soll verglichen, und erst dann geht die
   Wiederherstellung weiter. Eine trotzdem kaputte Datei (leer, abgeschnitten) lässt Web und Worker nie in eine
   Absturzschleife laufen: Eine **leere** Datei gilt als „keine zusätzlichen Schlüssel" und wird protokolliert;
   eine **nicht lesbare Datei** wird als Fehler protokolliert, und die Prozesse laufen nur mit den konfigurierten
   Schlüsseln weiter, sodass alles, was mit einem zusätzlichen Schlüssel verschlüsselt ist, dann mit einem Fehler
   „unbekannte Schlüssel-ID" scheitert, der das Dateiproblem nennt. Repariere oder ersetze die Datei, und die
   Schlüssel werden wieder geladen (laufende Prozesse lesen sie bei Bedarf neu). Eine Wiederherstellung
   überschreibt so eine kaputte Datei nicht (die Schlüssel darin könnten verloren gehen): Repariere oder entferne
   sie zuerst.

Wie der Schlüssel transportiert wird: Die Web-Aktion parst ihn, verschlüsselt ihn mit dem AKTUELLEN Schlüssel
(Secret Box) und legt ihn höchstens eine Stunde unter einem zufälligen, nichtssagenden Token in Redis ab; der
Queue-Job und der Upload-Header tragen nur dieses Token, und der Worker verbraucht es genau einmal (`GETDEL`). Der
Schlüssel wird nie protokolliert, steht nie in Job-Daten, Audit-Einträgen, Status- oder Fehlermeldungen (der
Audit-Eintrag hält nur fest, dass ein Schlüssel übergeben wurde, und die IDs gespeicherter Schlüssel) und wird
nie an den Browser zurückgegeben. Für die Prüf- und Zwischenspeicher-Aktionen gelten Rate-Limits.

**Kollisionen von Schlüssel-IDs sind kein Problem.** Umschläge und Archive tragen nur die Schlüssel-ID, aber der
Schlüsselbund führt pro ID eine LISTE möglicher Schlüssel: Beim Entschlüsseln wird jeder unter der ID gespeicherte
Kandidat probiert (die AES-GCM-Authentifizierung erkennt den richtigen, ebenso der erste Block eines Archivs),
verschlüsselt wird immer mit dem ersten Schlüssel von `APP_ENCRYPTION_KEYS`. Das Quellsystem darf also dieselbe
ID nutzen wie dieses (beide `k1`, die ID, die ältere Versionen des Schlüsselgenerators immer verwendet haben),
und ein zweiter fremder Schlüssel darf die ID eines früheren teilen. Nur `APP_ENCRYPTION_KEYS` selbst lehnt
doppelte IDs weiterhin ab (es ist der eigene Schlüsselbund des Betreibers); die Datei der zusätzlichen Schlüssel
darf eine ID wiederholen. Identische Einträge (gleiche ID und gleiches Material) werden nur einmal gespeichert.

### Die Geheimnisse mit dem Schlüssel dieses Systems neu verschlüsseln

Nach einer Wiederherstellung mit Quellschlüssel sind die wiederhergestellten Geheimnisse (Bank-PINs,
API-Zugangsdaten, geheime Einstellungen, Ticket-Signaturschlüssel, LAN-Geheimnisse der Scanner,
TOTP-Geheimnisse der Admins, Variablen eingereihter E-Mails) noch mit dem Quellschlüssel verschlüsselt. Die
**Neuverschlüsselung** überträgt jedes davon auf den eigenen (ersten) Schlüssel dieses Systems und entfernt danach
den Quellschlüssel aus diesem System:

- **Automatisch nach der Wiederherstellung**: Der Wiederherstellungsdialog hat die Option „Danach alle
  Geheimnisse mit dem Schlüssel dieses Systems neu verschlüsseln" (standardmäßig an, beim Schlüsselfeld
  angezeigt). Der Worker reiht sie nach Abschluss der Wiederherstellung als eigenen Job ein – ein Fehler dort
  lässt nie die Wiederherstellung scheitern und hinterlässt nie die Markierung für eine unvollständige
  Wiederherstellung.
- **Später von Hand**: Solange zusätzliche Schlüssel existieren, zeigt die Seite **Sicherungen** sie mit der
  Schaltfläche **Jetzt neu verschlüsseln** (SUPER_ADMIN, frisches Passwort plus zweiter Faktor / Passkey wie bei
  einer Wiederherstellung). Es läuft derselbe Worker-Job; Fortschritt und Ergebnis (Anzahlen pro Tabelle)
  erscheinen im Statusfeld, das letzte Ergebnis bleibt auf der Seite stehen.

Was der Job tut (`packages/core/src/secrets`, `packages/core/src/backup/reencrypt.ts`):

1. Für jeden Eintrag der **Geheimnis-Registry** (Tabelle, Primärschlüssel, Wertspalte oder jsonb-Schlüssel,
   Kontext-String) liest er die Zeilen in Keyset-Reihenfolge, in Stapeln zu 200 mit je einer Transaktion und
   `FOR UPDATE`-Zeilensperren.
2. Ein Wert, den der primäre Schlüssel bereits öffnet, bleibt unberührt. Andernfalls wird er mit dem vollständigen
   Schlüsselbund entschlüsselt (konfigurierte + zusätzliche Schlüssel, alle Kandidaten pro ID), mit dem primären
   Schlüssel verschlüsselt und nur mit dem primären Schlüssel erneut entschlüsselt; das Update ist ein
   Compare-and-Swap auf den alten Umschlag und wird vor dem Commit innerhalb der Transaktion zurückgelesen. Zeilen,
   die kein bekannter Schlüssel öffnet, werden **nicht** angefasst; sie werden mit Tabelle und Primärschlüssel
   (nie mit dem Wert) gemeldet und machen den Lauf „unvollständig".
3. Der Job ist idempotent und ohne gespeicherten Cursor fortsetzbar (ein erneuter Lauf findet nur den Rest); ein
   Fehler rollt nur den aktuellen Stapel zurück, mit dem vollständigen Schlüsselbund bleibt alles lesbar.
4. Nur wenn ein abschließender Prüfdurchlauf **jeden** registrierten Wert allein mit dem primären Schlüssel
   lesen kann und nichts als unlesbar gemeldet wurde, werden die zusätzlichen Schlüssel entfernt (die Datei wird
   gelöscht, wenn kein Eintrag übrig ist). Andernfalls bleiben sie, und die Seite sagt das.
5. Anzahlen, Tabellennamen und Schlüssel-**IDs** landen im Audit-Eintrag `secrets.reencrypt`; Werte und
   Schlüsselmaterial werden nie protokolliert oder gespeichert. Die Neuverschlüsselung ändert `updated_at` nur
   dort, wo ein Trigger das tut.

Die Registry umfasst: `system_settings.encrypted_value`, `bank_connections.credentials_encrypted`,
`event_signing_keys.private_key_encrypted`, `event_scanner_secrets.lan_secret_encrypted`,
`admin_users.totp_secret_encrypted`, `admin_users.totp_pending_secret_encrypted` und den Schlüssel `variables` von
`email_messages.attachments`. Chiffretext, der nur in Redis liegt (zwischengespeicherte Quellschlüssel,
TAN-Antworten der Bank), ist kurzlebig und nie Teil eines Backups.

**Für Entwickler: einen verschlüsselten Wert ergänzen.** Füge einen Eintrag zu `SECRET_COLUMNS` in
`packages/core/src/secrets/registry.ts` hinzu (exportiere den Kontext-Helfer, statt den String zu kopieren) und die
Aufrufstelle zu `ENCRYPT_CALL_SITES` (oder zu `TRANSIENT_ENCRYPT_CALL_SITES` für Werte, die nur in Redis liegen).
Die Tests schlagen fehl, bis du das tust: `secrets-registry.test.ts` prüft jede `*encrypted*`-Spalte des
Drizzle-Schemas und jede Quelldatei, die `encrypt(` / `encryptJson(` aufruft, und
`backup-source-keys.integration.test.ts` durchsucht das Live-Schema nach umschlagförmigen Werten und braucht pro
Eintrag eine Fixture-Zeile.

**Was den Quellschlüssel nach der Neuverschlüsselung noch braucht.** _Dieses System_ braucht den Quellschlüssel
für seine Live-Daten nicht mehr, aber jedes früher erstellte Backup enthält noch Geheimnisse unter ihm: das fremde
Archiv, aus dem du wiederhergestellt hast, und jedes Backup, das dieses System zwischen Wiederherstellung und
Neuverschlüsselung erstellt hat (geplant, manuell, die Sicherheitskopie vor der Wiederherstellung und Backups vor
Updates). Um eines davon auf einem System ohne den Quellschlüssel wiederherzustellen, brauchst du den Schlüssel
erneut (derselbe Dialog). Bewahre eine Kopie von `APP_ENCRYPTION_KEYS` des Quellsystems auf, solange solche
Backups existieren. Backups, die nach der Neuverschlüsselung entstehen, enthalten nur den Schlüssel dieses
Systems.

**Schutz vor dem Verlust von Geheimnissen.**

- **Archive und Geheimnisse nutzen verschiedene Schlüsselbunde.** Backup-_Archive_ (Upload, Wiederherstellung,
  Prüfung, Probe) werden nur mit dem konfigurierten `APP_ENCRYPTION_KEYS` geöffnet; zusätzliche Schlüssel, die
  bereits in der Schlüsseldatei liegen, öffnen Archive **nur, solange `TIX_ALLOW_FOREIGN_BACKUP_KEYS` an ist**.
  Ohne den Schalter kann jemand, der einmal einen Schlüssel eingefügt hat, später kein Archiv darunter bauen (die
  Wiederherstellung läuft als Datenbank-Superuser). Die Geheimnisse _in_ der Datenbank nutzen die zusätzlichen
  Schlüssel in jedem Fall weiter. Ein abgelehntes Archiv scheitert mit den üblichen Codes des Schlüsselschritts
  (`REJECTED_KEY_UNKNOWN`, `IMPORT_KEY_UNKNOWN`, bei der Prüfung `KEY_...`).
- **Prüfung nach jeder Wiederherstellung.** Der Worker öffnet jedes registrierte Geheimnis mit den Schlüsseln,
  die dieses System hat. Bleiben einige unlesbar (falscher oder unvollständiger Quellschlüssel, ein Backup mit
  Geheimnissen eines dritten Systems), zeigt die Seite **Sicherungen** einen bleibenden roten Hinweis „N
  gespeicherte Geheimnisse können nicht gelesen werden", eine Alarm-Mail geht an die Alarmadresse der Backups,
  und der Audit-Eintrag `backup.restore` enthält die Anzahl. Der Hinweis verschwindet, wenn eine vollständige
  Neuverschlüsselung oder eine spätere Wiederherstellung nichts Unlesbares findet, oder nach **Erneut prüfen**
  (führt den Durchlauf erneut aus, z. B. nachdem die betroffenen Zugangsdaten in den Einstellungen neu
  eingetragen wurden). Die gründliche Prüfung der Probe-Wiederherstellung tut dasselbe für ihre Wegwerf-Kopie
  und lässt die Probe scheitern.
- **Schlüssel-Fingerprints in Manifesten.** Das Manifest jedes neuen Backups listet `secretKeys` –
  Fingerprints (`<keyId>:<8 hex>`, SHA-256 aus ID + Material, kein Schlüsselmaterial) der Schlüssel, die eine
  Stichprobe seiner gespeicherten Geheimnisse öffnen (ein Umschlag pro Registry-Spalte und Schlüssel-ID;
  `<keyId>:unreadable`, wenn kein Schlüssel ihn öffnet); Backups vor Updates halten sie ebenfalls fest. Ältere
  Backups haben keine: „Jetzt neu verschlüsseln" sagt, wie viele katalogisierte Backups deshalb nicht geprüft
  werden können. Der Wiederherstellungsdialog zeigt einen Hinweis, wenn das gewählte Backup Geheimnisse unter
  Schlüsseln enthält, die dieses System nicht hat, und der Schritt „Schlüssel prüfen" sagt, wie viele selbst mit
  den eingegebenen Schlüsseln noch fehlen.
- **Entfernen der zusätzlichen Schlüssel.** „Jetzt neu verschlüsseln" zählt die katalogisierten Backups, deren
  Manifeste die zu entfernenden Schlüssel nennen, und verlangt vor dem Start eine ausdrückliche Bestätigung
  (Häkchen); nach dem Lauf brauchen diese Backups wieder den Quellschlüssel.
- **Folge-Job blockiert.** Die von einer Wiederherstellung eingereihte Neuverschlüsselung wird alle 30 Sekunden
  erneut verschoben (bis zu 20-mal, etwa zehn Minuten; kein fehlgeschlagener Versuch, kein Fehlerlog), solange
  eine andere Backup-Operation die Sperre hält. Ein Hinweis „Neuverschlüsselung ausstehend" (mit Schaltfläche
  zum Ausblenden) steht auf der Seite **Sicherungen**, bis sie gelaufen ist; hat sie aufgegeben, starte sie mit
  „Jetzt neu verschlüsseln".

**Einschränkungen.**

- Die Schaltfläche „Prüfen" eines importierten fremden Backups funktioniert nur, solange der Schlüssel
  gespeichert ist (vor der Neuverschlüsselung oder nachdem du ihn für eine Wiederherstellung erneut eingegeben
  hast) **und** `TIX_ALLOW_FOREIGN_BACKUP_KEYS` an ist; sonst scheitert sie mit „Schlüssel unbekannt". Die
  geplante Probe-Wiederherstellung folgt derselben Regel.
- Docker: Die Datei liegt auf dem Datenvolume (`/data/secrets`), das sich Web und Worker im All-in-one-Image
  teilen. Bei getrennten Containern müssen sie dieses Verzeichnis teilen (oder `TIX_EXTRA_KEYS_FILE` auf einen
  gemeinsamen Pfad setzen), sonst kann nur der Prozess, der die Wiederherstellung ausgeführt hat, die
  wiederhergestellten Geheimnisse lesen. Nur der Worker schreibt (und entfernt) die Datei.
- Laufende Web-Prozesse behalten einen entfernten Schlüssel bis zum Neustart im Speicher; das ist harmlos, weil
  nichts Gespeichertes ihn mehr braucht.
- Zeilen, die niemand öffnen kann (zum Beispiel Geheimnisse eines dritten Systems), halten den Lauf
  „unvollständig" und die Schlüssel an Ort und Stelle; sie werden auf der Seite aufgelistet. Löschen oder
  Neueingeben dieser Werte lässt den nächsten Lauf vollständig durchlaufen.

### Live-Sitzplan während einer Wiederherstellung

Solange das Wartungsflag gesetzt ist, benachrichtigt das Realtime-Gateway jeden verbundenen Browser
(`maintenance:start`, Wiederholungshinweis 5 s), schließt die Sockets und lehnt neue Verbindungen ab. Der Sitzplan
zeigt den Wartungshinweis, fragt `/api/maintenance` ab und verbindet sich nach Ende der Wiederherstellung neu
(zufällige Verzögerungen verteilen die Neuverbindungen); jede Neuverbindung lädt die Platzverfügbarkeit neu (nach
einer Wartung auch den Sitzplan; Warenkorb und Warteraum-Status werden ebenfalls aktualisiert, Abendkasse und
Platztausch laden neu), sodass kein verpasstes Delta veraltete Platzfarben hinterlassen kann.

Zusätzlich führt das Gateway eine **Echtzeit-Epoche** (`<prefix>:realtime:epoch`, ein nichtssagendes Token). Die
Wiederherstellung wechselt sie zusammen mit der Redis-Bereinigung (Sperren und Warenkörbe werden gelöscht). Das
Gateway sendet sie jedem Client direkt nach dem Verbinden und allen verbundenen Clients, wenn sie sich ändert;
ein Client, der vorher eine andere Epoche gesehen hat, lädt alles neu, selbst wenn er das Wartungsfenster nie
bemerkt hat (schlafendes Gerät, langer Ausfall). Neuverbindungen bleiben gestreut (zufällige Verzögerung bis
15 s nach einer Wartung, sonst Socket.io-Backoff mit Jitter).

### Scanner-Geräte nach einer Wiederherstellung

Die Wiederherstellungstransaktion wechselt die `syncEpoch` der Scanner (`scanner_sync_state`). Gekoppelte
Check-in-Geräte sehen die neue Epoche im Manifest / in der Sync-Antwort, löschen ihre lokalen Tickets und Cursor
und synchronisieren neu ([SCANNER.de.md](../reference/SCANNER.de.md)); ihre ausstehenden Offline-Scans werden trotzdem
hochgeladen und nach Zeit zusammengeführt.

## DSGVO

Löschungen (anonymisierte Kunden) werden in `retained.erasures` festgehalten, auf Wunsch entfernte
Wartelisten-Einträge in `retained.waitlist_removals` (keine personenbezogenen Daten, außerhalb des gesicherten
Schemas). Nach einer Wiederherstellung aus einem älteren Backup werden sie erneut angewendet, damit gelöschte
Daten nicht zurückkommen. Backups selbst enthalten personenbezogene Daten, bis sie gelöscht werden: Setze
„Manuelle und Sicherheitskopien löschen nach (Tagen)" und halte die Aufbewahrung der externen Kopie im Einklang.
Dateien in Quarantäne (`restore-quarantine/`) können ebenfalls personenbezogene Daten enthalten und werden nicht
automatisch gelöscht.

## Löschregister auf einem neuen Server

`retained.erasures` liegt in einem eigenen Schema und ist **nicht** Teil eines Backups. Migration 0019 befüllt es
nachträglich aus `customers.anonymized_at`, aber eine Wiederherstellung auf einem **neuen Server** beginnt mit
leerem Register (plus dem, was die wiederhergestellte Kundentabelle bereits als anonymisiert markiert).
Löschungen, die nach dem Backup auf dem alten Server erfolgten, sind dort unbekannt. Exportiere vor dem Umzug auf
einen neuen Server das Register (`COPY retained.erasures TO STDOUT` und dasselbe für
`retained.waitlist_removals`), bewahre den Export zusammen mit dem Backup auf und spiele ihn nach der
Wiederherstellung wieder ein (`COPY ... FROM STDIN`), bevor der Shop wieder genutzt wird; die nächste
Wiederherstellung auf diesem Server wendet ihn erneut an. Die Einträge des Registers enthalten nur IDs und
Zeitstempel.

## Grenzen und Betriebshinweise

- Die Wiederherstellung ist über Datenbank und Dateien hinweg nicht atomar: Dateien werden nach dem Commit
  ersetzt.
- Mit dem S3-Treiber auf MinIO sammeln sich in den versionierten Buckets Löschmarkierungen und alte Versionen an.
- Outbox-E-Mails, die zum Zeitpunkt des Backups eingereiht waren, können vom Sweeper erneut gesendet werden;
  PayPal-Erstattungen nutzen einen aus der Erstattung abgeleiteten Idempotenzschlüssel und werden von PayPal nicht
  doppelt ausgeführt.
- **PayPal-Erstattungen werden nach einer Wiederherstellung automatisch abgeglichen.** PayPal behält seinen
  Zustand, während die Datenbank zurückgespult wird; eine Erstattung kann also nach dem Backup abgeschlossen (oder
  ausgelöst) worden sein.
  - **Markierung.** Bevor die Datenbank ersetzt wird, setzt die Wiederherstellung ein Redis-Flag
    (`refunds:reconcile-pending`, ohne TTL); direkt nach den Migrationen schreibt sie die dauerhafte Zeile
    `refund_reconcile_state` (Migration 0030, maßgeblich; Redis ist nur der schnelle Weg). Beide tragen dasselbe
    Token. Solange eine Markierung gesetzt ist, wird keine automatische Erstattung gesendet oder abgefragt (der Job
    scheitert mit `REFUNDS_RECONCILING` und wird wiederholt; der Sweeper für hängende Erstattungen reiht nichts
    neu ein).
  - **Durchlauf.** Der Worker-Job `reconcile-refunds` (vom 5-Minuten-Sweeper mit Backoff wiederholt) läuft nur
    einmal gleichzeitig (Redis-Sperre mit kurzer TTL, die nach jeder Bestellung verlängert wird; ein Durchlauf,
    der die Sperre verloren hat, stoppt, ohne die Markierung anzufassen). Er geht alle PayPal-Zahlungen durch, die
    noch erstattbar sind (Capture jünger als 180 Tage) oder eine offene automatische Erstattung haben, und
    vergleicht die Erstattungen, die PayPal pro PayPal-Order listet, mit den lokalen Zeilen (zugeordnet über die
    PayPal-Erstattungs-ID oder unsere Erstattungs-ID, gesendet als `custom_id`; fehlt sie in den Order-Details,
    wird die Erstattungsressource gelesen). Pro Zeile: COMPLETED schlägt PENDING schlägt FAILED/CANCELLED; eine
    Zeile wird nur abgeschlossen, wenn Betrag und Währung denen von PayPal entsprechen. Eine Zeile, die PayPal
    nicht kennt, bleibt PENDING und wird später mit der unveränderten Request-ID `tix-refund-<id>-<attempt>`
    gesendet. Sind alle PayPal-Versuche einer Zeile fehlgeschlagen, wird ihr Versuchszähler erhöht, sodass ein
    neuer Versuch nie eine Request-ID wiederverwendet, die PayPal schon gesehen hat.
  - **Abschluss.** Die Markierung wird nur nach einem vollständigen Durchlauf und nur für ihr eigenes Token
    entfernt (ein älterer Durchlauf kann die Markierung einer neueren Wiederherstellung nicht entfernen).
    Vorübergehende Fehler erhalten sie (letzter Fehler und Versuche werden unter **Offene Erstattungen** und im
    Dashboard angezeigt). Kennt PayPal die meisten Bestellungen nicht (falsches PayPal-Konto bzw. falsche Umgebung
    wiederhergestellt), bleibt die Markierung und eine Warnung erscheint. Ein SUPER_ADMIN kann den Abgleich
    überspringen (wird protokolliert) – mit dem Risiko doppelter Erstattungen. Ohne PayPal-Zugangsdaten
    (Wiederherstellung in ein frisches System) oder mit Zugangsdaten, die PayPal ablehnt, stoppt der Durchlauf
    sofort, zeigt einen Hinweis unter **Offene Erstattungen**, markiert keine Erstattung als fehlgeschlagen und
    wird vom Sweeper wiederholt, sobald die Einstellungen korrigiert sind. **Mit PayPal abgleichen** unter
    **Offene Erstattungen** (Finanzen / Super-Admin) führt denselben Vergleich auf Anforderung aus. Grenze: PayPal
    bietet keine günstige zeitbasierte Liste von Zahlungen, daher geht der Vergleich von den lokal bekannten
    PayPal-Orders aus (Erstattungen werden pro Order gelistet); ein PayPal-Capture, das nach dem Zeitpunkt des
    Backups stattfand und hier unbekannt ist, wird nicht entdeckt.
  - **Prüfung.** Funde werden nicht automatisch gebucht: Erstattungen, die PayPal hat, wir aber nicht (verlorenes
    Zeitfenster, PayPal-Dashboard, auch per Webhook gemeldet), mehr als eine abgeschlossene PayPal-Erstattung für
    eine Anfrage, Betragsabweichungen, lokale Erstattungen, die PayPal nicht zeigt, Bestellungen, die PayPal nicht
    kennt oder nicht nachschlagen lässt. Die Bestellung erscheint unter „Nach Wiederherstellung prüfen" auf
    **Offene Erstattungen**, und **alle automatischen Erstattungen dieser Bestellung werden angehalten**
    (`REFUND_REVIEW_OPEN`) – sonst würde eine normale Stornierung das Geld ein zweites Mal erstatten. Nutze
    **Vorhandene PayPal-Erstattung erfassen**: Das prüft die Erstattung live bei PayPal (abgeschlossen, gehört zu
    einem Capture der Bestellung, Währung), storniert die gewählten Tickets mit einer Gutschrift und bucht die
    Erstattung als SUCCEEDED mit der PayPal-ID; an PayPal wird nichts gesendet, und die Tickets (plus Gebühren)
    müssen ihren Betrag ergeben (der Plan ist an das Capture gebunden, zu dem die Erstattung gehört – relevant
    nach einer Nachzahlung). Wähle „Eine Überzahlung (keine Tickets)" für Erstattungen, die eine Überzahlung
    zurückgezahlt haben: Sie werden als Überzahlungserstattungen gebucht, ohne Tickets. Andernfalls markiere den
    Eintrag als geprüft, sobald nichts mehr fehlt.
  - Grenzen: PayPal erstattet Captures etwa 180 Tage lang; ältere Captures werden nicht geprüft, außer lokal ist
    eine Erstattung offen.
- Deine eigene Admin-Sitzung existiert in den wiederhergestellten Daten womöglich nicht; dann musst du dich neu
  anmelden.
- Die Wartungsprüfung lässt Anfragen durch, wenn Redis nicht erreichbar ist (fail open).
- Das Image `tix` enthält `pg_dump`, `pg_restore` und `psql` in derselben Hauptversion wie der Server (18). Sie
  laufen mit der Datenbankrolle der Anwendung. **Diese Rolle ist im Standard-Docker-Setup der
  Datenbank-Superuser**; eine Kompromittierung der Anwendung ist daher eine Kompromittierung der Datenbank. Für
  gehärtete Setups nutze eine eigene Rolle, der das Schema gehört und die Datenbanken anlegen darf, und halte die
  Umgebung der Anwendung frei von fremden Geheimnissen (die PostgreSQL-Werkzeuge erhalten nur `PG*`-Variablen).
- Der externe Endpunkt muss https und öffentlich routbar sein, sofern die passenden Optionen nicht aktiviert
  sind; die gespeicherten Schlüssel müssen neu eingegeben werden, wenn Endpunkt oder Bucket sich ändern.
- Uploads: Die Rohdatei wird gestreamt (ohne Pufferung nach Größe), bis zum eingestellten Maximum; ungültige
  Dateien werden gelöscht, Reste älter als 24 h werden aufgeräumt.
