import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';
import { Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import {
  MODEL_MAX_BYTES,
  SEAT_MAP_ARCHIVE_JSON_NAME,
  SEAT_MAP_ARCHIVE_MAX_BYTES,
  SEAT_MAP_ARCHIVE_MAX_ENTRIES,
  SEAT_MAP_ARCHIVE_MODELS_DIR,
  SEAT_MAP_ARCHIVE_README_NAME,
  SEAT_MAP_ARCHIVE_SOUNDS_DIR,
  SEAT_MAP_FILE_BASE_BYTES,
  SEAT_MAP_MODELS_MAX_BYTES,
  SOUND_MAX_BYTES,
} from '@tix/shared';
import { DomainError } from '../context';

/**
 * Plan archive (`*.tixplan.zip`): `plan.tixplan.json` + `models/<sha8>-<name>.glb` +
 * `sounds/<sha8>-<name>.(mp3|ogg|wav|m4a)` + `README.txt`.
 *
 * Reading never touches the file system: the central directory is parsed here (ZIP64, encrypted
 * and multi-disk archives are refused), only the exact names above are accepted (so path
 * traversal, absolute / backslash / NUL names, nested folders and symlinks have nothing to act
 * on), and declared sizes, deflate plausibility and overlapping entries are checked before
 * anything is inflated. Each entry is then inflated with a hard output limit of its declared
 * size (`maxOutputLength`), so a lying size or a compressed-zeros bomb costs neither memory nor
 * CPU beyond the caps; the decoded length must equal the declared one.
 */

const MAX_README_BYTES = 64 * 1024;
const MODEL_PATH = /^models\/[A-Za-z0-9._-]{1,200}\.glb$/;
const SOUND_PATH = /^sounds\/[A-Za-z0-9._-]{1,200}\.(mp3|ogg|wav|m4a)$/;

export interface PlanArchive {
  json: Uint8Array;
  /** Archive path (`models/…glb`) → GLB bytes. */
  models: Map<string, Uint8Array>;
  /** Archive path (`sounds/…`) → sound bytes. */
  sounds: Map<string, Uint8Array>;
}

/** Local file header (or the end-of-central-directory of an empty archive). */
export function isZipBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    ((bytes[2] === 0x03 && bytes[3] === 0x04) || (bytes[2] === 0x05 && bytes[3] === 0x06))
  );
}

function bad(reason: string, message = 'The plan archive is invalid'): DomainError {
  return new DomainError('SEATMAP_ARCHIVE_INVALID', message, 422, { reason });
}

const corrupt = () => bad('CORRUPT', 'The plan archive is corrupt');
const tooLarge = (message: string, details?: Record<string, unknown>) =>
  new DomainError('SEATMAP_ARCHIVE_TOO_LARGE', message, 413, details);

interface CdEntry {
  name: string;
  method: number;
  size: number;
  originalSize: number;
  crc: number;
  /** Offset of the local file header. */
  offset: number;
}

const u16 = (v: DataView, at: number) => v.getUint16(at, true);
const u32 = (v: DataView, at: number) => v.getUint32(at, true);

/** The central directory (EOCD located from the end; ZIP64 and multi-disk archives are refused). */
function readCentralDirectory(
  bytes: Uint8Array,
  view: DataView,
): { entries: CdEntry[]; cdStart: number } {
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (u32(view, i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw corrupt();
  const count = u16(view, eocd + 10);
  const cdSize = u32(view, eocd + 12);
  const cdStart = u32(view, eocd + 16);
  if (u16(view, eocd + 4) !== 0 || u16(view, eocd + 6) !== 0 || u16(view, eocd + 8) !== count) {
    throw bad('UNSUPPORTED_ARCHIVE');
  }
  if (count === 0xffff || cdSize === 0xffffffff || cdStart === 0xffffffff) {
    throw bad('UNSUPPORTED_ARCHIVE');
  }
  if (count > SEAT_MAP_ARCHIVE_MAX_ENTRIES) throw bad('TOO_MANY_ENTRIES');
  if (cdStart + cdSize > eocd) throw corrupt();
  const entries: CdEntry[] = [];
  let at = cdStart;
  for (let n = 0; n < count; n++) {
    if (at + 46 > cdStart + cdSize || u32(view, at) !== 0x02014b50) throw corrupt();
    const flags = u16(view, at + 8);
    const nameLen = u16(view, at + 28);
    const next = at + 46 + nameLen + u16(view, at + 30) + u16(view, at + 32);
    if (next > cdStart + cdSize) throw corrupt();
    if (flags & 1) throw bad('UNSUPPORTED_COMPRESSION');
    const size = u32(view, at + 20);
    const originalSize = u32(view, at + 24);
    const offset = u32(view, at + 42);
    if (size === 0xffffffff || originalSize === 0xffffffff || offset === 0xffffffff) {
      throw bad('UNSUPPORTED_ARCHIVE');
    }
    entries.push({
      name: new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLen)),
      method: u16(view, at + 10),
      size,
      originalSize,
      crc: u32(view, at + 16),
      offset,
    });
    at = next;
  }
  return { entries, cdStart };
}

export function readPlanArchive(bytes: Uint8Array): PlanArchive {
  if (bytes.byteLength > SEAT_MAP_ARCHIVE_MAX_BYTES) {
    throw new DomainError('SEATMAP_FILE_TOO_LARGE', 'The plan file is too large', 413);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const { entries, cdStart } = readCentralDirectory(bytes, view);
  const seen = new Set<string>();
  const wanted: { entry: CdEntry; start: number }[] = [];
  let modelTotal = 0;
  let sizeSum = 0;
  // Pass 1: metadata only (nothing is inflated before every entry has been checked).
  for (const entry of entries) {
    const { name, size, originalSize, method } = entry;
    if (
      name.includes('\0') ||
      name.includes('\\') ||
      name.startsWith('/') ||
      name.split('/').some((part) => part === '..' || part === '.')
    ) {
      throw bad('UNSAFE_PATH');
    }
    const lower = name.toLowerCase();
    if (seen.has(lower)) throw bad('DUPLICATE_ENTRY');
    seen.add(lower);
    // The (empty) folder entries some tools add.
    if (name === SEAT_MAP_ARCHIVE_MODELS_DIR || name === SEAT_MAP_ARCHIVE_SOUNDS_DIR) continue;
    let cap: number;
    if (name === SEAT_MAP_ARCHIVE_JSON_NAME) cap = SEAT_MAP_FILE_BASE_BYTES;
    else if (name === SEAT_MAP_ARCHIVE_README_NAME) cap = MAX_README_BYTES;
    else if (MODEL_PATH.test(name)) cap = MODEL_MAX_BYTES;
    else if (SOUND_PATH.test(name)) cap = SOUND_MAX_BYTES;
    else throw bad('UNEXPECTED_ENTRY', 'The plan archive contains unexpected files');
    if (method !== 0 && method !== 8) throw bad('UNSUPPORTED_COMPRESSION');
    if (originalSize > cap) throw tooLarge('A file in the plan archive is too large', { name });
    if (MODEL_PATH.test(name) || SOUND_PATH.test(name)) {
      modelTotal += originalSize;
      if (modelTotal > SEAT_MAP_MODELS_MAX_BYTES) {
        throw tooLarge('The models and sounds in the plan archive are too large in total');
      }
    }
    // Stored entries are exactly as long as declared. A deflate stream's size is not bounded by
    // the original (incompressible data grows); the work is bounded by the output limit, the
    // caps above, the archive bounds and the overlap checks.
    if (method === 0 && size !== originalSize) throw bad('SIZE_MISMATCH', corrupt().message);
    // Entries that do not overlap can never add up to more than the archive itself.
    sizeSum += size;
    if (sizeSum > bytes.byteLength) throw bad('OVERLAPPING_ENTRIES');
    // Local header → data range, which must lie before the central directory.
    const h = entry.offset;
    if (h + 30 > cdStart || u32(view, h) !== 0x04034b50) throw corrupt();
    const start = h + 30 + u16(view, h + 26) + u16(view, h + 28);
    if (start + size > cdStart) throw corrupt();
    wanted.push({ entry, start });
  }
  // No two entries may share bytes (many records pointing at one local header).
  const ranges = wanted.map((w) => [w.entry.offset, w.start + w.entry.size] as const);
  ranges.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < ranges.length; i++) {
    if (ranges[i]![0] < ranges[i - 1]![1]) throw bad('OVERLAPPING_ENTRIES');
  }
  // Pass 2: decode, bounded by the declared size.
  const files = new Map<string, Uint8Array>();
  for (const { entry, start } of wanted) {
    const raw = bytes.subarray(start, start + entry.size);
    let data: Uint8Array;
    if (entry.method === 0) data = raw;
    else {
      try {
        // maxOutputLength stops the inflater at the declared size (a lie costs nothing).
        data = inflateRawSync(raw, { maxOutputLength: Math.max(entry.originalSize, 1) });
      } catch {
        throw corrupt();
      }
    }
    if (data.byteLength !== entry.originalSize) throw bad('SIZE_MISMATCH', corrupt().message);
    if (crc32(data) !== entry.crc) throw corrupt();
    files.set(entry.name, data);
  }
  const json = files.get(SEAT_MAP_ARCHIVE_JSON_NAME);
  if (!json) throw bad('MISSING_PLAN', `The plan archive has no ${SEAT_MAP_ARCHIVE_JSON_NAME}`);
  const models = new Map<string, Uint8Array>();
  const sounds = new Map<string, Uint8Array>();
  for (const [name, data] of files) {
    if (MODEL_PATH.test(name)) models.set(name, data);
    else if (SOUND_PATH.test(name)) sounds.set(name, data);
  }
  return { json, models, sounds };
}

const README = `Seat plan archive
=================

plan.tixplan.json   The seat plan (sections, rows, seats, symbols, images, 3D view).
models/*.glb        The 3D models the plan uses, as ordinary binary glTF files.
                    Each file appears once; the file name starts with the first
                    characters of its SHA-256 hash.
sounds/*            Sounds of 3D objects (MP3, OGG, WAV or M4A), named the same way.

To edit a model: open the .glb file in a glTF editor (for example Blender), export it
as .glb again, upload it in the media library and select it in the 3D view.

Do not rename entries and do not add files: the importer only accepts
plan.tixplan.json, models/*.glb and sounds/*.
`;

export interface PlanArchiveStreamOptions {
  modified?: Date;
  /** Runs once when the stream has finished, failed, been cancelled or timed out. */
  onDone?: () => void;
  /** Hard limit for the whole stream (default 10 min). */
  totalTimeoutMs?: number;
  /** Error out when nobody pulled for this long (default 2 min): a stalled consumer. */
  idleTimeoutMs?: number;
}

/** True when a quick deflate of the head of `data` saves less than 5 % (textures, JPEG, PNG). */
function incompressible(data: Uint8Array): boolean {
  if (data.byteLength < 64 * 1024) return false;
  const sample = data.subarray(0, 64 * 1024);
  return deflateRawSync(sample, { level: 1 }).byteLength > sample.byteLength * 0.95;
}

/**
 * The archive as a byte stream, written one 256 KiB slice per pull (the models are never copied
 * into a single buffer). Files that do not compress are stored. `models` holds every binary entry
 * of the plan (models and sounds, keyed by archive path).
 */
export function planArchiveStream(
  json: Uint8Array,
  models: ReadonlyMap<string, Uint8Array>,
  options: PlanArchiveStreamOptions = {},
): ReadableStream<Uint8Array> {
  const queue: { name: string; data: Uint8Array; level: 0 | 3 | 6 }[] = [
    { name: SEAT_MAP_ARCHIVE_JSON_NAME, data: json, level: 6 },
    ...[...models].map(([name, data]) => ({
      name,
      data,
      level: incompressible(data) ? (0 as const) : (3 as const),
    })),
    { name: SEAT_MAP_ARCHIVE_README_NAME, data: new TextEncoder().encode(README), level: 6 },
  ];
  const modified = options.modified ?? new Date();
  const mtime = modified.getFullYear() >= 1980 ? modified : new Date(2020, 0, 1);
  const SLICE = 256 * 1024;
  let zip: Zip;
  let index = 0;
  let done = false;
  let current: {
    item: (typeof queue)[number];
    at: number;
    entry: ZipDeflate | ZipPassThrough;
  } | null = null;
  let controllerRef: ReadableStreamDefaultController<Uint8Array> | undefined;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  let totalTimer: ReturnType<typeof setTimeout> | undefined;
  const finish = () => {
    if (done) return;
    done = true;
    clearTimeout(idleTimer);
    clearTimeout(totalTimer);
    options.onDone?.();
  };
  const timeout = (what: string) => () => {
    if (done) return;
    try {
      controllerRef?.error(new Error(`Plan archive stream timed out (${what})`));
    } finally {
      finish();
    }
  };
  const armIdle = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(timeout('idle'), options.idleTimeoutMs ?? 2 * 60 * 1000);
    idleTimer.unref?.();
  };
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controllerRef = controller;
      totalTimer = setTimeout(timeout('total'), options.totalTimeoutMs ?? 10 * 60 * 1000);
      totalTimer.unref?.();
      armIdle();
      zip = new Zip((err, chunk, final) => {
        if (err) {
          controller.error(err);
          finish();
        } else {
          controller.enqueue(chunk);
          if (final) {
            controller.close();
            finish();
          }
        }
      });
    },
    pull(controller) {
      armIdle();
      // One slice per step, as long as the consumer wants more (backpressure): a model is
      // written as it is read, never queued as a whole.
      try {
        while (!done && (controller.desiredSize ?? 0) > 0) {
          if (!current) {
            const item = queue[index];
            if (!item) return;
            const entry =
              item.level === 0
                ? new ZipPassThrough(item.name)
                : new ZipDeflate(item.name, { level: item.level });
            entry.mtime = mtime;
            current = { item, at: 0, entry };
            zip.add(entry);
          }
          const { item, entry } = current;
          if (current.at < item.data.byteLength) {
            entry.push(item.data.subarray(current.at, current.at + SLICE), false);
            current.at += SLICE;
          } else {
            entry.push(new Uint8Array(0), true);
            current = null;
            index += 1;
            if (index >= queue.length) zip.end();
          }
        }
      } catch (err) {
        controller.error(err);
        finish();
      }
    },
    cancel() {
      finish();
    },
  });
}
