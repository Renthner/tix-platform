# Payments: PayPal, bank transfer and reconciliation

**English** | [Deutsch](PAYMENTS.de.md)

The shop offers two payment methods: **PayPal** and **bank transfer (prepayment)**. Both are
switched on globally and can be switched off per event. This guide explains the setup, how incoming bank
transfers are matched to orders, what happens with unpaid orders and how refunds work.

## PayPal

**Settings → PayPal**. The page contains a step-by-step guide (**Guide: set up PayPal and test with
the sandbox**). In short:

1. At developer.paypal.com create an app under **Apps & Credentials** (first in **Sandbox**).
2. Copy **Client ID** and **Client secret** into the form.
3. In the PayPal app add a webhook with the **webhook URL shown on the settings page** and the
   events "Checkout order approved" and "Payment capture completed / denied / refunded /
   reversed". Copy its **Webhook ID** into the form.
4. Choose the **Environment** **Sandbox (test)**, switch on **Offer PayPal**, save and use
   **Test connection**.
5. Make a test purchase with a sandbox buyer account (see
   [FIRST-STEPS.md](FIRST-STEPS.md#9-test-purchase-super-admin)).
6. Going live: create a live app with its own webhook, enter the live values and set the
   environment to **Live**.

| Field                             | Meaning                                                                                       |
| --------------------------------- | --------------------------------------------------------------------------------------------- |
| **Name shown at PayPal**          | Optional; defaults to the shop name.                                                          |
| **Approval time limit (seconds)** | Orders not approved at PayPal in this time expire and the seats are released (default 1,800). |

> **Good to know:** The customer is redirected to PayPal from the order page and the payment is
> captured on return. Webhooks are verified with PayPal. If money arrives for an order that has
> already expired, it is refunded automatically.

## Bank transfer (prepayment)

### Receiving account

1. **Bank & review → Accounts & connections → New account**: internal name, **Account holder**,
   **IBAN**, **BIC**, bank name, currency.
2. Tick **Default account for bank transfers** – this account is printed in the order
   confirmation.

### Payment terms

**Settings → Bank transfer** (global defaults; events can override payment term, reminder and
cancellation days and the cut-off before the event):

| Setting                                            | Default | Meaning                                                                                         |
| -------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------- |
| **Offer bank transfer**                            | on      | Seats are reserved until the payment arrives or the order is cancelled.                         |
| **Payment reference prefix**                       | `TIX`   | 2–6 capital letters. References look like `TIX-2026-000123-7`; the last digit is a check digit. |
| **Payment term (days)**                            | 5       | Due date shown to the customer.                                                                 |
| **Count business days only** / **Public holidays** | on      | Weekends and public holidays (optionally of one federal state) are skipped.                     |
| **Reminder after (days)**                          | 4       | One payment reminder.                                                                           |
| **Cancel after (days)**                            | 8       | Unpaid orders are cancelled and the seats released. Empty = never automatically.                |
| **Not available within (days before the event)**   | 7       | Bank transfer is not offered close to the event. 0 = until it starts.                           |
| **Matching tolerance**                             | 0.00    | Accepted deviation for automatic matching.                                                      |

Per event: tab **Sales settings → Payment methods & bank transfer deadlines**. PayPal and bank
transfer can be switched on or off, and payment term, reminder, **Auto-cancel of unpaid orders**
(inherit, own number of days, no automatic cancellation) and the cut-off can be overridden.

> **Good to know:** In a cart with several events, the strictest event value applies. A bank
> underpayment within the matching tolerance settles the order; the difference is logged as
> written off.

## Getting transactions into the platform

**Bank & review → Accounts & connections**: open an account and **Add connection**. Several
connections can be combined – duplicates are recognised.

| Connection                                   | How it works                                                                                      |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| **FinTS (online banking)**                   | Downloads transactions directly from your bank's FinTS server with the online-banking login.      |
| **PSD2 via finAPI**                          | Account access through the licensed provider finAPI; the bank login happens in finAPI's web form. |
| **File import (camt / MT940 / MT942 / CSV)** | You upload statement exports by hand (**Statement imports**).                                     |
| **E-mail inbox (IMAP)**                      | Watches a mailbox for statement e-mails and imports the attachments.                              |

### FinTS

1. Enter the **FinTS server URL** of your bank (published by the bank), **Bank code (BLZ)**,
   **Login name / alias**, **PIN** and – if your bank uses one – **Customer ID**.
2. Enter your **FinTS product registration number**. Every FinTS installation needs its own
   (free) registration from the German banking industry.
3. Run a first sync, then pick the **TAN procedure** the bank offers.
4. Set **Automatic download every … minutes** (empty = manual only).
5. When the bank asks for a TAN, a **TAN required** prompt appears in the admin. For app approvals,
   confirm in your banking app – it is detected automatically.

> **Good to know:** chipTAN optical (flicker code) is not supported.

### Files and IMAP

- **Statement imports**: drag in camt.052/053/054, MT940/MT942, CSV or ZIP files. Common German
  online-banking CSV exports are detected automatically; otherwise map the columns in the
  connection's **CSV format** section.
- **IMAP**: enter server, folder and the **Accepted senders** (required). Payments from e-mails are
  booked automatically only when your mail server confirms the sender (**Trusted mail server
  (authserv-id)**).

## Automatic matching

Each incoming transaction is searched for a payment reference. The search tolerates spaces,
missing hyphens and `O` instead of `0`; the check digit catches typos.

- **Reference + exact amount** (or within the tolerance): the order is marked **Paid**, the
  invoice and tickets are created and sent.
- Everything else lands in **Bank & review → Clarification cases**.

## Clarification cases

Each case shows the reason and suggestions:

| Reason                   | Meaning                                                                      |
| ------------------------ | ---------------------------------------------------------------------------- |
| **No payment reference** | The transfer text contains no reference.                                     |
| **Unknown reference**    | A reference was found, but no order has it.                                  |
| **Underpayment**         | Less than the outstanding amount.                                            |
| **Overpayment**          | More than outstanding, or the order was already paid.                        |
| **Order not payable**    | The order is cancelled, expired or refunded – the money may have to go back. |
| **Ambiguous**            | Several orders referenced and the amount does not equal their sum.           |
| **Matched by name only** | No reference, but the sender resembles a buyer with an open order.           |

Actions:

- **Assign** a suggestion with one click, or search under **Assign to another order**. Enter a
  partial **Amount to assign** to split a collective transfer.
- **Dismiss** transfers that do not belong to an order (e.g. other income).
- **Mark as resolved** once an overpayment has been refunded.
- **Run matching again** after correcting data.

> **Good to know:** A wrong assignment can be undone on the order with **Reverse assignment**. An
> assignment to an
> additional payment (tariff change) cannot be reversed – refund the wrong payer by hand.

## Reminders and automatic cancellation

- After **Reminder after (days)** the customer gets one **Payment reminder** e-mail.
- After **Cancel after (days)** the order is cancelled and the seats go back on sale.
- On an order, **Keep reserved → Never cancel automatically** stops this, e.g. when the customer
  announced a late payment.
- In the order list you can **Send payment reminder** or **Cancel unpaid orders** in bulk.

## Refunds

When an admin cancels a paid order (**Cancel & refund** on the order, see
[ORDERS-AND-BOX-OFFICE.md](ORDERS-AND-BOX-OFFICE.md)):

- **PayPal** payments are refunded automatically through PayPal. Failed attempts can be retried.
- **Bank transfers** are **not** refunded automatically. They appear under **Refunds** as an open
  to-do with amount and – if known – the payer's IBAN (**Copy IBAN**). Transfer the money in your
  online banking, then **Mark as refunded**.

A credit note is issued for every cancellation of an invoiced order. Accounting exports are
described in [ACCOUNTING.md](ACCOUNTING.md).
