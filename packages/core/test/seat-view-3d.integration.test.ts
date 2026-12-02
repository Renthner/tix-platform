/**
 * 3D seat view: GLB upload, scene config, public payload gating / cache stamp, plan copy and the
 * plan file round trip. Real PostgreSQL (throw-away database, migrations 0000..latest) and an
 * in-memory object storage – never the shared MinIO buckets.
 */
import { createHash, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import {
  createDb,
  loadRootEnv,
  events,
  mediaAssets,
  seatMapSections,
  seatMaps,
  taxRates,
  ticketTypes,
  venues,
  type DbHandle,
} from '@tix/db';
import { runMigrations } from '@tix/db/migrate';
import { seedReferenceData } from '@tix/db/seed';
import { SEAT_MAP_FILE_MAX_BYTES, type SeatMapFile } from '@tix/shared';
import { count, eq } from 'drizzle-orm';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { Redis } from 'ioredis';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DomainError,
  cloneSeatMap,
  createCoreContext,
  deleteMediaAsset,
  exportSeatMap,
  exportSeatMapArchive,
  getEventById,
  getPublicSeatMap,
  getSeatMapView3d,
  importSeatMap,
  isMediaAssetInUse,
  loadSeatMapDocument,
  parseSeatMapFile,
  planArchiveStream,
  saveSeatMapDocument,
  setSeatMapView3d,
  uploadMediaAsset,
  uploadMediaAssetDetailed,
  type CoreContext,
  type ObjectStorage,
} from '../src';
import { solidPng } from './image-fixtures';

loadRootEnv();
const adminUrl = process.env.TEST_DATABASE_URL;
const redisUrl = process.env.TEST_REDIS_URL;

function glb(json: unknown, salt = 0): Uint8Array {
  const text = JSON.stringify(json);
  const jsonBytes = new TextEncoder().encode(text);
  const padded = new Uint8Array(Math.ceil((jsonBytes.length + 1) / 4) * 4).fill(0x20);
  padded.set(jsonBytes);
  const bin = new Uint8Array(8);
  bin[0] = salt;
  const total = 12 + 8 + padded.length + 8 + bin.length;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, padded.length, true);
  view.setUint32(16, 0x4e4f534a, true);
  out.set(padded, 20);
  const o = 20 + padded.length;
  view.setUint32(o, bin.length, true);
  view.setUint32(o + 4, 0x004e4942, true);
  out.set(bin, o + 8);
  return out;
}
const HALL = { asset: { version: '2.0' }, buffers: [{ byteLength: 8 }] };

describe.skipIf(!adminUrl || !redisUrl)('3D seat view (integration)', () => {
  const dbName = `tix_v3d_${Date.now()}_${randomUUID().slice(0, 6)}`;
  let admin: pg.Client;
  let handle: DbHandle;
  let redis: Redis;
  let ctx: CoreContext;
  let venueId: string;
  let templateId: string;
  let sectionId: string;
  let modelId: string;
  const stored = new Map<string, Uint8Array>();
  const storage = {
    put: async (_bucket: string, key: string, body: Uint8Array | string) => {
      stored.set(key, typeof body === 'string' ? Buffer.from(body) : body);
    },
    get: async (_bucket: string, key: string) => ({
      body: stored.get(key)!,
      contentType: undefined,
    }),
    delete: async (_bucket: string, key: string) => {
      stored.delete(key);
    },
  } as unknown as ObjectStorage;

  const scene = (assetId: string | null, scaleX = 0.02, section = sectionId) => ({
    modelAssetId: assetId,
    seatStyle: { chairModelAssetId: assetId, scale: 0.9, tint: '#112233' },
    eyeHeight: 1.3,
    planToWorld: { sections: [{ sectionId: section, scaleX, scaleY: 0.02, offsetX: 5 }] },
    props: [
      {
        id: 'fob',
        label: 'Mixing desk',
        kind: 'box',
        size: { w: 2, h: 1, d: 1 },
        position: { x: 0, y: 0, z: 0 },
      },
    ],
  });

  async function createEvent(mapId: string, slug: string) {
    const [rate] = await handle.db.select().from(taxRates).limit(1);
    const [event] = await handle.db
      .insert(events)
      .values({
        venueId,
        seatMapId: mapId,
        slug,
        title: slug,
        status: 'DRAFT',
        startsAt: new Date(Date.now() + 30 * 86_400_000),
        timeZone: 'Europe/Berlin',
        currency: 'EUR',
        taxRateId: rate!.id,
      })
      .returning();
    await handle.db
      .insert(ticketTypes)
      .values({ eventId: event!.id, name: 'Normal', isDefault: true });
    return event!;
  }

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
    handle = createDb({ connectionString: url.toString(), poolMax: 5 });
    await seedReferenceData(handle.db, () => {});
    redis = new Redis(redisUrl!, { enableAutoPipelining: true });
    ctx = createCoreContext({
      db: handle.db,
      redis,
      publisher: redis,
      keyPrefix: `t${randomUUID().slice(0, 8)}`,
      sessionSecret: 'x'.repeat(48),
      storage,
    });

    const [venue] = await handle.db
      .insert(venues)
      .values({ name: 'A', slug: `a-${randomUUID().slice(0, 6)}`, timeZone: 'Europe/Berlin' })
      .returning({ id: venues.id });
    venueId = venue!.id;
    const [map] = await handle.db
      .insert(seatMaps)
      .values({ venueId, kind: 'TEMPLATE', name: 'Hall', canvasWidth: 1200, canvasHeight: 800 })
      .returning({ id: seatMaps.id });
    templateId = map!.id;
    sectionId = randomUUID();
    const row = randomUUID();
    const seat = (label: string, position: number) => ({
      id: randomUUID(),
      sectionId,
      rowId: row,
      label,
      position,
      x: 100 + position * 20,
      y: 200,
    });
    const saved = await saveSeatMapDocument(
      handle.db,
      templateId,
      {
        version: 1,
        name: 'Hall',
        canvasWidth: 1200,
        canvasHeight: 800,
        categories: [],
        settings: {},
        entrances: [],
        sections: [
          {
            id: sectionId,
            type: 'SEATED',
            name: 'Parkett',
            ticketLabel: 'Parkett',
            geometry: { type: 'rect', x: 50, y: 150, width: 400, height: 200, rotation: 0 },
          },
        ],
        rows: [
          {
            id: row,
            sectionId,
            label: 'A',
            geometry: {
              curve: { type: 'straight', start: { x: 100, y: 200 }, end: { x: 300, y: 200 } },
              seatSpacing: 20,
              seatOrientation: { mode: 'ROW', angle: 180 },
            },
          },
        ],
        elements: [],
        seats: [seat('1', 1), seat('2', 2)],
      },
      null,
    );
    expect(saved.ok).toBe(true);
  });

  afterAll(async () => {
    redis?.disconnect();
    await handle?.close();
    await admin?.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
    await admin?.end();
  });

  it('stores a GLB as a VENUE_MODEL without image processing', async () => {
    const asset = await uploadMediaAsset(ctx, {
      kind: 'VENUE_MODEL',
      bytes: glb(HALL, 1),
      fileName: 'hall.glb',
      declaredMime: 'application/octet-stream',
      userId: null,
    });
    modelId = asset.id;
    expect(asset).toMatchObject({
      kind: 'VENUE_MODEL',
      mimeType: 'model/gltf-binary',
      width: null,
      height: null,
    });
    // No variants will ever be generated: the backfill must not pick it up.
    expect(asset.variantsProcessedAt).not.toBeNull();
    expect(stored.get(asset.objectKey)?.byteLength).toBe(glb(HALL, 1).byteLength);
    // Identical upload is de-duplicated.
    const again = await uploadMediaAsset(ctx, {
      kind: 'VENUE_MODEL',
      bytes: glb(HALL, 1),
      fileName: 'again.glb',
      userId: null,
    });
    expect(again.id).toBe(asset.id);
  });

  it('refuses images, external references and oversize files for the model kind', async () => {
    const reject = async (bytes: Uint8Array) =>
      uploadMediaAsset(ctx, { kind: 'VENUE_MODEL', bytes, fileName: 'x.glb', userId: null }).then(
        () => null,
        (e: unknown) => e as DomainError,
      );
    const png = await reject(await solidPng(10, 10, 3));
    expect(png).toMatchObject({ code: 'MEDIA_UNSUPPORTED_TYPE', status: 422 });
    const external = await reject(
      glb({ ...HALL, buffers: [{ byteLength: 8, uri: 'https://example.com/a.bin' }] }, 2),
    );
    expect(external).toMatchObject({
      code: 'MEDIA_UNSUPPORTED_TYPE',
      details: { reason: 'EXTERNAL_URI' },
    });
    const big = await reject(new Uint8Array(64 * 1024 * 1024 + 1));
    expect(big).toMatchObject({ code: 'MEDIA_TOO_LARGE', status: 413 });
    // A GLB is not an image kind: the image path still refuses it.
    const asImage = await uploadMediaAsset(ctx, {
      kind: 'VENUE_BACKGROUND',
      bytes: glb(HALL, 3),
      fileName: 'hall.png',
      userId: null,
    }).then(
      () => null,
      (e: unknown) => e as DomainError,
    );
    expect(asImage).toMatchObject({ code: 'MEDIA_UNSUPPORTED_TYPE' });
  });

  it('validates the scene before storing it', async () => {
    const image = await uploadMediaAsset(ctx, {
      kind: 'VENUE_BACKGROUND',
      bytes: await solidPng(40, 30, 9),
      fileName: 'bg.png',
      userId: null,
    });
    const fails = (input: unknown) =>
      setSeatMapView3d(ctx, templateId, input).then(
        () => null,
        (e: unknown) => e as DomainError,
      );
    expect(await fails({ modelAssetId: randomUUID() })).toMatchObject({ code: 'MEDIA_NOT_FOUND' });
    expect(await fails({ modelAssetId: image.id })).toMatchObject({ code: 'VIEW3D_INVALID' });
    expect(await fails(scene(modelId, 0))).toMatchObject({ code: 'VIEW3D_INVALID' });
    // Chair and prop models are checked like the hall model.
    expect(await fails({ seatStyle: { chairModelAssetId: image.id } })).toMatchObject({
      code: 'VIEW3D_INVALID',
    });
    expect(await fails({ seatStyle: { chairModelAssetId: randomUUID() } })).toMatchObject({
      code: 'MEDIA_NOT_FOUND',
    });
    const modelProp = {
      id: 'm',
      kind: 'model',
      size: { w: 1, h: 1, d: 1 },
      position: { x: 0, y: 0, z: 0 },
    };
    expect(await fails({ props: [{ ...modelProp, assetId: image.id }] })).toMatchObject({
      code: 'VIEW3D_INVALID',
    });
    // A section that is not (or no longer) in the plan drops out silently.
    const dropped = await setSeatMapView3d(ctx, templateId, {
      planToWorld: { sections: [{ sectionId: randomUUID() }, { sectionId }] },
    });
    expect(dropped.view3d?.planToWorld.sections.map((s) => s.sectionId)).toEqual([sectionId]);
    await setSeatMapView3d(ctx, templateId, null);
    expect(
      await fails({
        props: [
          {
            id: 'm',
            kind: 'model',
            size: { w: 1, h: 1, d: 1 },
            position: { x: 0, y: 0, z: 0 },
          },
        ],
      }),
    ).toMatchObject({ code: 'VIEW3D_INVALID' });
    expect(await getSeatMapView3d(ctx, templateId)).toBeNull();
  });

  it('saves, reads back and clears a scene; the model is protected while referenced', async () => {
    const saved = await setSeatMapView3d(ctx, templateId, scene(modelId));
    expect(saved.view3d?.modelAssetId).toBe(modelId);
    expect(saved.eventId).toBeNull();
    const read = await getSeatMapView3d(ctx, templateId);
    expect(read).toMatchObject({
      modelAssetId: modelId,
      eyeHeight: 1.3,
      unitScale: 1,
      seatStyle: { chairModelAssetId: modelId, scale: 0.9, tint: '#112233' },
    });
    expect(await isMediaAssetInUse(ctx, modelId)).toBe(true);
    await expect(deleteMediaAsset(ctx, modelId)).rejects.toMatchObject({ code: 'MEDIA_IN_USE' });
    await setSeatMapView3d(ctx, templateId, null);
    expect(await getSeatMapView3d(ctx, templateId)).toBeNull();
    expect(await isMediaAssetInUse(ctx, modelId)).toBe(false);
    await setSeatMapView3d(ctx, templateId, scene(modelId));
  });

  it('copies the scene with the plan and remaps section references', async () => {
    const copyId = await handle.db.transaction((tx) =>
      cloneSeatMap(tx, templateId, { kind: 'EVENT', name: 'Gig map' }),
    );
    const copy = await getSeatMapView3d(ctx, copyId);
    expect(copy?.modelAssetId).toBe(modelId);
    const [newSection] = await handle.db
      .select({ id: seatMapSections.id })
      .from(seatMapSections)
      .where(eq(seatMapSections.seatMapId, copyId));
    expect(newSection!.id).not.toBe(sectionId);
    expect(copy?.planToWorld.sections).toEqual([
      expect.objectContaining({ sectionId: newSection!.id, scaleX: 0.02, offsetX: 5 }),
    ]);
    // The source keeps its own references.
    expect((await getSeatMapView3d(ctx, templateId))?.planToWorld.sections[0]?.sectionId).toBe(
      sectionId,
    );
  });

  it('delivers the scene publicly only when the event flag is on and a model is set', async () => {
    const mapId = await handle.db.transaction((tx) =>
      cloneSeatMap(tx, templateId, { kind: 'EVENT', name: 'Gig 3D' }),
    );
    const event = await createEvent(mapId, 'gig-3d');
    const [mapSection] = await handle.db
      .select({ id: seatMapSections.id })
      .from(seatMapSections)
      .where(eq(seatMapSections.seatMapId, mapId));
    const eventScene = (scaleX?: number) => scene(modelId, scaleX, mapSection!.id);
    const load = async () =>
      getPublicSeatMap(ctx, await getEventById(ctx, event.id), { fresh: true });

    expect((await load()).view3d ?? null).toBeNull(); // flag off by default

    // Flag on: visible at once, without any manual cache flush (the trigger bumps the stamp).
    const before = (await load()).version;
    await handle.db.update(events).set({ seatView3dEnabled: true }).where(eq(events.id, event.id));
    const on = await load();
    expect(on.version).toBe(before);
    expect(on.view3d).toMatchObject({
      modelAssetId: modelId,
      eyeHeight: 1.3,
      seatStyle: { chairModelAssetId: modelId },
    });
    expect(on.view3d?.props.map((p) => p.id)).toEqual(['fob']);

    // Scene change: the next payload carries it.
    const changed = await setSeatMapView3d(ctx, mapId, eventScene(0.05));
    expect(changed.eventId).toBe(event.id);
    expect((await load()).view3d?.planToWorld.sections[0]?.scaleX).toBe(0.05);

    // No model set → nothing delivered, even with the flag on.
    await setSeatMapView3d(ctx, mapId, { eyeHeight: 1.5 });
    expect((await load()).view3d ?? null).toBeNull();

    // Back on, then the flag off again.
    await setSeatMapView3d(ctx, mapId, eventScene());
    expect((await load()).view3d).not.toBeNull();
    await handle.db.update(events).set({ seatView3dEnabled: false }).where(eq(events.id, event.id));
    expect((await load()).view3d ?? null).toBeNull();
  });

  it('round-trips through the plan file without assets and with remapped sections', async () => {
    const file = await exportSeatMap(ctx, templateId);
    expect(file.version).toBe(4);
    expect(file.view3d).toMatchObject({
      modelAssetId: null,
      eyeHeight: 1.3,
      planToWorld: { sections: [{ sectionId: 's1', scaleX: 0.02 }] },
    });
    expect(file.view3d?.props.every((p) => p.assetId === null)).toBe(true);
    expect(file.view3d?.seatStyle).toMatchObject({ chairModelAssetId: null, scale: 0.9 });
    expect(JSON.stringify(file)).not.toContain(modelId);

    const imported = await importSeatMap(ctx, { venueId, file, userId: null });
    const view = await getSeatMapView3d(ctx, imported.seatMapId);
    expect(view?.modelAssetId).toBeNull();
    const [importedSection] = await handle.db
      .select({ id: seatMapSections.id })
      .from(seatMapSections)
      .where(eq(seatMapSections.seatMapId, imported.seatMapId));
    expect(view?.planToWorld.sections).toEqual([
      expect.objectContaining({ sectionId: importedSection!.id, offsetX: 5 }),
    ]);
    // Exporting the import again gives the same scene.
    const second = await exportSeatMap(ctx, imported.seatMapId);
    expect(second.view3d).toEqual(file.view3d);

    // A plan without a scene exports without the field.
    const [plain] = await handle.db
      .insert(seatMaps)
      .values({ venueId, kind: 'TEMPLATE', name: 'Plain', canvasWidth: 500, canvasHeight: 500 })
      .returning({ id: seatMaps.id });
    expect('view3d' in (await exportSeatMap(ctx, plain!.id))).toBe(false);
  });

  it('places 3D objects (PROP_3D) on the plan: validated, exported without assets, delivered publicly', async () => {
    const [map] = await handle.db
      .insert(seatMaps)
      .values({ venueId, kind: 'TEMPLATE', name: 'Props', canvasWidth: 1000, canvasHeight: 800 })
      .returning({ id: seatMaps.id });
    const mapId = map!.id;
    const image = await uploadMediaAsset(ctx, {
      kind: 'VENUE_BACKGROUND',
      bytes: await solidPng(40, 30, 11),
      fileName: 'p.png',
      userId: null,
    });
    const elementId = randomUUID();
    const doc = (model: string | null, version: number) => ({
      version,
      name: 'Props',
      canvasWidth: 1000,
      canvasHeight: 800,
      categories: [],
      settings: {},
      entrances: [],
      sections: [],
      rows: [],
      seats: [],
      elements: [
        {
          id: elementId,
          type: 'PROP_3D' as const,
          label: 'PA left',
          geometry: {
            type: 'rect' as const,
            x: 40,
            y: 60,
            width: 50,
            height: 30,
            rotation: 15,
            cornerRadius: 0,
          },
          style: {
            hiddenInShop2d: true,
            prop3d: { modelAssetId: model, baseMetres: 2.5, scale: 1.2, yawOffsetDeg: 180 },
          },
        },
        {
          id: randomUUID(),
          type: 'SHAPE' as const,
          label: 'Hidden shape',
          geometry: {
            type: 'rect' as const,
            x: 0,
            y: 0,
            width: 10,
            height: 10,
            rotation: 0,
            cornerRadius: 0,
          },
          style: { hiddenInShop2d: true },
        },
      ],
    });

    // A model must exist and be a VENUE_MODEL.
    const unknown = await saveSeatMapDocument(handle.db, mapId, doc(randomUUID(), 1), null);
    expect(unknown.ok).toBe(false);
    const notAModel = await saveSeatMapDocument(handle.db, mapId, doc(image.id, 1), null);
    expect(notAModel.ok).toBe(false);
    const ok = await saveSeatMapDocument(handle.db, mapId, doc(modelId, 1), null);
    expect(ok.ok).toBe(true);

    // The model counts as used (cannot be deleted) while a 3D object references it.
    await setSeatMapView3d(ctx, templateId, null);
    expect(await isMediaAssetInUse(ctx, modelId)).toBe(true);
    await expect(deleteMediaAsset(ctx, modelId)).rejects.toMatchObject({ code: 'MEDIA_IN_USE' });

    // Export: the asset id is not portable (null), everything else is kept; import keeps it null.
    const file = await exportSeatMap(ctx, mapId);
    const exported = file.plan.elements.find((e) => e.type === 'PROP_3D')!;
    expect(exported.style).toMatchObject({
      hiddenInShop2d: true,
      prop3d: { modelAssetId: null, baseMetres: 2.5, scale: 1.2, yawOffsetDeg: 180 },
    });
    expect(JSON.stringify(file)).not.toContain(modelId);
    const imported = await importSeatMap(ctx, { venueId, file, userId: null });
    const importedDoc = await loadSeatMapDocument(handle.db, imported.seatMapId);
    const prop = importedDoc?.elements.find((e) => e.type === 'PROP_3D');
    expect(prop?.style.prop3d?.modelAssetId).toBeNull();
    expect(prop?.style.hiddenInShop2d).toBe(true);

    // Event copy keeps the model reference; the public payload carries object and flag.
    const copyId = await handle.db.transaction((tx) =>
      cloneSeatMap(tx, mapId, { kind: 'EVENT', name: 'Gig props' }),
    );
    const event = await createEvent(copyId, 'gig-props');
    const publicMap = await getPublicSeatMap(ctx, await getEventById(ctx, event.id), {
      fresh: true,
    });
    // Without a delivered 3D view the payload carries no 3D object data and no hidden-in-2D object.
    expect(publicMap.view3d).toBeNull();
    expect(JSON.stringify(publicMap)).not.toContain(modelId);
    expect(publicMap.elements.some((e) => e.style.prop3d)).toBe(false);
    expect(publicMap.elements.filter((e) => e.style.hiddenInShop2d)).toHaveLength(0);
    // With the hall model set the viewer gets its objects.
    await handle.db.update(events).set({ seatView3dEnabled: true }).where(eq(events.id, event.id));
    await setSeatMapView3d(ctx, copyId, { modelAssetId: modelId });
    const withView = await getPublicSeatMap(ctx, await getEventById(ctx, event.id), {
      fresh: true,
    });
    expect(withView.view3d).not.toBeNull();
    const publicProp = withView.elements.find((e) => e.type === 'PROP_3D');
    expect(publicProp?.style.prop3d?.modelAssetId).toBe(modelId);
    expect(publicProp?.style.hiddenInShop2d).toBe(true);
    expect(withView.elements.filter((e) => e.style.hiddenInShop2d)).toHaveLength(2);
    // A foreign type's 3D style is never stored: it is dropped when the plan is saved.
    const loaded = (await loadSeatMapDocument(handle.db, copyId))!;
    const shape = loaded.elements.find((e) => e.type === 'SHAPE')!;
    const smuggled = await saveSeatMapDocument(
      handle.db,
      copyId,
      {
        ...loaded,
        elements: loaded.elements.map((e) =>
          e.id === shape.id
            ? {
                ...e,
                style: {
                  ...e.style,
                  prop3d: { modelAssetId: modelId, baseMetres: 1, scale: 1, yawOffsetDeg: 0 },
                },
              }
            : e,
        ),
      },
      null,
    );
    expect(smuggled.ok).toBe(true);
    const reloaded = (await loadSeatMapDocument(handle.db, copyId))!;
    expect(reloaded.elements.find((e) => e.id === shape.id)?.style.prop3d).toBeUndefined();
  });
  describe('plan file with embedded 3D models', () => {
    const modelRows = async () =>
      (
        await handle.db
          .select({ n: count() })
          .from(mediaAssets)
          .where(eq(mediaAssets.kind, 'VENUE_MODEL'))
      )[0]!.n;
    let mapId: string;
    let chairId: string;
    let withModels: SeatMapFile;

    const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
    /** A copy of the file whose models are replaced by fresh GLBs (as from another installation). */
    const foreign = (file: SeatMapFile, salt: number): SeatMapFile => ({
      ...file,
      models: file.models.map((m, i) => {
        const bytes = glb(HALL, salt + i);
        return {
          ...m,
          sha256: sha(bytes),
          sizeBytes: bytes.byteLength,
          data: Buffer.from(bytes).toString('base64'),
        };
      }),
    });

    it('exports every referenced GLB once and references it by key', async () => {
      const [map] = await handle.db
        .insert(seatMaps)
        .values({ venueId, kind: 'TEMPLATE', name: 'Models', canvasWidth: 1000, canvasHeight: 800 })
        .returning({ id: seatMaps.id });
      mapId = map!.id;
      const chair = await uploadMediaAsset(ctx, {
        kind: 'VENUE_MODEL',
        bytes: glb(HALL, 7),
        fileName: 'chair.glb',
        userId: null,
      });
      chairId = chair.id;
      const saved = await saveSeatMapDocument(
        handle.db,
        mapId,
        {
          version: 1,
          name: 'Models',
          canvasWidth: 1000,
          canvasHeight: 800,
          categories: [],
          settings: {},
          entrances: [],
          sections: [],
          rows: [],
          seats: [],
          elements: [
            {
              id: randomUUID(),
              type: 'PROP_3D' as const,
              geometry: {
                type: 'rect' as const,
                x: 40,
                y: 60,
                width: 50,
                height: 30,
                rotation: 0,
                cornerRadius: 0,
              },
              // The hall model is used a second time here: it must be embedded once.
              style: {
                prop3d: { modelAssetId: modelId, baseMetres: 1, scale: 1, yawOffsetDeg: 0 },
              },
            },
          ],
        },
        null,
      );
      expect(saved.ok).toBe(true);
      await setSeatMapView3d(ctx, mapId, {
        modelAssetId: modelId,
        seatStyle: { chairModelAssetId: chairId },
        props: [
          {
            id: 'amp',
            kind: 'model',
            assetId: chairId,
            size: { w: 1, h: 1, d: 1 },
            position: { x: 0, y: 0, z: 0 },
          },
        ],
      });

      const plain = await exportSeatMap(ctx, mapId);
      expect(plain.version).toBe(4);
      expect(plain.models).toEqual([]);
      expect(plain.view3d).not.toHaveProperty('modelKey');

      withModels = await exportSeatMap(ctx, mapId, { includeModels: true });
      expect(withModels.version).toBe(3);
      expect(withModels.models).toHaveLength(2);
      const byKey = new Map(withModels.models.map((m) => [m.key, m]));
      const view = withModels.view3d!;
      const hall = byKey.get(view.modelKey!)!;
      expect(hall.sha256).toBe(sha(glb(HALL, 1)));
      expect(hall.sizeBytes).toBe(glb(HALL, 1).byteLength);
      expect(hall.filename).toBe('hall.glb');
      expect(view.seatStyle.chairModelKey).toBe(view.props[0]!.modelKey);
      expect(byKey.get(view.seatStyle.chairModelKey!)?.sha256).toBe(sha(glb(HALL, 7)));
      const element = withModels.plan.elements.find((e) => e.type === 'PROP_3D')!;
      expect(element.style.prop3d?.modelKey).toBe(view.modelKey);
      // Ids stay out of the file.
      const text = JSON.stringify(withModels);
      expect(text).not.toContain(modelId);
      expect(text).not.toContain(chairId);
      expect(view.modelAssetId).toBeNull();
      // The text form passes the real parser (hash, size and GLB rules).
      expect(parseSeatMapFile(text).models).toHaveLength(2);
    });

    it('imports into the same installation re-using the assets', async () => {
      const before = await modelRows();
      const imported = await importSeatMap(ctx, { venueId, file: withModels, userId: null });
      expect(await modelRows()).toBe(before);
      const view = await getSeatMapView3d(ctx, imported.seatMapId);
      expect(view?.modelAssetId).toBe(modelId);
      expect(view?.seatStyle.chairModelAssetId).toBe(chairId);
      expect(view?.props[0]?.assetId).toBe(chairId);
      const doc = await loadSeatMapDocument(handle.db, imported.seatMapId);
      expect(doc?.elements.find((e) => e.type === 'PROP_3D')?.style.prop3d?.modelAssetId).toBe(
        modelId,
      );
      // Round trip: the import exports to the same models.
      const again = await exportSeatMap(ctx, imported.seatMapId, { includeModels: true });
      expect(again.models).toEqual(withModels.models);
      expect(again.view3d).toEqual(withModels.view3d);
    });

    it('creates assets for unknown models once and re-uses them afterwards', async () => {
      const file = foreign(withModels, 40);
      const before = await modelRows();
      const first = await importSeatMap(ctx, { venueId, file, userId: null });
      expect(await modelRows()).toBe(before + 2);
      const view = await getSeatMapView3d(ctx, first.seatMapId);
      const ids = [view?.modelAssetId, view?.seatStyle.chairModelAssetId, view?.props[0]?.assetId];
      for (const id of ids) {
        const [row] = await handle.db.select().from(mediaAssets).where(eq(mediaAssets.id, id!));
        expect(row?.kind).toBe('VENUE_MODEL');
        expect(stored.has(row!.objectKey)).toBe(true);
      }
      const doc = await loadSeatMapDocument(handle.db, first.seatMapId);
      expect(doc?.elements.find((e) => e.type === 'PROP_3D')?.style.prop3d?.modelAssetId).toBe(
        view?.modelAssetId,
      );
      const second = await importSeatMap(ctx, { venueId, file, userId: null });
      expect(await modelRows()).toBe(before + 2);
      expect((await getSeatMapView3d(ctx, second.seatMapId))?.modelAssetId).toBe(
        view?.modelAssetId,
      );
    });

    it('rejects tampered, mismatching and oversize models and leaves nothing behind', async () => {
      const objects = stored.size;
      const rows = await modelRows();
      const plans = (await handle.db.select({ n: count() }).from(seatMaps))[0]!.n;
      const fresh = foreign(withModels, 80);
      const reject = (file: SeatMapFile) =>
        importSeatMap(ctx, { venueId, file, userId: null }).then(
          () => null,
          (e: unknown) => e,
        );

      // Hash does not match the data (second model; the first one is fine and new).
      const tampered = {
        ...fresh,
        models: fresh.models.map((m, i) => (i === 1 ? { ...m, sha256: 'f'.repeat(64) } : m)),
      };
      expect(await reject(tampered)).toMatchObject({
        code: 'SEATMAP_MODEL_INVALID',
        details: { reason: 'HASH_MISMATCH' },
      });
      // Declared size differs from the data.
      expect(
        await reject({
          ...fresh,
          models: fresh.models.map((m) => ({ ...m, sizeBytes: m.sizeBytes + 4 })),
        }),
      ).toMatchObject({ code: 'SEATMAP_MODEL_INVALID', details: { reason: 'SIZE_MISMATCH' } });
      // Not a GLB (hash and size are right).
      const junk = new TextEncoder().encode('{"not":"a glb file, just json text padding"}');
      expect(
        await reject({
          ...fresh,
          models: fresh.models.map((m) => ({
            ...m,
            sha256: sha(junk),
            sizeBytes: junk.byteLength,
            data: Buffer.from(junk).toString('base64'),
          })),
        }),
      ).toMatchObject({ code: 'SEATMAP_MODEL_INVALID' });
      // Over the per-model cap (declared) fails the schema before anything is decoded.
      expect(
        await reject({
          ...fresh,
          models: fresh.models.map((m) => ({ ...m, sizeBytes: 65 * 1024 * 1024 })),
        }),
      ).toBeInstanceOf(Error);

      expect(stored.size).toBe(objects);
      expect(await modelRows()).toBe(rows);
      expect((await handle.db.select({ n: count() }).from(seatMaps))[0]!.n).toBe(plans);
    });

    it('caps the file size and still reads files from before version 3', async () => {
      const code = (fn: () => unknown) => {
        try {
          fn();
        } catch (e) {
          return e instanceof DomainError ? e.code : 'other';
        }
        return 'none';
      };
      expect(code(() => parseSeatMapFile(new Uint8Array(SEAT_MAP_FILE_MAX_BYTES + 1)))).toBe(
        'SEATMAP_FILE_TOO_LARGE',
      );
      const plain = await exportSeatMap(ctx, mapId);
      expect(parseSeatMapFile(JSON.stringify(plain)).version).toBe(4);
      // Model references need version 3.
      const old = { ...withModels, version: 2 as const };
      expect(code(() => parseSeatMapFile(JSON.stringify(old)))).toBe('SEATMAP_FILE_INVALID');
    });

    describe('ZIP archive', () => {
      const JSON_NAME = 'plan.tixplan.json';
      const zipOf = async (file: SeatMapFile, files: Map<string, Uint8Array>) =>
        new Uint8Array(
          await new Response(
            planArchiveStream(new TextEncoder().encode(JSON.stringify(file)), files),
          ).arrayBuffer(),
        );
      const failure = (fn: () => unknown) => {
        try {
          fn();
        } catch (e) {
          return e as DomainError;
        }
        return null;
      };
      /** Archive entries (JSON parsed, models and README apart) for tampering; `build` re-zips them. */
      const open = (bytes: Uint8Array) => {
        const all = unzipSync(bytes);
        const { [JSON_NAME]: json, 'README.txt': _readme, ...models } = all;
        return {
          plan: JSON.parse(Buffer.from(json!).toString('utf8')) as SeatMapFile,
          models,
        };
      };
      const build = (plan: unknown, extra: Record<string, Uint8Array>, level: 0 | 6 = 6) =>
        zipSync({ [JSON_NAME]: strToU8(JSON.stringify(plan)), ...extra }, { level });
      /** Replaces every occurrence of `from` by `to` (same length) in a copy of the archive. */
      const rename = (bytes: Uint8Array, from: string, to: string) => {
        const copy = Buffer.from(bytes);
        let at = 0;
        while ((at = copy.indexOf(from, at)) >= 0) {
          copy.write(to, at);
          at += 1;
        }
        return new Uint8Array(copy);
      };
      let archive: { file: SeatMapFile; modelFiles: Map<string, Uint8Array> };
      let zip: Uint8Array;

      it('exports a version 4 file with models as separate .glb entries', async () => {
        archive = await exportSeatMapArchive(ctx, mapId);
        expect(archive.file.version).toBe(4);
        expect(archive.file.models).toHaveLength(2);
        expect(archive.file.models.every((m) => m.data === undefined)).toBe(true);
        expect(archive.modelFiles.size).toBe(2);
        for (const m of archive.file.models) {
          expect(m.file).toMatch(/^models\/[0-9a-f]{8}-[A-Za-z0-9._-]+\.glb$/);
          expect(sha(archive.modelFiles.get(m.file!)!)).toBe(m.sha256);
        }
        expect(archive.file.models.map((m) => m.file)).toContain(
          `models/${sha(glb(HALL, 1)).slice(0, 8)}-hall.glb`,
        );
        zip = await zipOf(archive.file, archive.modelFiles);
        expect(Buffer.from(zip.subarray(0, 2)).toString()).toBe('PK');
        expect(Object.keys(unzipSync(zip)).sort()).toEqual(
          [JSON_NAME, 'README.txt', ...archive.file.models.map((m) => m.file!)].sort(),
        );
        // No models in the plan: nothing to zip, the export stays an ordinary plain-JSON file.
        const plain = await exportSeatMapArchive(ctx, templateId);
        expect(plain.modelFiles.size).toBe(0);
        expect(plain.file.version).toBe(4);
      });

      it('imports the archive into the same installation re-using the assets', async () => {
        const parsed = parseSeatMapFile(zip);
        // Archive models stay bytes (no base64 copy); `file` marks them for the schema.
        expect(parsed.models.every((m) => m.data === undefined && m.file !== undefined)).toBe(true);
        const before = await modelRows();
        const imported = await importSeatMap(ctx, { venueId, file: parsed, userId: null });
        expect(await modelRows()).toBe(before);
        const view = await getSeatMapView3d(ctx, imported.seatMapId);
        expect(view?.modelAssetId).toBe(modelId);
        expect(view?.seatStyle.chairModelAssetId).toBe(chairId);
        const again = await exportSeatMapArchive(ctx, imported.seatMapId);
        expect(again.file.models).toEqual(archive.file.models);
      });

      it('imports an archive of another installation once and de-duplicates the next one', async () => {
        const { plan } = open(zip);
        const files: Record<string, Uint8Array> = {};
        plan.models = plan.models.map((m, i) => {
          const bytes = glb(HALL, 120 + i);
          const file = `models/${sha(bytes).slice(0, 8)}-m${i}.glb`;
          files[file] = bytes;
          return { ...m, file, sha256: sha(bytes), sizeBytes: bytes.byteLength };
        });
        const foreignZip = build(plan, files);
        const before = await modelRows();
        const first = await importSeatMap(ctx, {
          venueId,
          file: parseSeatMapFile(foreignZip),
          userId: null,
        });
        expect(await modelRows()).toBe(before + 2);
        const second = await importSeatMap(ctx, {
          venueId,
          file: parseSeatMapFile(foreignZip),
          userId: null,
        });
        expect(await modelRows()).toBe(before + 2);
        expect((await getSeatMapView3d(ctx, second.seatMapId))?.modelAssetId).toBe(
          (await getSeatMapView3d(ctx, first.seatMapId))?.modelAssetId,
        );
      });

      it('rejects a tampered model and a non-GLB model and leaves nothing behind', async () => {
        const objects = stored.size;
        const rows = await modelRows();
        const { plan, models } = open(zip);
        const first = plan.models[0]!.file!;
        const flipped = new Uint8Array(models[first]!);
        flipped[flipped.length - 1] = ~flipped[flipped.length - 1]! & 0xff;
        expect(
          failure(() => parseSeatMapFile(build(plan, { ...models, [first]: flipped }))),
        ).toMatchObject({ code: 'SEATMAP_MODEL_INVALID', details: { reason: 'HASH_MISMATCH' } });
        // Not a GLB although hash and size match the (edited) plan.
        const junk = strToU8('{"not":"a glb file, just json text padding"}');
        const junkPlan = {
          ...plan,
          models: plan.models.map((m) =>
            m.file === first ? { ...m, sha256: sha(junk), sizeBytes: junk.byteLength } : m,
          ),
        };
        expect(
          failure(() => parseSeatMapFile(build(junkPlan, { ...models, [first]: junk }))),
        ).toMatchObject({ code: 'SEATMAP_MODEL_INVALID' });
        expect(stored.size).toBe(objects);
        expect(await modelRows()).toBe(rows);
      });

      it('rejects missing, unused and unexpected entries and models without an archive', () => {
        const { plan, models } = open(zip);
        const without = { ...models };
        delete without[Object.keys(models)[0]!];
        expect(failure(() => parseSeatMapFile(build(plan, without)))).toMatchObject({
          code: 'SEATMAP_MODEL_INVALID',
          details: { reason: 'FILE_MISSING' },
        });
        const unused = build(plan, { ...models, 'models/00000000-extra.glb': glb(HALL, 99) });
        expect(failure(() => parseSeatMapFile(unused))?.details).toMatchObject({
          reason: 'UNUSED_ENTRY',
        });
        for (const name of ['models/tool.exe', 'models/sub/x.glb', 'other.txt', 'models/a b.glb']) {
          const hostile = build(plan, { ...models, [name]: glb(HALL, 5) });
          expect(failure(() => parseSeatMapFile(hostile))?.code).toBe('SEATMAP_ARCHIVE_INVALID');
        }
        // The JSON alone (a bare version 4 file) cannot supply the models.
        expect(failure(() => parseSeatMapFile(JSON.stringify(plan)))).toMatchObject({
          code: 'SEATMAP_MODEL_INVALID',
          details: { reason: 'NEEDS_ARCHIVE' },
        });
        expect(failure(() => parseSeatMapFile(build({ format: 'other' }, {})))?.code).toBe(
          'SEATMAP_FILE_INVALID',
        );
        const noPlan = zipSync({ 'models/00000000-a.glb': glb(HALL, 1) });
        expect(failure(() => parseSeatMapFile(noPlan))?.code).toBe('SEATMAP_ARCHIVE_INVALID');
      });

      it('rejects unsafe paths, duplicate names and a corrupt archive', () => {
        const { plan, models } = open(zip);
        const g = glb(HALL, 5);
        const names = [
          '../evil.glb',
          'models/../x.glb',
          '/abs/x.glb',
          'models\\x.glb',
          'models/x\0.glb',
        ];
        for (const name of names) {
          const hostile = build(plan, { ...models, [name]: g });
          expect(failure(() => parseSeatMapFile(hostile))?.code).toBe('SEATMAP_ARCHIVE_INVALID');
        }
        // Duplicate names: two entries renamed to one name in place (same length).
        const two = build(
          plan,
          { ...models, 'models/aaaaaaaa-a.glb': g, 'models/aaaaaaaa-b.glb': g },
          0,
        );
        expect(
          failure(() => parseSeatMapFile(rename(two, 'aaaaaaaa-b.glb', 'aaaaaaaa-a.glb')))?.details,
        ).toMatchObject({ reason: 'DUPLICATE_ENTRY' });
        // … also when only the case differs.
        expect(
          failure(() => parseSeatMapFile(rename(two, 'aaaaaaaa-b.glb', 'AAAAAAAA-a.glb')))?.details,
        ).toMatchObject({ reason: 'DUPLICATE_ENTRY' });
        // Truncated archive.
        expect(failure(() => parseSeatMapFile(zip.subarray(0, zip.length - 30)))?.code).toBe(
          'SEATMAP_ARCHIVE_INVALID',
        );
      });

      it('survives archives that lie about their sizes', () => {
        const { plan } = open(zip);
        const real = Buffer.from(build(plan, { 'models/aaaaaaaa-a.glb': glb(HALL, 5) }, 6));
        // Central directory: the uncompressed size (offset 24) claims 4 bytes.
        let at = 0;
        let patched = 0;
        while ((at = real.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]), at)) >= 0) {
          real.writeUInt32LE(4, at + 24);
          patched += 1;
          at += 4;
        }
        expect(patched).toBeGreaterThan(0);
        const err = failure(() => parseSeatMapFile(new Uint8Array(real)));
        expect(err).toBeInstanceOf(DomainError);
        expect(err?.code).toMatch(/^SEATMAP_/);
      });

      it('rejects oversize entries / bombs and too many entries before inflating', () => {
        const { plan } = open(zip);
        // 65 MiB of zeros deflate to about 65 KB: over the per-model cap, refused from the
        // central directory without inflating anything.
        const bomb = build(plan, { 'models/aaaaaaaa-a.glb': new Uint8Array(65 * 1024 * 1024) });
        expect(bomb.length).toBeLessThan(1024 * 1024);
        const started = Date.now();
        expect(failure(() => parseSeatMapFile(bomb))?.code).toBe('SEATMAP_ARCHIVE_TOO_LARGE');
        expect(Date.now() - started).toBeLessThan(1000);
        // One model over the per-model cap (stored, so no ratio is involved).
        const big = build(plan, { 'models/aaaaaaaa-a.glb': new Uint8Array(65 * 1024 * 1024) }, 0);
        expect(failure(() => parseSeatMapFile(big))?.code).toBe('SEATMAP_ARCHIVE_TOO_LARGE');
        // Within the per-model cap but over the total of all models (64 MiB).
        const total = build(
          plan,
          Object.fromEntries(
            [0, 1].map((i) => [`models/aaaaaaa${i}-a.glb`, new Uint8Array(40 * 1024 * 1024)]),
          ),
          0,
        );
        expect(failure(() => parseSeatMapFile(total))?.code).toBe('SEATMAP_ARCHIVE_TOO_LARGE');
        const many = build(
          plan,
          Object.fromEntries(
            Array.from({ length: 401 }, (_, i) => [
              `models/${String(i).padStart(8, '0')}-a.glb`,
              new Uint8Array(1),
            ]),
          ),
          0,
        );
        expect(failure(() => parseSeatMapFile(many))?.details).toMatchObject({
          reason: 'TOO_MANY_ENTRIES',
        });
      });

      it('inserts a model exactly once when identical uploads race', async () => {
        const bytes = glb(HALL, 201);
        const before = await modelRows();
        const results = await Promise.all(
          [1, 2, 3, 4].map(() =>
            uploadMediaAssetDetailed(ctx, {
              kind: 'VENUE_MODEL',
              bytes,
              fileName: 'race.glb',
              userId: null,
            }),
          ),
        );
        expect(await modelRows()).toBe(before + 1);
        expect(new Set(results.map((r) => r.row.id)).size).toBe(1);
        expect(results.filter((r) => r.inserted)).toHaveLength(1);
      });

      it('still reads version 3 files with base64 models and plain JSON exports', async () => {
        const v3 = parseSeatMapFile(JSON.stringify(withModels));
        expect(v3.version).toBe(3);
        expect(v3.models.every((m) => m.data !== undefined)).toBe(true);
        const plain = await exportSeatMap(ctx, templateId);
        expect(plain.version).toBe(4);
        expect(parseSeatMapFile(JSON.stringify(plain)).models).toEqual([]);
      });
    });
  });
});
