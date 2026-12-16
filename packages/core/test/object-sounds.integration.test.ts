/**
 * Sounds of 3D objects: upload, plan validation, delete protection, plan copy and the plan file
 * round trip. Real PostgreSQL (throw-away database) and an in-memory object storage.
 */
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { createDb, loadRootEnv, mediaAssets, seatMaps, venues, type DbHandle } from '@tix/db';
import { runMigrations } from '@tix/db/migrate';
import { seedReferenceData } from '@tix/db/seed';
import { eq } from 'drizzle-orm';
import { Redis } from 'ioredis';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  cloneSeatMap,
  createCoreContext,
  exportSeatMap,
  exportSeatMapArchive,
  importSeatMap,
  isMediaAssetInUse,
  listMediaAssets,
  loadSeatMapDocument,
  mediaAssetUsages,
  parseSeatMapFile,
  planArchiveStream,
  saveSeatMapDocument,
  uploadMediaAsset,
  type CoreContext,
  type ObjectStorage,
} from '../src';

loadRootEnv();
const adminUrl = process.env.TEST_DATABASE_URL;
const redisUrl = process.env.TEST_REDIS_URL;

const ogg = (salt: number) => new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0, 2, 0, 0, 0, 0, 0, salt]);
const wav = new Uint8Array(Buffer.from('RIFF\0\0\0\0WAVEfmt ', 'latin1'));

describe.skipIf(!adminUrl || !redisUrl)('3D object sounds (integration)', () => {
  const dbName = `tix_snd_${Date.now()}_${randomUUID().slice(0, 6)}`;
  let admin: pg.Client;
  let handle: DbHandle;
  let redis: Redis;
  let ctx: CoreContext;
  let venueId: string;
  let mapId: string;
  let soundA: string;
  let soundB: string;
  const stored = new Map<string, Uint8Array>();
  const storage = {
    put: async (_bucket: string, key: string, body: Uint8Array) => {
      stored.set(key, body);
    },
    get: async (_bucket: string, key: string) => ({
      body: stored.get(key)!,
      contentType: undefined,
    }),
    delete: async (_bucket: string, key: string) => {
      stored.delete(key);
    },
  } as unknown as ObjectStorage;

  const upload = (bytes: Uint8Array, fileName: string) =>
    uploadMediaAsset(ctx, { kind: 'OBJECT_SOUND', bytes, fileName, userId: null });

  const document = (version: number, soundAssetIds: string[]) => ({
    version,
    name: 'Sounds',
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
        style: {
          prop3d: {
            modelAssetId: null,
            baseMetres: 0,
            scale: 1,
            yawOffsetDeg: 0,
            soundAssetIds,
            wobble: 0.5,
          },
        },
      },
    ],
  });

  const prop3dOf = async (id: string) =>
    (await loadSeatMapDocument(handle.db, id))!.elements[0]!.style.prop3d!;

  const collect = async (stream: ReadableStream<Uint8Array>) =>
    new Uint8Array(await new Response(stream).arrayBuffer());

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
      .values({ venueId, kind: 'TEMPLATE', name: 'Sounds', canvasWidth: 1000, canvasHeight: 800 })
      .returning({ id: seatMaps.id });
    mapId = map!.id;
  });

  afterAll(async () => {
    redis?.disconnect();
    await handle?.close();
    await admin?.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
    await admin?.end();
  });

  it('stores sounds with the type of their bytes, once per content', async () => {
    const [first, again] = await Promise.all([
      upload(ogg(1), 'a.mp3'),
      upload(ogg(1), 'a-copy.ogg'),
    ]);
    expect(again.id).toBe(first.id);
    expect(first).toMatchObject({ kind: 'OBJECT_SOUND', mimeType: 'audio/ogg', width: null });
    expect(first.variantsProcessedAt).not.toBeNull();
    soundA = first.id;
    soundB = (await upload(wav, 'b.wav')).id;
    await expect(upload(new TextEncoder().encode('<html></html>'), 'x.mp3')).rejects.toMatchObject({
      code: 'MEDIA_UNSUPPORTED_TYPE',
    });
    await expect(upload(new Uint8Array(2 * 1024 * 1024 + 1), 'x.mp3')).rejects.toMatchObject({
      code: 'MEDIA_TOO_LARGE',
    });
    const named = await listMediaAssets(ctx, { kinds: ['OBJECT_SOUND'], ids: [soundB] });
    expect(named.items.map((i) => i.fileName)).toEqual(['b.wav']);
  });

  it('only saves existing sounds and protects used ones from deletion', async () => {
    const [other] = await handle.db
      .insert(mediaAssets)
      .values({
        kind: 'OTHER',
        bucket: 'assets',
        objectKey: `x/${randomUUID()}`,
        fileName: 'x',
        mimeType: 'image/png',
        sizeBytes: 1,
        sha256: 'f'.repeat(64),
      })
      .returning();
    const version = (await loadSeatMapDocument(handle.db, mapId))!.version;
    for (const bad of [randomUUID(), other!.id]) {
      const res = await saveSeatMapDocument(handle.db, mapId, document(version, [bad]), null);
      expect(res.ok).toBe(false);
    }
    const saved = await saveSeatMapDocument(
      handle.db,
      mapId,
      document(version, [soundA, soundB]),
      null,
    );
    expect(saved.ok).toBe(true);
    expect(await isMediaAssetInUse(ctx, soundB)).toBe(true);
    expect((await mediaAssetUsages(ctx, soundA)).map((u) => u.type)).toContain('SEAT_MAP_3D');
  });

  it('keeps the sounds in a plan copy', async () => {
    const id = await handle.db.transaction((tx) =>
      cloneSeatMap(tx, mapId, { kind: 'TEMPLATE', name: 'Copy' }),
    );
    expect(await prop3dOf(id)).toMatchObject({ soundAssetIds: [soundA, soundB], wobble: 0.5 });
  });

  it('round-trips through the archive and base64 files', async () => {
    const without = await exportSeatMap(ctx, mapId);
    expect(without.sounds).toBeUndefined();
    expect(without.plan.elements[0]!.style.prop3d).not.toHaveProperty('soundKeys');

    const { file, modelFiles } = await exportSeatMapArchive(ctx, mapId);
    expect(file.sounds).toHaveLength(2);
    expect([...modelFiles.keys()].every((n) => n.startsWith('sounds/'))).toBe(true);
    const zip = await collect(
      planArchiveStream(new TextEncoder().encode(JSON.stringify(file)), modelFiles),
    );

    const same = await importSeatMap(ctx, {
      venueId,
      file: parseSeatMapFile(zip),
      userId: null,
    });
    expect(await prop3dOf(same.seatMapId)).toMatchObject({
      soundAssetIds: [soundA, soundB],
      wobble: 0.5,
    });

    // "Another server": the assets are gone, the import stores them again.
    const base64 = await exportSeatMap(ctx, mapId, { includeModels: true });
    await handle.db.delete(mediaAssets).where(eq(mediaAssets.kind, 'OBJECT_SOUND'));
    for (const source of [zip, JSON.stringify(base64)]) {
      const imported = await importSeatMap(ctx, {
        venueId,
        file: parseSeatMapFile(source),
        userId: null,
      });
      const ids = (await prop3dOf(imported.seatMapId)).soundAssetIds!;
      expect(ids).toHaveLength(2);
      expect(ids).not.toContain(soundA);
      expect(await isMediaAssetInUse(ctx, ids[0]!)).toBe(true);
    }
    const rows = await listMediaAssets(ctx, { kind: 'OBJECT_SOUND' });
    expect(rows.total).toBe(2);
  });
});
