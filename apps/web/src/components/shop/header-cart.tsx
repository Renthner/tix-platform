'use client';

import { ShoppingCart, Timer } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Link } from '@/i18n/navigation';
import { formatCountdown } from '@/lib/format';
import { cn } from '@/lib/utils';
import { headerLinkClass } from './header-styles';
import { useCart } from './cart-context';

export function CartCountdown({ expiresAt, className }: { expiresAt: number; className?: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const remaining = expiresAt - now;
  return (
    <span
      className={cn(
        'tabular-nums',
        remaining < 60_000 && 'font-semibold text-destructive',
        className,
      )}
      aria-live="off"
    >
      {formatCountdown(remaining)}
    </span>
  );
}

/**
 * Cart link with item count and the visible reservation countdown. The ticking countdown is hidden
 * from assistive technology; the link's name is a static sentence ("Cart, 2 tickets, reserved until
 * 14:32") that only changes with the cart.
 */
export function HeaderCart() {
  const t = useTranslations('cart');
  const locale = useLocale();
  const { cart } = useCart();
  const count = cart?.itemCount ?? 0;
  const expiresAt = count > 0 ? (cart?.expiresAt ?? null) : null;
  const until =
    expiresAt !== null
      ? new Date(expiresAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
      : null;
  return (
    <Link href="/cart" className={cn(headerLinkClass, 'gap-1.5 px-2 lg:px-3')}>
      <ShoppingCart className="size-4" aria-hidden />
      <span className="sr-only">
        {count > 0 ? t('headerLabel', { count, until: until ?? '' }) : t('title')}
      </span>
      <span className="max-lg:hidden" aria-hidden>
        {t('title')}
      </span>
      {count > 0 && <Badge aria-hidden>{count}</Badge>}
      {expiresAt !== null && (
        <span className="flex items-center gap-1 text-xs text-muted-foreground" aria-hidden>
          <Timer className="size-3.5" />
          <span className="max-xl:hidden">{t('summary.reservedFor')}</span>
          <CartCountdown expiresAt={expiresAt} />
        </span>
      )}
    </Link>
  );
}
