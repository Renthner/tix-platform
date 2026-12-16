/** Sounds of 3D objects without a database: public payload and plan files. */
import { createHash } from 'node:crypto';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { DomainError } from '../src/context';
import { parseSeatMapFile } from '../src/seatmaps/export-import';
import { publicElementStyle } from '../src/seatmaps/public';

const A = '11111111-1111-4111-8111-111111111111';
const NAME = 'sounds/aaaaaaaa-bang.ogg';
const ogg = (salt = 0) => new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0, 2, 0, 0, 0, 0, 0, salt]);
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

describe('public element style', () => {
  const style = {
    prop3d: { modelAssetId: A, baseMetres: 0, scale: 1, yawOffsetDeg: 0, soundAssetIds: [A] },
  };
  it('publishes sound ids only together with the 3D view', () => {
    expect(publicElementStyle('PROP_3D', style, true).prop3d?.soundAssetIds).toEqual([A]);
    expect(publicElementStyle('PROP_3D', style, false)).toEqual({});
    expect(publicElementStyle('SHAPE', style, true)).toEqual({});
  });
});

describe('sounds in uploaded plan files', () => {
  const plan = (sound: object) => ({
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
          style: { prop3d: { soundKeys: ['s1'] } },
        },
      ],
    },
    sounds: [{ key: 's1', filename: 'bang.ogg', ...sound }],
  });
  const entry = (bytes: Uint8Array) => ({
    file: NAME,
    sha256: sha(bytes),
    sizeBytes: bytes.byteLength,
  });
  const zip = (p: unknown, files: Record<string, Uint8Array>) =>
    zipSync({ 'plan.tixplan.json': strToU8(JSON.stringify(p)), ...files });
  const fail = (input: string | Uint8Array) => {
    try {
      parseSeatMapFile(input);
    } catch (err) {
      if (err instanceof DomainError)
        return { code: err.code, ...(err.details as { reason?: string }) };
      throw err;
    }
    throw new Error('expected a DomainError');
  };

  it('reads sounds from an archive and from base64', () => {
    expect(parseSeatMapFile(zip(plan(entry(ogg())), { [NAME]: ogg() })).sounds).toHaveLength(1);
    const inline = {
      ...entry(ogg()),
      file: undefined,
      data: Buffer.from(ogg()).toString('base64'),
    };
    expect(parseSeatMapFile(JSON.stringify(plan(inline))).sounds).toHaveLength(1);
  });

  it('refuses wrong content, hashes, names and entries', () => {
    const junk = new TextEncoder().encode('<script>alert(1)</script>');
    expect(fail(zip(plan(entry(junk)), { [NAME]: junk }))).toMatchObject({
      code: 'SEATMAP_SOUND_INVALID',
      reason: 'UNSUPPORTED_TYPE',
    });
    expect(fail(zip(plan(entry(ogg())), { [NAME]: ogg(1) }))).toMatchObject({
      reason: 'HASH_MISMATCH',
    });
    expect(fail(zip(plan(entry(ogg())), {}))).toMatchObject({ reason: 'FILE_MISSING' });
    expect(fail(JSON.stringify(plan(entry(ogg()))))).toMatchObject({ reason: 'NEEDS_ARCHIVE' });
    expect(fail(zip(plan(entry(ogg())), { [NAME]: ogg(), 'sounds/x.mp3': ogg() }))).toMatchObject({
      reason: 'UNUSED_ENTRY',
    });
    for (const name of ['sounds/a/b.ogg', 'sounds/a.html', 'a.ogg']) {
      expect(fail(zip(plan(entry(ogg())), { [name]: ogg() })).code).toBe('SEATMAP_ARCHIVE_INVALID');
    }
    const big = new Uint8Array(2 * 1024 * 1024 + 1);
    expect(fail(zip(plan(entry(ogg())), { [NAME]: big })).code).toBe('SEATMAP_ARCHIVE_TOO_LARGE');
  });
});
