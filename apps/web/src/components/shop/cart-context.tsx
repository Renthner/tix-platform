'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { CartView } from '@tix/core';
import { useLocale } from 'next-intl';
import { apiFetch, errorCode, errorValues } from '@/lib/api';

/** The reservation ran out while the visitor was on the page (seats are released). */
export interface CartExpiry {
  /** Slug of the last event in the cart (link back to it), null when unknown. */
  eventSlug: string | null;
}

/** Result of the last "keep my seats" request (shown by the reservation notices). */
export type KeepResult =
  /** `extended: false`: the reservation already runs as long as it can (nothing gained). */
  | { status: 'kept'; expiresAt: number; extended: boolean; at: number }
  /**
   * `forExpiresAt`: the cart expiry the failed request tried to extend (ties it to a warning);
   * `values`: error details for the message (e.g. `event` of PASS_REQUIRED).
   */
  | {
      status: 'error';
      code: string;
      values: Record<string, string | number>;
      at: number;
      forExpiresAt: number | null;
    };

interface CartContextValue {
  cart: CartView | null;
  /** Re-fetches the cart (after locking/releasing seats or changing tariffs). */
  refresh: () => Promise<CartView | null>;
  /** Set when the cart timer ran out with items in the cart; stays until dismissed. */
  expired: CartExpiry | null;
  dismissExpired: () => void;
  /** "Keep my seats": restarts the reservation timer of the whole cart (server-capped). */
  keep: () => Promise<void>;
  keeping: boolean;
  keepResult: KeepResult | null;
}

/**
 * Whether "keep my seats" can still help: items in the cart, the checkout extension is not armed
 * and the maximum cart lifetime (if any) leaves more than the 30 seconds the server requires and
 * ends after the current expiry.
 */
export function canKeepCart(cart: CartView | null, now = Date.now()): boolean {
  if (!cart?.itemCount || !cart.expiresAt || cart.graceActive) return false;
  if (cart.lifetimeEndsAt === null) return true;
  return cart.lifetimeEndsAt - now > 30_000 && cart.lifetimeEndsAt > cart.expiresAt + 1_000;
}

/**
 * "Keep my seats" was just answered with `extended: false` for the running expiry: the reservation
 * already lasts as long as it can, so the button is replaced by a neutral note.
 */
export function keepExhausted(cart: CartView | null, keepResult: KeepResult | null): boolean {
  return (
    keepResult?.status === 'kept' &&
    !keepResult.extended &&
    !!cart?.itemCount &&
    keepResult.expiresAt === cart.expiresAt
  );
}

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const [cart, setCart] = useState<CartView | null>(null);
  const [expired, setExpired] = useState<CartExpiry | null>(null);
  const locale = useLocale();
  const lastEventSlug = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const next = await apiFetch<CartView>(`/api/cart?locale=${locale}`);
      if (next.events.length > 0) lastEventSlug.current = next.events.at(-1)?.slug ?? null;
      setCart(next);
      // Items in the cart again: an older expiry notice is obsolete.
      if (next.itemCount > 0) setExpired(null);
      return next;
    } catch {
      return null;
    }
  }, [locale]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Restored from the back/forward cache: the cart may have changed (other tab, expiry) meanwhile.
  useEffect(() => {
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) void refresh();
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, [refresh]);

  // Drop the cart locally once it expired (server cleans up on next access).
  useEffect(() => {
    if (!cart?.expiresAt) return;
    const hadItems = cart.itemCount > 0;
    const timeout = setTimeout(
      () => {
        void refresh().then((next) => {
          // Still reserved (e.g. extended for the checkout meanwhile): no notice.
          if (hadItems && next && next.itemCount === 0) {
            setExpired({ eventSlug: lastEventSlug.current });
          }
        });
      },
      Math.max(0, cart.expiresAt - Date.now()) + 500,
    );
    return () => clearTimeout(timeout);
  }, [cart?.expiresAt, cart?.itemCount, refresh]);

  const dismissExpired = useCallback(() => setExpired(null), []);

  const [keeping, setKeeping] = useState(false);
  const [keepResult, setKeepResult] = useState<KeepResult | null>(null);
  const keepBusy = useRef(false);
  const expiresAtRef = useRef<number | null>(null);
  expiresAtRef.current = cart?.expiresAt ?? null;
  const keep = useCallback(async () => {
    if (keepBusy.current) return;
    keepBusy.current = true;
    const forExpiresAt = expiresAtRef.current;
    setKeeping(true);
    try {
      const result = await apiFetch<{ expiresAt: number; extended: boolean }>(
        `/api/cart/keep?locale=${locale}`,
        { method: 'POST', json: {} },
      );
      setKeepResult({
        status: 'kept',
        expiresAt: result.expiresAt,
        extended: result.extended,
        at: Date.now(),
      });
    } catch (err) {
      setKeepResult({
        status: 'error',
        code: errorCode(err),
        values: errorValues(err),
        at: Date.now(),
        forExpiresAt,
      });
    } finally {
      await refresh();
      keepBusy.current = false;
      setKeeping(false);
    }
  }, [refresh, locale]);

  const value = useMemo(
    () => ({ cart, refresh, expired, dismissExpired, keep, keeping, keepResult }),
    [cart, refresh, expired, dismissExpired, keep, keeping, keepResult],
  );
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside <CartProvider>');
  return ctx;
}
