import {
  DomainError,
  canAccessEventShop,
  cartEventIds,
  getEventCached,
  getSetting,
  keepCartReservation,
  renewShopAccess,
} from '@tix/core';
import { NextResponse } from 'next/server';
import { getCore } from '@/server/core';
import {
  assertSameOrigin,
  enforceIpThroughputLimit,
  enforceRateLimit,
  handle,
  localeParam,
} from '@/server/http';
import { readPassToken, readSessionId } from '@/server/session';
import { respondWithDecision } from '@/server/shop';
import { getShopActor } from '@/server/shop-actor';

export const dynamic = 'force-dynamic';

/**
 * POST – "Keep my seats": restarts the reservation timer of the whole cart like adding a seat does
 * (capped by the maximum cart lifetime, refused in its last 30 seconds and while the checkout grace
 * extension is active). Adding seats requires the shop pass of the event, so keeping them does too.
 * An expired pass is re-issued transparently where no shopping window applies (queue off, VIP-only,
 * bypass code, super-admin); events with a real waiting room answer PASS_REQUIRED naming the event –
 * the shopping window itself is never extended here.
 */
export async function POST(request: Request) {
  return handle(async () => {
    assertSameOrigin(request);
    const core = getCore();
    const sid = await readSessionId();
    if (!sid) throw new DomainError('CART_EXPIRED', 'The reservation has already ended', 409);
    const { seatRequestsPerIpPerMinute } = await getSetting(core, 'checkout');
    await Promise.all([
      enforceRateLimit('shop-session', sid, 120, 60_000),
      enforceRateLimit('cart-keep', sid, 10, 60_000),
      seatRequestsPerIpPerMinute
        ? enforceIpThroughputLimit('shop-ip', seatRequestsPerIpPerMinute, 60_000)
        : Promise.resolve(),
    ]);
    const actor = await getShopActor();
    for (const eventId of await cartEventIds(core, sid)) {
      const event = await getEventCached(core, eventId);
      if (!canAccessEventShop(event, actor)) {
        throw new DomainError('EVENT_NOT_FOUND', 'Event not found', 404);
      }
      const renewed = await renewShopAccess(
        core,
        event,
        sid,
        await readPassToken(event.id),
        actor,
        localeParam(request),
      );
      // Same cookie as the shop entry (`/api/events/<id>/enter`).
      if (renewed) await respondWithDecision(event.id, renewed);
    }
    const result = await keepCartReservation(core, sid);
    return NextResponse.json(result, { headers: { 'cache-control': 'no-store' } });
  });
}
