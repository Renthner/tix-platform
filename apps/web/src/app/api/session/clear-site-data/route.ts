import { NextResponse } from 'next/server';
import { CLEAR_SITE_DATA_COOKIE, CLEAR_SITE_DATA_VALUE } from '@/lib/clear-site-data';
import { apiError, assertSameOrigin } from '@/server/http';

export const dynamic = 'force-dynamic';

/**
 * POST – answers with `Clear-Site-Data` when the sign-out flag cookie is present and removes the
 * flag (see `lib/clear-site-data.ts` for the chosen directives). Same-origin only, so another
 * site cannot make the browser drop its cache; without the flag it is a no-op. Touches neither
 * the database nor Redis, so it also works during maintenance.
 */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
  } catch {
    return apiError('CSRF_REJECTED', 'Cross-site request rejected', 403);
  }
  const flagged = request.headers
    .get('cookie')
    ?.split(';')
    .some((part) => part.trim().startsWith(`${CLEAR_SITE_DATA_COOKIE}=`));
  const res = new NextResponse(null, { status: 204, headers: { 'cache-control': 'no-store' } });
  if (flagged) {
    res.headers.set('Clear-Site-Data', CLEAR_SITE_DATA_VALUE);
    res.cookies.delete(CLEAR_SITE_DATA_COOKIE);
  }
  return res;
}
