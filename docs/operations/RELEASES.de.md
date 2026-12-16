# Releases

[English](RELEASES.md) | **Deutsch**

Releases werden auf GitHub (Seite „Releases") veröffentlicht, zusammen mit den Container-Images auf GHCR und der
signierten Android-Check-in-APK. Die Images sind mit cosign signiert, APK und Deploy-Bundle tragen
Build-Provenance-Attestierungen (siehe [Releases prüfen](#releases-prüfen)). Erzeugt werden sie von
`.github/workflows/release.yml`, sobald ein Versions-Tag gepusht wird.

## Versionsschema

[Semantic Versioning](https://semver.org/) mit Pre-Release-Kennungen. Solange MAJOR `0` ist, befindet sich das
Projekt in der _Entwicklungsphase_ (SemVer Punkt 4): `0.Y.Z` ohne Suffix ist gültig, wird aber immer als
**Pre-Release** behandelt (GitHub-Pre-Release-Flag, nie `latest` / `stable`). Das erste stabile Release ist
`1.0.0`; `0.Y.0` darf Breaking Changes enthalten.

```
MAJOR.MINOR.PATCH                finales Release      1.0.0
0.MINOR.PATCH                    Entwicklungsphase    0.1.0   (immer ein Pre-Release, siehe unten)
MAJOR.MINOR.PATCH-alpha.N        Alpha                1.0.0-alpha.1
MAJOR.MINOR.PATCH-beta.N         Beta                 1.0.0-beta.2
MAJOR.MINOR.PATCH-rc.N           Release Candidate    1.0.0-rc.1
```

Die Datei `scripts/release/VERSION` ist die einzige maßgebliche Quelle. `scripts/release/set-version.mjs`
überträgt sie in jede `package.json`, in `packages/shared/src/version.ts` (angezeigt in der Admin-Seitenleiste,
unter Admin -> System und im Startlog von Worker / Realtime) und in `apps/android/gradle.properties`. CI schlägt
fehl, wenn diese auseinanderlaufen (`node scripts/release/set-version.mjs --check`).

### Android-versionCode

Deterministisch abgeleitet, sodass er immer steigt:

```
versionCode = MAJOR*1_000_000 + MINOR*10_000 + PATCH*100 + stage
stage: alpha.N -> N (1-49)   beta.N -> 50+N (N 1-19)   rc.N -> 70+N (N 1-19)   final -> 99
```

Beispiele: `0.1.0` -> 10099, `1.0.0-alpha.1` -> 1000001, `1.0.0-beta.1` -> 1000051, `1.0.0` -> 1000099. MINOR und PATCH dürfen
höchstens 99 sein, N zwischen 1 und 49 (Alpha) bzw. 1 und 19 (Beta, RC); alles andere lehnt das Skript ab.

## Ein Release erstellen

1. Den neuen Abschnitt in `CHANGELOG.md` anlegen (`## [1.0.0-alpha.2] - YYYY-MM-DD`); der Text des Releases wird
   daraus übernommen.
2. `node scripts/release/set-version.mjs 1.0.0-alpha.2`. Für eine **stabile** Version (MAJOR >= 1, ohne `-`) zuerst die
   Statuszeilen „pre-release" / „Vorabversion" in `README.md`, `README.de.md`, `docs/operations/INSTALL.md` und
   `docs/operations/INSTALL.de.md` umformulieren (sonst schlägt `set-version.mjs --check` fehl).
3. Committen (`scripts/release/VERSION`, `package.json`-Dateien, `gradle.properties`, `version.ts`,
   `CHANGELOG.md`) und nach `main` pushen; auf CI warten. Empfohlen: Versionssprung und Changelog-Abschnitt in
   **denselben Commit wie die letzte Änderung** (oder einen reinen Versions-Commit) packen und einmal pushen,
   damit genau ein CI-Lauf das Release abdeckt.
4. `git tag -s v1.0.0-alpha.2 -m "Release 1.0.0-alpha.2" && git push origin v1.0.0-alpha.2`. Der Tag muss auf
   den Commit zeigen, den CI gerade getestet hat (`git rev-parse HEAD` = der Commit des grünen Laufs auf
   `main`).

Der Workflow prüft dann, dass der Tag zu `scripts/release/VERSION` passt und der Changelog-Abschnitt existiert.
**CI läuft kein zweites Mal:** Ein Gate-Job sucht einen erfolgreichen `ci.yml`-Lauf auf `main` (Push-Event) für
genau den getaggten Commit und übernimmt ihn; ein noch laufender Lauf wird abgewartet (bis zu 30 Minuten), ein
fehlgeschlagener lässt das Release fehlschlagen. Nur wenn es für den Commit keinen CI-Lauf gibt (Tag auf einem
ungetesteten Commit, oder der Lauf wurde übersprungen), führt das Release die komplette CI selbst aus; startest
du den Workflow manuell mit `force_ci`, läuft sie immer erneut. Danach baut und pusht der Workflow die Images,
baut die signierte APK und legt das GitHub-Release an (als Pre-Release markiert, wenn die Version ein Suffix hat oder MAJOR 0 ist;
Name `TIX Platform v<version>`).
Um ihn für einen bestehenden Tag erneut auszuführen: Actions -> Release -> Run workflow, unter „Use workflow
from" den **Tag** wählen (nicht `main`) und denselben Tag eintragen
(`gh workflow run Release --ref v1.0.0-alpha.3 -f tag=v1.0.0-alpha.3`). Die Signaturidentität enthält die Ref,
von der der Workflow lief; ein Lauf von `main` würde also nicht zum Prüfbefehl unter
[Releases prüfen](#releases-prüfen) passen – der Workflow verweigert so einen Lauf.

### Veröffentlichte Artefakte

| Artefakt                            | Hinweise                                                                                                                                                                           |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ghcr.io/<owner>/tix`               | das einzige Image (Web, Worker, Realtime): linux/amd64 + linux/arm64, signiert, mit SBOM und Provenance; Tags `<version>` plus die wandernden Kanal-Tags (siehe [Kanäle](#kanäle)) |
| `docker-compose.yml`, `env.example` | die zwei Dateien, die ein Server braucht (drei Dienste, siehe Bereitstellung); `env.example` = `.env.example`                                                                      |
| `tix-update.sh`                     | Update-Skript: lädt die Compose-Datei des Releases herunter und prüft sie, zieht die Images, startet neu (`--dry-run`)                                                             |
| `tix-deploy-<version>.zip`          | beide Dateien plus `docker-compose.s3.example.yml`, `tix-update.sh` und `README.md` + `README.de.md` (Reverse-Proxy, Updates, Versions-Pinning, Backups)                           |
| `tix-checkin-<version>.apk`         | signierte Check-in-App; ohne die Signatur-Secrets schlägt das Release fehl (siehe [Secrets für die Android-Signatur](#secrets-für-die-android-signatur))                           |
| `SHA256SUMS.txt`                    | Prüfsummen von Compose-Datei, env.example, tix-update.sh, Zip und APK                                                                                                              |

Migrationen, Seed-Daten, `create-admin` und `keygen` sind Unterbefehle desselben Images; ein eigenes
Migrations-Image gibt es nicht. Deine Server müssen die Pakete lesen können: Stell das Paket `tix` nach dem
ersten Release auf **public** (GitHub -> dein Profil / deine Organisation -> Packages -> `tix` -> Package
settings -> Change visibility), damit Server ohne Anmeldung pullen können. `docker login ghcr.io` (Token mit
`read:packages`) ist nur nötig, solange das Paket privat ist. **Lösche niemals Versionen ohne Tag** des Pakets
`tix`: Die Images pro Architektur, SBOM-/Provenance-Attestierungen und Signaturen sind Versionen ohne Tag, von
denen die Tags abhängen.

## Releases prüfen

Alles Folgende ist für Betreiber optional, zeigt aber, dass ein Artefakt wirklich vom Release-Workflow dieses
Repositorys aus dem getaggten Commit gebaut wurde.

**Container-Images** (braucht **cosign v3 oder neuer**: die Signaturen nutzen das neue Bundle-Format;
schlüssellose cosign-Signatur auf dem Multi-Arch-Image-Index; die wandernden Tags `next`, `stable`, ... zeigen
auf denselben signierten Index):

```bash
cosign verify ghcr.io/<owner>/tix:<version> \
  --certificate-identity-regexp '^https://github\.com/<owner>/<repo>/\.github/workflows/release\.yml@refs/tags/v.*$' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
```

`<owner>` ist der GitHub-Besitzer der Images in Kleinbuchstaben, `<repo>` das Repository, in dem das Release
gebaut wurde (Schreibweise wie auf GitHub). SBOM und SLSA-Provenance liegen als Attestierungen im Image
(`docker buildx imagetools inspect <image> --format '{{ json .SBOM }}'` / `'{{ json .Provenance }}'`).

**APK, Compose-Datei und Deploy-Bundle** (GitHub-Artefakt-Attestierungen):

```bash
gh attestation verify tix-checkin-<version>.apk -R <owner>/<repo> \
  --signer-workflow <owner>/<repo>/.github/workflows/release.yml
gh attestation verify docker-compose.yml -R <owner>/<repo> \
  --signer-workflow <owner>/<repo>/.github/workflows/release.yml
gh attestation verify tix-deploy-<version>.zip -R <owner>/<repo> \
  --signer-workflow <owner>/<repo>/.github/workflows/release.yml
```

**Prüfsummen:** `sha256sum -c SHA256SUMS.txt` im Ordner mit den heruntergeladenen Dateien (ergänze
`--ignore-missing`, wenn du nur einen Teil geladen hast). Eine Prüfsumme von derselben Release-Seite erkennt nur
einen beschädigten Download; die Herkunft prüfst du über Signatur bzw. Attestierung.

## Architekturen

Die Images werden für `linux/amd64` und `linux/arm64` gebaut (Raspberry Pi 4/5 mit 64-Bit-System, Server mit
Apple Silicon, Ampere-/Graviton-Cloud-VMs); Docker zieht automatisch das passende. Jede Architektur wird
**nativ** gebaut (`ubuntu-latest` und `ubuntu-24.04-arm`, beide für öffentliche Repositorys kostenlos) und die
beiden Ergebnisse werden zu einem Index zusammengeführt. QEMU-Emulation wurde verworfen: Der Next.js-Build und
die native `sharp`-Installation würden emuliert viel zu lange dauern. Der arm64-Job nutzt immer GitHubs
arm-Runner; die Überschreibung `CI_RUNS_ON` gilt nur für die anderen Jobs. `sharp` liefert vorgebaute
musl-Binärdateien für beide Architekturen, daher enthält docker/Dockerfile keinen architekturspezifischen Code.
PostgreSQL und Redis aus der Compose-Datei sind ebenfalls Multi-Arch (prüfe das MinIO-Image, wenn du das
S3-Beispiel nutzt).

## Sicherheits-Scans

- Jedes gepushte Image wird im Release-Workflow von Trivy gescannt (CRITICAL und HIGH, Probleme ohne Fix werden
  ignoriert); die Ergebnisse werden als SARIF hochgeladen (Security -> Code scanning, Kategorien
  `trivy-image-*`). Funde **blockieren** ein Release **nie**.
- `.github/workflows/security.yml` wiederholt das jeden Montag für die `next`-Images und scannt die Dateien des
  Repositorys (Abhängigkeiten, Fehlkonfiguration in docker/Dockerfile / Workflows, Secrets, Kategorie
  `trivy-fs`). Manuell startest du ihn unter Actions -> Security scan.
- Code Scanning braucht ein öffentliches Repository (oder GitHub Advanced Security bei einem privaten); der
  Upload-Schritt darf fehlschlagen, damit die Workflows auch ohne durchlaufen.
- Alle GitHub Actions von Drittanbietern sind über den vollständigen Commit-SHA gepinnt (die Version steht im
  Kommentar).

## Abhängigkeits-Updates

`.github/dependabot.yml` öffnet wöchentlich Pull Requests für npm (pnpm-Workspace), Gradle (`apps/android`),
GitHub Actions und die Images in beiden Compose-Dateien (Major-Versionen von PostgreSQL / Redis sind
ausgenommen: Aktualisiere sie von Hand und halte `docker-compose.yml` und `docker/deploy/docker-compose.yml`
gleich, CI prüft das). Das Node-Basis-Image von `docker/Dockerfile` wird über `ARG NODE_IMAGE` übergeben, dem
Dependabot womöglich nicht folgt: Hebe es bei Bedarf von Hand an. Minor- und Patch-Updates sind pro Ökosystem
gruppiert, Major-Updates kommen als eigene PRs. Ihre CI läuft auf GitHub-gehosteten Runnern und nutzt keine
Secrets. Merge nur bei grüner CI und – bei Actions – nachdem du geprüft hast, dass der neue SHA zum im PR
genannten Tag passt. Aktiviere „Dependabot alerts" und „Dependabot security updates" unter Settings -> Advanced
Security.

## Kanäle

Neben dem exakten Versions-Tag verschiebt jedes Release einige **Kanal-Tags** am Image `tix` (gesetzt vom Job
`promote`, nachdem die Images gepusht sind und das GitHub-Release existiert):

| Tag                   | Zeigt auf                                            | Verwendung                     |
| --------------------- | ---------------------------------------------------- | ------------------------------ |
| `1.0.0-alpha.2`       | genau diese Version (wandert nie)                    | Pinning, Rollback              |
| `next`                | neuestes Release jeder Art (Pre-Release oder stabil) | **Demo- / Testserver**         |
| `0.1`, `0.2`, ...     | neuestes `0.Y.z` dieser Entwicklungs-Minor           | einer `0.x`-Linie folgen       |
| `alpha`, `beta`, `rc` | neuestes Pre-Release dieser Stufe                    | einer Stufe folgen             |
| `stable`, `latest`    | neuestes stabiles Release (identische Tags)          | **Produktion**                 |
| `1`                   | neuestes stabiles `1.x.y`                            | Produktion ohne Major-Upgrades |
| `1.0`                 | neuestes stabiles `1.0.y`                            | Produktion, nur Patch-Releases |

Pre-Releases verschieben nur `next` und den Tag ihrer Stufe; die rein stabilen Tags (`latest`, `stable`, `X`,
`X.Y`) verschiebt ein Pre-Release nie. Ein `0.Y.Z`-Release ohne Suffix zählt als Pre-Release: Es verschiebt
nur `next` und seinen Tag `0.Y`, nie `latest`, `stable` oder `0`. `latest` / `stable` existieren erst ab
`1.0.0` (davor `next` oder eine exakte Version nutzen).

Ein Tag wandert nur, wenn die neue Version unter allen `v*`-Tags, die auf ihn abbilden würden, die **höchste
SemVer-Rangfolge** hat (`scripts/release/channel-tags.mjs <version>` gibt die zu setzenden Tags aus; die
Rangfolge ist `alpha < beta < rc < final`, dann numerisch). Beispiele:

| Veröffentlicht                    | Vorhandene Releases | Verschobene Tags                              |
| --------------------------------- | ------------------- | --------------------------------------------- |
| `0.1.0`                           | keine               | `next`, `0.1`                                 |
| `0.1.1`                           | `0.2.0`             | nur `0.1`                                     |
| `1.0.0-alpha.2`                   | `1.0.0-alpha.1`     | `next`, `alpha`                               |
| `1.0.0`                           | `1.0.0-rc.1`        | `next`, `latest`, `stable`, `1`, `1.0`        |
| `1.1.0-alpha.1`                   | `1.0.0`             | `next`, `alpha`                               |
| `1.0.1`                           | `1.1.0-alpha.1`     | `latest`, `stable`, `1`, `1.0` (nicht `next`) |
| `1.0.1`                           | `1.1.0`             | nur `1.0`                                     |
| `1.0.0-alpha.1` erneut ausgeführt | `1.0.0-alpha.2`     | keine                                         |

Das GitHub-Release wird nur dann als „latest" markiert, wenn es stabil (MAJOR >= 1) und zugleich die höchste stabile Version
ist; Pre-Releases nie. Der Vergleich nutzt die Tags des Repositorys; halte Tags fehlgeschlagener oder
aufgegebener Releases daher aus dem Repository heraus (lösche sie), sonst blockieren sie niedrigere Versionen.

Empfehlung: Der Demo-Server folgt `next`, die Produktion folgt `stable` (oder `1`).

## Bereitstellung mit den Release-Dateien

Die vollständige Anleitung für Betreiber (Docker-Installation, HTTPS-Varianten, Ersteinrichtung, Fehlersuche)
ist [INSTALL.de.md](INSTALL.de.md); dieser Abschnitt ist die Kurzreferenz.

Ein Server braucht genau zwei Dateien von der Release-Seite: `docker-compose.yml` und `env.example` (gespeichert
als `.env`). Die Compose-Datei definiert drei Dienste (`tix`, `postgres`, `redis`), bettet keine Konfiguration
ein und baut nichts. Voraussetzung ist Docker Compose 2.23.1 oder neuer. Die Prüfsummen stehen in
`SHA256SUMS.txt`.

```bash
mkdir tix && cd tix
curl -LO https://github.com/<owner>/<repo>/releases/download/v<version>/docker-compose.yml
curl -Lo .env https://github.com/<owner>/<repo>/releases/download/v<version>/env.example
# .env bearbeiten: APP_URL, POSTGRES_PASSWORD, APP_ENCRYPTION_KEYS (docker run --rm ghcr.io/<owner>/tix:next keygen), TIX_VERSION
docker compose pull && docker compose up -d
docker compose run --rm tix create-admin --email you@example.org --name "Dein Name"
```

(`env.example` ist dieselbe Datei wie `.env.example` im Zip; GitHub benennt Release-Assets mit führendem Punkt
um, daher wird sie ohne Punkt veröffentlicht.) `tix-deploy-<version>.zip` enthält beide Dateien,
`tix-update.sh`, das S3-Beispiel (`docker-compose.s3.example.yml`) und `README.md` + `README.de.md` (Reverse-Proxy, Updates,
Versions-Pinning, Backups). Der Image-Besitzer (der Besitzer des Repositorys, kleingeschrieben) ist eingetragen;
`TIX_VERSION` in `.env` wählt das Image (`next` bei Pre-Release-Bundles, sonst `stable`, oder eine exakte
Version).

**TLS.** Das Image spricht Klartext-HTTP auf Port 8080 (`HTTP_PORT`); einen mitgelieferten Proxy gibt es nicht.
Dein eigener Reverse-Proxy / Load Balancer / Tunnel terminiert TLS: Leite auf `HTTP_PORT` weiter (WebSockets
unter `/socket.io` eingeschlossen, `Host` beibehalten) und setze `TRUSTED_PROXIES` auf die IP-/CIDR-Liste des
Proxys (oder `private_ranges`). Der eingebaute Proxy liest dann die Besucheradresse aus dem `X-Forwarded-For` des
Proxys (von rechts nach links) und reicht genau diese Adresse weiter, sodass Rate-Limits und Audit-Log den
echten Besucher sehen; bleibt die Variable leer, wird niemandem vertraut. Proxy-spezifische Konfiguration ist
nicht Teil des Stacks ([INSTALL.de.md](INSTALL.de.md) hat Beispiele für Caddy, Traefik, nginx und Nginx Proxy
Manager).

Update: `./tix-update.sh` (das Release-Asset, neben `docker-compose.yml`; `--dry-run` zeigt eine Vorschau) oder
von Hand `docker compose pull && docker compose up -d`. Zurückrollen: `TIX_VERSION` auf eine exakte frühere
Version setzen (nur wenn deren Schema passt; sonst das Backup wiederherstellen). Backups: Admin -> Sicherungen.

**Pflege der Compose-Datei (Repository).** `docker/deploy/docker-compose.yml` ist eine Vorlage: Beim Bau eines
Releases (`scripts/release/deploy-bundle.mjs`) wird der Maintainer-Block entfernt und die Platzhalter
(Image-Besitzer, Version, Installationsanleitung) werden ausgefüllt. Halte sie einfach: keine eingebetteten
Configs, keine Anker, keine Hilfsdienste. `node scripts/release/deploy-bundle.mjs --check` (CI) löst die Vorlage
und `docker/deploy/docker-compose.s3.example.yml` mit `docker compose config` auf und prüft
(`scripts/release/compose-checks.mjs`, mit Unit-Tests): genau die Dienste `tix`, `postgres`, `redis`; Image
`ghcr.io/<owner>/tix:<TIX_VERSION>`; nichts wird gebaut; keine `configs`; die Volume-Namen `tix-data`,
`postgres-data`, `redis-data` (Updates behalten ihre Daten über diese Namen); keine
Host-Ports an den Datendiensten.

**Automatische Updates:** nicht empfohlen. Werkzeuge wie Watchtower können neue Images ziehen, aber ein Update
kann Schemamigrationen ausführen, die sich nicht zurückrollen lassen und vor denen ein Backup stehen sollte –
aktualisiere also bewusst. Ein Demo-Server auf `next` darf freier aktualisiert werden.

## Secrets für die Android-Signatur

Settings -> Environments -> `release` -> Environment secrets (keine Repository-Secrets; siehe
[Den Signaturschlüssel schützen](#den-signaturschlüssel-schützen)):

| Secret                      | Inhalt                             |
| --------------------------- | ---------------------------------- |
| `ANDROID_KEYSTORE_BASE64`   | die Keystore-Datei, Base64-kodiert |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore-Passwort                  |
| `ANDROID_KEY_ALIAS`         | Schlüssel-Alias                    |
| `ANDROID_KEY_PASSWORD`      | Schlüssel-Passwort                 |

Base64 in PowerShell (die Ausgabe in das Secret kopieren):

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$env:USERPROFILE\tix-keys\tix-checkin.jks"))
```

Signiere Releases immer mit demselben Schlüssel; Android lehnt Updates ab, die mit einem anderen signiert sind.
Der Workflow dekodiert den Keystore in eine temporäre Datei, gibt ihn nie aus und löscht ihn danach.

Ohne diese Secrets **schlägt** der Job `android` **fehl** und damit das ganze Release (es werden keine Images
gepusht): Geräte aktualisieren sich aus dem GitHub-Release, ein Release ohne signierte APK wird also nicht
veröffentlicht.

### Den Signaturschlüssel schützen

Wer einen `v*`-Tag pushen (oder den Workflow starten) kann, kann den Workflow eine APK signieren lassen. Schränke
das ein:

1. Settings -> Environments -> New environment `release`: **Deployment branches and tags** auf ein ausgewähltes
   Tag-Muster `v*` setzen, optional **Required reviewers** hinzufügen (der Maintainer gibt jedes Release frei) und
   die vier `ANDROID_*`-Secrets dorthin verschieben (die Kopien auf Repository-Ebene löschen). Der Android-Job
   nutzt `environment: release`; fehlen das Environment oder seine Secrets, schlägt der Job deutlich sichtbar
   fehl.
2. Settings -> Rules -> Rulesets -> New tag ruleset: Ziel-Tags `v*`, Anlegen, Ändern und Löschen auf die
   Maintainer beschränken (Bypass-Liste), damit niemand sonst Release-Tags anlegen oder verschieben kann.
3. Branch-Schutz auf `main` beibehalten und 2FA für alle Mitwirkenden verlangen.

### Eine lokal signierte APK von Hand anhängen

```bash
cd apps/android
export TIX_KEYSTORE_FILE=... TIX_KEYSTORE_PASSWORD=... TIX_KEY_ALIAS=... TIX_KEY_PASSWORD=...
scripts/build-release.sh 1.0.0-alpha.2 1000002      # unter Windows scripts/build-release.ps1
cp app/build/outputs/apk/release/app-release.apk tix-checkin-1.0.0-alpha.2.apk
sha256sum tix-checkin-1.0.0-alpha.2.apk >> SHA256SUMS.txt
gh release upload v1.0.0-alpha.2 tix-checkin-1.0.0-alpha.2.apk SHA256SUMS.txt --clobber
```

Verwende den versionCode, den `node scripts/release/set-version.mjs --print` ausgibt.

## Runner

Alle Workflows laufen auf **GitHub-gehosteten** Runnern (`ubuntu-latest`, dazu `ubuntu-24.04-arm` für die
arm64-Image-Builds); für öffentliche Repositorys sind sie kostenlos. Ein selbst gehosteter Runner ist **nur für
private Forks** gedacht und darf **niemals** an ein öffentliches Repository gehängt werden (Pull Requests aus
Forks könnten darauf Code ausführen). Existiert noch ein selbst gehosteter Runner aus früheren Releases (z. B.
die Demo-VM), entferne ihn:

```bash
cd <runner-directory>
sudo ./svc.sh stop && sudo ./svc.sh uninstall
./config.sh remove --token <removal-token>   # Settings -> Actions -> Runners -> der Runner -> Remove
```

Lösche die Repository-Variable `CI_RUNS_ON`, falls sie noch gesetzt ist.

### Selbst gehosteter Runner für einen privaten Fork (Debian)

Die Workflows behalten eine optionale Überschreibung: Setze die Repository-Variable `CI_RUNS_ON` (Settings ->
Secrets and variables -> Actions -> Variables, oder aus einer Shell):

```bash
gh variable set CI_RUNS_ON --body '["self-hosted","Linux","X64"]'
```

Jeder Job nutzt
`runs-on: ${{ (vars.CI_RUNS_ON != '' && github.actor != 'dependabot[bot]') && fromJSON(vars.CI_RUNS_ON) || 'ubuntu-latest' }}`;
Dependabot-Läufe nutzen immer GitHub-gehostete Runner. Lösche die Variable, um zu GitHub-gehosteten Runnern
zurückzukehren.

### Voraussetzungen (Runner-Host)

- Debian- (oder ähnliche) x86-64-VM; ein Runner-Benutzer **ohne** Root-Rechte genügt: Die Workflows rufen nie
  `sudo` auf.
- Docker Engine mit dem buildx-Plugin; der Runner-Benutzer muss in der Gruppe `docker` sein.
- `curl`, `unzip`, `git`, `tar` (gebraucht vom Runner, von `setup-android` und vom Android-Build).
- Etwa 15 GB freier Plattenplatz (Gradle, Android SDK, Docker-Images, pnpm-Store) und ausgehendes HTTPS zu
  github.com, ghcr.io, Docker Hub, npm, Google (Android SDK / Maven) und den Gradle-Diensten.
- Node, Java und das Android SDK laden `actions/setup-node`, `actions/setup-java` und
  `android-actions/setup-android` in die eigenen Verzeichnisse des Runners bzw. das Home-Verzeichnis des
  Benutzers.

### Installieren und als Dienst betreiben

1. Repository Settings -> Actions -> Runners -> New self-hosted runner (Linux, x64); die angezeigten Befehle zum
   Download und `./config.sh --url ... --token ...` als Runner-Benutzer ausführen (Standard-Labels
   `self-hosted`, `Linux`, `X64`).
2. Als systemd-Dienst installieren (der einzige Schritt, der Root braucht; einmalig durch einen Administrator):

   ```bash
   sudo ./svc.sh install <runner-user>
   sudo ./svc.sh start
   sudo ./svc.sh status
   ```

3. Logs: `journalctl -u 'actions.runner.*' -f`.

### Was die Workflows auf dem Host tun

- PostgreSQL 18 und Redis 8 für die Tests laufen als einfache Container `tix-ci-pg-<run>-<attempt>` /
  `tix-ci-redis-<run>-<attempt>` auf **flüchtigen** Ports, gebunden an `127.0.0.1`, sodass sie nie mit einem
  PostgreSQL / Redis oder dem Shop-Stack auf demselben Server kollidieren. Sie werden in einem
  `if: always()`-Schritt entfernt.
- `pg_dump`, `pg_restore` und `psql` sind Wrapper-Skripte in `$RUNNER_TEMP/bin`, die die Werkzeuge aus dem
  Image `postgres:18` ausführen (`--network host`, `PG*`-Variablen weitergereicht, stdin/stdout durchgeleitet).
- Die Workflows legen nur Container mit eigenen Namen pro Lauf an und entfernen nur diese, nutzen nie
  `docker compose` (kein Projektname wie `tix` wird angefasst), binden nur flüchtige Ports auf `127.0.0.1`
  (nie 80/443/8080/8443/5432/6379) und führen **kein** `docker prune` irgendeiner Art aus. Release-Images baut
  buildx (Container-Treiber, nach dem Job entfernt) und pusht sie mit `push: true` und ohne `load` nach GHCR,
  sodass im Docker-Daemon des Hosts keine Image-Tags auftauchen. Ergänze niemals `docker system prune` oder
  Ähnliches in den Workflows. Gezogene Basis-Images (`postgres:18`, `postgres:18-alpine`, `redis:8.10-alpine`)
  bleiben im Cache; entferne sie von Hand, wenn der Platz knapp wird.
- Registriere **einen** Runner auf dem Host: Ein Runner führt einen Job nach dem anderen aus, so läuft dort
  höchstens ein Workflow-Job dieses Repositorys gleichzeitig (die CI-Jobs `node` und `android` und die beiden
  Architektur-Builds stellen sich an, statt parallel zu laufen). Releases und CI-Läufe erzeugen spürbare CPU-
  und Plattenlast (Gradle, Docker-Builds): Starte sie nicht, während die VM eine Live-Demo oder Präsentation
  ausliefert.
- `concurrency`-Gruppen verhindern, dass zwei Läufe derselben Ref / desselben Tags nebeneinander laufen;
  `actions/checkout` räumt den wiederverwendeten Workspace auf.

### Sicherheit

Ein selbst gehosteter Runner führt Code aus dem Repository mit den Rechten seines Benutzers aus.

- Nutze eine eigene VM und einen eigenen Benutzer ohne Zugriff auf Produktionsdaten, Backups oder Secrets. Der
  Runner-Benutzer ist in der Gruppe `docker`, was auf dem Host Root gleichkommt: Für ein privates Repository
  mit einem einzigen Maintainer auf einer Demo-VM akzeptabel, **nicht** auf dem Produktionsserver. Zieh den
  Runner vor dem Produktivbetrieb auf eine separate VM bzw. einen separaten Host um.
- Nutze ihn nur für ein **privates** Repository. Hänge einen selbst gehosteten Runner nie an ein öffentliches
  Repository, das Pull Requests aus Forks annimmt.
- Belasse die Workflows bei `push`, Tags und `workflow_dispatch`; nutze nie `pull_request_target`. `ci.yml`
  führt `pull_request`-Workflows aus Forks nur aus, solange `CI_RUNS_ON` nicht gesetzt ist (GitHub-gehostete
  Runner); mit einer selbst gehosteten Überschreibung werden sie übersprungen. Stell außerdem Settings ->
  Actions -> General -> Fork pull request workflows auf **Require approval for all outside collaborators**,
  damit ein Maintainer einen Fork-PR prüft, bevor CI läuft. Fork-PRs bekommen keine Secrets und ein Token nur
  mit Leserechten.

## Einen Server auf eine neue Version aktualisieren

Mit den Release-Dateien (siehe oben): `./tix-update.sh` oder von Hand `docker compose pull && docker compose up -d`
(nachdem du `TIX_VERSION` in `.env` angepasst hast, falls dort eine exakte Version gepinnt ist). Mach vorher
ein Backup (Admin -> Sicherungen) und lies die Release Notes: Alpha-Versionen können Schemaänderungen enthalten,
die sich nicht zurückrollen lassen. Die laufende Version steht unter Admin -> System.

Schritt-für-Schritt-Anleitungen für Betreiber stehen in
[INSTALL.de.md](INSTALL.de.md#updates-backups-deinstallation).

Bauen aus dem Quellcode geht auch: `git checkout v1.0.0-alpha.2 && docker compose up -d --build`.

## Die Check-in-App aktualisieren

Standardmäßig (Einstellungen -> Scanner-App, Update-Quelle **GitHub**) aktualisieren sich gekoppelte Geräte
selbst aus dem GitHub-Release, das zur Serverversion passt; hochladen musst du nichts. Ist als Update-Quelle der
**eigene Server** eingestellt:

1. `tix-checkin-<version>.apk` aus dem GitHub-Release herunterladen.
2. Admin -> Einlass-Geräte -> Scanner-App -> Neue Version hochladen (SUPER_ADMIN): die APK wählen und denselben
   Versionsnamen und Versionscode wie im Release eintragen (`--print` zeigt den Code); „Als aktuelle Version
   veröffentlichen" angehakt lassen.
3. Gekoppelte Geräte sehen das Update in den Einstellungen; Personal ohne gekoppeltes Handy nutzt den
   Download-Link bzw. QR-Code. Die APK installiert sich über die alte (gleicher Signaturschlüssel, höherer
   versionCode). Details: [apps/android/README.de.md](../../apps/android/README.de.md) („Ein Update veröffentlichen (eigener Server)").
