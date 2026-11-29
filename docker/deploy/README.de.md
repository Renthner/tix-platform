# TIX Platform v__TIX_VERSION__ – Installation

[English](README.md) | **Deutsch**

Startet das veröffentlichte Container-Image `ghcr.io/__TIX_IMAGE_OWNER__/tix` (Shop, Admin,
Realtime-Gateway und Worker in einem Container) zusammen mit PostgreSQL und Redis; auf dem Server
wird nichts gebaut. Du brauchst genau **zwei Dateien**: `docker-compose.yml` und `.env`.

Voraussetzung: Docker Engine mit **Docker Compose >= 2.23.1** (`docker compose version`; Pakete
der Distributionen sind oft älter – installiere Docker aus dem offiziellen Docker-Repository).

Die vollständige Schritt-für-Schritt-Anleitung (HTTPS mit eigenem Reverse-Proxy: Caddy, Traefik,
nginx, Nginx Proxy Manager; erste Einrichtung; Fehlersuche):
https://github.com/__TIX_REPOSITORY__/blob/v__TIX_VERSION__/docs/operations/INSTALL.de.md

> **Umstieg vom Drei-Image-Layout** (`tix-web` / `tix-worker` / `tix-realtime`, mitgeliefertes
> Caddy und MinIO)? Ersetze deine Compose-Datei nicht, sondern folge
> https://github.com/__TIX_REPOSITORY__/blob/v__TIX_VERSION__/docs/operations/MIGRATE-SINGLE-IMAGE.de.md

## Schnellstart

```bash
mkdir tix && cd tix
curl -LO https://github.com/__TIX_REPOSITORY__/releases/download/v__TIX_VERSION__/docker-compose.yml
curl -Lo .env https://github.com/__TIX_REPOSITORY__/releases/download/v__TIX_VERSION__/env.example
# .env bearbeiten: APP_URL, POSTGRES_PASSWORD, APP_ENCRYPTION_KEYS (docker run --rm ghcr.io/__TIX_IMAGE_OWNER__/tix:__TIX_VERSION__ keygen)

docker compose pull
docker compose up -d
docker compose run --rm tix create-admin --email du@example.org --name "Dein Name"
```

Die Datenbank-Migrationen laufen beim Start des Containers automatisch. Der Shop lauscht mit
reinem HTTP auf `HTTP_PORT` (Standard 8080). Öffne `APP_URL`, melde dich mit dem Admin-Konto an und
richte alles Weitere (SMTP, Zahlungen, Branding …) im Admin-Bereich ein. Halte `.env` und eine Kopie
von `APP_ENCRYPTION_KEYS` geheim und sichere beides außerhalb des Servers.

Sind die Pakete privat (die veröffentlichten sollten öffentlich sein), melde dich vorher mit einem
GitHub-Token mit dem Scope `read:packages` an:

```bash
echo "$GHCR_TOKEN" | docker login ghcr.io -u <github-benutzer> --password-stdin
```

## HTTPS / Reverse-Proxy

Das Image spricht nur reines HTTP. Setze einen Reverse-Proxy davor, der TLS terminiert (Caddy,
Traefik, nginx, Nginx Proxy Manager, ein Cloudflare-Tunnel …) und deine Seite an
`http://<server>:<HTTP_PORT>` weiterleitet – inklusive WebSockets (`/socket.io`) und des
ursprünglichen `Host`-Headers. Setze `APP_URL` auf die öffentliche https-Adresse.

**Setze `TRUSTED_PROXIES`** in `.env` auf die Adresse(n) dieses Proxys (IPs / CIDRs durch
Leerzeichen getrennt, oder `private_ranges` für alle privaten Netze). TIX liest die Adresse der
Besucher dann aus dem Header `X-Forwarded-For`, den dein Proxy mitschickt. Bleibt der Wert leer,
wird niemandem vertraut: Alle Besucher erscheinen mit der Adresse des Proxys, und Rate-Limits und
Audit-Log behandeln sie wie einen einzigen Besucher.

Mit einer `https://`-`APP_URL` steht immer ein Proxy davor: Verwende seine **genaue IP/CIDR** (keinen
breiten Bereich) und veröffentliche den Port nur auf der Schnittstelle des Proxys
(`HTTP_PORT=127.0.0.1:8081`). TIX warnt beim Start vor einer leeren Liste bei https, vor
`private_ranges` und vor `0.0.0.0/0`.

Der eingebaute Proxy beantwortet einen fremden `Host`-Header von einer nicht vertrauenswürdigen
Adresse mit **421**, wenn `APP_URL` keine Loopback-Adresse ist; `http://<server-ip>:8080`
funktioniert also nicht direkt. Trage den Namen bei Bedarf in `TIX_ALLOWED_HOSTS` ein (durch Kommas
getrennt, `*` = beliebig). Optionale Limits (Standardwerte in Klammern):
`TIX_PROXY_SOCKET_TIMEOUT_MS` (120000), `TIX_PROXY_REQUEST_TIMEOUT_MS` (3600000),
`TIX_PROXY_MAX_CONNS_PER_IP` (200); `0` schaltet das jeweilige Limit ab. Jeder Prozess erhält nur die
Geheimnisse, die er braucht, und die internen Ports von Realtime und Worker lauschen im Container
auf `127.0.0.1`. Details:
https://github.com/__TIX_REPOSITORY__/blob/v__TIX_VERSION__/docs/operations/INSTALL.de.md#eingebauter-proxy-host-prüfung-und-limits

## Update

1. Lies die Release-Notes.
2. `./tix-update.sh` (das Skript des Releases, abgelegt neben `docker-compose.yml`; `--dry-run`
   zeigt nur, was sich ändern würde; `./tix-update.sh 1.2.0` oder `./tix-update.sh stable` wählen
   eine Version oder einen Kanal). Es lädt die `docker-compose.yml` des Ziel-Releases, prüft deren
   Prüfsumme, behält die alte Datei als `docker-compose.yml.bak-<zeit>`, zieht das Image und startet
   den Stack neu. `docker-compose.override.yml` wird nie angefasst; eine genaue Version in
   `TIX_VERSION` folgt ihrer Linie (Vorabversion: neuestes Release derselben Hauptversion, finale
   Version: neuestes finales Release derselben Hauptversion) und wird in `.env` aktualisiert.
   Zum Schluss ersetzt sich das Skript selbst durch das prüfsummengeprüfte `tix-update.sh` des neuen
   Releases.

Von Hand: Lade die `docker-compose.yml` des Releases herunter (deine `.env` bleibt), dann
`docker compose pull && docker compose up -d`.

Bevor Datenbankänderungen eines Updates angewendet werden, wird automatisch ein verschlüsseltes
Datenbank-Backup erstellt (Admin -> Sicherungen, „Vor Update"); schlägt es fehl, wird nichts
migriert. Das Wiederherstellen dieses Backups behält die neue Version und holt die alten Daten
zurück. Zurück auf eine ältere Version geht es nicht mehr, sobald ein neueres Schema angewendet
wurde (`tix-update.sh` verweigert eine niedrigere Version ohne `--force`). Die laufende Version
steht unter Admin -> Systemstatus und in der Seitenleiste des Admin-Bereichs (außerdem in
`GET /api/health` mit dem Bearer-Token für Metriken).

## Versionen

`TIX_VERSION` in `.env` wählt das Image: `stable` (neuestes stabiles Release, für Produktion),
`next` (neuestes Release inklusive Vorabversionen, für Testserver), `1` / `1.0` (stabile Linie)
oder eine genaue Version wie `__TIX_VERSION__` (`tix-update.sh` ohne Argumente hebt sie auf das
neueste Release ihrer Linie und schreibt die neue Version in `.env`; `./tix-update.sh __TIX_VERSION__`
behält sie bei). Eine ältere Version festzulegen funktioniert nur, solange das Datenbankschema
unverändert ist; hat ein neueres Release die Datenbank migriert, wird der Weg zurück nicht
unterstützt.

## Backups

Nutze Admin -> Sicherungen (Datenbank + Dateien, optional Upload auf ein externes S3-Ziel). Ohne
externes Ziel liegen die Backups im selben Volume wie die Dateien: Sie überstehen Container-Updates,
aber nicht den Verlust der Festplatte. Die Daten liegen in den Docker-Volumes `tix-data`,
`postgres-data` und `redis-data` des Compose-Projekts (Name aus `COMPOSE_PROJECT_NAME`, Standard
`tix`). Für die Wiederherstellung auf einem anderen Server brauchst du dieselben
`APP_ENCRYPTION_KEYS`. Wie du Dateien statt im Volume in MinIO / S3 ablegst, zeigt
`docker-compose.s3.example.yml` in diesem Bundle.

## Fehlersuche

PostgreSQL und Redis veröffentlichen keine Ports auf dem Host:

```bash
docker compose exec postgres psql -U tix tix
docker compose exec redis redis-cli
docker compose logs -f tix
```

## Download prüfen (optional)

```bash
sha256sum -c SHA256SUMS.txt --ignore-missing
gh attestation verify docker-compose.yml -R __TIX_REPOSITORY__ \
  --signer-workflow __TIX_REPOSITORY__/.github/workflows/release.yml
# erfordert cosign v3 oder neuer
cosign verify ghcr.io/__TIX_IMAGE_OWNER__/tix:__TIX_VERSION__ \
  --certificate-identity-regexp '^https://github\.com/__TIX_REPOSITORY__/\.github/workflows/release\.yml@refs/tags/v.*$' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
```

Das Image gibt es für linux/amd64 und linux/arm64.

Mehr: https://github.com/__TIX_REPOSITORY__/blob/v__TIX_VERSION__/docs/operations/RELEASES.de.md
