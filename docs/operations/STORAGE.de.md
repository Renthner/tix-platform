# Dateispeicher

[English](STORAGE.md) | **Deutsch**

Hochgeladene Bilder, Rechnungen, Ticket-PDFs, Wallet-Pässe, Kontoauszüge, die Scanner-APK und die lokalen
Backups werden über einen von zwei Treibern gespeichert. Die Datenbank liegt immer in PostgreSQL.

| Treiber         | Standard für                                           | Dateien liegen in                                                |
| --------------- | ------------------------------------------------------ | ---------------------------------------------------------------- |
| `fs` (Standard) | neue Installationen (kein `S3_ENDPOINT` gesetzt)       | einem Verzeichnis auf einem eingebundenen Volume (`STORAGE_DIR`) |
| `s3`            | Installationen, die `S3_ENDPOINT` setzen (unverändert) | einem beliebigen S3-kompatiblen Dienst (MinIO, AWS S3, ...)      |

## Umgebungsvariablen

| Variable                                   | Standard            | Bedeutung                                                                                     |
| ------------------------------------------ | ------------------- | --------------------------------------------------------------------------------------------- |
| `STORAGE_DRIVER`                           | siehe unten         | `fs` oder `s3`. Nicht gesetzt: `s3`, wenn `S3_ENDPOINT` gesetzt ist, sonst `fs`.              |
| `STORAGE_DIR`                              | `/data/storage`     | Nur `fs`. Muss ein persistentes Volume sein, auf das der Anwendungsbenutzer schreiben darf.   |
| `S3_ENDPOINT`                              | -                   | Nur `s3`: URL des Dienstes.                                                                   |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | -                   | Nur `s3` (auch als `..._FILE`, siehe `readSecretEnv`).                                        |
| `S3_BUCKET_ASSETS`, `S3_BUCKET_DOCUMENTS`  | -                   | Nur `s3`, Pflicht. Zusammen mit `S3_BUCKET_BACKUPS` müssen es drei verschiedene Buckets sein. |
| `S3_BUCKET_BACKUPS`                        | `tix-backups`       | Nur `s3`.                                                                                     |
| `S3_REGION`, `S3_FORCE_PATH_STYLE`         | `us-east-1`, `true` | Nur `s3`.                                                                                     |

Leere Werte gelten als nicht gesetzt. Die S3-Variablen werden nur beim Treiber `s3` geprüft.

## Verzeichnisstruktur

```
<STORAGE_DIR>/assets/      Admin-Uploads (Bilder, Logos, Varianten)
<STORAGE_DIR>/documents/   Rechnungen, Tickets, Wallet-Pässe, Kontoauszüge, Scanner-APK
<STORAGE_DIR>/backups/     lokale Backups (backups/<time>-<kind>-<id>/...), Backups vor Updates, Probe-Verlauf
<STORAGE_DIR>/.meta/       Content-Type-Begleitdateien (eine kleine Datei pro Objekt)
<STORAGE_DIR>/.tmp/        temporäre Dateien laufender Schreibvorgänge
```

Verhalten: Schreibvorgänge sind atomar (temporäre Datei, fsync, rename), Schlüssel werden geprüft (kein `..`,
keine absoluten Pfade, keine Backslashes oder Doppelpunkte), symbolische Links werden weder verfolgt noch
aufgelistet, das Auflisten arbeitet wie bei S3 mit einfachen String-Präfixen, ein fehlendes Objekt löst
`NoSuchKey` aus. Web und Worker (bzw. die Prozesse des einen Images) teilen sich das Verzeichnis; `.tmp` muss
auf demselben Volume wie die Buckets liegen (das ist der Fall, es liegt unterhalb von `STORAGE_DIR`).

## Abwägungen

- **Keine Objekt-Versionierung.** MinIO behält alte Versionen von Dokumenten und Backups (Bucket-Versionierung),
  der Dateisystem-Treiber nicht. Löschen oder Überschreiben einer Datei ist endgültig. Nutze Backups.
- **Ein einzelner Knoten.** Alle Prozesse müssen dasselbe Verzeichnis sehen. Mehrere Hosts brauchen ein
  gemeinsames Volume mit verlässlicher rename/fsync-Semantik (von NFS wird abgeraten); sonst nimm S3.
- **Dieselbe Platte wie alles andere.** Lokale Backups unter `STORAGE_DIR/backups` überstehen den Verlust der
  Platte nicht. Richte das externe Backup-Ziel ein (Admin > Sicherungen); die Seite warnt, solange es fehlt.
- Weniger bewegliche Teile: kein MinIO-Container, keine erzeugten Storage-Zugangsdaten, `docker volume` bzw.
  ein Bind-Mount ist der gesamte Speicher. Sichere das Verzeichnis bei Bedarf zusätzlich mit gewöhnlichen
  Werkzeugen (die Begleitdateien in `.meta` gehören dazu).
- Kapazität: Die Warnung bei wenig freiem Plattenplatz (Admin > Einstellungen > Admin-Warnungen, „Verzeichnisse
  des Worker-Containers, die geprüft werden") sollte das Storage-Volume enthalten.

## Bei S3 / MinIO bleiben

Bestehende Installationen laufen ohne Änderung weiter: Sie setzen `S3_ENDPOINT`, also ist der Treiber `s3`. Um
das ausdrücklich festzulegen (oder um MinIO bzw. einen anderen S3-Dienst auf einer neuen Installation zu nutzen:
`docker-compose.s3.example.yml` im Release-Bundle), setze `STORAGE_DRIVER=s3` und die `S3_*`-Variablen. Eine
automatische Migration zwischen den Treibern gibt es nicht, und sie ist auch nicht nötig.

## Eine Installation von S3 auf das Dateisystem umstellen

Optional und manuell. Grob: Shop anhalten, Objekte kopieren, Umgebung ändern, starten. Core bringt dafür die
Hilfsfunktion `copyBuckets(from, to)` mit (exportiert von `@tix/core`; sie kopiert die Buckets assets und
documents mit Content-Types und überspringt Objekte, die mit gleicher Größe schon vorhanden sind; Objekte, deren
Schlüssel die Restore-/Dateisystem-Prüfung ablehnen würde, werden nicht kopiert und in `rejected` zurückgegeben;
eine Kommandozeile gibt es nicht). Erstelle danach ein frisches Backup – mit dem S3-Treiber erstellte Backups
bleiben lesbar (es sind verschlüsselte Archive; zum Wiederherstellen lädst du sie auf der Seite **Sicherungen**
hoch).
