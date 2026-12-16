/**
 * Public demo (`tix demo-seed`, TIX_DEMO_MODE=1) against real PostgreSQL + Redis: the complete
 * Lindenhafen demo in an empty database, the second run (no-op), the refusal of a foreign database,
 * a seed after a reset (fresh database) and the demo-mode guards of the core (no PayPal, upload
 * guard for non-super-admins, no account-wide lock of the public demo admin, mail catcher).
 */
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import {
  adminSessions,
  adminUsers,
  createDb,
  emailMessages,
  svgSymbols,
  events,
  loadRootEnv,
  mediaAssets,
  orders,
  queueConfigs,
  seatMapElements,
  seatMapSections,
  seatMaps,
  checkInLogs,
  scannerDevices,
  tickets,
  type DbHandle,
} from '@tix/db';
import { runMigrations } from '@tix/db/migrate';
import { seedReferenceData } from '@tix/db/seed';
import { createSecretBox, generateKeyRingEntry, parseKeyRing } from '@tix/shared/server';
import { and, eq, sql } from 'drizzle-orm';
import { Redis } from 'ioredis';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  DEMO_LOBBY_SLUG,
  DemoModeError,
  checkAdminPassword,
  createCoreContext,
  createSymbol,
  requestAdminPasswordReset,
  resolveSymbols,
  demoDatabaseState,
  getLegalLinks,
  getPublicSeatMap,
  getSeatMapView3d,
  getSetting,
  isMediaAssetInUse,
  objectStorageFromEnv,
  paymentAvailabilityForEvents,
  seedDemo,
  setDemoModeEnv,
  smtpSender,
  uploadMediaAsset,
  type CoreContext,
  type JobQueues,
} from '../src';
import { accountLock } from '../src/login-lockout';
import { testStorageEnv } from './helpers/storage-env';

loadRootEnv();
const adminUrl = process.env.TEST_DATABASE_URL;
const redisUrl = process.env.TEST_REDIS_URL;

const DEMO_ENV = {
  TIX_DEMO_MODE: '1',
  TIX_DEMO_ADMIN_EMAIL: 'manager@demo.example.org',
  TIX_DEMO_ADMIN_PASSWORD: 'Demo-Password-123',
  TIX_DEMO_SMTP_HOST: 'catcher.invalid',
  TIX_DEMO_SMTP_PORT: '2525',
};

describe.skipIf(!adminUrl || !redisUrl)('public demo seed + demo mode (integration)', () => {
  const created: string[] = [];
  const handles: DbHandle[] = [];
  let admin: pg.Client;
  let redis: Redis;
  const jobs = { add: vi.fn(async () => undefined), close: async () => {} };

  /** A migrated database with the reference data (what `tix serve` creates on first start). */
  async function freshContext(): Promise<CoreContext> {
    const dbName = `tix_demo_seed_${Date.now()}_${randomUUID().slice(0, 6)}`;
    await admin.query(`CREATE DATABASE "${dbName}"`);
    created.push(dbName);
    const url = new URL(adminUrl!);
    url.pathname = `/${dbName}`;
    await runMigrations({
      connectionString: url.toString(),
      migrationsFolder: resolve(import.meta.dirname, '../../db/migrations'),
      log: () => {},
    });
    const handle = createDb({ connectionString: url.toString(), poolMax: 10 });
    handles.push(handle);
    await seedReferenceData(handle.db, () => {});
    return createCoreContext({
      db: handle.db,
      redis,
      publisher: redis,
      keyPrefix: `t${randomUUID().slice(0, 8)}`,
      sessionSecret: 'x'.repeat(48),
      appUrl: 'https://demo.example.org/',
      secrets: createSecretBox(parseKeyRing(generateKeyRingEntry())),
      storage: objectStorageFromEnv(testStorageEnv()),
      jobs: jobs as unknown as JobQueues,
    });
  }

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: adminUrl });
    await admin.connect();
    redis = new Redis(redisUrl!, { enableAutoPipelining: true });
  });

  afterEach(() => setDemoModeEnv(null));

  afterAll(async () => {
    setDemoModeEnv(null);
    for (const h of handles) await h.close().catch(() => undefined);
    for (const name of created) {
      await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => undefined);
    }
    await admin?.end();
    await redis?.quit();
  });

  /** 3D hall on the template and on the plan copy of every seated event; 2D plan unchanged. */
  async function expect3dHall(ctx: CoreContext): Promise<void> {
    const assets = await ctx.db.select().from(mediaAssets);
    const models = assets.filter((a) => a.kind === 'VENUE_MODEL');
    expect(models).toHaveLength(11);
    const assetOf = (file: string) => models.find((a) => a.fileName === file)!.id;
    // Every model counts as "in use" in the media library (hall and chair only via view_3d).
    for (const model of models) {
      expect(await isMediaAssetInUse(ctx, model.id), model.fileName).toBe(true);
    }

    const all = await ctx.db
      .select({
        slug: events.slug,
        mode: events.seatingMode,
        enabled: events.seatView3dEnabled,
        seatMapId: events.seatMapId,
      })
      .from(events);
    for (const event of all) expect(event.enabled, event.slug).toBe(event.mode === 'SEATED');
    const seated = all.filter((e) => e.mode === 'SEATED');
    expect(seated).toHaveLength(6);

    const [template] = await ctx.db
      .select({ id: seatMaps.id })
      .from(seatMaps)
      .where(eq(seatMaps.kind, 'TEMPLATE'));
    for (const mapId of [template!.id, ...seated.map((e) => e.seatMapId!)]) {
      const view = (await getSeatMapView3d(ctx, mapId))!;
      expect(view.modelAssetId).toBe(assetOf('hall.glb'));
      expect(view.seatStyle.chairModelAssetId).toBe(assetOf('chair.glb'));
      // A stage lighting rig (light effects) as a 3D editor prop, and a darker base light.
      expect(view.baseLight).toBe(0.7);
      expect(view.props).toEqual([
        expect.objectContaining({ kind: 'model', assetId: assetOf('stage_lights.glb') }),
      ]);
      const [balcony] = await ctx.db
        .select({ id: seatMapSections.id })
        .from(seatMapSections)
        .where(and(eq(seatMapSections.seatMapId, mapId), eq(seatMapSections.name, 'Balcony')));
      expect(view.planToWorld.sections).toEqual([
        expect.objectContaining({ sectionId: balcony!.id, floorY: 2.7 }),
      ]);
      const elements = await ctx.db
        .select()
        .from(seatMapElements)
        .where(eq(seatMapElements.seatMapId, mapId));
      const objects = elements.filter((e) => e.type === 'PROP_3D');
      expect(objects).toHaveLength(14);
      expect(elements.filter((e) => e.type === 'STAIRS')).toHaveLength(2);
      for (const o of objects) {
        expect(models.map((m) => m.id)).toContain(o.style.prop3d!.modelAssetId);
      }
      // The only new element drawn in the 2D shop plan is the sound desk.
      expect(
        elements
          .filter((e) => (e.type === 'PROP_3D' || e.type === 'STAIRS') && !e.style.hiddenInShop2d)
          .map((e) => e.label),
      ).toEqual(['Sound desk']);
    }

    const [jazz] = await ctx.db.select().from(events).where(eq(events.slug, 'jazz-on-the-quay'));
    const map = await getPublicSeatMap(ctx, jazz!, { fresh: true });
    expect(map.view3d?.modelAssetId).toBe(assetOf('hall.glb'));
  }

  it('seeds the complete demo once, then is a no-op; a reset (fresh database) seeds again', async () => {
    setDemoModeEnv(DEMO_ENV);
    const ctx = await freshContext();
    expect(await demoDatabaseState(ctx)).toBe('EMPTY');
    const manager = {
      email: 'Manager@Demo.example.org',
      password: 'Demo-Password-123',
      displayName: 'Demo Manager',
    };
    const first = await seedDemo(ctx, { demoMode: true, manager, seed: 42 });
    expect(first.status).toBe('SEEDED');
    expect(first.orders).toBeGreaterThan(100);
    expect(first.tickets).toBeGreaterThan(100);
    expect(first.checkIns).toBeGreaterThan(20);

    const slugs = (await ctx.db.select({ slug: events.slug }).from(events)).map((e) => e.slug);
    expect(slugs.sort()).toEqual(
      [
        'captain-gull',
        'jazz-on-the-quay',
        'neon-harbour-night',
        'starcatchers-1',
        'starcatchers-2',
        'starcatchers-3',
        DEMO_LOBBY_SLUG,
      ].sort(),
    );
    // Every event is in the future (tonight's show at the earliest).
    const [past] = await ctx.db
      .select({ n: sql<number>`count(*)::int` })
      .from(events)
      .where(sql`${events.startsAt} < now() - interval '1 hour'`);
    expect(past!.n).toBe(0);
    // The lobby event: sale starts later, pre-registration lobby open now.
    const [lobby] = await ctx.db
      .select({ startsAt: events.publicSaleStartsAt, mode: queueConfigs.mode })
      .from(events)
      .innerJoin(queueConfigs, eq(queueConfigs.eventId, events.id))
      .where(eq(events.slug, DEMO_LOBBY_SLUG));
    expect(lobby!.mode).toBe('SCHEDULED_PRE_REGISTRATION');
    expect(lobby!.startsAt!.getTime()).toBeGreaterThan(Date.now() + 86_400_000);

    // Demo settings: no PayPal, guest checkout only, search engines out, mail catcher shown.
    expect((await getSetting(ctx, 'paypal')).enabled).toBe(false);
    expect((await getSetting(ctx, 'customerAccounts')).enabled).toBe(false);
    expect((await getSetting(ctx, 'seo')).indexing).toBe(false);
    expect((await getSetting(ctx, 'checkout')).requirePhone).toBe(false);
    expect((await getSetting(ctx, 'general')).shopName).toBe('Lindenhafen Live');
    // Without operator data the demo still ships built-in pages (placeholders, demo notice).
    const demoLegal = await getSetting(ctx, 'legalPages');
    expect(demoLegal.imprint?.mode).toBe('PAGE');
    expect(demoLegal.privacy?.content.en).toContain('public demo');
    expect(demoLegal.privacy?.content.en).toContain('Mailpit');

    // Accounts: the public demo admin is an EVENT_MANAGER, the owner a super admin.
    const accounts = await ctx.db
      .select({ email: adminUsers.email, roles: adminUsers.roles })
      .from(adminUsers);
    expect(accounts).toContainEqual({
      email: 'manager@demo.example.org',
      roles: ['EVENT_MANAGER'],
    });
    expect(accounts.some((a) => a.roles.includes('SUPER_ADMIN'))).toBe(true);
    expect(
      (await checkAdminPassword(ctx, 'manager@demo.example.org', 'Demo-Password-123')).status,
    ).toBe('ok');

    // Artwork, devices, scans and orders over the last weeks.
    const [counts] = await ctx.db
      .select({
        media: sql<number>`(SELECT count(*) FROM ${mediaAssets})::int`,
        devices: sql<number>`(SELECT count(*) FROM ${scannerDevices})::int`,
        scans: sql<number>`(SELECT count(*) FROM ${checkInLogs})::int`,
        tickets: sql<number>`(SELECT count(*) FROM ${tickets})::int`,
        oldest: sql<string>`(SELECT min(created_at) FROM ${orders})::text`,
      })
      .from(sql`(SELECT 1) x`);
    // Logo, favicon, four covers and the eleven 3D models of the hall.
    expect(counts!.media).toBe(17);
    await expect3dHall(ctx);
    expect(counts!.devices).toBe(3);
    expect(counts!.scans).toBe(first.checkIns);
    expect(counts!.tickets).toBe(first.tickets);
    expect(new Date(counts!.oldest).getTime()).toBeLessThan(Date.now() - 2 * 86_400_000);

    // Second run: nothing new (only the demo admin is reset).
    const ordersBefore = (await ctx.db.select({ id: orders.id }).from(orders)).length;
    const second = await seedDemo(ctx, { demoMode: true, manager, seed: 42 });
    expect(second.status).toBe('ALREADY_SEEDED');
    expect((await ctx.db.select({ id: orders.id }).from(orders)).length).toBe(ordersBefore);
    expect((await ctx.db.select({ id: mediaAssets.id }).from(mediaAssets)).length).toBe(17);
    await expect3dHall(ctx);

    // Reset = fresh database: seeds again.
    const afterReset = await freshContext();
    expect((await seedDemo(afterReset, { demoMode: true, manager, seed: 42 })).status).toBe(
      'SEEDED',
    );
  }, 600_000);

  it('screenshot variant (no demo mode): reuses the existing super admin, PayPal shown, no lobby', async () => {
    const ctx = await freshContext();
    await ctx.db.insert(adminUsers).values({
      email: 'admin@lindenhafen.example',
      displayName: 'Kim Kaimann',
      roles: ['SUPER_ADMIN'],
    });
    const result = await seedDemo(ctx, {
      demoMode: false,
      seed: 7,
      scannerServerUrl: 'https://tickets.lindenhafen.example',
      legalLinks: { imprintUrl: 'https://operator.example.org/imprint' },
      legal: {
        operator: {
          name: 'Operator <Name>',
          address: 'Example Street 1\n12345 Example City',
          email: 'operator@example.org',
        },
        hostingNote: { en: 'self-hosted at home' },
      },
    });
    expect(result.status).toBe('SEEDED');
    expect((await getSetting(ctx, 'paypal')).enabled).toBe(true);
    expect((await getSetting(ctx, 'customerAccounts')).enabled).toBe(true);
    expect((await getSetting(ctx, 'scanner')).serverUrl).toBe(
      'https://tickets.lindenhafen.example',
    );
    // External URL wins for the imprint; the privacy policy is a built-in page from the template.
    const legalPages = await getSetting(ctx, 'legalPages');
    expect(legalPages.imprint).toEqual({
      mode: 'URL',
      url: 'https://operator.example.org/imprint',
      content: {},
    });
    expect(legalPages.privacy?.mode).toBe('PAGE');
    const privacyEn = legalPages.privacy?.content.en ?? '';
    expect(privacyEn).toContain('Operator &lt;Name&gt;');
    expect(privacyEn).toContain('12345 Example City');
    expect(privacyEn).toContain('self-hosted at home');
    expect(legalPages.privacy?.content.de).toContain('Datenschutz');
    expect(legalPages.terms?.mode).toBe('URL');
    expect(await getLegalLinks(ctx)).toMatchObject({
      imprint: { internal: false },
      privacy: { internal: true, href: '/privacy' },
      terms: null,
    });
    const slugs = (await ctx.db.select({ slug: events.slug }).from(events)).map((e) => e.slug);
    expect(slugs).not.toContain(DEMO_LOBBY_SLUG);
    const accounts = await ctx.db
      .select({ email: adminUsers.email, roles: adminUsers.roles })
      .from(adminUsers);
    // No demo manager, no second super admin: the existing one records the box office sales.
    expect(accounts).toEqual([{ email: 'admin@lindenhafen.example', roles: ['SUPER_ADMIN'] }]);
    const [boxOffice] = await ctx.db
      .select({ n: sql<number>`count(*)::int` })
      .from(orders)
      .where(sql`${orders.channel} = 'BOX_OFFICE'`);
    expect(boxOffice!.n).toBeGreaterThan(0);
  }, 600_000);

  it('a run on a seeded database resets the demo admin completely; owner and demo admin must differ', async () => {
    setDemoModeEnv(DEMO_ENV);
    const ctx = await freshContext();
    const manager = {
      email: 'manager@demo.example.org',
      password: 'Demo-Password-123',
      displayName: 'Demo Manager',
    };
    await expect(
      seedDemo(ctx, { demoMode: true, manager, ownerEmail: 'MANAGER@demo.example.org' }),
    ).rejects.toMatchObject({ code: 'DEMO_ACCOUNTS_CLASH' });
    // A marker event makes the database "seeded" without the full (slow) seed.
    const pool = (ctx.db as unknown as { $client: pg.Pool }).$client;
    const tax = await pool.query(`SELECT id FROM tax_rates WHERE is_default LIMIT 1`);
    await ctx.db.insert(events).values({
      slug: 'starcatchers-1',
      title: 'Starcatchers',
      status: 'DRAFT',
      seatingMode: 'ADMISSION',
      startsAt: new Date(Date.now() + 86_400_000),
      timeZone: 'Europe/Berlin',
      currency: 'EUR',
      taxRateId: tax.rows[0].id,
    });
    expect((await seedDemo(ctx, { demoMode: true, manager })).status).toBe('ALREADY_SEEDED');
    const [user] = await ctx.db
      .select({ id: adminUsers.id })
      .from(adminUsers)
      .where(eq(adminUsers.email, 'manager@demo.example.org'));
    // A visitor changed the password and holds a session: the next run ends both.
    await ctx.db
      .update(adminUsers)
      .set({ passwordHash: 'changed', totpSecretEncrypted: 'x' })
      .where(eq(adminUsers.id, user!.id));
    await ctx.db.insert(adminSessions).values({
      tokenHash: `h${randomUUID()}`,
      userId: user!.id,
      expiresAt: new Date(Date.now() + 3_600_000),
    });
    await seedDemo(ctx, { demoMode: true, manager });
    const sessions = await ctx.db
      .select({ n: sql<number>`count(*)::int` })
      .from(adminSessions)
      .where(eq(adminSessions.userId, user!.id));
    expect(sessions[0]!.n).toBe(0);
    const [after] = await ctx.db
      .select({ totp: adminUsers.totpSecretEncrypted })
      .from(adminUsers)
      .where(eq(adminUsers.id, user!.id));
    expect(after!.totp).toBeNull();
    expect((await checkAdminPassword(ctx, manager.email, manager.password)).status).toBe('ok');

    // No password reset mail for the published login.
    const before = (await ctx.db.select({ id: emailMessages.id }).from(emailMessages)).length;
    await requestAdminPasswordReset(ctx, manager.email, 'en');
    expect((await ctx.db.select({ id: emailMessages.id }).from(emailMessages)).length).toBe(before);

    // No new symbols from the demo admin (upload or plan import); existing ones are reused.
    const svg = '<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>';
    await expect(
      createSymbol(ctx.db, {
        name: 'X',
        kind: 'ELEMENT',
        svg,
        colorize: false,
        createdByUserId: user!.id,
      }),
    ).rejects.toBeInstanceOf(DemoModeError);
    const prepared = [
      {
        key: 'k1',
        name: 'Imported',
        kind: 'ELEMENT' as const,
        viewBox: '0 0 10 10',
        markup: '<rect width="10" height="10"/>',
        colorize: false,
        builtinKey: null,
      },
    ];
    await expect(
      ctx.db.transaction((tx) => resolveSymbols(tx, prepared, user!.id)),
    ).rejects.toBeInstanceOf(DemoModeError);
    const symbolsBefore = (await ctx.db.select({ id: svgSymbols.id }).from(svgSymbols)).length;
    setDemoModeEnv(null);
    await ctx.db.transaction((tx) => resolveSymbols(tx, prepared, user!.id));
    expect((await ctx.db.select({ id: svgSymbols.id }).from(svgSymbols)).length).toBe(
      symbolsBefore + 1,
    );
    setDemoModeEnv(DEMO_ENV);
    // The same symbol again is reused, also in demo mode.
    const again = await ctx.db.transaction((tx) => resolveSymbols(tx, prepared, user!.id));
    expect(again.reused).toBe(1);
  });

  it('refuses a database with foreign events or orders', async () => {
    const ctx = await freshContext();
    const pool = (ctx.db as unknown as { $client: pg.Pool }).$client;
    const tax = await pool.query(`SELECT id FROM tax_rates WHERE is_default LIMIT 1`);
    await ctx.db.insert(events).values({
      slug: 'real-show',
      title: 'Real show',
      status: 'DRAFT',
      seatingMode: 'ADMISSION',
      startsAt: new Date(Date.now() + 86_400_000),
      timeZone: 'Europe/Berlin',
      currency: 'EUR',
      taxRateId: tax.rows[0].id,
    });
    expect(await demoDatabaseState(ctx)).toBe('FOREIGN');
    await expect(seedDemo(ctx, { demoMode: false })).rejects.toMatchObject({
      code: 'DEMO_DATABASE_NOT_EMPTY',
    });
  });

  it('demo mode guards: no PayPal, uploads only by super admins, no lock of the demo admin, mail catcher', async () => {
    const ctx = await freshContext();
    await ctx.db.insert(adminUsers).values([
      {
        email: 'manager@demo.example.org',
        displayName: 'Demo',
        passwordHash: await (await import('@tix/shared/server')).hashPassword('Demo-Password-123'),
        roles: ['EVENT_MANAGER'],
      },
      { email: 'owner@demo.example.org', displayName: 'Owner', roles: ['SUPER_ADMIN'] },
    ]);
    const users = await ctx.db
      .select({ id: adminUsers.id, email: adminUsers.email })
      .from(adminUsers);
    const managerId = users.find((u) => u.email.startsWith('manager'))!.id;
    const ownerId = users.find((u) => u.email.startsWith('owner'))!.id;
    await (
      await import('../src')
    ).saveSetting(ctx, 'paypal', { enabled: true, clientId: 'x' }, null);
    await (
      await import('../src')
    ).saveSecretSetting(ctx, 'paypal.credentials', { clientSecret: 'y' }, null);
    const png = new Uint8Array(
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        'base64',
      ),
    );

    // Outside demo mode PayPal is offered and anybody may upload.
    expect((await paymentAvailabilityForEvents(ctx, [])).PAYPAL).toBeNull();
    setDemoModeEnv(DEMO_ENV);
    expect((await paymentAvailabilityForEvents(ctx, [])).PAYPAL).toBe('DISABLED');

    await expect(
      uploadMediaAsset(ctx, {
        kind: 'EVENT_IMAGE',
        bytes: png,
        fileName: 'a.png',
        userId: managerId,
      }),
    ).rejects.toBeInstanceOf(DemoModeError);
    await expect(
      uploadMediaAsset(ctx, { kind: 'EVENT_IMAGE', bytes: png, fileName: 'a.png', userId: null }),
    ).rejects.toBeInstanceOf(DemoModeError);
    const owned = await uploadMediaAsset(ctx, {
      kind: 'EVENT_IMAGE',
      bytes: png,
      fileName: 'a.png',
      userId: ownerId,
    });
    // The same image again (e.g. re-importing an exported demo plan) is fine for everybody.
    expect(
      (
        await uploadMediaAsset(ctx, {
          kind: 'EVENT_IMAGE',
          bytes: png,
          fileName: 'b.png',
          userId: managerId,
        })
      ).id,
    ).toBe(owned.id);

    // Wrong passwords never lock the public demo admin account-wide.
    const saved = accountLock.threshold;
    accountLock.threshold = 2;
    try {
      for (let i = 0; i < 4; i += 1) {
        await checkAdminPassword(ctx, 'manager@demo.example.org', 'wrong-password');
      }
      const [row] = await ctx.db
        .select({ lockedUntil: adminUsers.lockedUntil, failed: adminUsers.failedLoginCount })
        .from(adminUsers)
        .where(eq(adminUsers.id, managerId));
      expect(row!.lockedUntil).toBeNull();
      expect(row!.failed).toBe(0);
      expect(
        (await checkAdminPassword(ctx, 'manager@demo.example.org', 'Demo-Password-123')).status,
      ).toBe('ok');
    } finally {
      accountLock.threshold = saved;
    }

    // Every e-mail goes to the mail catcher, whatever Settings -> E-mail says.
    const sender = await smtpSender(ctx);
    const options = (sender.transporter as unknown as { options: { host: string; port: number } })
      .options;
    expect(options.host).toBe('catcher.invalid');
    expect(options.port).toBe(2525);
    sender.transporter.close();
  });
});
