import { describe, expect, it } from 'vitest';
import { GLB_MAX_JSON_BYTES, checkGlb, hasGlbMagic } from '../src/media-glb';

/** Builds a GLB in memory: JSON chunk (+ optional BIN chunk), 4-byte aligned. */
function glb(
  json: unknown,
  options: { bin?: Uint8Array; version?: number; lengthDelta?: number; rawJson?: string } = {},
): Uint8Array {
  const text = options.rawJson ?? JSON.stringify(json);
  const jsonBytes = new TextEncoder().encode(text);
  const jsonPadded = new Uint8Array(Math.ceil(jsonBytes.length / 4) * 4).fill(0x20);
  jsonPadded.set(jsonBytes);
  let bin: Uint8Array | null = null;
  if (options.bin) {
    bin = new Uint8Array(Math.ceil(options.bin.length / 4) * 4);
    bin.set(options.bin);
  }
  const total = 12 + 8 + jsonPadded.length + (bin ? 8 + bin.length : 0);
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, options.version ?? 2, true);
  view.setUint32(8, total + (options.lengthDelta ?? 0), true);
  view.setUint32(12, jsonPadded.length, true);
  view.setUint32(16, 0x4e4f534a, true);
  out.set(jsonPadded, 20);
  if (bin) {
    const o = 20 + jsonPadded.length;
    view.setUint32(o, bin.length, true);
    view.setUint32(o + 4, 0x004e4942, true);
    out.set(bin, o + 8);
  }
  return out;
}

const ASSET = { asset: { version: '2.0' } };

describe('checkGlb', () => {
  it('accepts a minimal GLB with and without a BIN chunk', () => {
    expect(checkGlb(glb(ASSET))).toEqual({ ok: true });
    expect(
      checkGlb(glb({ ...ASSET, buffers: [{ byteLength: 8 }] }, { bin: new Uint8Array(8) })),
    ).toEqual({ ok: true });
  });

  it('accepts embedded data URIs', () => {
    const doc = {
      ...ASSET,
      buffers: [{ byteLength: 1, uri: 'data:application/octet-stream;base64,AA==' }],
      images: [{ uri: 'data:image/png;base64,AA==' }],
    };
    expect(checkGlb(glb(doc))).toEqual({ ok: true });
  });

  it('rejects anything that is not a GLB', () => {
    expect(checkGlb(new Uint8Array(0))).toMatchObject({ ok: false, reason: 'NOT_GLB' });
    expect(
      checkGlb(new TextEncoder().encode('{"asset":{"version":"2.0"}} padding....')),
    ).toMatchObject({
      ok: false,
      reason: 'NOT_GLB',
    });
    expect(hasGlbMagic(glb(ASSET))).toBe(true);
    expect(hasGlbMagic(new Uint8Array([1, 2, 3, 4]))).toBe(false);
  });

  it('rejects other container versions and glTF asset versions', () => {
    expect(checkGlb(glb(ASSET, { version: 1 }))).toMatchObject({ reason: 'VERSION' });
    expect(checkGlb(glb({ asset: { version: '1.0' } }))).toMatchObject({ reason: 'VERSION' });
    expect(checkGlb(glb({}))).toMatchObject({ reason: 'VERSION' });
  });

  it('rejects an inconsistent total length (truncation)', () => {
    expect(checkGlb(glb(ASSET, { lengthDelta: 4 }))).toMatchObject({ reason: 'LENGTH' });
    expect(checkGlb(glb(ASSET).subarray(0, 30))).toMatchObject({ reason: 'LENGTH' });
  });

  it('rejects a chunk that runs past the end or a wrong first chunk type', () => {
    const bad = glb(ASSET);
    new DataView(bad.buffer).setUint32(12, 4000, true);
    expect(checkGlb(bad)).toMatchObject({ reason: 'CHUNKS' });
    const wrongType = glb(ASSET);
    new DataView(wrongType.buffer).setUint32(16, 0x004e4942, true);
    expect(checkGlb(wrongType)).toMatchObject({ reason: 'CHUNKS' });
  });

  it('rejects invalid JSON', () => {
    expect(checkGlb(glb(null, { rawJson: '{"asset": ' }))).toMatchObject({ reason: 'JSON' });
    expect(checkGlb(glb(null, { rawJson: '[]' }))).toMatchObject({ reason: 'JSON' });
    expect(checkGlb(glb({ ...ASSET, buffers: 'x' }))).toMatchObject({ reason: 'JSON' });
  });

  it('rejects external references in buffers and images', () => {
    const uris = ['scene.bin', 'https://example.com/a.bin', '//example.com/a.png', 'file:///x'];
    for (const uri of uris) {
      expect(checkGlb(glb({ ...ASSET, buffers: [{ byteLength: 1, uri }] }))).toMatchObject({
        reason: 'EXTERNAL_URI',
      });
      expect(checkGlb(glb({ ...ASSET, images: [{ uri }] }))).toMatchObject({
        reason: 'EXTERNAL_URI',
      });
    }
    expect(checkGlb(glb({ ...ASSET, images: [{ uri: 5 }] }))).toMatchObject({
      reason: 'EXTERNAL_URI',
    });
  });

  it('requires a real data URI (media type, comma, payload)', () => {
    for (const uri of ['data:', 'data:text/plain;base64', 'DATA:image/png;base64,AA==']) {
      const result = checkGlb(glb({ ...ASSET, images: [{ uri }] }));
      expect(result.ok).toBe(uri.includes(','));
    }
    expect(checkGlb(glb({ ...ASSET, images: [{ uri: 'data:' }] }))).toMatchObject({
      reason: 'EXTERNAL_URI',
    });
    expect(checkGlb(glb({ ...ASSET, images: [{ uri: 'data:text/plain;base64' }] }))).toMatchObject({
      reason: 'EXTERNAL_URI',
    });
  });

  it('rejects uris hidden in extension objects', () => {
    const doc = {
      ...ASSET,
      extensions: { VENDOR_ext: { deep: [{ uri: 'https://example.com/x' }] } },
    };
    expect(checkGlb(glb(doc))).toMatchObject({ reason: 'EXTERNAL_URI' });
    const embedded = {
      ...ASSET,
      extensions: { VENDOR_ext: { uri: 'data:image/png;base64,AA==' } },
    };
    expect(checkGlb(glb(embedded))).toEqual({ ok: true });
  });

  it('rejects required extensions (Draco, meshopt, KTX2 …) but not used ones', () => {
    expect(
      checkGlb(glb({ ...ASSET, extensionsRequired: ['KHR_draco_mesh_compression'] })),
    ).toMatchObject({ reason: 'EXTENSIONS_REQUIRED' });
    expect(checkGlb(glb({ ...ASSET, extensionsRequired: 'x' }))).toMatchObject({
      reason: 'EXTENSIONS_REQUIRED',
    });
    expect(
      checkGlb(glb({ ...ASSET, extensionsUsed: ['KHR_materials_unlit'], extensionsRequired: [] })),
    ).toEqual({ ok: true });
  });

  it('refuses an oversized JSON chunk before decoding it', () => {
    const big = glb(ASSET);
    // Declare a huge JSON chunk; the size check must fire before bounds or decoding errors.
    new DataView(big.buffer).setUint32(12, GLB_MAX_JSON_BYTES + 4, true);
    expect(checkGlb(big)).toMatchObject({ reason: 'JSON' });
  });
});
