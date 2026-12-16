import { describe, expect, it } from 'vitest';
import {
  SEAT_MAP_ARCHIVE_MAX_BYTES,
  SEAT_MAP_FILE_MAX_BYTES,
  SEAT_MAP_MODELS_MAX_BYTES,
  planToDocument,
  seatMapFileSchema,
  seatView3dSchema,
  summarizeSeatMapFile,
} from '../src';

const SHA = 'a'.repeat(64);
const model = (key: string, extra: Record<string, unknown> = {}) => ({
  key,
  filename: `${key}.glb`,
  sha256: SHA,
  sizeBytes: 12,
  data: 'AAAA',
  ...extra,
});
const rect = () => ({ type: 'rect', x: 0, y: 0, width: 100, height: 100, rotation: 0 });

const base = (over: Record<string, unknown> = {}) => ({
  format: 'tix-seatmap',
  version: 3,
  exportedAt: 'x',
  source: { appVersion: '1' },
  plan: {
    name: 'P',
    canvasWidth: 1000,
    canvasHeight: 800,
    elements: [
      {
        id: 'e1',
        type: 'PROP_3D',
        geometry: rect(),
        style: { prop3d: { modelAssetId: null, modelKey: 'm2' } },
      },
    ],
  },
  models: [model('m1'), model('m2')],
  view3d: {
    modelKey: 'm1',
    seatStyle: { chairModelKey: 'm2' },
    props: [
      {
        id: 'p1',
        kind: 'model',
        modelKey: 'm2',
        size: { w: 1, h: 1, d: 1 },
        position: { x: 0, y: 0, z: 0 },
      },
    ],
  },
  ...over,
});

const issues = (input: unknown) => {
  const r = seatMapFileSchema.safeParse(input);
  return r.success ? [] : r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
};

describe('plan file models (version 3)', () => {
  it('accepts model references that resolve', () => {
    const file = seatMapFileSchema.parse(base());
    expect(file.models).toHaveLength(2);
    expect(summarizeSeatMapFile(file)).toMatchObject({ models: 2, modelBytes: 24 });
  });

  it('maps model keys to asset ids and ignores asset ids of the file', () => {
    const file = seatMapFileSchema.parse(base());
    const out = planToDocument(file, {
      uuid: () => crypto.randomUUID(),
      symbolIds: new Map(),
      imageIds: new Map(),
      modelIds: new Map([['m2', '5b0e7a64-9c5e-4a3e-8d0a-2f6f0c7a1111']]),
      backgroundAssetId: null,
    });
    expect(out.elements[0]!.style.prop3d).toEqual({
      modelAssetId: '5b0e7a64-9c5e-4a3e-8d0a-2f6f0c7a1111',
      baseMetres: 0,
      scale: 1,
      yawOffsetDeg: 0,
    });
  });

  it('rejects unknown model keys everywhere', () => {
    expect(issues(base({ view3d: { modelKey: 'zz' } }))).toContain(
      'view3d.modelKey: Unknown model key',
    );
    expect(issues(base({ view3d: { seatStyle: { chairModelKey: 'zz' } } }))).toContain(
      'view3d.seatStyle.chairModelKey: Unknown model key',
    );
    const elements = [
      { id: 'e1', type: 'PROP_3D', geometry: rect(), style: { prop3d: { modelKey: 'zz' } } },
    ];
    expect(
      issues(base({ plan: { name: 'P', canvasWidth: 1000, canvasHeight: 800, elements } })),
    ).toContain('plan.elements.0.style.prop3d.modelKey: Unknown model key');
  });

  it('rejects duplicate keys, bad hashes and oversize declarations', () => {
    expect(issues(base({ models: [model('m1'), model('m1'), model('m2')] }))).toContain(
      'models: Duplicate key',
    );
    expect(issues(base({ models: [model('m1', { sha256: 'xyz' }), model('m2')] })).length).toBe(1);
    expect(
      issues(base({ models: [model('m1', { sizeBytes: 65 * 1024 * 1024 }), model('m2')] })).length,
    ).toBeGreaterThan(0);
    const many = Array.from({ length: 5 }, (_, i) =>
      model(`m${i}`, { sizeBytes: 60 * 1024 * 1024 }),
    );
    expect(
      issues(
        base({
          models: many,
          view3d: undefined,
          plan: base().plan.elements && { ...base().plan, elements: [] },
        }),
      ),
    ).toContain('models: The models are too large in total');
  });

  it('refuses models and keys in files older than version 3', () => {
    expect(issues(base({ version: 2 }))).toContain('models: Models need file version 3');
    expect(
      issues(base({ version: 2, models: [] })).some((m) => m.includes('need file version 3')),
    ).toBe(true);
    // an old file without any of it is fine
    expect(
      issues({
        ...base({ version: 2, models: [] }),
        view3d: undefined,
        plan: { ...base().plan, elements: [] },
      }),
    ).toEqual([]);
    expect(
      issues({
        ...base({ version: 1, models: [] }),
        view3d: undefined,
        plan: { ...base().plan, elements: [] },
      }),
    ).toEqual([]);
  });

  it('keeps the stored 3D schema free of model keys', () => {
    expect(seatView3dSchema.safeParse({ modelKey: 'm1' }).success).toBe(false);
    expect(seatView3dSchema.safeParse({ seatStyle: { chairModelKey: 'm1' } }).success).toBe(false);
  });

  it('derives the file caps from the model cap', () => {
    expect(SEAT_MAP_MODELS_MAX_BYTES).toBe(64 * 1024 * 1024);
    expect(SEAT_MAP_FILE_MAX_BYTES).toBeGreaterThan((SEAT_MAP_MODELS_MAX_BYTES * 4) / 3);
    expect(SEAT_MAP_ARCHIVE_MAX_BYTES).toBe(104 * 1024 * 1024);
    expect(SEAT_MAP_ARCHIVE_MAX_BYTES).toBeLessThan(SEAT_MAP_FILE_MAX_BYTES);
  });

  it('references models by data (version 3) or by archive path (version 4), never both', () => {
    const file = (m: Record<string, unknown>, version = 4) =>
      base({ version, models: [model('m1', m), model('m2', m)] });
    const byPath = { data: undefined, file: 'models/aaaaaaaa-hall.glb' };
    expect(issues(file(byPath))).toEqual([]);
    expect(issues(file(byPath, 3)).some((m) => m.includes('need file version 4'))).toBe(true);
    expect(issues(file({ file: 'models/aaaaaaaa-hall.glb' })).join()).toContain('exactly one');
    expect(issues(file({ data: undefined })).join()).toContain('exactly one');
    expect(issues(file({ data: 'AAAA' }))).toEqual([]);
    for (const bad of ['../x.glb', 'models/../x.glb', '/models/x.glb', 'models/a/b.glb', 'x.glb']) {
      expect(issues(file({ data: undefined, file: bad })).length).toBeGreaterThan(0);
    }
  });
});
