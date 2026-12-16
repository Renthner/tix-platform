import { customerAccountsEnabled } from '@tix/core';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { ExtendMessages } from '@/i18n/extend-messages';
import { resolveLocale } from '@/i18n/locale';
import { pickMessages } from '@/i18n/messages';
import { getCore } from '@/server/core';

/**
 * Customer account area – unavailable (404) while accounts are disabled in the admin. Adds the
 * checkout / account texts to the shop's client messages.
 */
export default async function AccountLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  await resolveLocale(params);
  if (!(await customerAccountsEnabled(getCore()))) notFound();
  return (
    <ExtendMessages messages={await pickMessages(['checkout', 'account', 'discount'])}>
      {children}
    </ExtendMessages>
  );
}
