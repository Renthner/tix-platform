# Seating plans and admission events

**English** | [Deutsch](SEATING-PLANS.de.md)

Every event with numbered seats is sold from a seating plan. You draw **master plans** once per
venue; each event gets its **own copy** that you can change without affecting other events.
Events without numbered seats (a fair, a club night) are sold from **contingents** instead – see
[Events without a seating plan](#events-without-a-seating-plan).

![Seating plan editor](../img/admin-seat-editor.webp)

## Venues and master plans

1. Open **Venues & seating plans → New venue**. Enter name, address, **Time zone** and – for maps
   and wallet passes – latitude/longitude or a **Google Maps link**.
2. On the venue page, under **Master seating plans**, create a **New master plan** (width and
   height of the canvas) and choose **Create & open editor**.
3. Plans can be **Duplicate**d, **Rename**d, **Export**ed and deleted. Deleting a master plan
   does not touch events created from it – they keep their own copies.

## Drawing a plan

The tools sit in the toolbar on the left; the **Properties** panel on the right edits whatever is
selected. Changes are saved with **Save** (or Ctrl+S); **Undo**/**Redo** work as usual.

| Tool                                  | What it creates                                                                 |
| ------------------------------------- | ------------------------------------------------------------------------------- |
| **Block (rectangle)** / **(polygon)** | A block (section). Type **Seated** or **Standing / general admission**.         |
| **Straight row** / **Curved row**     | A row of seats: click first and last seat (and the curve point for arcs).       |
| **Table with seats**                  | A round table with seats around it.                                             |
| **Stage**, **Text**, shapes, **Line** | Decoration and orientation on the plan.                                         |
| **Exit**, **Facility (WC, bar …)**    | Markers with a symbol; text and symbol colour are adjustable.                   |
| **Entrance**                          | Entrance marker with a short **Code** (e.g. A) printed on tickets and scanners. |

Typical workflow:

1. Draw a block, give it a name and a **Default price category**.
2. Add rows inside the block. The row dialog can create several rows at once (**Number of
   rows**, **Distance between rows**) and proposes row labels.
3. Adjust **Numbering** (1, 2, 3 … / … 3, 2, 1 / odd left – even right from the centre),
   **Row label position** and **Seats face** (along the row or a fixed direction).
4. Use **Distribute evenly**, **Split row…**, **Move to block** and **Align row labels** for
   staggered or irregular rows.
5. Add stage, entrances, exits and facilities.

> **Good to know:** **Show block name on the seating chart** and **Print block label on tickets**
> are separate switches. Seat numbers appear in the shop only when visitors zoom in closely (and
> **Show seat numbers** is on).

### Shortcuts

| Keys                              | Action                                        |
| --------------------------------- | --------------------------------------------- |
| V · H · S/P · R/A · T · N         | Select · pan · block · row · table · entrance |
| Space + drag, middle mouse button | Pan                                           |
| Mouse wheel · F · +/−             | Zoom at cursor · fit · zoom                   |
| Shift+click · drag on empty space | Add to selection · area selection             |
| Double-click a seat               | Select its row                                |
| Arrow keys (Shift ×10)            | Move by one grid step                         |
| Delete · Ctrl+Z · Ctrl+S          | Delete · undo · save                          |

Single-key shortcuts can be switched off (**Single-key shortcuts**) if you use speech input.

## Price categories on the plan

- In a **master plan**, the **Price categories** panel defines the plan's categories (name and
  colour). Events created from the plan get them as price categories; the prices are set per
  event.
- In an **event plan**, select seats, rows or blocks and pick a **Price category**. The
  categories themselves are created in the event tab **Prices & tariffs**.
- The status bar shows how many seats are still **without category** – they cannot be sold.

## Wheelchair spaces and companion seats

1. Select a seat and tick **Wheelchair space** or **Companion seat** (**Accessibility & view**).
   **Restricted view** marks seats with a limited view.
2. A companion seat belongs to the adjacent wheelchair space automatically. If there is none next
   to it, choose one under **Belongs to wheelchair space**.
3. Under **Wheelchair & companion seats** choose what these seats show on the plan: a symbol, the
   seat number, a short text (up to 3 characters) or nothing.

With **Companion seats only together with their wheelchair space** (Settings → Cart & seats, can
be overridden per event) a companion seat can only be booked together with its wheelchair space –
or alone if that space was already sold to the same customer e-mail.

> **Good to know:** A tariff can be limited to **Only on seats** of type wheelchair space or
> companion seat, and a price category can be excluded from best-available booking (e.g. for
> wheelchair places).

## Blocking seats

Select the seats and choose a **Block reason** – **Press**, **VIP**, **Technical (camera, FOH
…)**, **Artists** or **Other** – plus an optional note. Blocked seats cannot be bought online.
**Unblock** makes them sellable again. At the box office, **Release blocked seats** makes them
selectable for a counter sale.

## The event copy

- Open the event plan from the event tab **Seats & admission → Open seating editor**. It shows
  totals, blocked seats, standing capacity and seats per category.
- You can change the copy at any time (e.g. remove seats for a camera). Seats that already have
  orders are only soft-removed.
- **Venue, seating mode and plan can only be swapped while the event is a draft without orders.**
  Use **Change…** under **Venue & seating** or **Replace seating plan…** (copy of another venue
  plan or a plan file). Test orders must be deleted first.

## Export and import

- **Export** on a master plan downloads a plan file with blocks, rows, seats, elements, entrances,
  custom symbols and the background image. Price categories are exported as name and colour. The
  export dialog has an **Include 3D models and sounds** option (on by default). With it the download is a
  **ZIP archive** (`<name>.tixplan.zip`, file version 4) containing `plan.tixplan.json`, one
  ordinary `.glb` file per distinct model in `models/` (named `<hash>-<name>.glb`, so you can
  take a model out, edit it in a glTF editor and upload it again) and a `README.txt`. Without the
  option, or when the plan uses no models, you get a small plain `.tixplan.json` file; models have
  to be picked again after importing it.
- **Import** accepts a ZIP archive (recognised by its content, not by its name), a plain JSON
  file, and older files with base64-embedded models (version 3). The archive is checked before
  anything is stored: only `plan.tixplan.json`, `models/*.glb` and `sounds/*` are accepted (no other names,
  folders or `..`), every model must match its SHA-256 in the plan and be a valid GLB, and the
  limits below apply. Limits: at most 400 archive entries, 300 models, 64 MB per model and **64 MB
  of models in total**, 40 MB for the plan JSON, a compression ratio of at most 200:1 for large
  entries; the upload itself is at most about 125 MB (JSON with base64 models) or 104 MiB (ZIP).
  Every plan upload is processed one at a time per server process. The public demo only accepts
  plans up to 40 MB without new models. If you use Cloudflare (Free / Pro), requests above 100 MB
  are rejected there.
- **Import seating plan** on a venue page adds the file as a new master plan; existing plans are
  never changed.
- A whole event (settings, plan, prices, …) can be moved between installations – see
  [EVENT-TRANSFER.md](EVENT-TRANSFER.md).

## 3D seat view

A plan can carry a 3D scene (hall model, chair model, stairs and 3D objects) so that visitors can
preview the view from their seat. Stairs and 3D objects are placed in this editor; see
[3D seat view](SEAT-VIEW-3D.md) for preparing models and setting everything up. Any element can be
hidden from the shop's 2D plan with **Hide in 2D shop plan**.

## Symbol library

**Symbol library** holds the symbols for elements and the seat shapes (including a top-view seat).
You can upload your own SVG symbols; they are sanitised on upload. A plan can set a **Default
seat shape**; single seats can use another **Seat shape**.

## Events without a seating plan

For admission-only events choose **Admission only (no seating plan)** when creating the event (or
later via **Change…** while it is a draft). A venue is optional – without one, the shop shows no
address, map, calendar location or wallet venue.

1. Create at least one price category in **Prices & tariffs**.
2. In **Seats & admission → Contingents** choose **Add contingent**: **Name** (printed on the
   ticket), **Price category**, **Capacity** and optionally an **Entrance**.
3. Several contingents are possible (e.g. "Admission" 500, "Gallery" 80). There is no
   event-wide cap; each contingent has its own capacity.

> **Good to know:** Capacity can be changed after publishing but never below the spots already
> sold, reserved or held in carts. Once spots are sold or held, the contingent's price category is
> locked.
