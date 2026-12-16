# Check-in-App (Android)

[English](README.md) | **Deutsch**

Offline-fähiger Einlass-Scanner. Natives Kotlin, Jetpack Compose (Material 3), CameraX + ML Kit
Barcode Scanning (mitgeliefertes Modell, nur QR), Ktor-Client (OkHttp-Engine,
kotlinx.serialization), WorkManager und Room (SQLite, Annotation-Processing mit KSP). Alle
Versionen sind in `gradle/libs.versions.toml` festgelegt. Verteilt wird die App als signierte APK
zum Sideloading (kein Play Store). Der LAN-Abgleich über ein Master-Gerät baut auf der
Schnittstelle `ScanAuthority` auf (siehe „LAN-Protokoll").

Dieses Verzeichnis ist ein eigenständiger Gradle-Build. Es gehört **nicht** zum pnpm-Workspace
oder zu den Turbo-Pipelines (es gibt keine `package.json`); `pnpm typecheck` / `pnpm test`
ignorieren es also.

## Module

| Modul   | Art             | Zweck                                                                                         |
| ------- | --------------- | --------------------------------------------------------------------------------------------- |
| `:core` | reines Kotlin/JVM | Ticket-QR parsen + Ed25519 prüfen, Scan-Entscheidungen, Sync, LAN-Protokoll, URL-Richtlinie |
| `:app`  | Android-App     | Compose-Oberfläche, CameraX/ML-Kit-Scanner, HTTP-Client, Room- + WorkManager-Sync, LAN-Master |

Alles, was sich per Unit-Test prüfen lässt, liegt in `:core` (JUnit 5). `:core` hat keine
Android-Abhängigkeiten; auch die Logik des LAN-Protokolls liegt dort, damit Master-Gerät und die
übrigen Scanner dieselbe Implementierung nutzen.

Paket `org.tix.checkin`, Application-ID `org.tix.checkin`, App-Name „TIX Check-in" (das Branding
des Veranstalters kommt vom Server). Sprachen der Oberfläche: Englisch (Standard) und Deutsch
(`values/strings.xml`, `values-de/strings.xml`; ein Unit-Test stellt sicher, dass beide dieselben
Schlüssel haben).

## Architektur

Vertrag: `docs/reference/SCANNER.md`. Alle DTOs liegen in einer Datei,
`core/.../contract/Contract.kt` (gemeinsames `ScannerJson`: `explicitNulls = false`, weil der
Server `"ticketId": null` als vorhanden wertet; unbekannte Enum-Werte werden zu `UNKNOWN`/ROT,
statt die ganze Antwort scheitern zu lassen).

| Schicht (Paket) | Inhalt                                                                                                                                                                             |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `:core` `scan`  | `decideScan` (Portierung von `decision.ts`), `LocalScanAuthority`, `ServerScanAuthority`, `FallbackScanAuthority`, `ScanCoordinator`, `Merge` (Zustandsübergänge), `LocalSearch` |
| `:core` `sync`  | `TicketSync` (opaker Cursor, Schleife bis `hasMore`), `ScanUploader` (Batches, Halbierung, Quarantäne)                                                                            |
| `:app` `data`   | Room-Entities/DAO, `RoomStore` (implementiert die Store-Interfaces aus `:core`), `ConfigRepository`, `TokenVault` (Keystore AES/GCM), `AppSettings`                               |
| `:app` `net`    | `KtorScannerApi` (Bearer-Auth, Fehlerzuordnung), `TixHttpClient` (Wächter für die URL-Richtlinie)                                                                                 |
| `:app` `sync`   | `SyncManager` (Schleife im Vordergrund + manuelle Läufe), `SyncWorker` (WorkManager, Netzwerk-Constraint), `ConnectionMonitor`                                                    |
| `:app` `ui`     | Compose-Screens: Kopplung, Veranstaltungen, Scanner + Ergebnis-Overlay, Suche, Verlauf, Einstellungen                                                                             |

`ScanAuthority` entscheidet, wohin Scans gehen und wer entscheidet: Die App verdrahtet
`FallbackScanAuthority(server = ServerScanAuthority, local = LocalScanAuthority)`; mit
eingeschaltetem LAN-Abgleich sitzt die Authority des LAN-Masters dazwischen (siehe
„LAN-Protokoll").

### Verhalten ohne Netz

- Online (Netz da und letzte Anfrage erfolgreich): `POST /scan` mit 1,5 s Timeout. Bei Timeout,
  Netzwerkfehler, 5xx, 503 oder 429 wird lokal entschieden – mit DERSELBEN `clientScanId` (ein Scan,
  den der Server doch verarbeitet hat, wird beim Hochladen als Duplikat erkannt). Die Antwort des
  Servers gewinnt und wird als hochgeladen im Journal vermerkt.
- Offline (oder `offlineModeAllowed = false` -> rot „Server nicht erreichbar", nichts wird
  gespeichert): Die Entscheidungstabelle läuft gegen die lokale Ticketzeile, die Tickettypen aus dem
  Manifest und die Zuordnung Block -> Eingang. Eine gültige Signatur ohne lokale Zeile wird als
  vorläufiges Ticket eingelassen (nur Check-in). Journalzeile und neuer Ticketstatus werden in einer
  Transaktion geschrieben, ein zweiter Scan auf diesem Gerät ist also sofort rot. Widerrufene
  Schlüssel werden lokal entfernt; damit signierte Tickets sind rot.
- Ein Ticket mit noch nicht gesendetem lokalem Scan wird immer lokal entschieden (der Server kennt
  ihn noch nicht); der Delta-Sync überschreibt dessen Check-in-Felder nie (`localDirty`), ein
  Tombstone gewinnt immer.
- Hochladen: älteste zuerst, höchstens 100 pro Batch; die Ergebnisse werden über `clientScanId`
  zugeordnet. Ein offline grüner Scan, den der Server abgelehnt hat, wird im Verlauf als Konflikt
  markiert. Ein Batch mit 413/422 wird halbiert; ein einzelner abgelehnter Scan kommt nur in
  Quarantäne, wenn andere Scans desselben Batches durchgingen (scheitert ein Batch als Ganzes –
  kaputte Proxy-Antwort, Serverproblem –, wird er verschoben und erneut versucht, nie in Quarantäne
  gestellt). Scans in Quarantäne werden nach einem App-Update erneut versucht und im Verlauf gezählt.
- Nur ein 401/403, dessen JSON-`error` `INVALID_TOKEN` oder `DEVICE_REVOKED` ist, entkoppelt das
  Gerät; jeder andere 401 (Captive Portal, Proxy) wird wie ein Ausfall behandelt. Gibt es noch nie
  hochgeladene Scans, löscht die App NICHT stillschweigend: Ein blockierender Bildschirm zeigt ihre
  Anzahl und bietet einen Export als JSON-Datei (Teilen-Menü) an, bevor alles gelöscht wird. Ein
  Keystore-Fehler (Token lässt sich nicht entschlüsseln) entkoppelt und löscht nie: Das Journal
  bleibt, und die Bedienung wird gebeten, die App neu zu starten oder neu zu koppeln.
  503/5xx/Netzwerkfehler -> offline mit exponentiellem Backoff (5 s .. 60 s, `Retry-After` wird
  beachtet).
- Sync: Manifest mit ETag, dann pro Veranstaltung `cursor` (opaker Text), bis `hasMore = false`. Eine
  geänderte `syncEpoch` verwirft synchronisierte Tickets und Cursor, behält aber das nicht gesendete
  Journal. Uhrabweichung: Der Versatz zu `serverTime` wird aus jeder Antwort gelernt und auf
  `scannedAt` und `sentAt` angewendet.

### LAN-Protokoll

Mehrere Scanner im selben WLAN der Spielstätte gleichen sich über EIN Master-Gerät ab
(App-Einstellungen -> LAN-Abgleich), damit ein Ticket bei einem Internetausfall nicht an zwei
Türen eingelassen wird. Reihenfolge pro Scan: Server -> LAN-Master -> dieses Gerät allein.
Erkennung per DNS-SD `_tixscan._tcp` (manuell `host:port` als Ausweg). Jede Nachricht ist mit
AES-256-GCM verschlüsselt, mit einem Schlüssel, der (HKDF-SHA256) aus dem `lan.secret` der
Veranstaltung abgeleitet ist; sie ist an Methode/Pfad/Veranstaltung/Zeit/Gerät gebunden und gegen
Wiederholung und Uhrmanipulation geschützt. Ein veralteter Schlüssel wird gemeldet („LAN-Schlüssel
veraltet – mit dem Server synchronisieren"). Vollständige Spezifikation, Sicherheitsmodell und
Grenzen: `docs/reference/LAN.md`. Code: Paket `lan` in `:core` (+ Tests) und in `:app`. Jedes
Lesen-Ändern-Schreiben von Ticketzeilen läuft unter einer gemeinsamen Sperre (`dbLock`;
`Locked*Store`-Wrapper in `:core`).

### Kopplung mit einem lokalen Server

Setze im Admin-Bereich Einstellungen -> Scanner-App -> _Serveradresse für die App_ auf die
LAN-Adresse des PCs (z. B. `http://192.168.1.20:8080`; `localhost` ist vom Handy aus nicht
erreichbar), erzeuge unter **Einlass-Geräte** (Menüeintrag _Scanner-Geräte_) einen Kopplungscode
und scanne dessen QR-Code in der App (oder gib Adresse + Code von Hand ein). Unverschlüsseltes
http wird nur für Hosts im lokalen Netz akzeptiert (siehe unten).

## Prüfung des Ticket-QR-Codes (`:core`)

`TicketPayload.parse` / `TicketPayload.verify` sind eine bytegenaue Portierung von
`packages/shared/src/tickets/qr.ts`; Format und Testvektor stehen in `docs/reference/TICKETS.md`.
Ed25519 nutzt die Lightweight-API von BouncyCastle (`Ed25519Signer`), weil der Plattform-Provider
Ed25519 erst ab API 33 kennt und die App ab API 26 läuft. Die Skalarhälfte `S >= L` einer Signatur
wird ausdrücklich abgelehnt. Prüfende Stellen müssen die erwartete Veranstaltungs-ID übergeben
(WRONG_EVENT wird vor jeder Schlüsselsuche entschieden) und einen `PublicKeyResolver`, der Schlüssel
über `(eventId, keyId)` findet und für unbekannte oder widerrufene Schlüssel `null` liefert.
Doppelte Scans werden über die Ticket-ID erkannt, nie über den Payload-String.

## Netzwerkrichtlinie (unverschlüsseltes HTTP)

Androids `network-security-config` kann Klartext nur pro Domain freigeben, nicht pro IP-Bereich,
und die Serveradresse wird erst zur Laufzeit eingegeben. Das Manifest erlaubt Klartext deshalb
global, und die App setzt die eigentliche Regel selbst durch: `ServerUrlPolicy` (in `:core`, mit
Unit-Tests) wird vom Plugin `ServerUrlGuard` des `TixHttpClient` auf **jede Anfrage** angewendet
(das ist die einzige Stelle, die HTTP-Clients erzeugt; Weiterleitungen werden nicht verfolgt).

- `https://` wird für jeden Host akzeptiert.
- `http://` wird nur akzeptiert für private IPv4-Adressen (10/8, 172.16/12, 192.168/16 – inklusive
  des Emulator-Hosts `10.0.2.2`), Loopback (`127/8`, `localhost`, `::1`), Link-Local (`169.254/16`,
  `fe80::/10`) und mDNS-Namen auf `.local`.
- Alles andere (öffentliche Hosts über http, andere Schemata, URLs mit `user@host`) wird mit einer
  `ServerUrlRefusedException` abgelehnt, bevor ein Byte gesendet wird.

Ob reines HTTP in einem vertrauenswürdigen Netz der Spielstätte genügt, entscheidet der Admin;
nimm wo immer möglich https.

## Build

### Schnellstart (Windows)

Einmalige Einrichtung:

1. Installiere **Android Studio** <https://developer.android.com/studio> und starte es einmal.
   Installiere unter _Settings -> Languages & Frameworks -> Android SDK_ die _Android SDK Platform
   37.0_ und die aktuellen Build-Tools. Das mitgelieferte JDK von Android Studio wird automatisch
   gefunden.
2. Öffne PowerShell im Repository und erzeuge den Signaturschlüssel (fragt nach Passwort und
   Namen und erinnert danach an die Sicherung; das Passwort wird nur in keytool eingegeben):

   ```powershell
   cd apps\android
   .\scripts\build-release.ps1 -VersionName 0.1.0 -VersionCode 10099 -CreateKeystore
   ```

   Der Schlüssel liegt in `%USERPROFILE%\tix-keys\tix-checkin.jks`. **Sichere diese Datei (und das Passwort)
   an einem sicheren Ort, zum Beispiel im Passwortmanager**: Ohne beides lässt sich auf Geräten, die die App schon
   haben, kein Update mehr installieren. Von GitHub gebaute Releases nutzen eine eigene Kopie des Schlüssels: Hinterlege
   sie als die vier Secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` und
   `ANDROID_KEY_PASSWORD` im Environment `release` (siehe `docs/operations/RELEASES.de.md`). Verwende nie den Schlüssel
   eines anderen Projekts; geht der Schlüssel verloren, muss die App mit einem neuen neu installiert werden.

Jedes Release (mit höherem `-VersionCode` als das vorige; Handy per USB angeschlossen und
USB-Debugging aktiv, siehe Schritt 4 unten):

```powershell
cd apps\android
.\scripts\build-release.ps1 -VersionName 0.1.1 -VersionCode 10199 -Install
```

Das Skript fragt nach dem Keystore-Passwort (ohne Anzeige, wird nie gespeichert), führt die Tests
aus, baut und signiert die APK, prüft sie und installiert sie. Ergebnis:
`app\build\outputs\apk\release\app-release.apk`. Verweigert PowerShell die Ausführung von Skripten,
führe zuerst `Set-ExecutionPolicy -Scope Process Bypass` aus. Details, macOS/Linux und Fehlersuche
folgen unten.

**storePassword und keyPassword.** Eine Keystore-Datei (`.jks`) ist ein passwortgeschützter
Container (_storePassword_), der mehrere Schlüssel enthalten kann; jeder Schlüsseleintrag (Alias)
hat ein eigenes Passwort (_keyPassword_). Bei modernen PKCS12-Keystores (Standard von `keytool` seit
JDK 9) sind beide gleich – `keytool` fragt gar nicht erst nach einem separaten Schlüsselpasswort –,
ein Passwort für beides ist also richtig (das Skript macht es standardmäßig so).

### Voraussetzungen

- **Android Studio** (oder die Kommandozeilen-Tools des Android SDK) mit der SDK-Plattform
  **android-37.0** und aktuellen Build-Tools. Installiere sie in Android Studio unter _Settings ->
  Languages & Frameworks -> Android SDK_.
- **Ein JDK 17 oder neuer** für Gradle. Das mitgelieferte JBR von Android Studio funktioniert, ein
  separat installiertes JDK (17-25) ebenso. Schlägt `java -version` fehl, setze `JAVA_HOME` auf den
  Ordner `jbr` von Android Studio (Windows: `C:\Program Files\Android\Android Studio\jbr`).
- Sonst nichts: Der Gradle-Wrapper ist eingecheckt (Version und Prüfsumme festgelegt in
  `gradle/wrapper/gradle-wrapper.properties`).

**Ort des Android SDK.** Gradle sucht in dieser Reihenfolge: `ANDROID_HOME` / `ANDROID_SDK_ROOT`,
`sdk.dir` in `apps/android/local.properties` oder – wenn beides fehlt – den Standard-Installationsort
(Windows `%LOCALAPPDATA%\Android\Sdk`, macOS `~/Library/Android/sdk`, Linux `~/Android/Sdk`). Findet
es das SDK dort, schreibt es `local.properties` selbst (rechnerspezifisch, von git ignoriert). Liegt
das SDK woanders, setze `ANDROID_HOME` oder lege `local.properties` mit `sdk.dir=D\:\\Android\\Sdk`
an (Backslashes und Doppelpunkt maskiert, oder Schrägstriche verwenden).

### Debug-Build und Tests

PowerShell (Windows):

```powershell
cd apps\android
.\gradlew.bat :core:test :app:assembleDebug :app:testDebugUnitTest
# APK: app\build\outputs\apk\debug\app-debug.apk
```

bash (macOS/Linux/Git Bash): dasselbe mit `./gradlew`.

Eine Debug-APK ist mit dem lokalen Debug-Schlüssel signiert und reicht für einen ersten Versuch auf
dem eigenen Handy; für die Geräte am Einlass nimmst du die signierte Release-APK (unten).

`compileSdk` ist 37 (Plattform `android-37.0`), `targetSdk` 36, `minSdk` 26. Die Versionen der
Abhängigkeiten stehen in `gradle/libs.versions.toml`; Dependabot hält die AndroidX-Bibliotheken
aktuell (neuere AndroidX-Releases verlangen compileSdk 37).

### Version

`versionCode` / `versionName` kommen aus Gradle-Properties (Standardwerte in `gradle.properties`).
Jedes Release, das du über ein älteres installierst, braucht einen **höheren `versionCode`**:

```powershell
.\gradlew.bat :app:assembleRelease -Ptix.versionCode=12 -Ptix.versionName=1.2.0
```

### Signierte Release-APK – Referenz (Windows / PowerShell)

1. **Einmal einen Keystore anlegen** (genau das macht `build-release.ps1 -CreateKeystore`) und ihn
   samt Passwort sicher aufbewahren und sichern. Geht er verloren, muss jedes Gerät die App
   deinstallieren, bevor es ein Update installieren kann. Bewahre ihn **außerhalb** des Repositorys
   auf. Von Hand:

   ```powershell
   & "C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe" -genkeypair -v `
     -keystore "$env:USERPROFILE\tix-keys\tix-checkin.jks" -alias tix `
     -keyalg RSA -keysize 4096 -validity 10000
   ```

   (Lege den Ordner vorher an: `New-Item -ItemType Directory -Force "$env:USERPROFILE\tix-keys"`.
   `keytool` fragt nach einem Passwort und nach Name/Organisation; für den Schlüssel kann dasselbe
   Passwort verwendet werden.)

2. **Dem Build sagen, wo der Schlüssel liegt** – optional, denn das Skript fragt interaktiv nach
   allem, was fehlt (Datei, Alias, Passwort). Um die Fragen zu überspringen, nutze eine von git
   ignorierte `apps\android\keystore.properties`:

   ```properties
   storeFile=C:/Users/<du>/tix-keys/tix-checkin.jks
   storePassword=...
   keyAlias=tix
   keyPassword=...
   ```

   oder Umgebungsvariablen für die aktuelle PowerShell-Sitzung:

   ```powershell
   $env:TIX_KEYSTORE_FILE = "$env:USERPROFILE\tix-keys\tix-checkin.jks"
   $env:TIX_KEYSTORE_PASSWORD = '...'
   $env:TIX_KEY_ALIAS = 'tix'
   $env:TIX_KEY_PASSWORD = '...'
   ```

3. **Bauen** mit dem Release-Skript (führt die Unit-Tests aus, baut die minifizierte APK, prüft
   die Signatur und gibt Pfad, Größe und SHA-256 aus):

   ```powershell
   cd apps\android
   .\scripts\build-release.ps1 -VersionName 0.1.0 -VersionCode 10099
   # APK: app\build\outputs\apk\release\app-release.apk
   ```

   Verweigert PowerShell die Ausführung von Skripten („running scripts is disabled"), erlaube es für
   diese Sitzung: `Set-ExecutionPolicy -Scope Process Bypass`.

   Unter macOS/Linux/Git Bash: `scripts/build-release.sh 0.1.0 10099` (dieselben Signaturdaten).

4. **Auf einem Handy installieren**, entweder
   - **per USB:** Aktiviere auf dem Handy die _Entwickleroptionen_ (siebenmal auf _Einstellungen ->
     Über das Telefon -> Build-Nummer_ tippen) und _USB-Debugging_, schließe es an, bestätige die
     Frage „USB-Debugging zulassen?" und starte das Skript mit `-Install` (nutzt `adb` aus den
     `platform-tools` des SDK):
     `.\scripts\build-release.ps1 -VersionName 0.1.0 -VersionCode 10099 -Install`
     oder von Hand `& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" install -r app\build\outputs\apk\release\app-release.apk`;
   - **ohne Kabel:** Lade die APK im Admin-Bereich hoch (siehe _Ein Update veröffentlichen_) und
     öffne den Download-Link bzw. QR-Code auf dem Handy; Android fragt einmal, ob der Browser Apps
     installieren darf.

   Eine App, die mit einem **anderen Schlüssel** signiert ist (z. B. ein früherer Debug-Build),
   lässt sich nicht direkt aktualisieren: Deinstalliere sie zuerst (`adb uninstall org.tix.checkin`
   oder App-Symbol lange drücken -> _Deinstallieren_).

5. **Mit deinem Server verbinden:** Ein Handy erreicht `localhost` nicht. Setze im Admin-Bereich
   _Einstellungen -> Scanner-App -> Serveradresse für die App_ auf eine Adresse, die das Handy
   erreicht, z. B. die WLAN-IP des PCs `http://192.168.x.y:8080` (Handy und PC im selben WLAN; den
   Port bei Bedarf in der Windows-Firewall freigeben). Dann _Einlass-Geräte -> Gerät koppeln_ und
   den QR-Code mit der App scannen. Reines `http://` wird nur für private Netzwerkadressen
   akzeptiert; alles Öffentliche muss `https://` verwenden.

Ohne Signaturdaten gelingt der Release-Build trotzdem, gibt aber eine Warnung aus und erzeugt
`app-release-unsigned.apk`, die Android nicht installiert. Keystores, `keystore.properties`,
`local.properties`, `.gradle/` und `build/` werden von git ignoriert.

Der Release-Build wird mit R8 minifiziert und um ungenutzte Ressourcen verkleinert
(`app/proguard-rules.pro`: kotlinx.serialization-DTOs, Wire-Enums, die Ed25519-Klassen von
BouncyCastle, Ktor/OkHttp, Coroutines; Room, ML Kit, CameraX und WorkManager bringen eigene
Consumer-Regeln mit). Die Größe dominiert das mitgelieferte ML-Kit-Barcode-Modell (etwa 24 MB).
Teste nach Änderungen an Abhängigkeiten die Release-APK immer kurz auf einem Gerät: Kopplung,
manueller Check-in und ein Check-in offline.

### Fehlersuche

| Meldung                                                                           | Lösung                                                                                                                     |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `SDK location not found`                                                          | SDK über Android Studio installieren oder `ANDROID_HOME` / `sdk.dir` setzen (siehe _Voraussetzungen_).                      |
| `Android SDK not found ... Looked in: ...`                                        | Das SDK liegt nicht am Standardort: `ANDROID_HOME` darauf setzen.                                                          |
| `Failed to find target with hash string 'android-37.0'` / fehlende Build-Tools    | _Android SDK Platform 37.0_ und die Build-Tools im SDK-Manager von Android Studio installieren.                            |
| `JAVA_HOME is not set and no 'java' command could be found` / nicht unterstütztes Java | `JAVA_HOME` auf den Ordner `jbr` von Android Studio setzen.                                                           |
| `WARNING: no release signing configured`                                          | Schritt 2 fehlt oder ein Wert ist leer.                                                                                    |
| `INSTALL_FAILED_UPDATE_INCOMPATIBLE`                                              | Eine mit anderem Schlüssel signierte App ist installiert: zuerst deinstallieren.                                           |
| `INSTALL_FAILED_VERSION_DOWNGRADE`                                                | Einen höheren `-VersionCode` als den installierten verwenden.                                                              |
| `adb: no devices/emulators found` / `unauthorized`                                | USB-Debugging aktivieren, die Abfrage auf dem Handy bestätigen, anderes Kabel / anderen USB-Modus (_Dateiübertragung_) probieren. |
| App meldet, die Serveradresse sei nicht erlaubt                                   | `https://` verwenden, oder `http://` nur mit privater IP (192.168.x.y, 10.x.y.z, 172.16-31.x.y).                           |

### Updates über GitHub-Releases (Standard)

Standardmäßig sucht die App Updates in den GitHub-Releases des Projekts (im Admin-Bereich unter
Einstellungen -> Scanner-App: Quelle und Repository). Die App installiert genau die Version, die auf
dem verbundenen Server läuft (`serverVersion` im Manifest, Release-Tag `v<version>`); eine neuere App
wird nie herabgestuft, und eine abweichende Version blockiert das Scannen nie. Die Update-Kanäle
(**Stable** / **Next**) gelten nur für Server, die noch keine Version melden. Als Repository gilt die
Server-Einstellung, sonst das in die App einkompilierte: Gebaut wird mit
`-Ptix.updateRepository=<owner>/<repo>` (die CI übergibt `$GITHUB_REPOSITORY`; in lokalen Builds ist
es leer, dann muss der Server ein Repository nennen). Ein Release wird nur verwendet, wenn es
`tix-checkin-<version>.apk` und `SHA256SUMS.txt` enthält. Die App prüft beim Öffnen der
Einstellungen (eine Stunde zwischengespeichert, bedingte Anfragen) und etwa alle 6 Stunden im
Hintergrund-Sync; das Limit für nicht angemeldete GitHub-Anfragen (60/Stunde) wird berücksichtigt
(die App zeigt, wann sie es erneut versucht). Bevor der System-Installer startet, werden SHA-256,
Paket/versionCode und Signaturzertifikat geprüft. Den vollständigen Vertrag beschreibt
`docs/reference/SCANNER.md`, Abschnitt „App updates". Der Upload-Weg unten ist die Alternative im
Modus **eigener Server**.

### Ein Update veröffentlichen (eigener Server)

1. Mit einem `versionCode` bauen, der höher ist als der installierte (Skript oben).
2. Im Admin-Bereich **Einlass-Geräte** -> **Scanner-App** -> **Neue Version hochladen** öffnen, die
   APK-Datei wählen, denselben **Versionsnamen** und **Versionscode** eintragen und **Als aktuelle
   Version veröffentlichen** angehakt lassen (dafür ist ein Super-Admin nötig). Alternativ zuerst
   hochladen und später bei der Version auf **Veröffentlichen** klicken.
3. Gekoppelte Geräte sehen das Update in den Einstellungen (die App vergleicht den `versionCode` und
   zeigt die SHA-256 an); Personal ohne gekoppeltes Handy nutzt **Download-Link und QR-Code** (Link
   24 Stunden gültig).
4. Die Update-Prüfung antwortet „keine öffentliche Adresse konfiguriert", wenn weder die
   Serveradresse für den Scanner (Einstellungen -> Scanner-App) noch die `APP_URL` des Shops gesetzt
   ist.

## Server-Verträge

Verbindlicher Gerätevertrag ist `docs/reference/SCANNER.md` (maschinenlesbar:
`packages/shared/src/scanner/contract.ts`); die Kotlin-DTOs in `core/.../contract/Contract.kt`
spiegeln ihn, und `ContractTest` dekodiert die dokumentierten Beispiele. Unbekannte Enum-Werte eines
neueren Servers fallen auf einen sicheren Ersatzwert zurück (unbekanntes Ergebnis = ROT).
