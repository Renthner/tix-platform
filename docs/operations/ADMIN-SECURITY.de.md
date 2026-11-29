# Sicherheit der Admin-Anmeldung: Passkeys und Zwei-Faktor-Authentifizierung

[English](ADMIN-SECURITY.md) | **Deutsch**

Admin-Benutzer melden sich mit E-Mail-Adresse und Passwort an. Zusätzlich gibt es zwei Arten von zweitem
Faktor, und jede davon erfüllt die Vorgabe „Zwei-Faktor-Authentifizierung verpflichtend":

- eine **Authenticator-App** (TOTP, mit 10 Einmal-Wiederherstellungscodes) und
- **Passkeys** (WebAuthn: Fingerabdruck, Gesicht, Geräte-PIN oder ein Hardware-Sicherheitsschlüssel).

## Passkeys

Die eigenen Passkeys verwaltest du unter **Mein Konto → Passkeys** (klick links unten im Admin-Menü auf deinen
Namen): hinzufügen (mit Namen), umbenennen und entfernen. Bis zu 10 pro Benutzer.

Anmelden:

- **Mit Passkey anmelden** auf der Admin-Anmeldeseite: Kein Passwort nötig. Der Passkey wird immer mit
  _Benutzerverifizierung_ (Fingerabdruck/Gesicht/PIN) verwendet, zählt also in einem Schritt als Passwort plus
  zweiter Faktor, und die Sitzung gilt als mit zweitem Faktor bestätigt.
- **Erst das Passwort, dann der Passkey als zweiter Schritt:** Hat der Benutzer einen Passkey oder eine
  Authenticator-App, öffnet das Passwort allein nie eine Sitzung. Im zweiten Schritt kann er einen Code
  eingeben oder **Stattdessen Passkey verwenden** wählen.

Regeln und Schutzmechanismen:

- Hinzufügen und Entfernen eines Passkeys erfordert das **aktuelle Passwort** (mit Rate-Limit), auch aus einer
  bereits angemeldeten Sitzung heraus.
- Den **letzten zweiten Faktor** kann ein Benutzer nicht entfernen, solange für ihn Zwei-Faktor-Authentifizierung
  verpflichtend ist (und die Authenticator-App nicht abschalten, wenn kein Passkey mehr übrig ist).
- Der erste Passkey eines Benutzers ohne Wiederherstellungscodes erzeugt einen Satz **Wiederherstellungscodes**,
  der einmalig angezeigt wird. Ein Wiederherstellungscode funktioniert im zweiten Schritt wie bei TOTP-Benutzern.
- Ein Signaturzähler, der nicht weiterzählt (geklonter Authenticator), wird abgelehnt und als
  `admin_user.passkey_clone_suspected` protokolliert. Synchronisierte Passkeys melden immer den Zähler 0 und
  werden akzeptiert.
- Fehlgeschlagene Passkey-Prüfungen eines bekannten Kontos zählen zur selben Sperre wie falsche Passwörter oder
  Codes (Einstellungen → Sicherheit). Für die Options- und Prüfschritte gelten Rate-Limits pro IP.
- Audit-Einträge: `admin_user.passkey_registered`, `admin_user.passkey_renamed`, `admin_user.passkey_removed`,
  `admin_user.passkey_login` (erfolgreiche Anmeldung, anstelle von `admin_user.login`),
  `admin_user.passkey_clone_suspected`; fehlgeschlagene Prüfungen erscheinen als `admin_user.login_failed` /
  `admin_user.locked` mit `method: passkey`.

### Voraussetzungen

WebAuthn ist an die **öffentliche Adresse** der Installation (`APP_URL`) gebunden: Die Relying-Party-ID ist deren
Hostname, und als Origin wird ausschließlich genau diese URL akzeptiert; Request-Header werden nie verwendet.
Passkeys brauchen deshalb eine `APP_URL` der Form `https://<Domainname>` (oder `http://localhost`). Bei einer
IP-Adresse oder reinem http sind die Passkey-Schaltflächen ausgeblendet, und die Kontoseite erklärt den Grund.
**Ein Domainwechsel macht vorhandene Passkeys unbrauchbar** (sie sind an den alten Hostnamen gebunden): Melde
dich mit Passwort und Authenticator-App bzw. Wiederherstellungscode an und registriere die Passkeys neu.

## Verpflichtende Zwei-Faktor-Authentifizierung

**Einstellungen → Sicherheit** hat zwei Schalter:

| Einstellung                                                  | Wirkung                                                           |
| ------------------------------------------------------------ | ----------------------------------------------------------------- |
| Zwei-Faktor-Authentifizierung verpflichtend                  | jeder Admin braucht eine Authenticator-App **oder** einen Passkey |
| Zwei-Faktor-Authentifizierung für Super-Admins verpflichtend | nur Benutzer mit der Rolle Super-Admin (**standardmäßig aus**)    |

Ein Benutzer ohne zweiten Faktor wird direkt nach der Anmeldung zu **Mein Konto** geleitet und kann nichts
anderes nutzen, bis er einen eingerichtet hat. Schalte den Super-Admin-Schalter erst ein, wenn jeder Super-Admin
einen zweiten Faktor hat; sonst landen alle bei der nächsten Anmeldung in diesem Einrichtungsbildschirm (das ist
so gewollt, aber wer den Schalter umlegt, sollte seinen eigenen Faktor vorher eingerichtet haben).

## Rollenmatrix für Bestellungen und Geld

SUPER_ADMIN darf alles. Für die anderen Rollen:

| Aktion                                                                                                                                                                 | Veranstaltungsleitung | Finanzen | Einlasspersonal |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------: | :------: | :-------------: |
| Bestellungen ansehen, E-Mails / Tickets erneut senden, interne Notiz, reserviert halten                                                                                |          ja           |    ja    |      nein       |
| Unbezahlte Bestellungen stornieren                                                                                                                                     |          ja           |    ja    |      nein       |
| Bezahlte Bestellungen / einzelne Tickets stornieren (Gutschrift, Erstattungszeilen)                                                                                    |          ja           |    ja    |      nein       |
| Bank-, Bar- und Kartenzahlungen erfassen (auch für Nachzahlungen)                                                                                                      |          ja           |    ja    |      nein       |
| Käufer-E-Mail einer Bestellung ändern, dem Käufer einer Bestellung schreiben, eine fehlgeschlagene Bestell-E-Mail erneut senden                                        |          ja           |    ja    |      nein       |
| Alle Käufer einer Veranstaltung anschreiben (Veranstaltungs-Mailing, inkl. Test-Mail), Veranstaltung verschieben (mit Benachrichtigung von Käufern und Ticketinhabern) |          ja           |   nein   |      nein       |
| Assistent für Veranstaltungsabsagen (Veranstaltung absagen, alle Bestellungen erstatten)                                                                               |          ja           |   nein   |      nein       |
| Erstattungen als erledigt markieren, Erstattungen wiederholen, Überzahlungen erstatten, Bankzuordnungen rückgängig machen                                              |         nein          |    ja    |      nein       |
| Banking, Buchhaltungsexport, Gebühren und Steuersätze (bearbeiten)                                                                                                     |         nein          |    ja    |      nein       |

Veranstaltungs-Mailings, Verschiebung und der Absage-Assistent hängen an der Veranstaltung und folgen daher dem
Veranstaltungsrecht (Veranstaltungsleitung); Finanzen schreibt nur dem Käufer einer einzelnen Bestellung. Die
Erstattungen, die der Absage-Assistent anlegt, arbeitet Finanzen wie gewohnt ab (**Offene Erstattungen**).
Testbestellungen und die E-Mail-Vorlagen sind Super-Admins vorbehalten.

## Wege zur Wiederherstellung des Zugangs

| Situation                                               | Vorgehen                                                                                                                                                                                                                                                               |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authenticator-App verloren, Passkeys funktionieren noch | mit Passkey anmelden, **Mein Konto**, neuen Authenticator einrichten                                                                                                                                                                                                   |
| Passkey-Gerät verloren, Authenticator-App funktioniert  | mit Passwort + Code anmelden, den Passkey entfernen                                                                                                                                                                                                                    |
| Alles verloren, Wiederherstellungscodes vorhanden       | Passwort + ein Wiederherstellungscode (einmalig verwendbar), dann einen neuen Faktor einrichten                                                                                                                                                                        |
| Alles verloren, es gibt einen weiteren Super-Admin      | **Benutzer → Benutzer öffnen → Zwei-Faktor-Authentifizierung zurücksetzen**: entfernt Authenticator-App, Wiederherstellungscodes **und alle Passkeys** und beendet die Sitzungen des Benutzers (ein verlorenes oder gestohlenes Gerät darf nicht weiter funktionieren) |
| Letzter Super-Admin ausgesperrt                         | auf dem Server: `docker compose run --rm tix create-admin --email <Adresse> --name "<Name>" --reset` (Entwicklung: `pnpm admin:create ... --reset`). Gibt ein neues Passwort aus und löscht ebenso Authenticator, Wiederherstellungscodes und alle Passkeys            |

**Das Wiederherstellen eines Backups** (Admin → Sicherungen) verlangt das Passwort, die Bestätigung und – wenn
das Konto einen zweiten Faktor hat – entweder einen Authenticator- bzw. Wiederherstellungscode oder eine frische
Passkey-Bestätigung („Mit Passkey wiederherstellen": Benutzerverifizierung erforderlich, die Challenge ist an den
angemeldeten Admin und genau dieses Backup gebunden, 2 Minuten gültig und nur einmal verwendbar). Ein Konto,
dessen einziger zweiter Faktor ein Passkey ist, kann also ohne Authenticator-App wiederherstellen. Ist
„Wiederherstellen erfordert Zwei-Faktor-Authentifizierung" eingeschaltet, erfüllt jede der beiden Faktorarten
diese Vorgabe.

## Vertrauen im Netzwerk

Admin-Sitzungen, Rate-Limits und das Audit-Log verlassen sich auf die Besucheradresse und das Schema, die der
Proxy meldet. Setze `TRUSTED_PROXIES` auf die genaue IP/CIDR deines Reverse-Proxys (vor einer
`APP_URL` mit `https://` steht immer einer) und veröffentliche Port 8080 nur auf der Schnittstelle des Proxys. Direkter Zugriff
mit fremdem `Host` (zum Beispiel `http://<Server-IP>:8080`) erhält 421, außer der Name steht in
`TIX_ALLOWED_HOSTS`. Siehe [INSTALL.de.md](INSTALL.de.md#eingebauter-proxy-host-prüfung-und-limits).

## Backups aus einem anderen System

Eine Wiederherstellung führt das SQL des Archivs als Datenbankbenutzer aus (im Standard-Image ein Superuser).
Die Eingabe des Schlüssels eines anderen Systems erlaubt einem SUPER_ADMIN, ein Archiv unter einem eigenen
Schlüssel einzuspielen; deshalb ist diese Option abgeschaltet, solange der Betreiber nicht
`TIX_ALLOW_FOREIGN_BACKUP_KEYS=1` setzt. **Ist sie an, hat ein SUPER_ADMIN die Macht des Datenbank-Superusers
(beliebiges SQL).** Schalte sie nur für die Migration und nur für voll vertrauenswürdige SUPER_ADMINs ein. Siehe
[BACKUP.de.md](BACKUP.de.md#ein-backup-aus-einem-anderen-system-wiederherstellen).
