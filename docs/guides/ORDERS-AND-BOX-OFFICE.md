# Orders, box office and customers

**English** | [Deutsch](ORDERS-AND-BOX-OFFICE.de.md)

This guide covers the daily work with orders: finding and changing them, cancelling and refunding
paid orders, selling at the box office and handling customer data (GDPR). Event-wide actions such
as postponing or cancelling an event are at the end.

## Finding orders

**Orders** lists all orders. Search by order number, name, e-mail or payment reference and filter
by **Status**, **Payment method**, **Event**, **Sales channel**, date range, **Overdue transfers
only** and **Test orders**.

| Status                                | Meaning                                                     |
| ------------------------------------- | ----------------------------------------------------------- |
| **Payment pending**                   | PayPal payment started but not completed                    |
| **Awaiting transfer**                 | Bank transfer order, seats reserved until paid or cancelled |
| **Paid**                              | Tickets and invoice issued                                  |
| **Cancelled** / **Expired**           | Seats released                                              |
| **Refunded** / **Partially refunded** | After cancelling paid tickets                               |

Bulk actions on selected orders: **Send payment reminder**, **Keep reserved**, **Release
reservation hold**, **Resend tickets**, **Cancel unpaid orders**.

![Order detail](../img/admin-order-detail.webp)

## Actions on an order

| Action                 | Use                                                                                                           |
| ---------------------- | ------------------------------------------------------------------------------------------------------------- |
| **Record payment**     | Book a payment that was not matched automatically (transfer without reference, cash). Hidden when fully paid. |
| **Keep reserved**      | **Never cancel automatically** – for announced late payments.                                                 |
| **Cancel order**       | Cancels an unpaid order and releases its seats immediately.                                                   |
| **Send e-mail again**  | Resends the e-mail of the current state (payment instructions, confirmation or cancellation).                 |
| **Send tickets again** | Resends the tickets of a paid order with the PDF attached.                                                    |
| **Internal note**      | Only visible to admins.                                                                                       |
| **Reset access links** | Invalidates all order links sent so far (e.g. if a link leaked). Send the e-mail again afterwards.            |
| **Issued tickets**     | Download single PDFs or **All tickets (PDF)**; see check-in state.                                            |

## Cancelling paid orders and refunds

1. On a paid order, open **Cancel & refund**.
2. Select the tickets (or **Select all tickets**).
3. Decide on **Refund fees** (the default comes from **Settings → Cart & seats → Refund fees when
   cancelling paid orders by default**).
4. Optionally tick **Inform the customer by e-mail**, confirm and submit.

The tickets are voided, the seats go back on sale and a credit note is issued.

- **PayPal** payments are refunded automatically.
- **Bank transfers** become an open to-do under **Refunds**: transfer the money yourself, then
  **Mark as refunded**.

See [PAYMENTS.md](PAYMENTS.md#refunds) for details.

## Changing seats

**Change seats** moves tickets of an order to other seats **with the same price**:

1. Choose the event (for orders with several events).
2. Select a ticket on the right, then click a free seat on the plan. Clicking another seat of the
   same order swaps the two tickets. **Allow blocked seats** makes press/VIP/technical seats
   selectable.
3. Enter a reason and save.

Paid tickets get a new QR code; the old ones become invalid. If the price differs, cancel the
ticket and sell a new one instead.

## Tariff upgrade (additional payment)

If a customer bought a reduced ticket without being entitled to it, **Change tariff** switches
tickets to a higher-priced tariff (e.g. reduced → regular):

1. Choose the new tariff per ticket (or **Keep current tariff**) and enter a **Reason** (shown to the customer).
2. **Request additional payment** – the customer gets an e-mail with old and new price.
3. The customer confirms on the order page with obligation to pay and pays by PayPal or bank
   transfer.

The tickets **stay valid** in the meantime; the scanner shows a yellow **Additional payment
open** warning. An unpaid request gets one reminder (**Reminder for additional payments (days)**
in Settings → Bank transfer), then an admin notice. You can withdraw the request with **Reset tariff** (**Cancel request**) or cancel the ticket. Fees are not recalculated on a tariff change. When the payment
arrives, the invoice is corrected (credit note + new invoice over the full amount).

## Box office

**Box office** sells tickets over the counter:

1. **Choose an event**. For seated events click seats on the plan; for standing areas and
   admission events choose a quantity per ticket type. **Release blocked seats** makes blocked
   seats selectable.
2. Choose the **Ticket type** (tariff) per ticket. **Price (optional)** changes a price – a
   reason is required.
3. **Payment**: **Cash** (with change calculator), **Card** or **Complimentary**.
4. Optional **Add buyer data**. Above the small-amount limit (**Settings → Invoices**, default
   250 €) the invoice needs the buyer's name and full address. **Send tickets by e-mail** needs
   an e-mail address.
5. **Sell # tickets** – then **Print tickets (PDF)**, **Invoice (PDF)** or **Next sale**.

Selected seats are held with the normal cart reservation time while you work.

> **Good to know:** Complimentary tickets cost nothing, carry no fees and get no invoice. Fees with
> no sales channel restriction are charged online only – box-office fees must be set explicitly
> (**Fees & taxes**). Tariffs are offered at the box office only when their **Sales channels**
> include **Box office**.

**Cash-up** lists counter sales per payment method and seller for a day or period.

## Customers and GDPR

**Customers** lists customer records (guests and accounts). On a customer page you can:

- edit the **Profile** – changing the e-mail address can also **move the orders to the new
  address** (the customer gets one summary e-mail);
- manage the **Account**: resend verification, send a password reset link, unlock, remove the
  login (the customer becomes a guest);
- **Export data (GDPR Art. 15)**;
- **Anonymise customer (Art. 17)** – possible once there are no open orders, valid tickets for
  future events or open refunds. Invoices and credit notes are kept for the legal retention period.

Data export and anonymisation are available to the Finance role. Retention periods are set in
**Settings → Data protection & retention**.

## Postponing or cancelling an event

Event tab **Status & lifecycle**:

- **Postpone event**: tickets stay valid; optionally inform all buyers and holders of passed-on
  tickets of the new date.
- **Cancel event…**: cancels all orders of the event, refunds paid tickets (optionally including
  service fees) and informs every buyer and ticket holder. Edit the **Event cancelled** e-mail
  template beforehand if needed. The run can be repeated (**Run again**) to pick up remaining
  orders.

From the event tab **Communication** you can send a **Message to buyers** of the event.

Accounting exports (DATEV, CSV) are described in [ACCOUNTING.md](ACCOUNTING.md).
