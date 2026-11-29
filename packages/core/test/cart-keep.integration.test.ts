/**
 * "Keep my seats" (`keepCartReservation`) against real PostgreSQL + Redis: restarts the reservation
 * timer of the whole cart like adding a seat - seat locks, their expiry index and standing-area holds
 * move together, capped by the maximum cart lifetime, refused in its last 30 seconds, refused while
 * the checkout grace extension is armed, and never revives an expired cart.
 */
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import {
  createDb,
  events,
  loadRootEnv,
  priceCategories,
  priceCategoryTicketTypes,
  queueConfigs,
  seatMaps,
  taxRates,
  ticketTypes,
  venues,
  type DbHandle,
} from '@tix/db';
import { runMigrations } from '@tix/db/migrate';
import type { SeatMapDocumentInput } from '@tix/shared';
import { createSecretBox, generateKeyRingEntry, parseKeyRing } from '@tix/shared/server';
import { Redis } from 'ioredis';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  addSeats,
  afterSeatMapSaved,
  createCoreContext,
  enterShop,
  extendCartForCheckout,
  getCart,
  getEventById,
  keepCartReservation,
  renewShopAccess,
  saveSeatMapDocument,
  setGeneralAdmission,
  saveSetting,
  type CoreContext,
  type EventRow,
  type JobQueues,
  verifyPass,
} from '../src';

loadRootEnv();
const adminUrl = process.env.TEST_DATABASE_URL;
const redisUrl = process.env.TEST_REDIS_URL;
const uuid = () => randomUUID();

describe.skipIf(!adminUrl || !redisUrl)('keep my seats (integration)', () => {
  const dbName = `tix_cartkeep_${Date.now()}_${uuid().slice(0, 6)}`;
  let admin: pg.Client;
  let handle: DbHandle;
  let redis: Redis;
  let ctx: CoreContext;
  let event: EventRow;
  let seatIds: string[] = [];
  let standingId = '';
  const jobs = { add: vi.fn(async () => undefined), close: async () => {} };
  const sid = () => `l${uuid().slice(0, 8)}`;
  const cartHash = (session: string) => ctx.keys.cart(session);
  const setLifetime = (minutes: number | null) =>
    saveSetting(ctx, 'checkout', { maxCartLifetimeMinutes: minutes }, null);

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: adminUrl });
    await admin.connect();
    await admin.query(`CREATE DATABASE "${dbName}"`);
    const url = new URL(adminUrl!);
    url.pathname = `/${dbName}`;
    await runMigrations({
      connectionString: url.toString(),
      migrationsFolder: resolve(import.meta.dirname, '../../db/migrations'),
      log: () => {},
    });
    handle = createDb({ connectionString: url.toString(), poolMax: 10 });
    redis = new Redis(redisUrl!, { enableAutoPipelining: true });
    ctx = createCoreContext({
      db: handle.db,
      redis,
      publisher: redis,
      keyPrefix: `t${uuid().slice(0, 8)}`,
      sessionSecret: 'x'.repeat(48),
      appUrl: 'https://shop.example.org/',
      secrets: createSecretBox(parseKeyRing(generateKeyRingEntry())),
      jobs: jobs as unknown as JobQueues,
    });

    const show = await createShow({});
    event = show.event;
    seatIds = show.seatIds;
    standingId = show.standingId;
  });

  /** Published event with one row of 10 seats and a standing area (50 spots), own venue and map. */
  async function createShow(overrides: {
    title?: string;
    cartLockTtlSeconds?: number;
    paymentGraceSeconds?: number;
  }): Promise<{ event: EventRow; seatIds: string[]; standingId: string }> {
    const [venue] = await handle.db
      .insert(venues)
      .values({ name: 'Hall', slug: `hall-${uuid().slice(0, 6)}`, timeZone: 'Europe/Berlin' })
      .returning();
    const [map] = await handle.db
      .insert(seatMaps)
      .values({
        venueId: venue!.id,
        kind: 'EVENT',
        name: 'Hall',
        canvasWidth: 800,
        canvasHeight: 600,
      })
      .returning();
    const [tax] = await handle.db
      .insert(taxRates)
      .values({ name: `vat-${uuid().slice(0, 6)}`, rateBasisPoints: 1900 })
      .returning();
    const [ev] = await handle.db
      .insert(events)
      .values({
        venueId: venue!.id,
        seatMapId: map!.id,
        slug: `show-${uuid().slice(0, 6)}`,
        title: overrides.title ?? 'Show',
        status: 'PUBLISHED',
        startsAt: new Date(Date.now() + 30 * 86_400_000),
        timeZone: 'Europe/Berlin',
        currency: 'EUR',
        taxRateId: tax!.id,
        orphanSeatRuleEnabled: false,
        maxTicketsPerOrder: 10,
        cartLockTtlSeconds: overrides.cartLockTtlSeconds ?? null,
        paymentGraceSeconds: overrides.paymentGraceSeconds ?? null,
      })
      .returning();
    const [category] = await handle.db
      .insert(priceCategories)
      .values({ eventId: ev!.id, name: 'Cat 1', color: '#336699', basePrice: 3000 })
      .returning();
    const [normal] = await handle.db
      .insert(ticketTypes)
      .values({ eventId: ev!.id, name: 'Normal', isDefault: true })
      .returning();
    await handle.db
      .insert(priceCategoryTicketTypes)
      .values({ priceCategoryId: category!.id, ticketTypeId: normal!.id });

    const sectionId = uuid();
    const rowId = uuid();
    const standing = uuid();
    const doc: SeatMapDocumentInput = {
      version: 1,
      name: 'Hall',
      canvasWidth: 800,
      canvasHeight: 600,
      sections: [
        {
          id: sectionId,
          type: 'SEATED',
          name: 'Stalls',
          ticketLabel: 'Stalls',
          geometry: { type: 'rect', x: 0, y: 0, width: 400, height: 100 },
        },
        {
          id: standing,
          type: 'STANDING',
          name: 'Floor',
          ticketLabel: 'Floor',
          capacity: 50,
          priceCategoryId: category!.id,
          geometry: { type: 'rect', x: 0, y: 200, width: 400, height: 100 },
        },
      ],
      rows: [
        {
          id: rowId,
          sectionId,
          label: 'A',
          sortOrder: 1,
          geometry: {
            curve: { type: 'straight', start: { x: 20, y: 20 }, end: { x: 300, y: 20 } },
            seatSpacing: 30,
          },
        },
      ],
      seats: Array.from({ length: 10 }, (_, i) => ({
        id: uuid(),
        sectionId,
        rowId,
        label: String(i + 1),
        position: i + 1,
        x: 20 + i * 30,
        y: 20,
        priceCategoryId: category!.id,
      })),
    };
    const saved = await saveSeatMapDocument(handle.db, map!.id, doc, null);
    expect(saved.ok).toBe(true);
    if (saved.ok) await afterSeatMapSaved(ctx, saved);
    return {
      event: await getEventById(ctx, ev!.id),
      seatIds: doc.seats!.map((s) => s.id!),
      standingId: standing,
    };
  }

  afterAll(async () => {
    await handle?.close();
    if (redis) {
      const keys = await redis.keys(`${ctx.keys.prefix}:*`);
      if (keys.length) await redis.del(...keys);
      await redis.quit();
    }
    if (admin) {
      await admin.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
      await admin.end();
    }
  });

  /** Expiry of everything the session holds: cart hash, seat lock (key + index) and GA hold. */
  async function expiries(session: string, seatId: string) {
    const [cartExp, lockAt, lockIndex, gaIndex] = await Promise.all([
      redis.hget(cartHash(session), 'exp'),
      redis.pexpiretime(ctx.keys.seatLock(event.id, seatId)),
      redis.zscore(ctx.keys.seatLockExpiries(event.id), seatId),
      redis.zscore(ctx.keys.generalAdmissionExpiries(event.id), session),
    ]);
    return {
      cart: Number(cartExp),
      lock: Number(lockAt),
      lockIndex: Number(lockIndex),
      ga: gaIndex === null ? null : Number(gaIndex),
    };
  }

  /** Pretends the cart was filled `ms` ago (timer and lifetime start move back together). */
  async function age(session: string, seatId: string, ms: number, ev: EventRow = event) {
    const exp = Number(await redis.hget(cartHash(session), 'exp')) - ms;
    await redis.hset(cartHash(session), 'exp', String(exp));
    const first = await redis.hget(cartHash(session), 'first');
    if (first) await redis.hset(cartHash(session), 'first', String(Number(first) - ms));
    await ctx.seats.extendCart(ev.id, session, exp);
    return exp;
  }

  it('restarts the timer of seats and standing spots together (no lifetime limit)', async () => {
    await setLifetime(null);
    const session = sid();
    await enterShop(ctx, event, session);
    await addSeats(ctx, session, event, [seatIds[0]!]);
    await setGeneralAdmission(ctx, session, event, standingId, 2);
    const aged = await age(session, seatIds[0]!, 240_000);
    expect(await expiries(session, seatIds[0]!)).toEqual({
      cart: aged,
      lock: aged,
      lockIndex: aged,
      ga: aged,
    });
    const changedBefore = await redis.hget(cartHash(session), 'changed');

    const t0 = Date.now();
    const result = await keepCartReservation(ctx, session);
    expect(result.extended).toBe(true);
    // Same reservation time as adding a seat (default 10 minutes).
    expect(result.expiresAt).toBeGreaterThanOrEqual(t0 + 600_000);
    expect(result.expiresAt).toBeLessThan(t0 + 605_000);
    expect(await expiries(session, seatIds[0]!)).toEqual({
      cart: result.expiresAt,
      lock: result.expiresAt,
      lockIndex: result.expiresAt,
      ga: result.expiresAt,
    });
    const cart = await getCart(ctx, session);
    expect(cart.expiresAt).toBe(result.expiresAt);
    expect(cart.itemCount).toBe(3);
    // Keeping is not adding: the cart is not marked as changed and the grace is not touched.
    expect(await redis.hget(cartHash(session), 'changed')).toBe(changedBefore);
    expect(await redis.hexists(cartHash(session), 'grace')).toBe(0);
  });

  it('caps the restart at the maximum cart lifetime', async () => {
    await setLifetime(5);
    const session = sid();
    await enterShop(ctx, event, session);
    const t0 = Date.now();
    await addSeats(ctx, session, event, [seatIds[1]!]);
    const cart = await getCart(ctx, session);
    const capped = cart.expiresAt!;
    expect(cart.lifetimeEndsAt).toBe(capped);
    expect(cart.graceActive).toBe(false);
    // Already at the cap: nothing to gain, nothing changes.
    expect(await keepCartReservation(ctx, session)).toEqual({ expiresAt: capped, extended: false });

    // Two minutes later (timer and lifetime both moved back): the restart ends at the lifetime end.
    await age(session, seatIds[1]!, 120_000);
    await redis.hset(cartHash(session), 'exp', String(capped - 200_000));
    await ctx.seats.extendCart(event.id, session, capped - 200_000);
    const result = await keepCartReservation(ctx, session);
    expect(result.extended).toBe(true);
    expect(result.expiresAt).toBe(capped - 120_000);
    expect(result.expiresAt).toBeGreaterThanOrEqual(t0 + 180_000);
    const after = await expiries(session, seatIds[1]!);
    expect(after.lock).toBe(result.expiresAt);
    expect(after.lockIndex).toBe(result.expiresAt);
    await setLifetime(null);
  });

  it('is refused in the last 30 seconds of the cart lifetime and leaves the timer untouched', async () => {
    await setLifetime(5);
    const session = sid();
    await enterShop(ctx, event, session);
    await addSeats(ctx, session, event, [seatIds[2]!]);
    await redis.hset(cartHash(session), 'first', String(Date.now() - 5 * 60_000 + 10_000));
    const before = await expiries(session, seatIds[2]!);
    await expect(keepCartReservation(ctx, session)).rejects.toMatchObject({
      code: 'CART_LIFETIME_REACHED',
    });
    expect(await expiries(session, seatIds[2]!)).toEqual(before);
    await setLifetime(null);
  });

  it('is refused while the checkout grace extension is armed (nothing changes)', async () => {
    await setLifetime(null);
    const session = sid();
    await enterShop(ctx, event, session);
    await addSeats(ctx, session, event, [seatIds[3]!]);
    const extended = await extendCartForCheckout(ctx, session);
    expect((await getCart(ctx, session)).graceActive).toBe(true);
    const before = await expiries(session, seatIds[3]!);
    expect(before.cart).toBe(extended);
    await expect(keepCartReservation(ctx, session)).rejects.toMatchObject({
      code: 'CART_IN_CHECKOUT',
    });
    expect(await expiries(session, seatIds[3]!)).toEqual(before);
    expect(await redis.hget(cartHash(session), 'grace')).toBe('1');
  });

  it('does not revive an expired or empty cart', async () => {
    await setLifetime(5);
    const session = sid();
    await expect(keepCartReservation(ctx, session)).rejects.toMatchObject({ code: 'CART_EXPIRED' });
    expect(await redis.exists(cartHash(session))).toBe(0);

    await enterShop(ctx, event, session);
    await addSeats(ctx, session, event, [seatIds[4]!]);
    await redis.hset(cartHash(session), 'exp', String(Date.now() - 5_000));
    const hashBefore = await redis.hgetall(cartHash(session));
    await expect(keepCartReservation(ctx, session)).rejects.toMatchObject({ code: 'CART_EXPIRED' });
    // No new lifetime, no new expiry: the expired cart stays as it was for the normal cleanup.
    expect(await redis.hgetall(cartHash(session))).toEqual(hashBefore);
    await setLifetime(null);
  });

  it('never shortens a longer running timer', async () => {
    await setLifetime(null);
    const session = sid();
    await enterShop(ctx, event, session);
    await addSeats(ctx, session, event, [seatIds[5]!]);
    const later = Date.now() + 20 * 60_000;
    await redis.hset(cartHash(session), 'exp', String(later));
    await ctx.seats.extendCart(event.id, session, later);
    expect(await keepCartReservation(ctx, session)).toEqual({ expiresAt: later, extended: false });
    expect((await expiries(session, seatIds[5]!)).lock).toBe(later);
  });

  /** Seat lock (key + index) and standing hold of each event all end exactly at the cart expiry. */
  async function expectConverged(
    session: string,
    held: { event: EventRow; seatIds: string[]; ga: boolean }[],
  ): Promise<number> {
    const cart = Number(await redis.hget(cartHash(session), 'exp'));
    for (const h of held) {
      for (const seatId of h.seatIds) {
        expect(await redis.pexpiretime(ctx.keys.seatLock(h.event.id, seatId))).toBe(cart);
        expect(Number(await redis.zscore(ctx.keys.seatLockExpiries(h.event.id), seatId))).toBe(
          cart,
        );
      }
      const ga = await redis.zscore(ctx.keys.generalAdmissionExpiries(h.event.id), session);
      expect(ga === null ? null : Number(ga)).toBe(h.ga ? cart : null);
    }
    return cart;
  }

  it('keeps working after the checkout entry when no grace period is configured', async () => {
    await setLifetime(null);
    const show = await createShow({ paymentGraceSeconds: 0 });
    const session = sid();
    await enterShop(ctx, show.event, session);
    await addSeats(ctx, session, show.event, [show.seatIds[0]!]);
    const before = Number(await redis.hget(cartHash(session), 'exp'));
    // Nothing to extend: the expiry stays and the grace flag is NOT armed.
    expect(await extendCartForCheckout(ctx, session)).toBe(before);
    expect(await redis.hexists(cartHash(session), 'grace')).toBe(0);
    expect((await getCart(ctx, session)).graceActive).toBe(false);

    await age(session, show.seatIds[0]!, 240_000, show.event);
    const result = await keepCartReservation(ctx, session);
    expect(result.extended).toBe(true);
    expect(
      await expectConverged(session, [{ ...show, seatIds: [show.seatIds[0]!], ga: false }]),
    ).toBe(result.expiresAt);
  });

  it('keep racing the checkout grace: locks always end at the cart expiry', async () => {
    await setLifetime(null);
    const show = await createShow({});
    for (let i = 0; i < 5; i += 1) {
      const session = sid();
      await enterShop(ctx, show.event, session);
      await addSeats(ctx, session, show.event, [show.seatIds[i]!]);
      await setGeneralAdmission(ctx, session, show.event, show.standingId, 1);
      await age(session, show.seatIds[i]!, 240_000, show.event);
      const [kept, graced] = await Promise.all([
        keepCartReservation(ctx, session).catch((err: unknown) => err),
        extendCartForCheckout(ctx, session),
      ]);
      // Either order is fine (keep may be refused once the grace is armed) – the result must not
      // leave any lock or hold behind the cart expiry.
      if (!(kept instanceof Error)) expect(kept).toHaveProperty('expiresAt');
      else expect(kept).toMatchObject({ code: 'CART_IN_CHECKOUT' });
      const cart = await expectConverged(session, [
        { ...show, seatIds: [show.seatIds[i]!], ga: true },
      ]);
      expect(cart).toBeGreaterThanOrEqual(graced!);
      expect(await redis.hget(cartHash(session), 'grace')).toBe('1');
    }
  });

  it('multi-event cart with different lock TTLs: all locks follow the cart after keep and add', async () => {
    await setLifetime(null);
    const long = await createShow({ title: 'Long', cartLockTtlSeconds: 600 });
    const short = await createShow({ title: 'Short', cartLockTtlSeconds: 300 });
    const session = sid();
    await enterShop(ctx, long.event, session);
    await enterShop(ctx, short.event, session);
    await addSeats(ctx, session, long.event, [long.seatIds[0]!]);
    await addSeats(ctx, session, short.event, [short.seatIds[0]!]);
    await setGeneralAdmission(ctx, session, short.event, short.standingId, 1);
    let withSecond = false;
    const held = () => [
      { ...long, seatIds: [long.seatIds[0]!], ga: false },
      { ...short, seatIds: withSecond ? short.seatIds.slice(0, 2) : [short.seatIds[0]!], ga: true },
    ];
    const afterAdds = await expectConverged(session, held());
    // Adding the short-TTL event after the long one never shrinks the cart timer.
    expect(afterAdds).toBeGreaterThanOrEqual(Date.now() + 590_000);

    // Pretend 4 minutes passed for everything.
    const aged = afterAdds - 240_000;
    await redis.hset(cartHash(session), 'exp', String(aged));
    await ctx.seats.extendCart(long.event.id, session, aged);
    await ctx.seats.extendCart(short.event.id, session, aged);
    expect(await expectConverged(session, held())).toBe(aged);

    const t0 = Date.now();
    const kept = await keepCartReservation(ctx, session);
    expect(kept.extended).toBe(true);
    // The longest reservation time of the events in the cart.
    expect(kept.expiresAt).toBeGreaterThanOrEqual(t0 + 600_000);
    expect(await expectConverged(session, held())).toBe(kept.expiresAt);

    // An add on the short-TTL event keeps the longer running timer and moves nothing backwards.
    await addSeats(ctx, session, short.event, [short.seatIds[1]!]);
    withSecond = true;
    expect(await expectConverged(session, held())).toBe(kept.expiresAt);
  });

  it('re-issues an expired pass for queue-free events; waiting-room events name the event', async () => {
    await setLifetime(null);
    const session = sid();
    await enterShop(ctx, event, session);
    await addSeats(ctx, session, event, [seatIds[6]!]);
    // Pass cookie expired / missing: queue OFF → a new pass, no queueing.
    const renewed = await renewShopAccess(ctx, event, session, undefined);
    expect(renewed?.status).toBe('GRANTED');
    expect(await verifyPass(ctx, event.id, session, renewed!.passToken)).not.toBeNull();
    // A valid pass is left alone.
    expect(await renewShopAccess(ctx, event, session, renewed!.passToken)).toBeNull();
    expect((await keepCartReservation(ctx, session)).expiresAt).toBeGreaterThan(Date.now());

    const queued = await createShow({ title: 'Queued Show' });
    await handle.db.insert(queueConfigs).values({
      eventId: queued.event.id,
      mode: 'AUTO_THRESHOLD',
      activeSessionThreshold: 100,
      admissionBatchSize: 1,
      admissionIntervalSeconds: 5,
      passTokenTtlSeconds: 600,
    });
    const other = sid();
    await expect(renewShopAccess(ctx, queued.event, other, 'expired')).rejects.toMatchObject({
      code: 'PASS_REQUIRED',
      details: { event: 'Queued Show' },
    });
    // No pass was handed out on the way.
    expect(await ctx.queue.passId(queued.event.id, other)).toBeNull();
  });
});
