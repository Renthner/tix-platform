import { randomUUID } from 'node:crypto';
import {
  adminPasskeys,
  adminRecoveryCodes,
  adminSessions,
  adminTokens,
  adminUsers,
  customerSessions,
  events,
  orderItems,
  orders,
  seatMapEntrances,
  tickets,
} from '@tix/db';
import { generateToken, hashPassword } from '@tix/shared/server';
import type { AdminRole } from '@tix/shared';
import { and, asc, eq, sql } from 'drizzle-orm';
import { invalidateShopCache } from '../cache/shop-cache';
import { DomainError, type CoreContext } from '../context';
import { generateDemoOrders } from '../demo-orders';
import { uploadMediaAsset } from '../media';
import { createPairingCode, exchangePairingCode } from '../scanner/devices';
import { processScans } from '../scanner/scan';
import { ensureOrderTickets } from '../tickets/issue';
import { renderDemoArtwork, type DemoCoverKey } from './art';
import {
  seedDemoContent,
  spreadDemoOrderHistory,
  type DemoAssets,
  type DemoContentOptions,
} from './lindenhafen';
import { loadDemoModels } from './models';

/**
 * The complete "Lindenhafen Live" demo in one call (image command `tix demo-seed`, the README
 * screenshot tooling, the public demo reset): admin accounts, artwork, settings, venues, seating
 * plan, events, orders over the last weeks, issued tickets, three paired scanner devices and the
 * check-ins of tonight's show.
 *
 * Safety: refuses a database that holds events or orders it did not create (the orders mint GoBD
 * invoices that can never be deleted); a second run on a seeded database does nothing.
 */

/** Marker event: its existence means "the demo is already seeded". */
export const DEMO_MARKER_SLUG = 'starcatchers-1';

export interface DemoAdminAccount {
  email: string;
  password: string;
  displayName: string;
}

export interface DemoSeedOptions extends Partial<DemoContentOptions> {
  demoMode: boolean;
  /** Public demo admin (role EVENT_MANAGER), created or reset to this password. */
  manager?: DemoAdminAccount | null;
  /**
   * Super admin used for the box office sales. Created with a random, never printed password when
   * no active super admin exists (reset it with `create-admin --reset` when you need it).
   */
  ownerEmail?: string;
  /** Random seed of the generated orders (same seed + same day = same orders). */
  seed?: number;
  /** App version reported by the paired demo scanner devices. */
  appVersion?: string;
  log?: (line: string) => void;
}

export interface DemoSeedResult {
  status: 'SEEDED' | 'ALREADY_SEEDED';
  orders: number;
  tickets: number;
  checkIns: number;
}

type PoolQuery = (
  text: string,
  params?: unknown[],
) => Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }>;

const poolOf = (ctx: CoreContext) =>
  (ctx.db as unknown as { $client: { query: PoolQuery } }).$client;

/** 'EMPTY' | 'SEEDED' | 'FOREIGN' (events or orders that are not the demo's). */
export async function demoDatabaseState(ctx: CoreContext): Promise<'EMPTY' | 'SEEDED' | 'FOREIGN'> {
  const [marker] = await ctx.db
    .select({ id: events.id })
    .from(events)
    .where(eq(events.slug, DEMO_MARKER_SLUG))
    .limit(1);
  if (marker) return 'SEEDED';
  const counts = await poolOf(ctx).query(
    `SELECT (SELECT count(*) FROM events)::int AS events, (SELECT count(*) FROM orders)::int AS orders`,
  );
  const row = counts.rows[0] as { events: number; orders: number };
  return row.events === 0 && row.orders === 0 ? 'EMPTY' : 'FOREIGN';
}

/**
 * Creates the admin or resets it completely: password, role, active, unlocked, and everything
 * the old credentials could still use is gone (sessions, links, second factors, recovery codes).
 */
async function upsertAdmin(
  ctx: CoreContext,
  email: string,
  displayName: string,
  password: string,
  roles: AdminRole[],
): Promise<string> {
  const normalized = email.trim().toLowerCase();
  const passwordHash = await hashPassword(password);
  const [existing] = await ctx.db
    .select({ id: adminUsers.id })
    .from(adminUsers)
    .where(sql`lower(${adminUsers.email}) = ${normalized}`);
  if (existing) {
    await ctx.db.transaction(async (tx) => {
      await tx.delete(adminSessions).where(eq(adminSessions.userId, existing.id));
      await tx.delete(customerSessions).where(eq(customerSessions.linkedAdminUserId, existing.id));
      await tx.delete(adminTokens).where(eq(adminTokens.userId, existing.id));
      await tx.delete(adminRecoveryCodes).where(eq(adminRecoveryCodes.userId, existing.id));
      await tx.delete(adminPasskeys).where(eq(adminPasskeys.adminUserId, existing.id));
    });
    await ctx.db
      .update(adminUsers)
      .set({
        passwordHash,
        roles,
        displayName,
        isActive: true,
        failedLoginCount: 0,
        lockedUntil: null,
        totpSecretEncrypted: null,
        totpPendingSecretEncrypted: null,
        totpLastStep: null,
        passwordChangedAt: new Date(),
      })
      .where(eq(adminUsers.id, existing.id));
    return existing.id;
  }
  const [user] = await ctx.db
    .insert(adminUsers)
    .values({ email: normalized, displayName, passwordHash, roles, passwordChangedAt: new Date() })
    .returning({ id: adminUsers.id });
  return user!.id;
}

async function ensureOwner(ctx: CoreContext, email: string): Promise<string> {
  const [owner] = await ctx.db
    .select({ id: adminUsers.id })
    .from(adminUsers)
    .where(and(eq(adminUsers.isActive, true), sql`'SUPER_ADMIN' = ANY(${adminUsers.roles})`))
    .orderBy(asc(adminUsers.createdAt))
    .limit(1);
  if (owner) return owner.id;
  // Random password that nobody knows: the public demo has no super admin login.
  return upsertAdmin(ctx, email, 'Demo owner', generateToken(24), ['SUPER_ADMIN']);
}

async function uploadArtwork(
  ctx: CoreContext,
  userId: string,
): Promise<Omit<DemoAssets, 'hall3d'>> {
  const art = await renderDemoArtwork();
  const upload = async (
    kind: 'LOGO' | 'EVENT_IMAGE',
    bytes: Uint8Array,
    fileName: string,
    altText: string,
  ) => (await uploadMediaAsset(ctx, { kind, bytes, fileName, altText, userId })).id;
  const covers: Record<string, string> = {};
  for (const [key, bytes] of Object.entries(art.covers) as [DemoCoverKey, Uint8Array][]) {
    covers[key] = await upload('EVENT_IMAGE', bytes, `${key}.jpg`, `${key} cover`);
  }
  return {
    logo: await upload('LOGO', art.logo, 'lindenhafen-live-logo.png', 'Lindenhafen Live'),
    favicon: await upload('LOGO', art.favicon, 'lindenhafen-live-icon.png', 'Lindenhafen Live'),
    covers,
  };
}

/**
 * 3D models of the demo hall. `userId` must be a super admin: demo mode blocks uploads of others.
 */
async function uploadModels(ctx: CoreContext, userId: string): Promise<DemoAssets['hall3d']> {
  const { layout, files } = await loadDemoModels();
  const modelIds = new Map<string, string>();
  for (const [fileName, bytes] of files) {
    const asset = await uploadMediaAsset(ctx, {
      kind: 'VENUE_MODEL',
      bytes,
      fileName,
      altText: `Hafenhalle 3D model ${fileName.replace('.glb', '')}`,
      userId,
    });
    modelIds.set(fileName, asset.id);
  }
  return { layout, modelIds };
}

/** Order batches (slug filter, count, seed offset): a mixed batch, then per event. */
const ORDER_BATCHES: [string[] | undefined, number, number][] = [
  [undefined, 90, 0],
  [['starcatchers-1'], 60, 7],
  [['neon-harbour-night'], 25, 8],
  [['starcatchers-1'], 150, 9],
  [['starcatchers-2'], 90, 10],
  [['jazz-on-the-quay'], 70, 11],
  [['captain-gull'], 50, 12],
  [['starcatchers-3'], 60, 13],
];

async function issueTickets(ctx: CoreContext): Promise<number> {
  const paid = await ctx.db.select({ id: orders.id }).from(orders).where(eq(orders.status, 'PAID'));
  let count = 0;
  for (const order of paid) count += (await ensureOrderTickets(ctx, order.id)).length;
  return count;
}

/** Pairs three door devices for tonight's show and checks in about 60 % of its audience. */
async function checkIns(ctx: CoreContext, ownerId: string, appVersion: string): Promise<number> {
  const [event] = await ctx.db
    .select({ id: events.id, seatMapId: events.seatMapId })
    .from(events)
    .where(eq(events.slug, DEMO_MARKER_SLUG));
  if (!event) return 0;
  const entrances = event.seatMapId
    ? await ctx.db
        .select({ id: seatMapEntrances.id, code: seatMapEntrances.code })
        .from(seatMapEntrances)
        .where(eq(seatMapEntrances.seatMapId, event.seatMapId))
    : [];
  const entrance = (code: string) => entrances.find((e) => e.code === code)?.id ?? null;
  const doors: [string, string | null, string][] = [
    ['Door West', entrance('A'), 'Phone 6.1"'],
    ['Door East', entrance('B'), 'Phone 6.1"'],
    ['Box office tablet', null, 'Tablet 11"'],
  ];
  const devices: { id: string; name: string }[] = [];
  for (const [name, entranceId, model] of doors) {
    const code = await createPairingCode(ctx, {
      createdByUserId: ownerId,
      label: name,
      assignments: [{ eventId: event.id, entranceId, allowCheckOut: true }],
    });
    const paired = await exchangePairingCode(ctx, {
      code: code.code,
      deviceName: name,
      platform: 'android',
      appVersion,
      deviceModel: model,
    });
    devices.push({ id: paired.deviceId, name: paired.deviceName });
  }
  const valid = await ctx.db
    .select({ id: tickets.id })
    .from(tickets)
    .innerJoin(orderItems, eq(orderItems.id, tickets.orderItemId))
    .where(and(eq(orderItems.eventId, event.id), eq(tickets.status, 'VALID')))
    .orderBy(asc(tickets.id));
  const share = Math.floor(valid.length * 0.62);
  let scanned = 0;
  const scan = async (
    device: { id: string; name: string },
    ticketId: string,
    action: 'CHECK_IN' | 'CHECK_OUT' = 'CHECK_IN',
  ) => {
    await processScans(
      ctx,
      device,
      [
        {
          clientScanId: randomUUID(),
          eventId: event.id,
          action,
          source: 'MANUAL',
          ticketId,
          scannedAt: new Date().toISOString(),
        },
      ],
      { offline: false },
    );
    scanned += 1;
  };
  for (let i = 0; i < share; i += 1) await scan(devices[i % 3 === 2 ? 1 : 0]!, valid[i]!.id);
  // A few re-entries and a duplicate at the other door make the log realistic.
  if (share > 6) {
    for (let i = 0; i < 3; i += 1) await scan(devices[2]!, valid[i]!.id, 'CHECK_OUT');
    await scan(devices[1]!, valid[5]!.id);
    await scan(devices[0]!, valid[0]!.id);
  }
  return scanned;
}

export async function seedDemo(
  ctx: CoreContext,
  options: DemoSeedOptions,
): Promise<DemoSeedResult> {
  const log = options.log ?? (() => undefined);
  const ownerEmail = (options.ownerEmail ?? 'owner@demo.example.org').trim().toLowerCase();
  if (options.manager && options.manager.email.trim().toLowerCase() === ownerEmail) {
    throw new DomainError(
      'DEMO_ACCOUNTS_CLASH',
      'The public demo admin and the owner (super admin) need different e-mail addresses',
      422,
    );
  }
  const state = await demoDatabaseState(ctx);
  if (state === 'FOREIGN') {
    throw new DomainError(
      'DEMO_DATABASE_NOT_EMPTY',
      'This database already holds events or orders that are not demo data – demo-seed only fills an empty installation',
      409,
    );
  }
  if (options.manager) {
    await upsertAdmin(
      ctx,
      options.manager.email,
      options.manager.displayName,
      options.manager.password,
      ['EVENT_MANAGER'],
    );
    log(`demo admin ${options.manager.email.toLowerCase()} (EVENT_MANAGER) ready`);
  }
  if (state === 'SEEDED') {
    log('demo data exists already – nothing else to do');
    return { status: 'ALREADY_SEEDED', orders: 0, tickets: 0, checkIns: 0 };
  }
  const ownerId = await ensureOwner(ctx, ownerEmail);

  log('artwork');
  const artwork = await uploadArtwork(ctx, ownerId);

  log('3D models');
  const assets: DemoAssets = { ...artwork, hall3d: await uploadModels(ctx, ownerId) };

  log('settings, venues, seating plan, events');
  await seedDemoContent(
    ctx,
    assets,
    {
      demoMode: options.demoMode,
      scannerServerUrl: options.scannerServerUrl ?? ctx.appUrl ?? 'https://demo.example.org',
      updateRepository: options.updateRepository ?? '',
      legalLinks: options.legalLinks,
      legal: options.legal,
    },
    (line) => log(`  ${line}`),
  );

  log('orders');
  const seed = options.seed ?? 20261129;
  let created = 0;
  for (const [slugs, count, offset] of ORDER_BATCHES) {
    const result = await generateDemoOrders(ctx, {
      count,
      eventSlugs: slugs,
      seed: seed + offset,
    });
    created += result.orders.length;
    for (const f of result.failures.slice(0, 3)) log(`  skipped ${f.scenario}: ${f.reason}`);
  }
  log(`  ${created} order(s)`);

  log('tickets');
  const issued = await issueTickets(ctx);
  log(`  ${issued} ticket(s)`);

  log('scanner devices and check-ins');
  const scanned = await checkIns(ctx, ownerId, options.appVersion ?? '1.0.0');
  log(`  ${scanned} scan(s)`);

  log(await spreadDemoOrderHistory(ctx));
  await invalidateShopCache(ctx, 'all');
  return { status: 'SEEDED', orders: created, tickets: issued, checkIns: scanned };
}
