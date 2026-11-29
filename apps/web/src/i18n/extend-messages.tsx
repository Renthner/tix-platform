'use client';

import { NextIntlClientProvider, useLocale, useMessages } from 'next-intl';
import { useMemo, type ReactNode } from 'react';

/**
 * Adds message namespaces to the ones of the enclosing client provider (a plain nested
 * `NextIntlClientProvider` would REPLACE them). Lets each layout ship only the namespaces its own
 * client components read: `common` comes once from the root layout, the checkout / account
 * texts only with the routes that use them. Namespaces must not overlap between the levels
 * (shallow merge); `scripts/check-i18n-usage.mjs` checks the coverage.
 */
export function ExtendMessages({
  messages,
  children,
}: {
  messages: Record<string, unknown>;
  children: ReactNode;
}) {
  const locale = useLocale();
  const parent = useMessages() as Record<string, unknown>;
  const merged = useMemo(() => ({ ...parent, ...messages }), [parent, messages]);
  return (
    <NextIntlClientProvider locale={locale} messages={merged}>
      {children}
    </NextIntlClientProvider>
  );
}
