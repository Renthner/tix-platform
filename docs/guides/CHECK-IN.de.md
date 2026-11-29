# Einlass mit der Check-in-App

[English](CHECK-IN.md) | **Deutsch**

Tickets werden mit der Android-App **TIX Check-in** (ab Android 8) eingelassen. Sie liest die
QR-Codes mit der Kamera, funktioniert offline und kann Einlässe über das WLAN der Spielstätte
zwischen mehreren Smartphones teilen. Diese Anleitung richtet sich an alle, die die Geräte
vorbereiten, und an das Einlasspersonal.

## Vor der Veranstaltung (Admin)

1. **Serveradresse:** **Einstellungen → Scanner-App → Serveradresse für die App** muss eine
   Adresse sein, die die Smartphones erreichen – z. B. die öffentliche `https://`-Adresse des
   Shops oder eine Adresse im Netz der Spielstätte. `localhost` funktioniert nicht; reines
   `http://` wird nur im lokalen Netz akzeptiert.
2. **Verhalten** (gleicher Reiter):

   | Einstellung                                   | Standard | Bedeutung                                                         |
   | --------------------------------------------- | -------- | ----------------------------------------------------------------- |
   | **Check-out erlauben**                        | an       | Das Einlasspersonal kann Gäste wieder auschecken (Wiedereinlass). |
   | **Offline-Modus erlauben**                    | an       | Geräte laden alle Tickets und scannen auch ohne Verbindung.       |
   | **Abgleich zwischen Geräten im lokalen Netz** | an       | Scanner im selben WLAN teilen Scans (LAN-Master).                 |
   | **Sync-Intervall (Sekunden)**                 | 30       | Wie oft Geräte online Änderungen abholen.                         |
   | **Kopplungscode gültig (Minuten)**            | 15       | Lebensdauer des Kopplungs-QR-Codes.                               |

3. **App holen:** **Scanner-Geräte → Scanner-App → Download-Link und QR-Code**. Öffne den Link
   auf dem Smartphone (oder scanne den QR-Code) und installiere die APK. Standardmäßig kommt die
   App aus dem GitHub-Release passend zu deiner Server-Version; ein Super-Admin kann auf eigene
   APK-Uploads auf deinem Server umstellen.

## Ein Gerät koppeln

![Kopplung](../img/app-pairing.webp)

1. Admin: **Scanner-Geräte → Gerät koppeln**.
2. Trage einen **Gerätename** ein (z. B. „Tür A“) – er erscheint im Scan-Protokoll. Wähle die
   **Veranstaltungen und Eingang**, die das Gerät scannen darf, und ob es Gäste auschecken darf.
3. **Kopplungscode anzeigen**. Der Code gilt für die eingestellte Zeit.
4. Smartphone: App öffnen. Serveradresse und Kopplungscode von Hand eingeben oder **QR-Code
   scannen** tippen. **Mit diesem Server koppeln** bestätigen.
5. Die App lädt die Tickets. Die Admin-Seite meldet **Gerät gekoppelt**.

Geräte lassen sich jederzeit bearbeiten (Veranstaltungen, Eingang, Check-out) oder **Sperren**;
ein gesperrtes Gerät entkoppelt sich selbst. Geräte mit einer anderen App-Version als der Server
werden markiert.

![Scanner-Geräte](../img/admin-scanners.webp)

## Online, offline und Abgleich

- **Online** synchronisiert die App laufend; Scans werden am Server entschieden.
- **Offline** entscheidet die App auf dem Smartphone: Jeder Ticket-QR-Code trägt eine Signatur, die
  die App mit dem Schlüssel der Veranstaltung prüft. So wird sogar ein Ticket angenommen, das nach
  dem letzten Abgleich gekauft wurde („per Signatur zugelassen“). Scans werden hochgeladen, sobald
  die Verbindung zurück ist.
- Der Bildschirm **Events** zeigt, wie viele Tickets offline verfügbar sind, und den letzten
  Abgleich; **Jetzt synchronisieren** stößt ihn an. Die Statuszeile zeigt **Online**,
  **Offline** oder **Langsame Verbindung - prüfe lokal** und die Zahl der Scans, die **Nicht
  hochgeladen** sind.

> **Gut zu wissen:** Synchronisiere alle Geräte im WLAN der Spielstätte, bevor der Einlass beginnt.
> Lehnt der Server einen später hochgeladenen Scan ab (z. B. weil dasselbe Ticket an einer anderen
> Tür eingelassen wurde), erscheint der Konflikt im **Verlauf** und im Scan-Protokoll des
> Admin-Bereichs.

## Scannen

Veranstaltung wählen, Kamera auf den QR-Code halten. Das Ergebnis füllt den Bildschirm mit einer
Farbe, einem Ton und einer Vibration (Standardfarben, pro Hinweisart einstellbar):

| Farbe       | Ergebnisse                                                                                                                                                                                                        |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Grün**    | **Einlass OK** – zeigt Kategorie, Block/Reihe/Platz und Besuchername.                                                                                                                                             |
| **Hinweis** | **Einlass - Hinweis beachten**: **Ermäßigungsnachweis prüfen** (gelb), **Falscher Eingang** (blau), **Nachzahlung offen** (orange), Rollstuhl-/Begleitplatz (türkis). Der Gast darf hinein – beachte den Hinweis. |
| **Rot**     | **Bereits eingecheckt** (mit Zeit und Gerät des ersten Scans), **Ungültiges Ticket**, **Falsche Veranstaltung**, **Ticket storniert**, **Unbekanntes Ticket**, **Kein Ticket-Code**.                              |

Tippen schließt ein Ergebnis vorzeitig. In den **Einstellungen** der App legst du fest, wie lange
grüne und gelbe/rote Ergebnisse stehen bleiben, sowie Ton, Vibration und **Ergebnis vorlesen**.

> **Gut zu wissen:** Ein zweiter Scan desselben Tickets ist immer rot – es gibt keine Karenzzeit.
> Die Farben je Hinweisart stellst du im Admin-Bereich unter **Einstellungen → Scanner-App** ein.

## Check-out und Wiedereinlass

Darf das Gerät auschecken, stellst du den Modus von **Einlass** auf **Check-out** um und scannst
das Ticket eines Gastes, der kurz hinausgeht. Kommt er zurück, scannst du ihn wieder im Modus
Einlass.

## Manuelle Suche

**Suche** findet Tickets nach Name, Ticket-Code, Bestellnummer oder Platz. Offline durchsucht sie
die lokale Liste; ein nach dem letzten Abgleich verkauftes Ticket steht nicht darin – scanne dann
seinen QR-Code. Ungültige Tickets erscheinen mit rotem Banner **UNGÜLTIG**.

Im Browser ist **Einlass** (Admin-Menü) eine Gästeliste für den Eingang: Gäste suchen und mit den
gleichen Regeln wie die App von Hand ein- oder auschecken.

## LAN-Master (mehrere Türen ohne Internet)

Damit ein Ticket bei ausgefallenem Internet nicht an Tür A und Tür B hineinkommt, übernimmt ein
Smartphone im WLAN der Spielstätte die Rolle des **LAN-Masters**:

1. Öffne auf einem Gerät **Einstellungen → LAN-Abgleich** und schalte **Dieses Gerät als
   LAN-Master verwenden** ein. Lass es im WLAN und am Ladekabel und erlaube die uneingeschränkte
   Nutzung im Hintergrund (keine Akku-Optimierung).
2. Die anderen Scanner finden es automatisch (**LAN: verbunden mit Master …**). Nur wenn die
   automatische Suche blockiert ist, trägst du die **Master-Adresse** von Hand ein.
3. Nutze pro Veranstaltung **nur einen** Master – die App warnt, wenn sie einen zweiten findet.

Fällt der Master aus, arbeiten die anderen Geräte allein offline weiter. Technische Details:
[LAN.de.md](../reference/LAN.de.md).

## Nach der Veranstaltung

- Der Reiter **Einlass** der Veranstaltung zeigt den Live-Fortschritt, das Scan-Protokoll
  (inklusive „Mögliche Ticketkopien“) und druckbare **Listen für den Einlass**.
- Lass ein Smartphone vor dem Entkoppeln alle Scans hochladen. Geht das nicht, kann die App die
  übrigen Scans als Datei für einen Administrator exportieren.

Die Geräte-Schnittstelle beschreibt [SCANNER.de.md](../reference/SCANNER.de.md).
