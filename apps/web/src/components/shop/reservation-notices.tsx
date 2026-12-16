'use client';

import { Clock, TimerOff, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/navigation';
import { useShoppingWindow } from '@/lib/shopping-window';
import { cn } from '@/lib/utils';
import { canKeepCart, keepExhausted, useCart } from './cart-context';
import { CartCountdown } from './header-cart';

/** Warning this long before the reservation (or the shopping window) ends. */
export const WARN_BEFORE_MS = 120_000;

/** "14:32" in the visitor's language. */
function clockTime(at: number, locale: string): string {
  return new Date(at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
}

/** Re-renders when `at` (epoch ms) is reached; returns whether it has passed. */
function useReached(at: number | null): boolean {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (at === null) return;
    const delay = at - Date.now();
    if (delay <= 0) return;
    const id = setTimeout(() => setTick((n) => n + 1), Math.min(delay + 50, 2_147_000_000));
    return () => clearTimeout(id);
  }, [at]);
  return at !== null && Date.now() >= at;
}

/**
 * "Keep my seats" button with the reason it cannot help (lifetime limit reached / checkout).
 * Errors of the request are shown by the parent.
 */
function KeepSeatsButton({ size = 'sm' }: { size?: 'sm' | 'default' }) {
  const t = useTranslations('cart.expiry');
  const { cart, keep, keeping, keepResult } = useCart();
  if (!cart?.itemCount) return null;
  if (keepExhausted(cart, keepResult)) {
    return (
      <span className="text-xs text-muted-foreground" data-testid="keep-seats-exhausted">
        {t('keptMax')}
      </span>
    );
  }
  if (!canKeepCart(cart)) {
    return cart.graceActive ? null : (
      <span className="text-xs text-muted-foreground">{t('keepLimitReached')}</span>
    );
  }
  return (
    <Button
      type="button"
      size={size}
      data-testid="keep-seats"
      aria-disabled={keeping || undefined}
      className="aria-disabled:opacity-60"
      onClick={() => {
        if (!keeping) void keep();
      }}
    >
      {t('keep')}
    </Button>
  );
}

function keepErrorText(
  t: ReturnType<typeof useTranslations<'cart.expiry'>>,
  tErr: ReturnType<typeof useTranslations<'common.errors'>>,
  code: string,
  values: Record<string, string | number>,
): string {
  if (code === 'PASS_REQUIRED') {
    return values.event !== undefined && values.event !== ''
      ? t('keepPassEndedEvent', { event: String(values.event) })
      : t('keepPassEnded');
  }
  if (code === 'CART_IN_CHECKOUT') return t('keepInCheckout');
  return tErr.has(code as never) ? tErr(code as never, values as never) : tErr('INTERNAL_ERROR');
}

/**
 * Reservation notices for the whole shop (rendered above the page content):
 *  - a warning about two minutes before the cart timer runs out, with "Keep my seats" (restarts
 *    the timer of the whole cart like adding a seat – server-capped by the maximum cart lifetime),
 *  - the same warning before the queue pass (shopping window) of the open event shop ends,
 *  - a persistent notice once the reservation expired (also after a redirect from /cart or
 *    /checkout with `?expired=1`).
 * The live regions stay mounted and are only filled (screen readers skip regions inserted
 * pre-filled); critical notices use role="alert", confirmations role="status".
 */
export function ReservationNotices() {
  const t = useTranslations('cart.expiry');
  const tErr = useTranslations('common.errors');
  const locale = useLocale();
  const { cart, refresh, expired, dismissExpired, keepResult } = useCart();
  const params = useSearchParams();
  const shopWindow = useShoppingWindow();
  const [dismissedRedirect, setDismissedRedirect] = useState(false);
  // The expiry time the warning was confirmed for (the checkout extension moves the expiry).
  const [warnedFor, setWarnedFor] = useState<number | null>(null);
  const [warningDismissed, setWarningDismissed] = useState<number | null>(null);
  const [windowDismissed, setWindowDismissed] = useState<number | null>(null);

  const expiresAt = cart?.itemCount ? cart.expiresAt : null;
  useEffect(() => {
    if (!expiresAt) return;
    const timer = setTimeout(
      () => {
        // Re-check with fresh data: the checkout may have extended the reservation meanwhile.
        void refresh().then((fresh) => {
          if (
            fresh?.itemCount &&
            fresh.expiresAt &&
            fresh.expiresAt - Date.now() <= WARN_BEFORE_MS + 5_000
          )
            setWarnedFor(fresh.expiresAt);
        });
      },
      Math.max(0, expiresAt - Date.now() - WARN_BEFORE_MS),
    );
    return () => clearTimeout(timer);
  }, [expiresAt, refresh]);

  const windowWarnAt = shopWindow ? shopWindow.expiresAt - WARN_BEFORE_MS : null;
  const windowWarned = useReached(windowWarnAt);
  const windowEnded = useReached(shopWindow?.expiresAt ?? null);

  const fromRedirect =
    params.get('expired') === '1' && !dismissedRedirect && cart !== null && cart.itemCount === 0;
  const showExpired = !!expired || fromRedirect;
  const showWarning =
    !showExpired &&
    expiresAt !== null &&
    warnedFor === expiresAt &&
    warningDismissed !== expiresAt &&
    expiresAt > Date.now();
  const showWindow =
    !showExpired &&
    shopWindow !== null &&
    windowWarned &&
    !windowEnded &&
    windowDismissed !== shopWindow.expiresAt;
  // A keep error belongs to the warning it was raised from (same reservation expiry).
  const keepError =
    keepResult?.status === 'error' && showWarning && keepResult.forExpiresAt === expiresAt
      ? keepErrorText(t, tErr, keepResult.code, keepResult.values)
      : null;
  // Confirmation (polite) after a successful "keep my seats" while it is still current.
  const keptUntil =
    keepResult?.status === 'kept' &&
    keepResult.extended &&
    cart?.itemCount &&
    keepResult.expiresAt === cart.expiresAt
      ? keepResult.expiresAt
      : null;
  const exhausted = keepExhausted(cart, keepResult);

  return (
    <div className="mx-auto w-full max-w-7xl px-4" data-testid="reservation-notices">
      <div role="status" className="sr-only">
        {keptUntil !== null && t('kept', { time: clockTime(keptUntil, locale) })}
        {exhausted && t('keptMax')}
      </div>
      <div role="alert" aria-atomic="true">
        {showExpired && (
          <div className="pt-4" data-testid="reservation-expired">
            <Alert variant="destructive">
              <TimerOff className="size-4" />
              <AlertTitle>{t('expiredTitle')}</AlertTitle>
              <AlertDescription className="flex flex-wrap items-center gap-2">
                <span>{t('expiredText')}</span>
                {expired?.eventSlug ? (
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/events/${expired.eventSlug}`}>{t('backToEvent')}</Link>
                  </Button>
                ) : (
                  <Button asChild size="sm" variant="outline">
                    <Link href="/">{t('browseEvents')}</Link>
                  </Button>
                )}
                <Button
                  size="icon"
                  variant="ghost"
                  className="ml-auto size-8"
                  aria-label={t('dismiss')}
                  onClick={() => {
                    dismissExpired();
                    setDismissedRedirect(true);
                  }}
                >
                  <X className="size-4" />
                </Button>
              </AlertDescription>
            </Alert>
          </div>
        )}
        {showWarning && expiresAt !== null && (
          <div className="pt-4" data-testid="reservation-warning">
            <Alert>
              <Clock className="size-4" />
              <AlertTitle>{t('warningTitle')}</AlertTitle>
              <AlertDescription className="flex flex-wrap items-center gap-2">
                <span>
                  {t('warningUntil', { time: clockTime(expiresAt, locale) })}{' '}
                  {cart?.graceActive
                    ? t('warningInCheckout')
                    : exhausted
                      ? null
                      : canKeepCart(cart)
                        ? t('warningKeep')
                        : t('warningText')}
                </span>
                <KeepSeatsButton />
                <Button asChild size="sm" variant="outline">
                  <Link href="/cart">{t('toCart')}</Link>
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="ml-auto size-8"
                  aria-label={t('dismiss')}
                  onClick={() => setWarningDismissed(expiresAt)}
                >
                  <X className="size-4" />
                </Button>
                {keepError && (
                  <span className="w-full text-destructive" data-testid="keep-seats-error">
                    {keepError}
                  </span>
                )}
              </AlertDescription>
            </Alert>
          </div>
        )}
        {showWindow && shopWindow !== null && (
          <div className="pt-4" data-testid="shopping-window-warning">
            <Alert>
              <Clock className="size-4" />
              <AlertTitle>{t('windowTitle')}</AlertTitle>
              <AlertDescription className="flex flex-wrap items-center gap-2">
                <span>{t('windowText', { time: clockTime(shopWindow.expiresAt, locale) })}</span>
                <Button
                  size="icon"
                  variant="ghost"
                  className="ml-auto size-8"
                  aria-label={t('dismiss')}
                  onClick={() => setWindowDismissed(shopWindow.expiresAt)}
                >
                  <X className="size-4" />
                </Button>
              </AlertDescription>
            </Alert>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Compact reservation line repeated next to the submit buttons ("Continue to cart", checkout,
 * cart summary) so the remaining time and "Keep my seats" are in reach at any zoom level. Not a
 * live region – the global notices announce.
 */
export function ReservationInlineNotice({ className }: { className?: string }) {
  const t = useTranslations('cart.expiry');
  const locale = useLocale();
  const { cart } = useCart();
  const shopWindow = useShoppingWindow();
  const expiresAt = cart?.itemCount ? cart.expiresAt : null;
  const warn = useReached(expiresAt === null ? null : expiresAt - WARN_BEFORE_MS);
  if (expiresAt === null && shopWindow === null) return null;
  return (
    <div
      className={cn('space-y-1.5 text-xs text-muted-foreground', className)}
      data-testid="reservation-inline"
    >
      {expiresAt !== null && (
        <p className={cn('flex flex-wrap items-center gap-x-2 gap-y-1', warn && 'text-foreground')}>
          <Clock className="size-3.5" aria-hidden />
          <span>{t('reservedUntil', { time: clockTime(expiresAt, locale) })}</span>
          <span aria-hidden>
            (<CartCountdown expiresAt={expiresAt} />)
          </span>
        </p>
      )}
      {expiresAt !== null && warn && <KeepSeatsButton />}
      {shopWindow !== null && (
        <p data-testid="shopping-window">
          {t('windowEnds', { time: clockTime(shopWindow.expiresAt, locale) })}
        </p>
      )}
    </div>
  );
}
