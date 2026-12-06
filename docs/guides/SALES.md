# Sales: waiting room, codes, limits and seat selection

**English** | [Deutsch](SALES.de.md)

This guide covers everything that controls **who can buy when and how much**: the waiting room,
access codes, order limits, discount codes, the waiting list and the rules for seat selection.

Most options exist twice: as a global default under **Settings** and as an override per event
(event tabs **Sales settings**, **Waiting room**, **Access codes**). An empty event field means
"use the global setting".

## Sales windows

Event tab **Sales settings → Sales windows**:

| Field                  | Meaning                                                                             |
| ---------------------- | ----------------------------------------------------------------------------------- |
| **Presale starts**     | From here on, only visitors with an access code that grants presale access can buy. |
| **Public sale starts** | Everyone can buy. Empty = on sale as soon as the event is published.                |
| **Online sale ends**   | Empty = until the event starts.                                                     |
| **Pause sales**        | Emergency stop: nobody can enter the shop or check out for this event.              |

## Waiting room (queue)

Global defaults: **Waiting room** in the admin menu (and **Settings → Waiting room**). Per event:
tab **Waiting room** – switch off **Use the global defaults** to configure it individually.

![Waiting room](../img/waiting-room.webp)

| Mode                         | Behaviour                                                                                                                      |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| **Off**                      | Everyone enters the shop directly.                                                                                             |
| **Automatic**                | Visitors queue only while the number of active shoppers of the event is at the threshold.                                      |
| **Scheduled with lobby**     | A lobby opens before sale start; at T-0 everyone in the lobby gets a place (first come or lottery) and is admitted in batches. |
| **Access code only**         | Only visitors with a valid access code can enter.                                                                              |
| **Queue with code priority** | Everyone without a code waits in the queue; valid access codes skip it.                                                        |

Important fields:

| Field                                                   | Meaning                                                      |
| ------------------------------------------------------- | ------------------------------------------------------------ |
| **Max. active shoppers per event**                      | Threshold for the automatic mode, counted per event.         |
| **Admissions per batch** / **Batch interval (seconds)** | How many visitors are let in, how often.                     |
| **Shopping window (seconds)**                           | How long an admitted visitor may shop before queueing again. |
| **Lobby opens (minutes before)**                        | Scheduled mode only.                                         |
| **Lobby order at sale start**                           | **First come, first served** or **Lottery (random order)**.  |
| **Max. queue length**                                   | Empty = unlimited.                                           |
| **Pause admissions**                                    | Stops letting people in; the queue keeps its order.          |

The page also shows the **Live status** (waiting, in lobby, active shoppers), lets you publish
**Announcements** that appear live in the waiting room (Info, Warning, Critical) and **Reset
queue** in an emergency.

> **Good to know:** A super admin can set a **Server-wide max. active shoppers (all events)** in
> the global waiting-room form – a limit for what the server can handle. Above it, visitors of
> every event queue.

## Access codes (presale / VIP)

Event tab **Access codes**:

1. Choose **Single code** or **Generate several** (with an optional **Prefix**, e.g. PRESS).
2. Pick the **Type**: **Single use** (bound to the first visitor who redeems it) or **Multi use**
   with **Max. redemptions**.
3. Optional limits: **Max. tickets per order**, **Max. tickets in total**, **Valid from** /
   **Valid until**.
4. Permissions: **Skips the waiting room** and/or **Grants presale access**.

Codes can be deactivated and activated again. Access codes are never copied when an event is
duplicated or exported.

## Order limits

| Limit                                   | Where                                                                                                                    |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| **Max. tickets per order**              | Settings → Cart & seats (default 10, empty = unlimited); event tab **Sales settings**                                    |
| **Max. tickets per customer and event** | Settings → Cart & seats; event: **Max. tickets per customer** – checked at checkout over all active orders of the e-mail |
| **Max. per order** per price category   | **Prices & tariffs → Price categories**                                                                                  |
| **Max. per order** per tariff           | **Prices & tariffs → Tariffs**                                                                                           |
| Per access code                         | **Max. tickets per order** / **Max. tickets in total** of the code                                                       |

## Discount codes

**Discount codes** in the admin menu (not per event – the scope is set on the code):

1. **New discount code**: **Single code** or **Generate single-use codes** (up to a batch).
2. **Type**: **Percent of eligible ticket prices** or **Fixed amount per order**.
3. **Where the code applies**: all events or selected events, optionally limited to price
   categories and tariffs.
4. Optional: validity, **Max. total uses**, **Max. uses per customer e-mail**, **Min. value of
   eligible tickets**, **Also discount the fees**, **Can be combined with other codes**.

Customers enter the code in the cart. The invoice shows the full ticket price and a negative
discount line. Batches can be exported as CSV.

Rules in **Settings → Cart & seats → Discount codes**:

| Setting                                 | Options                                                       |
| --------------------------------------- | ------------------------------------------------------------- |
| **Full discounts (orders of 0.00)**     | **Allow**, **Allow and print the invoice note**, **Disallow** |
| **Minimum order total after discounts** | A code that would push the total below it is refused.         |
| **Maximum percentage of a code (%)**    | Codes above it cannot be saved. 100 = no cap.                 |

> **Good to know:** Whether free tickets via a 100 % code have tax consequences has to be clarified
> with your tax advisor. Presale/VIP **access codes** and **discount codes** are two different
> things – an access code opens the shop, a discount code reduces the price.

## Waiting list

When an event is sold out, visitors can leave their e-mail address and are notified when tickets
become available again.

- Global: **Settings → Waiting list** – **Offer a waiting list for sold-out events**, when to
  show it (**Only when sold out** or **As soon as nothing can be selected**), check interval,
  confirmation validity, limits.
- Per event: tab **Sales settings → Waiting list**. The block's position on the event page is set
  in the tab **Shop page**.
- Visitors confirm their address first (double opt-in). Everybody on the list is notified **at the
  same time** – first come, first served; no seats are reserved.
- The entries are listed below the event's sales form: **Export CSV**, **Notify now**, **Remove**.

## Seat selection rules

Global defaults in **Settings → Cart & seats**, per event in **Sales settings → Seat selection**:

| Option                                         | Effect                                                                          |
| ---------------------------------------------- | ------------------------------------------------------------------------------- |
| **Pick seats on the plan**                     | Customers click seats on the seating chart.                                     |
| **Best available seats**                       | Customers choose category and quantity; the shop picks the seats.               |
| **Orphan seat rule**                           | Prevents leaving a single empty seat in a row.                                  |
| **Companion seats only with wheelchair space** | See [SEATING-PLANS.md](SEATING-PLANS.md#wheelchair-spaces-and-companion-seats). |

**Best available** first looks for seats side by side in one row, then for blocks in directly
consecutive rows, then for the best remaining seats – in the fallback cases the customer sees an
info message. Lower **Row order** and **Best-available priority** values in the editor are
offered first. Per price category, **Offer best-available booking** can be switched off.

The **orphan seat rule** is chosen when the event is created and checked when the customer
clicks **Continue to cart**.

**3D view from the seat:** once the event's seating plan has a hall model, switch on **Offer a 3D
view from the seat** in **Sales settings** and each selected seat gets a **View from this seat**
button (plus **3D view of the hall**). Setup and models: [3D seat view](SEAT-VIEW-3D.md).

## Cart timer and "Keep my seats"

| Setting (Settings → Cart & seats)          | Default | Meaning                                                                                 |
| ------------------------------------------ | ------- | --------------------------------------------------------------------------------------- |
| **Reservation time in the cart (seconds)** | 600     | Restarts for the **whole cart** whenever a seat is added; removing does not restart it. |
| **Extra time at the checkout (seconds)**   | 600     | Added once when the checkout is opened (the header timer jumps up).                     |
| **Maximum cart lifetime (minutes)**        | off     | Adding seats never extends beyond this many minutes after the first seat.               |

About two minutes before the reservation ends, the shop shows a warning with **Keep my seats**.
It restarts the timer of the whole cart like adding a seat would – capped by the maximum cart
lifetime, and never beyond a waiting-room shopping window.

After **Place binding order** the order holds the seats: for bank transfer until the cancellation
deadline, for PayPal until the approval time limit – see [PAYMENTS.md](PAYMENTS.md).
