# Tickets, wallet passes and e-mails

**English** | [Deutsch](TICKETS-AND-EMAILS.de.md)

When an order is paid, the shop creates the tickets (one PDF per order with one page per ticket,
plus single-ticket PDFs), the invoice and the ticket e-mail. This guide shows how to design the
tickets, offer Apple/Google Wallet passes, edit the e-mails and let customers change their
tickets themselves.

## Ticket designer

![Ticket designer](../img/admin-ticket-designer.webp)

**Ticket designs** (admin menu) holds reusable layouts. A ticket uses the design of its **price
category**, else of its **event**, else the global default design, else the built-in design.

1. Create or open a design.
2. Choose the **Page size** – tickets are not tied to a paper format (20–2000 mm). **Match the
   event cover** gives a 16:9 cover band plus a data area.
3. Optional **Background image**: fills the whole page behind all elements.
4. **Add** elements:

   | Element                 | Purpose                                                                                                                                                           |
   | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | **Data field**          | Event title, date, start/doors time, venue, block/row/seat, entrance, price category, tariff, price, buyer or attendee name, order number, ticket code, organiser |
   | **Free text**           | Any text; may contain placeholders that are filled with ticket data                                                                                               |
   | **Event cover**         | The event's cover image                                                                                                                                           |
   | **Image / logo**        | An uploaded image                                                                                                                                                 |
   | **Rectangle**, **Line** | Shapes                                                                                                                                                            |
   | **QR code**             | Size, error correction, quiet zone and colours                                                                                                                    |

5. Place elements by drag and drop or exact millimetre values. The live preview shows the real
   PDF. **Save design**.

To use a design for one event, open the event tab **Ticket design**: pick the **Design for this
event** and optional **Price category overrides** (e.g. VIP artwork), then **Save assignments**.
**New design for this event** creates a copy that only belongs to this event.

> **Good to know:** Keep the QR code at least 25 mm with high contrast so it scans reliably. The
> PDFs use the embedded Noto Sans font, so names in non-Latin scripts print correctly. The QR code
> is signed per event – its format is documented in [TICKETS.md](../reference/TICKETS.md).

## Apple Wallet and Google Wallet (optional)

Both wallets are optional. Without them, ordering, PDFs and e-mails work as usual.

| Settings tab      | Content                                                                                                                                      |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| **Apple Wallet**  | Pass type identifier, Team ID, certificates and key (PEM). Requires a paid Apple Developer account; the page has a step-by-step setup guide. |
| **Google Wallet** | Issuer account details. A Google Pay & Wallet issuer account is free; the page has a setup guide.                                            |
| **Wallet design** | Colours and images of the passes.                                                                                                            |

Per event, the tab **Wallet** adjusts the design. Passes contain the venue coordinates when the
venue has them. Test orders get no wallet passes.

> **Good to know:** Apple Wallet passes cannot be updated remotely – after a name change an existing
> Apple pass keeps the old name until it is added again. Google Wallet passes are updated.

## E-mail templates

**E-mail templates** (admin menu) lists every transactional e-mail per language (English and
German), e.g.:

| Template                           | Sent when                                                             |
| ---------------------------------- | --------------------------------------------------------------------- |
| Order confirmation (bank transfer) | After ordering with bank transfer: bank details and payment reference |
| Payment received & tickets         | An order is paid: invoice and ticket PDFs                             |
| Payment reminder                   | An unpaid bank-transfer order reaches the reminder day                |
| Order cancelled                    | An order is cancelled or expires                                      |
| Refund confirmation                | A refund or credit note was issued                                    |
| Tickets resent                     | An admin or the customer requests the tickets again                   |
| Waiting list: …                    | Confirmation, tickets available, removed                              |
| Event cancelled / Event postponed  | Sent from the event's **Status & lifecycle** tab                      |
| Ticket passed on to you, …         | Ticket self-service (see below)                                       |

Editing a template:

1. Click **Edit**, choose the language.
2. Edit **Subject** and **Message** in the **Visual** editor or the **HTML source**. Template logic
   (conditions) appears as non-editable chips in the visual editor.
3. Insert **Placeholders** from the side panel – they are escaped automatically. Conditions show
   text only when a value exists: `{{#if company}}…{{/if}}`.
4. Check the **Preview** (rendered with sample order data), then **Save template**.
5. **Reset to default** restores the shipped text.

Common placeholders:

| Group            | Examples                                                                                              |
| ---------------- | ----------------------------------------------------------------------------------------------------- |
| Shop & organiser | `{{shopName}}`, `{{supportEmail}}`, `{{organizerName}}`, `{{imprintUrl}}`                             |
| Customer / order | `{{firstName}}`, `{{fullName}}`, `{{orderNumber}}`, `{{amount}}`, `{{amountDue}}`, `{{orderUrl}}`     |
| Bank transfer    | `{{paymentReference}}`, `{{paymentDueDate}}`, `{{iban}}`, `{{bic}}`, `{{bankAccountHolder}}`          |
| Event            | `{{eventTitle}}`, `{{eventDate}}`, `{{eventVenue}}`                                                   |
| Tickets          | `{{ticketLinks}}`, `{{walletLinks}}`, `{{calendarLinks}}`, `{{ticketsPdfUrl}}`, `{{ticketsAttached}}` |

The panel shows exactly which placeholders each template supports.

**Event overrides:** under **Event overrides** on a template page, **Create override** gives one
event its own text (it starts as a copy of the global template).

> **Good to know:** The coloured band with logo at the top of every e-mail is set in **Settings →
> E-mail header**. German texts address customers with "du".

## Ticket self-service (name change and transfer)

Customers can change the name on a ticket or pass it on to someone else from their order page.

- Global: **Settings → Ticket self-service** – **Allow customers to change tickets**, **Change
  attendee name**, **Pass on to someone else**, **Allowed until (hours before the event
  starts)** (default 24) and **Maximum changes per seat**.
- Per event: tab **Sales settings → Ticket changes by customers**.

| Action          | What happens                                                                                                                                    |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| **Change name** | The new name is printed on the ticket; the QR code stays the same.                                                                              |
| **Pass on**     | The recipient gets the ticket by e-mail with a **new QR code**; the old one is rejected at the entrance. Order and invoice stay with the buyer. |

After a transfer only the recipient may pass the ticket on again; the buyer can no longer use it.
Admins can always change tickets and hand a ticket back to the buyer.
