# Sicherheitsrichtlinie

[English](https://github.com/Renthner/tix-platform/blob/main/.github/SECURITY.md) | **Deutsch**

> GitHub zeigt im Reiter **Security** nur die englische [SECURITY.md](https://github.com/Renthner/tix-platform/blob/main/.github/SECURITY.md) an. Inhaltlich
> sind beide Fassungen gleich.

## Unterstützte Versionen

Sicherheitskorrekturen gibt es nur für das neueste Release. Solange TIX eine Vorabversion ist
(`1.0.0-alpha.N`), ist das die neueste Vorabversion; ab `1.0.0` das neueste stabile Release.
Aktualisiere bitte, bevor du ein Problem meldest.

## Eine Sicherheitslücke melden

Öffne für ein Sicherheitsproblem bitte **kein** öffentliches Issue.

Melde es vertraulich über GitHub Security Advisories:

1. Öffne <https://github.com/Renthner/tix-platform/security/advisories/new>
   (oder den Reiter **Security** des Repositorys und dann **Report a vulnerability**).
2. Beschreibe das Problem, die betroffene Version und wie man es nachstellt. Füge keine echten
   Kundendaten, Passwörter oder Schlüssel bei.

Du bekommst so schnell wie möglich eine Antwort. Gib uns bitte angemessen Zeit für eine Korrektur,
bevor du Details veröffentlichst.

## Prüfen, was du betreibst

Releases baut ein GitHub-Workflow. Die Images sind mit cosign signiert, APK, Compose-Datei und
Deploy-Bundle tragen Build-Attestierungen. Siehe
[docs/operations/RELEASES.de.md](https://github.com/Renthner/tix-platform/blob/main/docs/operations/RELEASES.de.md#releases-prüfen).

## Absicherung der Installation

Setze `TRUSTED_PROXIES` auf die genaue IP/CIDR deines TLS-Reverse-Proxys und veröffentliche Port
8080 nur auf der Schnittstelle, die dieser Proxy nutzt; TIX warnt beim Start vor riskanten Werten.
Der eingebaute Proxy beantwortet fremde `Host`-Header mit 421 (`TIX_ALLOWED_HOSTS`) und begrenzt
Verbindungen und Anfragedauer (`TIX_PROXY_*`); jeder interne Prozess erhält nur die Geheimnisse,
die er braucht. Siehe
[docs/operations/INSTALL.de.md](https://github.com/Renthner/tix-platform/blob/main/docs/operations/INSTALL.de.md#eingebauter-proxy-host-prüfung-und-limits).

Beim Wiederherstellen eines Backups wird dessen SQL als Datenbankbenutzer ausgeführt. Das
Wiederherstellen eines Backups **eines anderen Systems** (mit Eingabe von dessen
Verschlüsselungsschlüssel) ist deshalb gesperrt, solange der Betreiber nicht
`TIX_ALLOW_FOREIGN_BACKUP_KEYS=1` setzt. Ist es eingeschaltet, hat ein SUPER_ADMIN faktisch die
Rechte eines Datenbank-Superusers (beliebiges SQL, z. B. `COPY ... PROGRAM`). Schalte es nur
vorübergehend für einen Umzug ein. Siehe
[docs/operations/BACKUP.de.md](https://github.com/Renthner/tix-platform/blob/main/docs/operations/BACKUP.de.md#ein-backup-aus-einem-anderen-system-wiederherstellen).

## Schutzmaßnahmen im Browser

- **Content Security Policy** mit neuer Nonce pro Antwort. Verstöße werden an `/api/csp-report`
  gemeldet (ohne Anmeldung, Größe und Rate begrenzt); die Meldungen werden gekürzt und
  dedupliziert protokolliert und nie gespeichert.
- **HSTS** (`max-age` zwei Jahre, ohne `preload`): Browser bleiben bei https, sobald sie es einmal
  gesehen haben.
- **Cookies** sind `Secure`, sobald die Anfrage über https kam – auch wenn das nur der Header
  `X-Forwarded-Proto` eines vertrauenswürdigen Proxys (`TRUSTED_PROXIES`) sagt.
- **Abmelden** (Shop und Admin) sendet `Clear-Site-Data: "cache"`, damit man an einem gemeinsam
  genutzten Abendkassen-PC nicht in angemeldete Seiten zurückblättern kann.
- Eigenes HTML und CSS der Startseite wird bereinigt; das CSS ist auf seinen Block beschränkt und
  kann den Rest des Shops nicht umgestalten.

## Admin-Anmeldung

Passkeys, verpflichtende Zwei-Faktor-Authentifizierung und die Wege zur Wiederherstellung des
Zugangs beschreibt [docs/operations/ADMIN-SECURITY.de.md](https://github.com/Renthner/tix-platform/blob/main/docs/operations/ADMIN-SECURITY.de.md).

## Bibliotheken, die nicht vertrauenswürdige Daten verarbeiten

Zwei Abhängigkeiten werden upstream nicht mehr aktiv gepflegt bzw. hatten in der Vergangenheit
Parser-Fehler. TIX hält ihre Angriffsfläche deshalb klein:

- **pdf-lib** (nicht mehr gepflegt) **erzeugt** nur PDFs (Tickets, Rechnungen, Berichte) und
  öffnet nie ein PDF von Nutzerinnen oder Nutzern (`PDFDocument.load` steht nur in Tests). Die
  einzige externe Eingabe, die es verarbeitet, sind die PNG-/JPEG-Bilder der Ticket-Designs, die
  angemeldete Admins hochladen; WebP-Bilder wandelt `sharp` vorher in PNG um, und ein Bild, das sich
  nicht einbetten lässt, wird mit einer Log-Warnung übersprungen, statt das Ticket scheitern zu
  lassen. Text von Kundinnen und Kunden wird als Text gezeichnet, nie interpretiert. Als Schrift
  dient das mitgelieferte Noto Sans.
- **node-forge** wird nur für Apple Wallet verwendet: Es liest das Signaturzertifikat, das
  WWDR-Zertifikat und den privaten Schlüssel, die ein Admin in den Einstellungen hinterlegt, und
  signiert den Pass. Daten von Shop-Besuchern verarbeitet es nie.

Wenn du Apple Wallet nicht nutzt, lass es unkonfiguriert – dann wird node-forge nie aufgerufen.
Jeder Parser-Fehler bei diesen Eingaben wird abgefangen und im Admin-Bereich oder im Log gemeldet.
Der Container läuft ohne Linux-Capabilities und mit `no-new-privileges` (siehe die
`docker-compose.yml` des Releases), was den Schaden eines Parser-Fehlers begrenzt.
