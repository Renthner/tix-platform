# Öffentlicher Demo-Server

[English](DEMO.md) | **Deutsch**

Mit einer öffentlichen Demo können Leute Shop und Admin ausprobieren, ohne etwas zu installieren.
Diese Anleitung richtet eine auf einem kostenlosen Oracle-Cloud-Server „Always Free" (Ampere A1,
arm64) ein – oder auf einem Raspberry Pi zu Hause hinter einem Cloudflare Tunnel, ohne offene
Ports (siehe [Raspberry Pi + Cloudflare Tunnel](#raspberry-pi--cloudflare-tunnel)). Sie nutzt die
normalen Release-Dateien plus ein kleines **Demo-Kit** (Ordner
[`docker/demo`](../../docker/demo) im Repository):

- die ausgedachte Demo „Lindenhafen Live" (die Daten der README-Screenshots): zwei Spielstätten,
  ein geschwungener Saalplan, sechs Vorstellungen (eine heute Abend mit laufendem Einlass, eine mit
  Warteraum-Lobby, eine Clubnacht ohne Saalplan), Bestellungen der letzten Wochen, Rechnungen,
  Scanner-Geräte,
- eine **3D-Sitzplatzansicht** des ausgedachten Saals („Sicht von diesem Platz" bei den
  Vorstellungen mit Saalplan) mit Bühnenlichtern (Lichtkegel, Höfe, abgedunkeltes Grundlicht); die
  Modelle liegen im Image und sind eigene Arbeit dieses Projekts
  ([`packages/core/assets/demo-models`](../../packages/core/assets/demo-models)),
- den **Demo-Modus** (`TIX_DEMO_MODE=1`): Banner, ein veröffentlichter Demo-Zugang, gesperrte
  Aktionen, keine echten E-Mails oder Zahlungen,
- ein **automatisches Zurücksetzen** (systemd-Timer): Alles wird gelöscht und neu angelegt,
  standardmäßig alle 6 Stunden (04:00, 10:00, 16:00, 20:00 deutscher Zeit).

Das Kit gehört zu jedem Release nach `1.0.0-beta.1` (das Image braucht den Befehl `demo-seed`).

## Was der Demo-Modus macht

| Bereich            | Verhalten                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Banner             | Shop und Admin zeigen „Demo – alles wird täglich um 04:00, 10:00, 16:00 und 20:00 Uhr … zurückgesetzt, keine echten Tickets, Zahlungen oder E-Mails, bitte nur ausgedachte Daten eingeben (Demo-Bestellungen sind für alle sichtbar)". Das Shop-Banner verlinkt den Admin; die Kasse wiederholt den Hinweis am E-Mail-Feld.                                                                                                                                                                                                                                                                                                                                                                     |
| Demo-Zugang        | `/admin/login` zeigt (und füllt vor) das Demo-Konto `TIX_DEMO_ADMIN_EMAIL` / `TIX_DEMO_ADMIN_PASSWORD`. Seine Rolle ist **Veranstaltungsleitung**: Veranstaltungen, Saalplan-Editor, Preise, Bestellungen, Abendkasse, Statistik, Einlass, Warteraum, Gebühren, Mediathek. Falsche Passwörter sperren es nie (die adressweiten Grenzen entfallen dafür, die pro Client bleiben), und es bekommt keine Links zum Zurücksetzen des Passworts.                                                                                                                                                                                                                                                     |
| Kein Super-Admin   | Der Seed legt einen Super-Admin (`TIX_DEMO_OWNER_EMAIL`) mit zufälligem Passwort an, das nirgends angezeigt wird – Einstellungen, Benutzer, Backups und Bank bleiben für Besucher:innen zu. Bei Bedarf gibst du ihm ein Passwort ([unten](#als-super-admin-anmelden)).                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Gesperrt           | Für das Demo-Konto: Name, Passwort, Zwei-Faktor, Passkeys und Wiederherstellungscodes ändern, „Andere Sitzungen abmelden", Bilder oder Symbole hochladen, Dateien mit neuen Bildern oder Symbolen importieren (die Mediathek ist nutzbar), Bilder und Symbole der Mediathek löschen, die Assistenten zum Absagen und Verschieben. Für alle: Benutzerverwaltung, Backups und Wiederherstellung, APK-Upload, Metrik-Token und das Speichern der Einstellungsseiten E-Mail, PayPal, Sicherheit, Scanner, Kundenkonten, SEO und eigenes Startseiten-HTML (alle übrigen Einstellungsseiten sind ohnehin nur für Super-Admins). Der Server lehnt sie ab („In der öffentlichen Demo nicht verfügbar"). |
| E-Mail             | Jede E-Mail landet im mitgelieferten Mail-Catcher [Mailpit](https://mailpit.axllent.org/) – Einstellungen → E-Mail wird ignoriert, nichts wird zugestellt. Seine Weboberfläche ist **nicht öffentlich** (sonst könnte jede:r die Bestell-E-Mails anderer Besucher:innen lesen); du öffnest sie über einen SSH-Tunnel.                                                                                                                                                                                                                                                                                                                                                                           |
| Zahlungen          | PayPal ist aus und wird nie kontaktiert; Vorkasse funktioniert. Bestellungen bekommen ihre Tickets, wenn im Admin die Zahlung erfasst wird (Bestellung → Zahlung erfassen).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Aus                | Kundenkonten (die Bestätigungs-E-Mail ist nicht lesbar; Gastbestellung funktioniert, der Link zur Bestellung erscheint nach dem Bestellen), Bankabrufe (FinTS, finAPI, IMAP – Bankverbindungen einrichten braucht die Finanz-Rolle, die das Demo-Konto nicht hat), Upload von Backups an ein externes Ziel, die Update-Prüfung. Suchmaschinen bleiben draußen (noindex).                                                                                                                                                                                                                                                                                                                        |
| Warteraum          | Die Vorstellung „Sternenfänger – Sommerpremiere" geht zwei Tage nach jedem Zurücksetzen in den Verkauf; bis dahin ist ihre Lobby zur Vorregistrierung mit Countdown offen.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Bleibt wie gewohnt | Rate-Limits, Platzsperren, die Warteraum-Logik, die Einlass-Schnittstelle.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

Alles, was Besucher:innen ändern (Preise, Pläne, Veranstaltungen, Bestellungen), sehen die
nächsten Besucher:innen bis zum Zurücksetzen. Genau dafür ist eine Demo da; das Zurücksetzen
repariert es.

## Was du brauchst

| Was          | Details                                                                                                             |
| ------------ | ------------------------------------------------------------------------------------------------------------------- |
| Ein Konto    | Ein Oracle-Cloud-Konto (Free Tier). Jeder andere Linux-Server mit Docker geht genauso, dann überspringst du Teil 1. |
| Eine Domain  | Zum Beispiel `demo.example.org`, mit einem **A**-Eintrag, den du auf den Server zeigen lassen kannst.               |
| Sonst nichts | Kein SMTP-Konto, kein PayPal, keine Bank: Die Demo schickt nichts nach draußen.                                     |

## Teil 1: Der Oracle-Cloud-Server

Oracles Konsole ändert sich ab und zu; die Namen unten waren beim Schreiben aktuell. Die kostenlosen
Ressourcen beschreibt Oracle in der [Always-Free-Dokumentation](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm).

### 1. Instanz anlegen

1. Melde dich in der Oracle-Cloud-Konsole an und öffne **Compute → Instances → Create instance**.
2. **Image and shape → Edit**: Image **Canonical Ubuntu 24.04** (oder Oracle Linux 9), Shape
   **Ampere → VM.Standard.A1.Flex**. 2 OCPU und 12 GB Speicher reichen für eine Demo locker; frei
   sind insgesamt 4 OCPU und 24 GB.
3. **Networking**: Leg ein neues virtuelles Cloud-Netzwerk mit **öffentlichem Subnetz** an und lass
   **Assign a public IPv4 address** eingeschaltet.
4. **Add SSH keys**: Lade deinen öffentlichen Schlüssel hoch (oder lass Oracle ein Paar erzeugen und
   lade es herunter).
5. **Boot volume**: Der Standard (etwa 50 GB) reicht.
6. **Create**. Meldet Oracle „Out of capacity", probier eine andere Availability Domain oder später
   noch einmal – freie A1-Kapazität ist in manchen Regionen knapp.

Notier dir die **öffentliche IP-Adresse** der Instanz.

### 2. Ports 80 und 443 in der Cloud-Firewall öffnen

Oracle sperrt standardmäßig alles außer SSH. **Networking → Virtual cloud networks →** dein Netzwerk
**→ Security Lists → Default Security List → Add Ingress Rules**, zweimal:

| Source CIDR | IP protocol | Destination port |
| ----------- | ----------- | ---------------- |
| `0.0.0.0/0` | TCP         | `80`             |
| `0.0.0.0/0` | TCP         | `443`            |

### 3. Anmelden und die Ports in der Firewall des Servers öffnen

```bash
ssh -i pfad/zum/schluessel ubuntu@<öffentliche-ip>   # Oracle Linux: Benutzer opc
```

Oracles **Ubuntu**-Images bringen zusätzlich zur Cloud-Firewall eigene `iptables`-Regeln mit, die
alles außer SSH ablehnen. Öffne 80 und 443 vor der REJECT-Regel und speichere die Regeln – **bevor**
du Docker installierst (später gespeichert, landen auch Dockers eigene Regeln in der Datei):

```bash
REJECT_LINE=$(sudo iptables -L INPUT --line-numbers | awk '$2 == "REJECT" { print $1; exit }')
sudo iptables -I INPUT "$REJECT_LINE" -m state --state NEW -p tcp --dport 443 -j ACCEPT
sudo iptables -I INPUT "$REJECT_LINE" -m state --state NEW -p tcp --dport 80 -j ACCEPT
sudo netfilter-persistent save
sudo iptables -L INPUT --line-numbers      # 80 und 443 stehen jetzt vor REJECT
```

**Oracle Linux** nutzt stattdessen firewalld:

```bash
sudo firewall-cmd --permanent --add-service=http --add-service=https
sudo firewall-cmd --reload
```

### 4. Docker installieren

Ubuntu: Folge [Docker installieren → Ubuntu](INSTALL.de.md#ubuntu) in der Installationsanleitung
(Dockers eigenes Repository hat arm64-Pakete), nimm dich dann in die Gruppe `docker` auf und melde
dich neu an:

```bash
sudo usermod -aG docker $USER
exit                                        # und neu per ssh anmelden
docker compose version                      # 2.23.1 oder neuer
```

Oracle Linux: Folge <https://docs.docker.com/engine/install/rhel/> (die RHEL-Pakete laufen auf
Oracle Linux), danach `sudo systemctl enable --now docker`.

### 5. Domain auf den Server zeigen lassen

Leg für deine Demo-Domain (z. B. `demo.example.org`) einen **A**-Eintrag mit der öffentlichen IP
an. Prüf ihn auf dem Server: `getent hosts demo.example.org` muss diese IP zeigen, bevor du
weitermachst (Caddy braucht sie für das Zertifikat).

Du nutzt Cloudflare? Die graue Wolke (**DNS only**) ist am einfachsten. Zur orangen Wolke siehe
[Cloudflare](#cloudflare).

## Teil 2: Die Demo

### 6. Dateien herunterladen

```bash
export TIX_VERSION=1.0.0-beta.7
sudo mkdir -p /opt/tix-demo && sudo chown $USER: /opt/tix-demo && cd /opt/tix-demo   # in Schritt 7 wieder root
curl -fLO https://github.com/Renthner/tix-platform/releases/download/v$TIX_VERSION/docker-compose.yml
KIT=https://raw.githubusercontent.com/Renthner/tix-platform/v$TIX_VERSION/docker/demo
for f in docker-compose.override.yml Caddyfile reset-demo.sh env.demo.example \
  systemd/tix-demo-reset.service systemd/tix-demo-reset.timer; do curl -fLO "$KIT/$f"; done
mv env.demo.example .env && chmod +x reset-demo.sh
```

Im Ordner liegen jetzt `docker-compose.yml` (die normale Release-Datei),
`docker-compose.override.yml` (Demo-Modus, Mailpit, Caddy, Speichergrenzen – wird automatisch
gelesen), `Caddyfile`, `.env`, `reset-demo.sh` und die beiden systemd-Units.

### 7. `.env` ausfüllen

Trag deine Domain in die erste Zeile ein und füg den Block ein:

```bash
DOMAIN=demo.example.org   # <- deine Demo-Domain
KEYLINE=$(docker run --rm ghcr.io/renthner/tix:$TIX_VERSION keygen)
sed -i \
  -e "s|^DEMO_DOMAIN=.*|DEMO_DOMAIN=$DOMAIN|" \
  -e "s|^APP_URL=.*|APP_URL=https://$DOMAIN|" \
  -e "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(openssl rand -hex 24)|" \
  -e "s|^APP_ENCRYPTION_KEYS=.*|$KEYLINE|" \
  -e "s|^TIX_VERSION=.*|TIX_VERSION=$TIX_VERSION|" \
  .env
grep -E '^(DEMO_DOMAIN|APP_URL|TIX_VERSION|TIX_DEMO_ADMIN_EMAIL|TIX_DEMO_ADMIN_PASSWORD)=' .env
```

Optional in `.env`:

- `TIX_DEMO_ADMIN_EMAIL` / `TIX_DEMO_ADMIN_PASSWORD`: der veröffentlichte Demo-Zugang (er ist
  öffentlich – nimm nie ein echtes Passwort).
- Impressum und Datenschutzerklärung: siehe
  [Impressum und Datenschutz der Demo](#impressum-und-datenschutz-der-demo) unten
  (`TIX_DEMO_OPERATOR_*` und die optionalen `TIX_DEMO_*_URL`-Überschreibungen).
- `TIX_DEMO_RESET_TIMES` / `TIX_DEMO_RESET_TIMEZONE`: was das Banner ankündigt (passend zum Timer,
  Schritt 9).
- `TIX_WEB_PROCESSES`, `TIX_MEM_LIMIT`: Zwei Web-Prozesse in 3 GB reichen locker; mit 4 OCPU /
  24 GB gehen auch 4 und `5g`.
- Lass Einstellungen → Sicherheit in Ruhe: Mach Zwei-Faktor in einer Demo nie zur Pflicht (der
  gemeinsame Demo-Zugang kann ihn nicht einrichten; im Demo-Modus ist die Seite ohnehin gesperrt).
- Das Image-Tag: die oben festgelegte Version oder der Kanal `next` (neuestes Release), wenn die
  Demo jedem Release folgen soll (`./reset-demo.sh --pull` aktualisiert dann).

#### Impressum und Datenschutz der Demo

Eine öffentliche Website braucht Impressum und Datenschutzerklärung. Das Seeding erzeugt beide als
eingebaute Shopseiten (Englisch und Deutsch) aus den Rechtstexte-Vorlagen, gefüllt mit den Daten der
Person, die die Demo betreibt, plus einem Demo-Hinweis. Trag diese Zeilen vor dem ersten Seeding in
die `.env` ein (der nächste Reset übernimmt Änderungen):

| Variable                         | Bedeutung                                                                                 |
| -------------------------------- | ----------------------------------------------------------------------------------------- |
| `TIX_DEMO_OPERATOR_NAME`         | Name der Person oder Organisation, die die Demo betreibt (Impressum, Verantwortliche).    |
| `TIX_DEMO_OPERATOR_ADDRESS`      | Postanschrift, Zeilen getrennt durch `\n`, z. B. `Beispielstraße 1\n12345 Beispielstadt`. |
| `TIX_DEMO_OPERATOR_EMAIL`        | Kontakt-E-Mail-Adresse, z. B. `demo@example.org`.                                         |
| `TIX_DEMO_OPERATOR_PHONE`        | Optionale Telefonnummer.                                                                  |
| `TIX_DEMO_HOSTING_NOTE`          | Hosting-Anbieter für die Datenschutzerklärung (Englisch, Klartext).                       |
| `TIX_DEMO_HOSTING_NOTE_DE`       | Dasselbe auf Deutsch (leer = der englische Text).                                         |
| `TIX_DEMO_SUPERVISORY_AUTHORITY` | Zuständige Datenschutz-Aufsichtsbehörde.                                                  |
| `TIX_DEMO_LOG_RETENTION`         | Aufbewahrung der Webserver-Protokolle, z. B. `14 Tage`.                                   |

Die ersten drei gehören zusammen – fehlt eines, werden alle Betreiberdaten ignoriert. Ohne sie
tragen die Seiten die Platzhalter der Vorlagen. `TIX_DEMO_IMPRINT_URL`, `TIX_DEMO_PRIVACY_URL` und
`TIX_DEMO_TERMS_URL` bleiben optionale Überschreibungen: Eine externe Adresse hat Vorrang vor der
eingebauten Seite (die Demo hat keine eigenen AGB, das Häkchen im Checkout bleibt ohne Link, solange
du keine AGB-Adresse setzt). Die Vorlagen sind ein Ausgangspunkt, keine Rechtsberatung – lass den
Text prüfen.

Übergib den Ordner danach an root – `.env` enthält das Datenbank-Passwort und den Schlüsselbund:

```bash
sudo chown -R root:root /opt/tix-demo && sudo chmod 600 /opt/tix-demo/.env
```

Ab jetzt führst du die Befehle in `/opt/tix-demo` mit `sudo` (oder als root) aus.

### 8. Erster Start und Seed

```bash
sudo ./reset-demo.sh
```

Der erste Lauf lädt die Images (ein paar Minuten), startet alles, lässt Caddy das Zertifikat holen
und legt die Demo an (auf A1 etwa zwei bis fünf Minuten). Er endet mit
`[reset-demo] done in … s`. Öffne `https://demo.example.org` – der Shop zeigt das Banner – und
`https://demo.example.org/admin/login` mit dem Demo-Zugang.

### 9. Automatisch zurücksetzen

```bash
sudo cp systemd/tix-demo-reset.service systemd/tix-demo-reset.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now tix-demo-reset.timer
systemctl list-timers tix-demo-reset.timer   # nächster Lauf: 04:00, 10:00, 16:00 oder 20:00 Uhr
```

Die Units erwarten das Kit in `/opt/tix-demo`; sonst passt du `WorkingDirectory` und `ExecStart`
an. Logs: `journalctl -u tix-demo-reset.service` und `/opt/tix-demo/reset.log` – schau ab und zu
hinein, ein fehlgeschlagenes Zurücksetzen zeigt sich nur dort (oder ergänz im Service
`OnFailure=` mit einer eigenen Benachrichtigungs-Unit). Sofort zurücksetzen:
`sudo systemctl start tix-demo-reset.service` (oder `sudo ./reset-demo.sh`).

Der Timer setzt **alle 6 Stunden** zurück – empfohlen, damit fremde Änderungen nicht lange
stehen bleiben. **Nur einmal pro Nacht**: Lade `systemd/tix-demo-reset.timer.d/nightly.conf` aus
dem Kit nach `/etc/systemd/system/tix-demo-reset.timer.d/`, setz `TIX_DEMO_RESET_TIMES=04:00` in
`.env`, dann `sudo systemctl daemon-reload && sudo systemctl restart tix-demo-reset.timer` und
`sudo docker compose up -d` (neuer Bannertext).

Das Skript entfernt nur Volumes, die es selbst angelegt hat (sie tragen den Kit-Ordner als Label),
und bricht ab, wenn Container mit demselben Projektnamen aus einem anderen Ordner stammen.

## Die Demo betreiben

### Die Demo-E-Mails lesen

Der Mail-Catcher lauscht nur auf der Loopback-Schnittstelle des Servers. Öffne von deinem Rechner
aus einen Tunnel und ruf <http://localhost:8025> auf:

```bash
ssh -i pfad/zum/schluessel -L 8025:127.0.0.1:8025 ubuntu@<öffentliche-ip>
```

E-Mails an die ausgedachten Käufer:innen des Seeds (`@example.org`) werden absichtlich übersprungen;
der Catcher zeigt die E-Mails der Bestellungen von Besucher:innen.

### Als Super-Admin anmelden

Die Demo hat keinen öffentlichen Super-Admin. Willst du dir die Einstellungen selbst ansehen, gib
dem angelegten Owner-Konto ein Passwort (bis zum nächsten Zurücksetzen):

```bash
cd /opt/tix-demo
sudo docker compose run --rm tix create-admin --email owner@demo.example.org --name Owner --reset
```

Das neue Passwort wird einmal angezeigt. Auch der Super-Admin kann die gesperrten Einstellungen und
Benutzer im Demo-Modus nicht ändern.

### Auf ein neues Release aktualisieren

```bash
sudo -i                      # der Ordner gehört root
cd /opt/tix-demo
NEW=<neue Version>
curl -fLO https://github.com/Renthner/tix-platform/releases/download/v$NEW/docker-compose.yml
KIT=https://raw.githubusercontent.com/Renthner/tix-platform/v$NEW/docker/demo
for f in docker-compose.override.yml Caddyfile reset-demo.sh; do curl -fLO "$KIT/$f"; done
chmod +x reset-demo.sh
sed -i "s|^TIX_VERSION=.*|TIX_VERSION=$NEW|" .env
./reset-demo.sh --pull
```

Vergleich `.env` mit der neuen `env.demo.example` des Kits, ob neue Variablen dazugekommen sind. Mit
dem Kanal `next` in `.env` reicht ein einfaches `./reset-demo.sh --pull`. Alte Images:
`docker image prune`.

### Cloudflare

Mit der orangen Wolke stellst du SSL/TLS auf **Full (strict)** und lässt Caddy Cloudflares
Adressbereichen vertrauen, sonst erscheinen alle Besucher:innen mit einer Cloudflare-Adresse (die
Rate-Limits träfen dann alle auf einmal). Setz diesen Block ganz oben in die `Caddyfile` (aktuelle
Liste: <https://www.cloudflare.com/ips/>) und führ `docker compose up -d --force-recreate caddy` aus:

```text
{
	servers {
		trusted_proxies static 173.245.48.0/20 103.21.244.0/22 103.22.200.0/22 103.31.4.0/22 141.101.64.0/18 108.162.192.0/18 190.93.240.0/20 188.114.96.0/20 197.234.240.0/22 198.41.128.0/17 162.158.0.0/15 104.16.0.0/13 104.24.0.0/14 172.64.0.0/13 131.0.72.0/22 2400:cb00::/32 2606:4700::/32 2803:f800::/32 2405:b500::/32 2405:8100::/32 2a06:98c0::/29 2c0f:f248::/32
	}
}
```

`TRUSTED_PROXIES=private_ranges` in `.env` bleibt: TIX vertraut Caddy, Caddy vertraut Cloudflare.

Ganz ohne offene Ports: siehe [Raspberry Pi + Cloudflare Tunnel](#raspberry-pi--cloudflare-tunnel)
(dasselbe Setup funktioniert auf jedem Server).

### Das Kit lokal ausprobieren

Um das Kit auf dem Laptop zu testen, bevor du etwas mietest, nimm einfaches HTTP: Setz in `.env`
`DEMO_DOMAIN=:80`, `DEMO_HTTP_PORT=18140`, `DEMO_HTTPS_PORT=18443` und
`APP_URL=http://localhost:18140`, starte `./reset-demo.sh` und öffne <http://localhost:18140>.
Entfernen mit `docker compose down -v`.

## Raspberry Pi + Cloudflare Tunnel

Die Demo läuft auch auf einem Raspberry Pi zu Hause – **ohne Portweiterleitung, ohne öffentliche
IP**. Ein
[Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/)
baut die Verbindung nach außen zu Cloudflare auf; Cloudflare liefert `https://demo.example.org` aus
und reicht die Anfragen durch den Tunnel weiter:

```text
Besucher:in -> Cloudflare (HTTPS) -> Tunnel -> cloudflared (Container) -> Caddy (einfaches HTTP) -> TIX
```

Das Kit schaltet mit `docker-compose.tunnel.yml` und `Caddyfile.tunnel` um: Caddy liefert dann
einfaches HTTP nur auf der Loopback-Schnittstelle des Pi aus (keine Zertifikate, Ports 80/443
bleiben zu), behält die Seite „wird gerade zurückgesetzt" und `X-Robots-Tag`, und cloudflared läuft
als Container daneben. Wie Caddy läuft cloudflared beim Zurücksetzen weiter. Caddy glaubt die
Adresse der Besucher:innen (`CF-Connecting-IP`) nur vom cloudflared-Container (feste Adresse
`10.213.149.10`) – die Limits pro IP und die Anmeldesperre zählen also jede Person einzeln und
nicht den ganzen Tunnel als einen Client. Ein gefälschter Header von irgendwo sonst wird ignoriert.

Teil 1 (Oracle) entfällt – die Schritte unten ersetzen ihn. Teil 2 gilt mit den hier genannten
Änderungen.

### Was du für den Pi brauchst

| Was                        | Details                                                                                                                                                                                                                                                                                     |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Raspberry Pi 4 oder 5      | **4 GB RAM oder mehr**. 2 GB werden nicht unterstützt: Beim Zurücksetzen brauchen die Anwendung (etwa 800 MB), der Seed-Lauf daneben (etwa 400 MB), PostgreSQL, die kleinen Dienste, Docker und das System zusammen etwa 1,7 GB – ein Pi mit 2 GB lagert massiv aus oder beendet Container. |
| Eine USB-SSD (empfohlen)   | PostgreSQL schreibt ständig, und jedes Zurücksetzen schreibt die ganze Datenbank neu: SD-Karten verschleißen innerhalb von Monaten und sind langsam. Jede kleine SSD in einem USB-3-Gehäuse reicht; für einen kurzen Test geht auch eine SD-Karte.                                          |
| Strom und Kühlung          | Das offizielle Netzteil und ein Gehäuse mit Kühlkörper oder Lüfter – ein gedrosselter Pi setzt langsam zurück.                                                                                                                                                                              |
| Ethernet                   | Ein Kabel ist zuverlässiger als WLAN.                                                                                                                                                                                                                                                       |
| Eine Domain bei Cloudflare | Das DNS der Domain verwaltet Cloudflare (der kostenlose Tarif reicht). Der Tunnel selbst kostet nichts.                                                                                                                                                                                     |

### P1. Den Pi vorbereiten

1. **Raspberry Pi Imager** → Gerät „Raspberry Pi 4" (oder 5) → Betriebssystem **Raspberry Pi OS
   Lite (64-bit)** (Docker braucht 64 Bit) → Speicher: die USB-SSD (oder SD-Karte).
2. **Einstellungen bearbeiten**: Hostname (z. B. `tix-demo`), Benutzer und Passwort, **SSH mit
   deinem öffentlichen Schlüssel** (Passwort-Anmeldung aus; optional, wenn du Raspberry Pi Connect
   nutzt, siehe unten), Zeitzone. WLAN: leer lassen bei Kabel; für einen WLAN-Pi das (Gast-)Netz
   eintragen.
3. Image schreiben, die SSD an einen **blauen USB-3-Port** stecken, die SD-Karte entfernen und
   einschalten. Aktuelle Pi-4-Bootloader versuchen USB, wenn keine SD-Karte steckt; ein Pi 5 startet
   ohnehin von USB. Startet der Pi 4 nicht von USB, boote einmal von einer SD-Karte mit Raspberry Pi
   OS und führ `sudo raspi-config` → **Advanced Options → Boot Order → USB Boot** aus, dann
   `sudo rpi-eeprom-update -a` und neu starten ohne Karte.
4. Anmelden und aktualisieren:

   ```bash
   ssh <user>@tix-demo.local
   sudo apt update && sudo apt full-upgrade -y && sudo reboot
   ```

5. **Automatische Sicherheitsupdates**:

   ```bash
   sudo apt install -y unattended-upgrades
   sudo dpkg-reconfigure -plow unattended-upgrades     # mit „Yes" antworten
   ```

6. **Swap.** Prüf mit `swapon --show`. Neuere Images (auf Basis von Debian trixie) richten schon
   einen komprimierten Swap im Arbeitsspeicher ein (zram) – behalt ihn. Images auf Basis von
   bookworm nutzen eine kleine Swap-Datei (`dphys-swapfile`); vergrößer sie auf 2 GB:

   ```bash
   sudo sed -i 's/^#\?CONF_SWAPSIZE=.*/CONF_SWAPSIZE=2048/; s/^#\?CONF_MAXSWAP=.*/CONF_MAXSWAP=2048/' /etc/dphys-swapfile
   sudo systemctl restart dphys-swapfile && swapon --show
   ```

7. **Docker** (Dockers Installationsskript unterstützt Raspberry Pi OS 64 Bit):

   ```bash
   curl -fsSL https://get.docker.com | sudo sh
   sudo usermod -aG docker $USER
   exit                                         # und neu per ssh anmelden
   docker compose version                       # 2.24.4 oder neuer
   docker info 2>&1 | grep -i "memory limit"    # darf nichts ausgeben
   ```

   Warnt `docker info` mit „No memory limit support", ignoriert Docker die Speichergrenzen des
   Kits. Häng `cgroup_enable=memory cgroup_memory=1` an das Ende der einzigen Zeile in
   `/boot/firmware/cmdline.txt` (ältere Images: `/boot/cmdline.txt`) und starte neu.

8. **Netz trennen (empfohlen).** Die Demo ist eine öffentliche Website: Häng den Pi ins Gastnetz
   deines Routers oder in ein eigenes VLAN, damit eine kompromittierte Demo deine anderen Geräte
   nicht erreicht. Der Tunnel braucht nur ausgehende Verbindungen (HTTPS und Port 7844 zu
   Cloudflare) – keine Portweiterleitung, im Router ist nichts zu öffnen.

   **FritzBox-Gastnetz:** In den Einstellungen des Gastnetzes muss „Auf Surfen und Mailen
   beschränken" **aus** sein – es sperrt Port 7844, der Tunnel käme nicht zustande. „Geräte dürfen
   untereinander kommunizieren" kann aus bleiben.

9. **Fernwartung ohne SSH (optional): Raspberry Pi Connect.** Den Pi im Gastnetz erreichst du von
   deinem PC aus nicht, aber Raspberry Pi Connect gibt dir über eine ausgehende Verbindung eine
   Shell im Browser ([connect.raspberrypi.com](https://connect.raspberrypi.com), kostenlose
   Raspberry-Pi-ID). Einmalig auf dem Pi (Konsole oder per Imager eingerichtetes SSH):

   ```bash
   sudo apt install -y rpi-connect-lite     # nur Remote-Shell, kein Desktop nötig
   rpi-connect on
   rpi-connect signin                        # gibt einen Link aus: auf einem beliebigen Gerät öffnen und anmelden
   loginctl enable-linger                    # Connect startet beim Booten, ohne angemeldete Sitzung
   ```

   Öffne dann den Pi in deinem Raspberry-Pi-Connect-Konto und wähl **Connect via → Remote shell**.
   Einen Datei-Upload gibt es nicht: Hol die Kit-Dateien mit `curl` auf dem Pi (Schritt 6 von Teil 2
   macht genau das) und bearbeite `.env` mit `nano`.

### P2. Den Tunnel bei Cloudflare anlegen

Cloudflares Oberfläche ändert sich ab und zu; die Namen unten waren beim Schreiben aktuell
([Cloudflares Anleitung](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/get-started/create-remote-tunnel/)).

1. <https://dash.cloudflare.com> → **Networking → Tunnels** (ältere Oberfläche: **Zero Trust →
   Networks → Tunnels**) → **Create a tunnel** → Typ **Cloudflared** → Namen vergeben (z. B.
   `tix-demo`) → **Create Tunnel**.
2. Cloudflare zeigt Installationsbefehle. Wähl **Docker** und kopier **nur den Token** – die lange
   Zeichenkette nach `--token` (sie beginnt mit `eyJ`). Führ den Befehl nicht aus: Das Kit startet
   cloudflared selbst. Der Token ist geheim; wer ihn hat, kann deinen Hostnamen bedienen.
3. Route anlegen: im Tab **Routes** des Tunnels → **Add route → Published application** (ältere
   Oberfläche: **Public Hostname → Add a public hostname**):
   - **Subdomain** `demo`, **Domain** `example.org`, Pfad leer,
   - **Service URL** `http://caddy:80` (ältere Oberfläche: Typ `HTTP`, URL `caddy:80`). `caddy` ist
     der Name des Caddy-Dienstes im Kit.

   Den DNS-Eintrag (ein CNAME auf den Tunnel) legt Cloudflare selbst an.

Einstellungen der Domain bei Cloudflare:

- **SSL/TLS**: Der Verschlüsselungsmodus wirkt sich nicht auf den Tunnel aus (die Verbindung von
  Cloudflare zu cloudflared ist immer verschlüsselt). Lass **Automatic** oder **Full (strict)**;
  nie **Flexible**.
- **SSL/TLS → Edge Certificates → Always Use HTTPS: an** (nötig). Caddy meldet TIX, dass jede
  Anfrage über HTTPS kam; wer über einfaches `http://` käme, bekäme Cookies, die der Browser ablehnt.
- **Network → WebSockets: an** (Standard) – der Live-Saalplan braucht das.
- **Caching**: Cloudflare speichert HTML standardmäßig nicht – lass es so und leg keine Regel
  „Cache Everything" an (Seiten enthalten Live-Platzzustände, Sitzungen und
  Sicherheits-Header pro Anfrage). Zur Sicherheit: eine Cache-Regel für den Demo-Hostnamen mit
  **Bypass cache**.
- **Speed → Rocket Loader: aus** – er schreibt Skripte um und bricht die Content Security Policy.
- **Bot Fight Mode / WAF**: optional. Der Bot Fight Mode kann die API-Aufrufe der Einlass-App
  herausfordern; lass ihn aus, wenn du die Scanner-App mit der Demo ausprobierst.

### P3. Die Demo auf dem Pi installieren

Folg [Teil 2](#teil-2-die-demo) (Schritte 6 bis 9) mit diesen Änderungen:

- **Schritt 6**: lad zusätzlich die beiden Tunnel-Dateien herunter:

  ```bash
  for f in docker-compose.tunnel.yml Caddyfile.tunnel; do curl -fLO "$KIT/$f"; done
  ```

- **Schritt 7**: Nach dem `sed`-Block schaltest du den Tunnel ein und nimmst die Pi-Größen: Entfern
  in `.env` das `# ` vor den Zeilen der Blöcke „Cloudflare Tunnel" und „Size: Raspberry Pi", lösch
  die Oracle-Werte des Blocks „Size" darüber und füg den Token ein. Die wichtigen Zeilen danach:

  ```bash
  DEMO_DOMAIN=demo.example.org
  APP_URL=https://demo.example.org
  TRUSTED_PROXIES=private_ranges
  HTTP_PORT=127.0.0.1:8080

  COMPOSE_FILE=docker-compose.yml:docker-compose.override.yml:docker-compose.tunnel.yml
  COMPOSE_PROFILES=cloudflared
  TUNNEL_TOKEN=eyJh...dein-token...
  DEMO_LOCAL_PORT=8081

  TIX_WEB_PROCESSES=1
  WEB_MAX_OLD_SPACE_MB=512
  WORKER_MAX_OLD_SPACE_MB=512
  REALTIME_MAX_OLD_SPACE_MB=192
  TIX_MEM_LIMIT=1600m
  POSTGRES_MEM_LIMIT=512m
  REDIS_MEM_LIMIT=256m
  REDIS_MAXMEMORY=192mb
  ```

  `COMPOSE_FILE` muss alle drei Dateien nennen: Sobald es gesetzt ist, liest Docker
  `docker-compose.override.yml` nicht mehr automatisch (ohne sie verweigert das Zurücksetzen den
  Dienst). Lass `HTTP_PORT` auf `127.0.0.1`: TIX vertraut privaten Adressen
  (`TRUSTED_PROXIES=private_ranges`), ein im Heimnetz offener Port ließe dort jedes Gerät seine
  IP-Adresse selbst wählen. PostgreSQL behält seine Standard-Speichereinstellungen (128 MB Shared
  Buffers passen schon zu einem Pi). Auf einem Pi mit 8 GB (empfohlen) gehen auch die Oracle-Größen: `TIX_WEB_PROCESSES=2`, `TIX_MEM_LIMIT=3g`.

- **Schritt 8**: `sudo ./reset-demo.sh` lädt die arm64-Images und startet alles samt cloudflared.
  Rechne mit etwa **3 bis 8 Minuten** pro Zurücksetzen auf einem Pi 4 mit SSD (ein schneller PC
  braucht etwa eine Minute; SD-Karten sind langsamer) – die echte Zeit steht in `reset.log`
  (`done in … s`). Eine Minute nach dem Start zeigt Cloudflare den Tunnel als **Healthy**; öffne
  `https://demo.example.org`.
- **Schritt 9** (Timer) bleibt gleich.

**Aktualisieren**: wie in [Auf ein neues Release aktualisieren](#auf-ein-neues-release-aktualisieren),
lad aber auch `docker-compose.tunnel.yml` und `Caddyfile.tunnel` herunter. Eine neue
cloudflared-Version kommt mit dem Kit; `sudo docker compose up -d cloudflared` übernimmt sie ohne
Zurücksetzen.

**Demo-E-Mails lesen**: ohne Verbindung vom PC zum Pi liest du sie in der Shell des Pi:
`curl -s http://127.0.0.1:8025/api/v1/messages` (Mailpits JSON-Liste; `/api/v1/message/<ID>` zeigt
eine Nachricht). Mit SSH oder [Tailscale](https://tailscale.com/) auf dem Pi:
`ssh -L 8025:127.0.0.1:8025 <user>@<pi>`, dann <http://localhost:8025>.

### Die Adresse der Besucher:innen prüfen

Meld dich als Super-Admin an ([Als Super-Admin anmelden](#als-super-admin-anmelden)) und öffne
Einstellungen → Kasse mit einem Handy im Mobilfunknetz: „Erkannte IP deiner aktuellen Anfrage" muss
die öffentliche Adresse des Handys zeigen – nicht `10.213.149.10` und keine `172.x`-Adresse. Logs
des Tunnels: `sudo docker compose logs -f cloudflared`.

### cloudflared auf dem Host statt im Container

Läuft cloudflared schon direkt auf dem Pi (aus Cloudflares Paketquelle installiert und mit
`sudo cloudflared service install <token>` eingerichtet):

- in `.env`: `COMPOSE_PROFILES` leer lassen, `TUNNEL_TOKEN` entfernen und
  `DEMO_TUNNEL_TRUSTED=private_ranges` setzen – das cloudflared des Hosts erreicht Caddy über
  Dockers Portweiterleitung, die von einer privaten Docker-Adresse kommt,
- in der Route **Service URL** `http://127.0.0.1:8081` (`DEMO_LOCAL_PORT`; schreib `127.0.0.1`,
  nicht `localhost` – der Port ist nur für IPv4 veröffentlicht),
- dann `sudo docker compose up -d`.

Der Port hängt an `127.0.0.1`, nur Programme auf dem Pi selbst können also eine gefälschte Adresse
schicken. Die Container-Variante ist vorzuziehen: Caddy vertraut dann genau einer Adresse.

### Das Tunnel-Netz

cloudflared und Caddy sprechen über ein kleines Docker-Netz `10.213.149.0/28`. Kollidiert es mit
deinem Heimnetz oder einem anderen Docker-Netz, änder `DEMO_TUNNEL_SUBNET`, `DEMO_TUNNEL_PROXY_IP`
und `DEMO_TUNNEL_TRUSTED` (die Adresse als `/32`) gemeinsam in `.env` und führ
`sudo docker compose up -d --force-recreate caddy cloudflared` aus.

Maintainer testen diese Variante ohne echten Tunnel mit `node scripts/e2e/run-demo-tunnel.mjs`: Ein
Container auf der Adresse von cloudflared schickt die Cloudflare-Header, gefälschte Header aus
anderen Quellen müssen ignoriert werden.

## Fehlersuche

| Symptom                                                                                | Ursache / Lösung                                                                                                                                                                                                                                                                                                                                                                                                                               |
| -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| „Out of capacity" beim Anlegen der Instanz                                             | Die freie A1-Kapazität dieser Availability Domain ist aufgebraucht. Probier eine andere oder später; eine kleinere Shape (1 OCPU / 6 GB) reicht für eine Demo.                                                                                                                                                                                                                                                                                 |
| Browser erreicht die Seite nicht / Zertifikatsfehler                                   | Ports 80 und 443 müssen in der Security List (Schritt 2) **und** auf dem Server (Schritt 3) offen sein, der A-Eintrag muss auf den Server zeigen. `docker compose logs caddy` nennt das Problem. Nach vielen Fehlversuchen lässt dich Let's Encrypt etwa eine Stunde warten.                                                                                                                                                                   |
| „Die Demo wird gerade zurückgesetzt" bleibt lange stehen                               | Das Zurücksetzen ist fehlgeschlagen oder läuft noch: `journalctl -u tix-demo-reset.service -n 100` oder `tail -n 100 reset.log`, dann `./reset-demo.sh` noch einmal.                                                                                                                                                                                                                                                                           |
| Zurücksetzen bricht mit „refusing to wipe" ab                                          | `docker-compose.override.yml` des Kits fehlt (oder steht nicht in `COMPOSE_FILE` in `.env`) oder der Demo-Modus wurde abgeschaltet. Das Skript löscht nie eine Installation, die keine Demo ist.                                                                                                                                                                                                                                               |
| Zurücksetzen bricht mit „was not created by this demo kit" oder „containers from …" ab | Ein anderer Stack nutzt denselben `COMPOSE_PROJECT_NAME`, oder die Volumes entstanden ohne das Skript (z. B. ein einfaches `docker compose up` vor dem ersten Zurücksetzen). Nimm einen eindeutigen Projektnamen; entferne fremde Volumes erst nach Prüfung (`docker volume inspect`).                                                                                                                                                         |
| Zurücksetzen bricht mit „did not create a fresh demo" ab                               | Alte Daten haben das Löschen überlebt – prüf `docker volume ls` für das Projekt und setz noch einmal zurück.                                                                                                                                                                                                                                                                                                                                   |
| `demo-seed` meldet, die Datenbank sei nicht leer                                       | In der Datenbank liegen Daten, die nicht vom Seed stammen (Exit-Code 3) – passiert nur, wenn du etwas anderes gegen die Demo ausgeführt hast. Starte `./reset-demo.sh` (es beginnt mit leeren Volumes).                                                                                                                                                                                                                                        |
| Oracle hat die Instanz gestoppt                                                        | Oracle kann Always-Free-Instanzen zurückholen, die es für ungenutzt hält (die aktuellen Regeln stehen in Oracles Always-Free-Dokumentation). Eine besuchte Demo ist selten ungenutzt. Oracle beschreibt die Regel für Always-Free-Konten; ein auf „Pay As You Go" umgestelltes Konto behält das kostenlose Kontingent – prüf die aktuellen Regeln dort. Starte die Instanz in der Konsole neu – Docker und der Timer kommen von selbst wieder. |
| Speicher: Container starten neu, `docker stats` zeigt einen Container am Limit         | Senk `TIX_WEB_PROCESSES` oder erhöh `TIX_MEM_LIMIT` in `.env` (unter dem Speicher des Servers bleiben), dann `docker compose up -d`.                                                                                                                                                                                                                                                                                                           |
| Tunnel: Cloudflare-Fehler 1033 / Tunnel „Down"                                         | cloudflared ist nicht verbunden: `sudo docker compose logs cloudflared` („Provided Tunnel token is not valid": Token neu nach `TUNNEL_TOKEN` kopieren, dann `sudo docker compose up -d cloudflared`). `reset.log` warnt mit „cloudflared is not running".                                                                                                                                                                                      |
| Tunnel: Cloudflare-Fehler 502                                                          | Die Route zeigt auf den falschen Dienst: **Service URL** `http://caddy:80` (Container) oder `http://127.0.0.1:8081` (cloudflared auf dem Host).                                                                                                                                                                                                                                                                                                |
| Tunnel: alle Besucher:innen haben dieselbe IP / Anmeldung für alle gesperrt            | Caddy vertraut cloudflared nicht: `DEMO_TUNNEL_TRUSTED` muss die Adresse von cloudflared sein (`DEMO_TUNNEL_PROXY_IP` als `/32`), oder `private_ranges` für cloudflared auf dem Host. Siehe [Die Adresse der Besucher:innen prüfen](#die-adresse-der-besucherinnen-prüfen).                                                                                                                                                                    |
| Platte voll                                                                            | `docker image prune` entfernt die Images früherer Releases; `docker system df` zeigt die Belegung.                                                                                                                                                                                                                                                                                                                                             |
