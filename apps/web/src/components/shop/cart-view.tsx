'use client';

import type { CartDiscountPreview, CartEventView, CartItemView } from '@tix/core';
import { Info, Loader2, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { toast } from '@/lib/toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Link } from '@/i18n/navigation';
import { apiFetch, errorMessage } from '@/lib/api';
import { useEventDate, useMoney } from '@/lib/format';
import { useCart } from './cart-context';
import { DiscountCodeBox } from './discount-code-box';
import { ReservationInlineNotice } from './reservation-notices';

/** Native select styled like the checkout ones (16 px on phones: no iOS zoom on focus). */
const SELECT_CLASS =
  'h-9 w-48 rounded-md border border-input bg-background px-2 text-base shadow-xs disabled:opacity-50 md:text-sm dark:bg-input/30';

/** A removal in progress: where focus goes afterwards and what is announced. */
interface Removal {
  /** Position of the removed item in the whole cart (all events). */
  index: number;
  place: string;
}

/** Multi-event cart: one card per event, tariff chosen per seat / standing spot. */
export function CartView() {
  const t = useTranslations('cart');
  const { cart, refresh } = useCart();
  const money = useMoney();
  const [discount, setDiscount] = useState<CartDiscountPreview | null>(null);
  // After removing an item: focus the next (or previous) remove button, or the empty-cart
  // message, and announce the new total (polite).
  const removal = useRef<Removal | null>(null);
  const emptyRef = useRef<HTMLParagraphElement | null>(null);
  const [spoken, setSpoken] = useState('');
  useEffect(() => {
    const done = removal.current;
    if (!done || !cart) return;
    removal.current = null;
    const buttons = document.querySelectorAll<HTMLElement>('[data-cart-remove]');
    const target = buttons[done.index] ?? buttons[done.index - 1] ?? emptyRef.current;
    target?.focus();
    setSpoken(
      cart.itemCount === 0
        ? t('removedEmpty', { item: done.place })
        : t('removed', {
            item: done.place,
            total: money(cart.totalGross, cart.currencies[0] ?? 'EUR'),
          }),
    );
  }, [cart, money, t]);

  const region = (
    <div role="status" className="sr-only" data-testid="cart-announcement">
      {spoken}
    </div>
  );

  if (!cart) {
    return withRegion(
      region,
      <div role="status" className="flex h-40 items-center justify-center text-muted-foreground">
        <Loader2 className="mr-2 size-4 animate-spin" aria-hidden /> {t('loading')}
      </div>,
    );
  }
  if (cart.itemCount === 0) {
    return withRegion(
      region,
      <Card>
        <CardContent className="space-y-4 py-10 text-center">
          <p ref={emptyRef} tabIndex={-1} className="text-muted-foreground outline-hidden">
            {t('empty')}
          </p>
          <Button asChild>
            <Link href="/">{t('browseEvents')}</Link>
          </Button>
        </CardContent>
      </Card>,
    );
  }

  let offset = 0;
  const eventOffsets = cart.events.map((event) => {
    const start = offset;
    offset += event.items.length;
    return start;
  });

  const currency = cart.currencies[0] ?? 'EUR';
  // Ticket share of the discount (the fee share is only known at checkout).
  const ticketDiscount = (discount?.applied ?? []).reduce((s, d) => s + d.amount - d.feeAmount, 0);
  return withRegion(
    region,
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px]">
      <div className="space-y-4">
        {cart.events.map((event, i) => (
          <CartEventCard
            key={event.eventId}
            event={event}
            onChange={refresh}
            onRemove={(index, place) => {
              removal.current = { index: eventOffsets[i]! + index, place };
            }}
          />
        ))}
      </div>
      <aside aria-labelledby="cart-summary-title">
        <Card className="lg:sticky lg:top-20">
          <CardHeader>
            <CardTitle as="h2" id="cart-summary-title">
              {t('summary.title')}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <ReservationInlineNotice className="rounded-md bg-muted px-3 py-2 text-sm" />
            <div className="flex items-center justify-between text-sm">
              <span>{t('summary.tickets', { count: cart.itemCount })}</span>
              <span className="tabular-nums">{money(cart.totalGross, currency)}</span>
            </div>
            <DiscountCodeBox onPreview={setDiscount} />
            {ticketDiscount > 0 && (
              <div
                className="flex items-center justify-between text-sm"
                data-testid="cart-discount"
              >
                <span>{t('summary.discount')}</span>
                <span className="tabular-nums">−{money(ticketDiscount, currency)}</span>
              </div>
            )}
            <div className="flex items-center justify-between border-t pt-3 font-semibold">
              <span>{t('summary.total')}</span>
              <span className="tabular-nums">
                {money(cart.totalGross - ticketDiscount, currency)}
              </span>
            </div>
            <p className="text-xs text-muted-foreground">{t('summary.feesNote')}</p>
            {cart.currencies.length > 1 ? (
              <p className="text-xs text-destructive">{t('summary.mixedCurrencies')}</p>
            ) : (
              <Button asChild size="lg" className="w-full">
                <Link href="/checkout">{t('summary.checkout')}</Link>
              </Button>
            )}
          </CardContent>
        </Card>
      </aside>
    </div>,
  );
}

/** Keeps the live region at the same tree position whatever the cart renders below it. */
function withRegion(region: ReactNode, content: ReactNode) {
  return (
    <>
      {region}
      {content}
    </>
  );
}

function CartEventCard({
  event,
  onChange,
  onRemove,
}: {
  event: CartEventView;
  onChange: () => Promise<unknown>;
  /** An item is about to be removed (index within this event, its place for the announcement). */
  onRemove: (index: number, place: string) => void;
}) {
  const t = useTranslations('cart');
  const money = useMoney();
  const date = useEventDate();
  const types = new Map(event.ticketTypes.map((tt) => [tt.id, tt]));
  const needsProof = event.items.some((i) => types.get(i.ticketTypeId)?.requiresProofAtEntry);
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle as="h2" className="text-lg">
          <Link href={`/events/${event.slug}`} className="hover:underline">
            {event.title}
          </Link>
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          {[date(event.startsAt, event.timeZone), event.venueName].filter(Boolean).join(' · ')}
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        <ul className="divide-y">
          {event.items.map((item, index) => (
            <CartItemRow
              key={item.key}
              event={event}
              item={item}
              onChange={onChange}
              onRemove={(place) => onRemove(index, place)}
            />
          ))}
        </ul>
        {needsProof && (
          <p className="flex items-start gap-2 rounded-md bg-warning-soft p-2 text-xs text-warning">
            <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {t('proofNote')}
          </p>
        )}
        <div className="flex items-center justify-between pt-1 text-sm">
          <Link href={`/events/${event.slug}`} className="text-muted-foreground hover:underline">
            {t('editSeats')}
          </Link>
          <span className="font-medium tabular-nums">
            {money(event.subtotalGross, event.currency)}
          </span>
        </div>
      </CardContent>
    </Card>
  );
}

function CartItemRow({
  event,
  item,
  onChange,
  onRemove,
}: {
  event: CartEventView;
  item: CartItemView;
  onChange: () => Promise<unknown>;
  onRemove: (place: string) => void;
}) {
  const t = useTranslations('cart');
  const tErr = useTranslations('common.errors');
  const money = useMoney();
  const selectId = useId();
  const [pending, setPending] = useState(false);
  const allowed = event.ticketTypes.filter((tt) => item.allowedTicketTypeIds.includes(tt.id));
  const current = event.ticketTypes.find((tt) => tt.id === item.ticketTypeId);

  const run = async (fn: () => Promise<unknown>) => {
    setPending(true);
    try {
      await fn();
      await onChange();
    } catch (err) {
      toast.error(errorMessage(tErr, err));
    } finally {
      setPending(false);
    }
  };

  const place =
    item.kind === 'SEAT'
      ? [
          item.sectionLabel,
          item.rowLabel ? t('row', { label: item.rowLabel }) : null,
          t('seat', { label: item.seatLabel ?? '' }),
        ]
          .filter(Boolean)
          .join(' · ')
      : [item.sectionLabel, t(event.admission ? 'admission' : 'standing')]
          .filter(Boolean)
          .join(' · ');

  return (
    <li className="flex flex-wrap items-center gap-3 py-3">
      <span
        className="inline-block size-3 shrink-0 rounded-full"
        style={{ background: item.categoryColor }}
      />
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">{place}</div>
        <div className="text-xs text-muted-foreground">{item.categoryName}</div>
      </div>
      {/* Native select: the chosen tariff and price are part of its accessible value, phones get
          their own picker. Named per item ("Tariff for Stalls · Row A · Seat 5"); an attribute,
          so the place is not repeated as page text. */}
      <select
        id={selectId}
        aria-label={t('tariffFor', { item: place })}
        className={SELECT_CLASS}
        value={item.ticketTypeId}
        disabled={pending || allowed.length < 2}
        onChange={(e) => {
          const ticketTypeId = e.target.value;
          void run(() =>
            apiFetch('/api/cart/tariff', {
              method: 'PATCH',
              json: { eventId: event.eventId, itemKey: item.key, ticketTypeId },
            }),
          );
        }}
      >
        {allowed.map((tt) => (
          <option key={tt.id} value={tt.id}>
            {tt.name} · {money(tt.prices[item.categoryId] ?? 0, event.currency)}
          </option>
        ))}
      </select>
      {current?.requiresProofAtEntry && <Badge variant="outline">{t('proofBadge')}</Badge>}
      <span className="w-20 text-right text-sm tabular-nums">
        {money(item.priceGross, event.currency)}
      </span>
      <Button
        size="icon"
        variant="ghost"
        data-cart-remove
        aria-label={t('removeItem', { item: place })}
        aria-disabled={pending || undefined}
        onClick={() => {
          if (pending) return;
          void run(async () => {
            await apiFetch('/api/cart/items', {
              method: 'DELETE',
              json: { eventId: event.eventId, itemKey: item.key },
            });
            // Only a successful removal moves focus / announces (the refresh follows).
            onRemove(place);
          });
        }}
      >
        <Trash2 className="size-4" aria-hidden />
      </Button>
    </li>
  );
}
