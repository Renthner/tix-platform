'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { CLEAR_SITE_DATA_COOKIE, CLEAR_SITE_DATA_PATH } from '@/lib/clear-site-data';

/**
 * Asks the server for `Clear-Site-Data` once after a sign-out (flag cookie set by the sign-out
 * action, see `lib/clear-site-data.ts`). Checked on every route change because the root layout
 * stays mounted across the client-side redirect that follows a sign-out. Renders nothing.
 */
export function ClearSiteDataTrigger() {
  const pathname = usePathname();
  useEffect(() => {
    const flagged = document.cookie
      .split(';')
      .some((part) => part.trim().startsWith(`${CLEAR_SITE_DATA_COOKIE}=`));
    if (!flagged) return;
    void fetch(CLEAR_SITE_DATA_PATH, {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
    }).catch(() => undefined);
  }, [pathname]);
  return null;
}
