# Check-in at the door

**English** | [Deutsch](CHECK-IN.de.md)

Tickets are checked in with the **TIX Check-in** Android app (Android 8 or newer). It scans the QR
codes with the camera, works offline and can share check-ins between several phones over the
venue WiFi. This guide is for whoever prepares the devices and for the door staff.

## Before the event (admin)

1. **Server address:** **Settings → Scanner app → Server address for the app** must be an address
   the phones can reach – e.g. the public `https://` address of the shop, or an address in the
   venue network. `localhost` does not work; plain `http://` is only accepted in a local network.
2. **Behaviour** (same tab):

   | Setting                                       | Default | Meaning                                                         |
   | --------------------------------------------- | ------- | --------------------------------------------------------------- |
   | **Allow check-out**                           | on      | Door staff can check a guest out again (pass-out / re-entry).   |
   | **Allow offline mode**                        | on      | Devices download all tickets and can scan without a connection. |
   | **Sync between devices on the local network** | on      | Scanners on the same WiFi share scans (LAN master).             |
   | **Sync interval (seconds)**                   | 30      | How often online devices fetch changes.                         |
   | **Pairing code valid (minutes)**              | 15      | Lifetime of the pairing QR code.                                |

3. **Get the app:** **Scanner devices → Scanner app → Download link and QR code**. Open the link on
   the phone (or scan the QR code) and install the APK. By default the app comes from the GitHub
   release matching your server version; a super admin can switch to uploading the APK to your own
   server.

## Pairing a device

![Pairing](../img/app-pairing.webp)

1. Admin: **Scanner devices → Pair device**.
2. Enter a **Device name** (e.g. "Door A") – it appears in the scan log. Choose the **Events and
   entrance** the device may scan, and whether it may check guests out.
3. **Show pairing code**. The code is valid for the configured time.
4. Phone: open the app. Enter server address and pairing code by hand, or tap **Scan QR code**.
   Confirm **Pair with this server**.
5. The app loads the tickets. The admin page shows **Device paired**.

Devices can be edited (events, entrance, check-out) or **Revoke**d at any time; a revoked device
unpairs itself. Devices with a different app version than the server are flagged.

![Scanner devices](../img/admin-scanners.webp)

## Online, offline and sync

- **Online**, the app syncs continuously; scans are decided against the server.
- **Offline**, the app decides on the phone: every ticket QR code carries a signature that the app
  checks with the event's key, so even a ticket bought after the last sync is accepted (marked
  "admitted by signature"). Scans are uploaded as soon as the connection is back.
- The **Events** screen shows how many tickets are available offline and the last sync; **Sync
  now** forces a sync. The status bar shows **Online**, **Offline** or **Slow connection -
  checking locally** and the number of scans **Not uploaded**.

> **Good to know:** Sync all devices on the venue WiFi before doors open. If the server rejects
> a scan uploaded later (e.g. the same ticket was admitted at another door), the conflict appears in
> the **History** and in the admin's scan log.

## Scanning

Choose the event, keep the camera on the QR code. The result fills the screen with a colour, a
sound and a vibration (default colours, adjustable per warning type):

| Colour      | Results                                                                                                                                                                                                          |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Green**   | **Entry OK** – shows category, block/row/seat and attendee name.                                                                                                                                                 |
| **Warning** | **Entry - please note**: **Check proof of reduction** (yellow), **Wrong entrance** (blue), **Additional payment open** (orange), wheelchair space / companion seat (teal). The guest may enter – check the note. |
| **Red**     | **Already checked in** (with time and device of the first scan), **Invalid ticket**, **Wrong event**, **Ticket cancelled**, **Unknown ticket**, **Not a ticket code**.                                           |

Tap to close a result early. In the app **Settings** you set how long green and warning/red results stay,
sound, vibration and **Read result aloud**.

> **Good to know:** A second scan of the same ticket is always red – there is no grace period.
> The result colours per warning type can be changed in the admin under **Settings → Scanner app**.

## Check-out and re-entry

If check-out is allowed for the device, switch the mode from **Check-in** to **Check-out** and scan
the ticket of a guest who leaves temporarily. When they come back, scan them again in check-in
mode.

## Manual lookup

**Search** finds tickets by name, ticket code, order number or seat. Offline the search covers the
local list; a ticket sold after the last sync is not in it – scan its QR code instead. Invalid
tickets are shown with a red **INVALID** banner.

In the browser, **Door check-in** (admin menu) is a guest list for the entrance: search guests and
check them in or out by hand with the same rules as the app.

## LAN master (several doors without internet)

So that a ticket cannot enter at door A and door B while the internet is down, one phone acts as
**LAN master** on the venue WiFi:

1. On one device open **Settings → LAN sync** and switch on **Use this device as LAN master**.
   Keep it on the WiFi and plugged in, and allow unrestricted background use (no battery
   optimisation).
2. The other scanners find it automatically (**LAN: connected to master …**). Only if discovery is
   blocked, enter the **Master address** by hand.
3. Keep **only one** master per event – the app warns if it finds a second one.

If the master fails, the other devices continue offline on their own. Technical details:
[LAN.md](../reference/LAN.md).

## After the event

- Event tab **Check-in** shows live progress, the scan journal (including "Possible copied
  tickets") and printable **Reports for the door**.
- Before unpairing a phone, let it upload all scans. If that is impossible, the app can export the
  remaining scans as a file for an administrator.

The device API is documented in [SCANNER.md](../reference/SCANNER.md).
