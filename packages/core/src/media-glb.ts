import { createHash } from 'node:crypto';

/**
 * Validation of binary glTF (GLB 2.0) uploads for 3D hall models. Dependency-free: the 12-byte
 * header and the chunk table are parsed by hand, the JSON chunk is checked for external
 * references (a hall model must be self-contained – the shop viewer fetches nothing else).
 */

const GLB_MAGIC = 0x46546c67; // "glTF" little endian
const CHUNK_JSON = 0x4e4f534a; // "JSON"
const CHUNK_BIN = 0x004e4942; // "BIN\0"

export type GlbRejection =
  'NOT_GLB' | 'VERSION' | 'LENGTH' | 'CHUNKS' | 'JSON' | 'EXTERNAL_URI' | 'EXTENSIONS_REQUIRED';

/** Largest accepted JSON chunk (checked before it is decoded). */
export const GLB_MAX_JSON_BYTES = 8 * 1024 * 1024;

export type GlbCheck = { ok: true } | { ok: false; reason: GlbRejection };

const DATA_URI = /^data:[^,]*,/i;

const fail = (reason: GlbRejection): GlbCheck => ({ ok: false, reason });

/** True when the bytes start with the `glTF` magic (cheap sniff before the full check). */
export function hasGlbMagic(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x67 &&
    bytes[1] === 0x6c &&
    bytes[2] === 0x54 &&
    bytes[3] === 0x46
  );
}

/** Full structural check; never throws. */
export function checkGlb(bytes: Uint8Array): GlbCheck {
  if (bytes.byteLength < 20 || !hasGlbMagic(bytes)) return fail('NOT_GLB');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== GLB_MAGIC) return fail('NOT_GLB');
  if (view.getUint32(4, true) !== 2) return fail('VERSION');
  if (view.getUint32(8, true) !== bytes.byteLength) return fail('LENGTH');

  let offset = 12;
  let json: Uint8Array | null = null;
  let index = 0;
  while (offset < bytes.byteLength) {
    if (offset + 8 > bytes.byteLength) return fail('CHUNKS');
    const length = view.getUint32(offset, true);
    const type = view.getUint32(offset + 4, true);
    const start = offset + 8;
    if (index === 0 && type === CHUNK_JSON && length > GLB_MAX_JSON_BYTES) return fail('JSON');
    if (length % 4 !== 0 || start + length > bytes.byteLength) return fail('CHUNKS');
    if (index === 0) {
      if (type !== CHUNK_JSON) return fail('CHUNKS');
      json = bytes.subarray(start, start + length);
    } else if (index === 1) {
      if (type !== CHUNK_BIN) return fail('CHUNKS');
    }
    // Further chunks are ignored by the glTF spec (extension data).
    index += 1;
    offset = start + length;
  }
  if (!json) return fail('CHUNKS');

  let doc: unknown;
  try {
    doc = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json));
  } catch {
    return fail('JSON');
  }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return fail('JSON');
  const asset = (doc as { asset?: { version?: unknown } }).asset;
  if (!asset || typeof asset !== 'object' || String(asset.version) !== '2.0')
    return fail('VERSION');

  // Required extensions (Draco, meshopt, KTX2 …) would need decoders the viewer does not ship.
  const required = (doc as { extensionsRequired?: unknown }).extensionsRequired;
  if (required !== undefined && (!Array.isArray(required) || required.length > 0)) {
    return fail('EXTENSIONS_REQUIRED');
  }
  for (const section of ['buffers', 'images'] as const) {
    const list = (doc as Record<string, unknown>)[section];
    if (list === undefined) continue;
    if (!Array.isArray(list)) return fail('JSON');
    for (const entry of list) if (!entry || typeof entry !== 'object') return fail('JSON');
  }
  // Every `uri` anywhere (buffers, images, extension objects) must be an embedded data URI.
  // Iterative walk: the document is attacker-controlled and may be deeply nested.
  const stack: unknown[] = [doc];
  while (stack.length > 0) {
    const node = stack.pop();
    if (!node || typeof node !== 'object') continue;
    if (Array.isArray(node)) {
      for (const item of node) stack.push(item);
      continue;
    }
    for (const [key, value] of Object.entries(node)) {
      if (key === 'uri') {
        if (typeof value !== 'string' || !DATA_URI.test(value)) return fail('EXTERNAL_URI');
      } else {
        stack.push(value);
      }
    }
  }
  return { ok: true };
}

export const GLB_REJECTION_MESSAGE: Record<GlbRejection, string> = {
  NOT_GLB: 'Only binary glTF (.glb) models are supported',
  VERSION: 'Only glTF version 2.0 is supported',
  LENGTH: 'The GLB file is truncated or its length is inconsistent',
  CHUNKS: 'The GLB file structure is invalid',
  JSON: 'The GLB scene description is invalid',
  EXTERNAL_URI: 'The GLB must be self-contained (no external file references)',
  EXTENSIONS_REQUIRED:
    'The GLB requires glTF extensions (e.g. Draco, meshopt, KTX2) that the viewer does not support',
};

const checked = new WeakMap<Uint8Array, GlbCheck>();
const hashes = new WeakMap<Uint8Array, string>();

/** `checkGlb`, remembered per byte array (a plan import verifies the same bytes several times). */
export function checkGlbOnce(bytes: Uint8Array): GlbCheck {
  let result = checked.get(bytes);
  if (!result) {
    result = checkGlb(bytes);
    checked.set(bytes, result);
  }
  return result;
}

/** Lower-case hex SHA-256, remembered per byte array. */
export function sha256Once(bytes: Uint8Array): string {
  let hash = hashes.get(bytes);
  if (!hash) {
    hash = createHash('sha256').update(bytes).digest('hex');
    hashes.set(bytes, hash);
  }
  return hash;
}
