# First steps after the installation

**English** | [Deutsch](FIRST-STEPS.de.md)

This guide takes you from a freshly installed shop to the first published event. It follows the
**First steps** checklist on the admin **Dashboard**, which ticks off each step as soon as it is
done. Installing the server itself is covered in [INSTALL.md](../operations/INSTALL.md).

![Admin dashboard](../img/admin-dashboard.webp)

## Overview

| Checklist step              | Where in the admin                                           | Details in this guide                                 |
| --------------------------- | ------------------------------------------------------------ | ----------------------------------------------------- |
| Organiser details           | **Settings → Organiser**                                     | [Step 2](#2-organiser-details-and-branding)           |
| Imprint and privacy policy  | **Settings → Legal pages**                                   | [Step 2](#2-organiser-details-and-branding)           |
| E-mail delivery             | **Settings → E-mail (SMTP)**                                 | [Step 3](#3-e-mail-delivery)                          |
| Payment method              | **Settings → PayPal** / **Bank transfer**, **Bank & review** | [Step 4](#4-payment-methods)                          |
| Check-in app server address | **Settings → Scanner app**                                   | [Step 5](#5-security-backups-and-the-scanner-address) |
| Venue with a seating plan   | **Venues & seating plans**                                   | [Step 6](#6-venue-and-seating-plan)                   |
| Published event             | **Events**                                                   | [Steps 7–10](#7-create-the-event)                     |
| Automatic backups           | **Backups**                                                  | [Step 5](#5-security-backups-and-the-scanner-address) |
| Two-factor authentication   | **My account**                                               | [Step 5](#5-security-backups-and-the-scanner-address) |

Each checklist entry has a **Set up** button that opens the right page. You can collapse the
checklist or **Hide** it; **Settings → General** shows it again.

## 1. General settings

Open **Settings → General** and check the shop name, the default language, currency and time
zone. Times of events are always entered in the event's time zone, so set the time zone before
you create events.

## 2. Organiser details and branding

1. **Settings → Organiser**: enter the legal name, address, e-mail and, if you have them, VAT ID or
   tax number. These details are printed on invoices and in e-mail footers.
2. **Settings → Branding**: upload a logo and favicon, pick the brand colour and decide whether
   visitors may switch between a light and a dark theme.
3. **Settings → Legal pages**: a public shop needs an imprint and a privacy policy (the first-steps
   checklist reminds you). For each page (imprint, privacy policy, terms) choose a **built-in
   page** or a **link to an external page**. A built-in page is written in the rich-text editor,
   per language (languages without text show the default language's text); **Insert template**
   fills a starting text from your organiser details and the features you switched on. The
   templates are a starting point, **not legal advice**: replace every `[placeholder]` and have
   the text reviewed. The footer, the checkout checkbox, the cookie page and the e-mail footers
   link to what you choose here; built-in pages live at `/imprint`, `/privacy` and `/terms`.
4. Optional: **Settings → Start page**, **Event list**, **Sponsors** and **Seat colours** change
   how the shop looks.

## 3. E-mail delivery

Without a working mail server no confirmations or tickets reach your customers.

1. Open **Settings → E-mail (SMTP)**.
2. Enter the **SMTP server**, **Port** and **Encryption** (STARTTLS on port 587 or SSL/TLS on
   465), the **User name** and **Password**.
3. Set the **Sender address**. It must be allowed to send through this server (SPF/DKIM).
4. Save, then use **Send a test e-mail**. If it fails, the message explains the cause (login,
   connection, TLS, …).

> **Good to know:** If a ticket e-mail with attachments would exceed **Maximum e-mail size (MB)**
> (default 25), it is sent without the ticket PDF – the download links in the e-mail still work.

## 4. Payment methods

You need at least one payment method. Details are in [PAYMENTS.md](PAYMENTS.md).

- **PayPal:** **Settings → PayPal**. Start with the environment **Sandbox (test)**, enter client
  ID, secret and webhook ID, then **Test connection**. The page contains a step-by-step guide.
- **Bank transfer (prepayment):** create a receiving account under **Bank & review → Accounts &
  connections** and mark it as **Default account for bank transfers**. Then check payment term,
  reminder and cancellation days under **Settings → Bank transfer**.

## 5. Security, backups and the scanner address

1. **Two-factor authentication:** open **My account** and set up an authenticator app (or a
   passkey). If two-factor authentication is mandatory (**Settings → Security**), a super admin needs it for test purchases (step 9). See
   [ADMIN-SECURITY.md](../operations/ADMIN-SECURITY.md).
2. **Backups:** open **Backups** and switch on a schedule. Also configure an external S3 target so
   a copy lives outside this server – see [BACKUP.md](../operations/BACKUP.md).
3. **Scanner address:** in **Settings → Scanner app** set **Server address for the app** to an
   address the phones can reach (not `localhost`). It is used in the pairing QR code – see
   [CHECK-IN.md](CHECK-IN.md).

## 6. Venue and seating plan

Skip this step for events without numbered seats (admission only) – see step 7.

1. **Venues & seating plans → New venue**: name, address, time zone and optionally coordinates
   (used for maps and wallet passes) and a Google Maps link.
2. After saving, add a **New master plan** and open the editor, or **Import seating plan** from a
   `.tixplan.json` file.
3. Draw blocks, rows and seats and assign price categories. The editor is explained in
   [SEATING-PLANS.md](SEATING-PLANS.md).

## 7. Create the event

1. **Events → New event**.
2. Enter **Title**, optional **Subtitle**, **Starts**, **Doors open** and **Ends**.
3. Choose **Seating**:
   - **With seating plan** – pick the **Venue** and the **Seating plan**. The plan is copied into
     the event; you can change the copy without affecting other events.
   - **Admission only (no seating plan)** – you sell tickets from contingents; a venue is optional.
4. Choose the **Tax rate** (tax rates are managed under **Fees & taxes**) and whether the
   **Orphan seat rule** applies.
5. **Create event**. New events start as **Draft** and are not visible in the shop.

> **Good to know:** **Duplicate** (on an event) copies settings, seating plan, prices, fees and
> designs into a new draft – handy for a series. Orders and access codes are not copied.

## 8. Prices and sales window

1. Tab **Prices & tariffs**:
   - **Price categories** – e.g. "Cat 1", "Cat 2", with colour and **Base price**.
   - **Tariffs** – e.g. "Regular", "Reduced". A tariff can carry a discount (percentage, fixed
     amount off, fixed price) and **Proof required at entry**, which makes the scanner show a
     yellow warning. Customers choose the tariff per seat in the cart.
   - **Availability & prices** – which tariff is **Offered** in which category, with the **Price
     rule** **Tariff default**, **Fixed price**, **Discount amount** or **Discount %**.
2. Tab **Seats & admission**: check that every seat or standing area has a price category (the
   page lists seats without one). For admission-only events, add **Contingents** here.
3. Tab **Sales settings**: set **Presale starts**, **Public sale starts** and **Online sale ends**.
   Without a public sale start the event is on sale as soon as it is published. Limits, seat
   selection and the waiting list are explained in [SALES.md](SALES.md).
4. Optional tabs: **Shop page** (layout and info boxes), **Fees**, **Ticket design**,
   **Waiting room**, **Access codes**.

## 9. Test purchase (super admin)

A super admin can buy tickets for a draft event (if two-factor authentication is mandatory, only after setting it up):

1. On the event, open **Test in shop**.
2. Buy as a customer would (PayPal sandbox or bank transfer). The order is marked as a test
   order: it gets no invoice, no wallet passes and is excluded from statistics.
3. Check the e-mails, the ticket PDF and – if you like – scan the ticket with the check-in app.

> **Good to know:** A draft with test orders cannot be published. On publishing you are offered
> **Delete test orders & publish**; the event then gets a new ticket key, so test tickets stop
> working. Test orders that received real money cannot be deleted – cancel them on their order
> page (**Cancel & hide test order**) first. Test purchases cannot be combined with published events in one
> cart.

## 10. Publish

1. Open the tab **Status & lifecycle**.
2. The checklist shows what is still missing (seating plan or contingent, an active price
   category, an online tariff offered in a category, seats with a price category).
3. Set the **Status** to **Published** and **Apply status**.

The event now appears in the shop. Use **View in shop** to check it. Postponing or cancelling an
event is also done in **Status & lifecycle** – see
[ORDERS-AND-BOX-OFFICE.md](ORDERS-AND-BOX-OFFICE.md).
