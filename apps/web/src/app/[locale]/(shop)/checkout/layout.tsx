import type { ReactNode } from 'react';
import { ExtendMessages } from '@/i18n/extend-messages';
import { pickMessages } from '@/i18n/messages';

/** Adds the checkout / account texts to the shop's client messages (only for these routes). */
export default async function CheckoutLayout({ children }: { children: ReactNode }) {
  return (
    <ExtendMessages messages={await pickMessages(['checkout', 'account', 'discount'])}>
      {children}
    </ExtendMessages>
  );
}
