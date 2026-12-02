import { randomBytes } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import { SEAT_MAP_ARCHIVE_MAX_BYTES } from '@tix/shared';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

async function collect(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let n = 0;
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    n += value.byteLength;
  }
  const all = new Uint8Array(n);
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.byteLength;
  }
  return all;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
import { DomainError } from '../src/context';
import { parseSeatMapFile } from '../src/seatmaps/export-import';
import { planArchiveStream, readPlanArchive } from '../src/seatmaps/export-archive';
import {
  ExclusiveBusyError,
  exclusiveWaiting,
  holdExclusive,
  runExclusive,
} from '../src/seatmaps/exclusive';

/** Regression tests for hostile plan archives (central-directory tricks, lying sizes, bombs). */

function fail(fn: () => unknown): DomainError {
  try {
    fn();
  } catch (err) {
    if (err instanceof DomainError) return err;
    throw err;
  }
  throw new Error('expected a DomainError');
}

function locate(z: Uint8Array, sig: number) {
  for (let i = z.length - 22; i >= 0; i--) {
    if (z[i] === 0x50 && z[i + 1] === 0x4b && z[i + 2] === sig && z[i + 3] === sig + 1) return i;
  }
  throw new Error('signature not found');
}

/** Replaces the central directory by `records` (copies of the first record under new names). */
function withRecords(z: Uint8Array, names: string[], patch: (dv: DataView) => void): Uint8Array {
  const cd = locate(z, 1);
  const eo = locate(z, 5);
  const first = z.slice(cd, eo);
  const nameLen = new DataView(first.buffer).getUint16(28, true);
  const rest = first.subarray(46 + nameLen);
  const records = names.map((name) => {
    const nm = strToU8(name);
    const rec = new Uint8Array(46 + nm.length + rest.length);
    rec.set(first.subarray(0, 46));
    rec.set(nm, 46);
    rec.set(rest, 46 + nm.length);
    const dv = new DataView(rec.buffer);
    dv.setUint16(28, nm.length, true);
    patch(dv);
    return rec;
  });
  const cdBytes = new Uint8Array(records.reduce((n, r) => n + r.length, 0));
  let at = 0;
  for (const r of records) {
    cdBytes.set(r, at);
    at += r.length;
  }
  const eocd = z.slice(eo);
  const ev = new DataView(eocd.buffer);
  ev.setUint16(8, names.length, true);
  ev.setUint16(10, names.length, true);
  ev.setUint32(12, cdBytes.length, true);
  ev.setUint32(16, cd, true);
  const all = new Uint8Array(cd + cdBytes.length + eocd.length);
  all.set(z.subarray(0, cd));
  all.set(cdBytes, cd);
  all.set(eocd, cd + cdBytes.length);
  return all;
}

describe('plan archive reader (hostile input)', () => {
  it('reads a well-formed archive', () => {
    const z = zipSync({
      'plan.tixplan.json': strToU8('{}'),
      'models/aaaaaaaa-a.glb': new Uint8Array(10),
    });
    const archive = readPlanArchive(z);
    expect(archive.json.byteLength).toBe(2);
    expect(archive.models.get('models/aaaaaaaa-a.glb')?.byteLength).toBe(10);
  });

  it('rejects many central-directory records that point at one local header', () => {
    const z = zipSync({ 'models/a.glb': [new Uint8Array(8 * 1024 * 1024), { level: 0 }] });
    const hostile = withRecords(
      z,
      [0, 1, 2, 3, 4, 5].map((n) => `models/x${n}-a.glb`),
      () => undefined,
    );
    expect(hostile.length).toBeLessThan(9 * 1024 * 1024);
    expect(fail(() => readPlanArchive(hostile)).details).toMatchObject({
      reason: 'OVERLAPPING_ENTRIES',
    });
  });

  it('rejects a stored entry whose declared original size lies', () => {
    const z = zipSync({ 'models/aaaaaaaa-a.glb': [new Uint8Array(5000), { level: 0 }] });
    const hostile = withRecords(z, ['models/aaaaaaaa-a.glb'], (dv) => dv.setUint32(24, 1, true));
    expect(fail(() => readPlanArchive(hostile)).details).toMatchObject({ reason: 'SIZE_MISMATCH' });
  });

  it('does not inflate a compressed-zeros stream past its declared size', () => {
    // ~64 MiB of zeros compress to ~64 KB; the entry claims 70,000 bytes (plausible for the
    // compressed size, so only the output limit can stop it).
    const zeros = deflateRawSync(Buffer.alloc(64 * 1024 * 1024), { level: 9 });
    const z = zipSync({ 'models/aaaaaaaa-a.glb': [new Uint8Array(70_000), { level: 0 }] });
    const cd = locate(z, 1);
    const header = z.indexOf(0x50); // first local header is at 0
    expect(header).toBe(0);
    const dv = new DataView(z.buffer, z.byteOffset);
    const nameLen = dv.getUint16(26, true);
    const dataAt = 30 + nameLen + dv.getUint16(28, true);
    // Build: local header (method 8, sizes patched) + zeros stream + central directory + EOCD.
    const head = z.slice(0, dataAt);
    const hv = new DataView(head.buffer);
    hv.setUint16(8, 8, true);
    hv.setUint32(18, zeros.length, true);
    hv.setUint32(22, 70_000, true);
    const cdBytes = z.slice(cd);
    const cv = new DataView(cdBytes.buffer);
    cv.setUint16(10, 8, true);
    cv.setUint32(20, zeros.length, true);
    cv.setUint32(24, 70_000, true);
    const eocdAt = locate(cdBytes, 5);
    new DataView(cdBytes.buffer).setUint32(eocdAt + 16, head.length + zeros.length, true);
    const hostile = new Uint8Array(head.length + zeros.length + cdBytes.length);
    hostile.set(head);
    hostile.set(zeros, head.length);
    hostile.set(cdBytes, head.length + zeros.length);
    const started = Date.now();
    expect(fail(() => readPlanArchive(hostile)).details).toMatchObject({ reason: 'CORRUPT' });
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('rejects an archive over the size cap before reading it', () => {
    const big = new Uint8Array(SEAT_MAP_ARCHIVE_MAX_BYTES + 1);
    big.set([0x50, 0x4b, 0x03, 0x04]);
    expect(fail(() => parseSeatMapFile(big)).code).toBe('SEATMAP_FILE_TOO_LARGE');
  });

  it('reads back what planArchiveStream writes, also for incompressible models', async () => {
    for (const size of [200 * 1024, 1024 * 1024 + 7, 20 * 1024 * 1024]) {
      const model = new Uint8Array(randomBytes(size));
      const z = await collect(
        planArchiveStream(strToU8('{}'), new Map([['models/aaaaaaaa-r.glb', model]])),
      );
      const archive = readPlanArchive(z);
      expect(Buffer.from(archive.models.get('models/aaaaaaaa-r.glb')!).equals(model)).toBe(true);
    }
  });

  it('reads back a highly compressible model (no ratio rule)', async () => {
    const z = await collect(
      planArchiveStream(
        strToU8('{}'),
        new Map([['models/aaaaaaaa-z.glb', new Uint8Array(2 << 20)]]),
      ),
    );
    expect(readPlanArchive(z).models.get('models/aaaaaaaa-z.glb')?.byteLength).toBe(2 << 20);
  });

  it('rejects an entry whose CRC-32 does not match', async () => {
    const z = await collect(planArchiveStream(strToU8('{"a":1}'), new Map()));
    const cd = locate(z, 1);
    new DataView(z.buffer, z.byteOffset).setUint32(cd + 16, 0x12345678, true);
    expect(fail(() => readPlanArchive(z)).details).toMatchObject({ reason: 'CORRUPT' });
  });
});

describe('exclusive slot', () => {
  it('an abort before streaming releases the slot', async () => {
    const ctl = new AbortController();
    ctl.abort();
    expect(await holdExclusive(ctl.signal)).toBeNull();
    let ran = false;
    await runExclusive(async () => {
      ran = true;
    });
    expect(ran).toBe(true);
  });

  it('an abort while holding releases the slot', async () => {
    const ctl = new AbortController();
    const release = await holdExclusive(ctl.signal);
    expect(release).not.toBeNull();
    let ran = false;
    const next = runExclusive(async () => {
      ran = true;
    });
    await sleep(20);
    expect(ran).toBe(false);
    ctl.abort();
    await next;
    expect(ran).toBe(true);
  });

  it('a stalled stream consumer errors the stream and releases the slot', async () => {
    const release = await holdExclusive();
    let done = 0;
    const stream = planArchiveStream(strToU8('{}'), new Map(), {
      idleTimeoutMs: 50,
      onDone: () => {
        done += 1;
        release?.();
      },
    });
    await sleep(150); // nobody reads
    expect(done).toBe(1);
    await expect(stream.getReader().read()).rejects.toThrow(/timed out/);
    await runExclusive(async () => undefined);
  });

  it('a cancelled stream calls onDone once', async () => {
    let done = 0;
    const stream = planArchiveStream(strToU8('{}'), new Map(), { onDone: () => (done += 1) });
    await stream.cancel();
    expect(done).toBe(1);
  });

  it('a never-settling job cannot block the queue', async () => {
    void runExclusive(() => new Promise<never>(() => undefined), { holdMs: 50 });
    const started = Date.now();
    await runExclusive(async () => undefined);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('refuses more waiters than allowed', async () => {
    let open: () => void = () => undefined;
    const gate = new Promise<void>((r) => (open = r));
    const first = runExclusive(() => gate);
    await sleep(0);
    const w1 = runExclusive(async () => undefined, { maxWaiting: 2 });
    const w2 = runExclusive(async () => undefined, { maxWaiting: 2 });
    expect(exclusiveWaiting()).toBe(2);
    await expect(runExclusive(async () => undefined, { maxWaiting: 2 })).rejects.toBeInstanceOf(
      ExclusiveBusyError,
    );
    open();
    await Promise.all([first, w1, w2]);
    expect(exclusiveWaiting()).toBe(0);
  });
});
