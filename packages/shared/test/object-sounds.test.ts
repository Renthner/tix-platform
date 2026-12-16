import { describe, expect, it } from 'vitest';
import {
  SOUND_MAX_BYTES,
  detectAudio,
  isMediaKindAllowed,
  isPubliclyServedMediaKind,
  mediaKindsFor,
  planToDocument,
  prop3dSoundIds,
  prop3dStyleSchema,
  resolveProp3dStyle,
  seatMapFileSchema,
} from '../src';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('PROP_3D sounds', () => {
  it('accepts up to 12 distinct sounds and a wobble of 0..2, both optional', () => {
    const plain = prop3dStyleSchema.parse({});
    expect(plain).not.toHaveProperty('soundAssetIds');
    expect(plain).not.toHaveProperty('wobble');
    const ids = Array.from({ length: 12 }, (_, i) => uuid(i));
    expect(prop3dStyleSchema.parse({ soundAssetIds: ids, wobble: 0 })).toMatchObject({
      soundAssetIds: ids,
      wobble: 0,
    });
    for (const bad of [
      { soundAssetIds: [...ids, uuid(99)] },
      { soundAssetIds: [A, A] },
      { soundAssetIds: ['x'] },
      { wobble: -0.1 },
      { wobble: 2.1 },
    ]) {
      expect(prop3dStyleSchema.safeParse(bad).success).toBe(false);
    }
  });

  it('resolveProp3dStyle passes both through only when set', () => {
    const resolve = (extra: object) =>
      resolveProp3dStyle({ prop3d: prop3dStyleSchema.parse(extra) });
    expect(resolve({ soundAssetIds: [] })).not.toHaveProperty('soundAssetIds');
    expect(resolve({})).not.toHaveProperty('wobble');
    expect(resolve({ soundAssetIds: [A], wobble: 0 })).toMatchObject({
      soundAssetIds: [A],
      wobble: 0,
    });
  });

  it('collects the sound ids of 3D objects only, once each', () => {
    const style = (ids: string[]) => ({
      prop3d: prop3dStyleSchema.parse({ soundAssetIds: ids }),
    });
    expect(
      prop3dSoundIds([
        { type: 'PROP_3D', style: style([A, B]) },
        { type: 'PROP_3D', style: style([B]) },
        { type: 'SHAPE', style: style([uuid(5)]) },
        { type: 'PROP_3D', style: {} },
      ]),
    ).toEqual([A, B]);
  });
});

describe('OBJECT_SOUND media kind', () => {
  it('is served publicly but is never an image to pick', () => {
    expect(isPubliclyServedMediaKind('OBJECT_SOUND')).toBe(true);
    expect(isMediaKindAllowed('OBJECT_SOUND', 'public')).toBe(false);
    expect(isMediaKindAllowed('OBJECT_SOUND', 'private')).toBe(false);
    expect(mediaKindsFor('private')).not.toContain('OBJECT_SOUND');
    expect(SOUND_MAX_BYTES).toBe(2 * 1024 * 1024);
  });

  const bytes = (head: (string | number)[]) => {
    const out = new Uint8Array(32);
    let at = 0;
    for (const part of head) {
      if (typeof part === 'number') out[at++] = part;
      else for (const c of part) out[at++] = c.charCodeAt(0);
    }
    return out;
  };

  it('detects MP3, OGG, WAV and M4A from the magic bytes', () => {
    expect(detectAudio(bytes(['ID3', 4]))).toEqual({ mime: 'audio/mpeg', ext: 'mp3' });
    expect(detectAudio(bytes([0xff, 0xfb, 0x90, 0x00]))?.mime).toBe('audio/mpeg');
    expect(detectAudio(bytes([0xff, 0xf3, 0x48, 0x00]))?.mime).toBe('audio/mpeg');
    expect(detectAudio(bytes(['OggS']))).toEqual({ mime: 'audio/ogg', ext: 'ogg' });
    expect(detectAudio(bytes(['RIFF', 0, 0, 0, 0, 'WAVE']))?.ext).toBe('wav');
    expect(detectAudio(bytes([0, 0, 0, 24, 'ftypM4A ']))?.mime).toBe('audio/mp4');
    expect(detectAudio(bytes([0, 0, 0, 24, 'ftypisom']))?.ext).toBe('m4a');
  });

  it('rejects everything else', () => {
    for (const head of [
      ['RIFF', 0, 0, 0, 0, 'WEBP'],
      [0, 0, 0, 24, 'ftypheic'],
      [0, 0, 0, 24, 'ftypavif'],
      [0xff, 0xf1, 0x50, 0x80], // raw AAC (ADTS)
      [0xff, 0xd8, 0xff, 0xe0], // JPEG
      [0x89, 'PNG'],
      ['<svg'],
      ['glTF'],
    ]) {
      expect(detectAudio(bytes(head))).toBeNull();
    }
    expect(detectAudio(new Uint8Array([0xff, 0xfb]))).toBeNull();
  });
});

describe('sounds in plan files', () => {
  const sound = (key: string) => ({
    key,
    filename: `${key}.mp3`,
    sha256: 'a'.repeat(64),
    sizeBytes: 10,
    data: 'AAAA',
  });
  const file = (prop3d: object, extra: object = {}) => ({
    format: 'tix-seatmap',
    version: 4,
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
          geometry: { type: 'rect', x: 0, y: 0, width: 10, height: 10 },
          style: { prop3d },
        },
      ],
    },
    ...extra,
  });
  const map = (soundIds?: Map<string, string>) => {
    let n = 100;
    return {
      uuid: () => uuid(++n),
      symbolIds: new Map(),
      imageIds: new Map(),
      modelIds: new Map(),
      soundIds,
      backgroundAssetId: null,
    };
  };

  it('maps keys to asset ids without duplicates or dangling ids', () => {
    const parsed = seatMapFileSchema.parse(
      file(
        { soundKeys: ['s1', 's2', 's3'], wobble: 1.5 },
        { sounds: [sound('s1'), sound('s2'), sound('s3')] },
      ),
    );
    const mapped = planToDocument(
      parsed,
      map(
        new Map([
          ['s1', A],
          ['s2', A],
        ]),
      ),
    );
    expect(mapped.elements[0]!.style.prop3d).toMatchObject({ soundAssetIds: [A], wobble: 1.5 });
    expect(mapped.elements[0]!.style.prop3d).not.toHaveProperty('soundKeys');
    const none = planToDocument(parsed, map());
    expect(none.elements[0]!.style.prop3d).not.toHaveProperty('soundAssetIds');
  });

  it('refuses asset ids, unknown keys and too much data; files without sounds still parse', () => {
    const ok = (input: unknown) => seatMapFileSchema.safeParse(input).success;
    expect(ok(file({}))).toBe(true);
    expect(seatMapFileSchema.parse(file({}))).not.toHaveProperty('sounds');
    expect(ok(file({ soundAssetIds: [A] }))).toBe(false);
    expect(ok(file({ soundKeys: ['nope'] }))).toBe(false);
    expect(ok(file({}, { sounds: [sound('s1'), sound('s1')] }))).toBe(false);
    expect(ok(file({}, { sounds: [{ ...sound('s1'), file: 'sounds/a.mp3' }] }))).toBe(false);
    const path = (p: string) =>
      ok(file({}, { sounds: [{ ...sound('s1'), data: undefined, file: p }] }));
    expect(path('sounds/aaaaaaaa-a.mp3')).toBe(true);
    expect(path('sounds/../a.mp3')).toBe(false);
    expect(path('models/a.mp3')).toBe(false);
    expect(path('sounds/a.exe')).toBe(false);
    expect(ok(file({}, { sounds: [{ ...sound('s1'), sizeBytes: SOUND_MAX_BYTES + 1 }] }))).toBe(
      false,
    );
    const many = Array.from({ length: 33 }, (_, i) => ({
      ...sound(`s${i}`),
      sizeBytes: SOUND_MAX_BYTES,
    }));
    expect(ok(file({}, { sounds: many }))).toBe(false);
  });
});
