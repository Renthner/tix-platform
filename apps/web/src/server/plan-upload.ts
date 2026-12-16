import 'server-only';
import { runExclusive } from '@tix/core';
import { SEAT_MAP_FILE_BASE_BYTES, SEAT_MAP_FILE_MAX_BYTES, type AdminRole } from '@tix/shared';
import { apiError } from '@/server/http';
import { demoRestricted } from '@/server/demo';

/** Multipart framing around the file. */
const FRAMING_BYTES = 64 * 1024;

/** Body read deadline: 60 s plus the time a 256 KiB/s link needs for the declared size (max 15 min). */
const BODY_BASE_MS = 60_000;
const BODY_BYTES_PER_SEC = 256 * 1024;
const BODY_MAX_MS = 15 * 60_000;
/** Uploads in flight (reading, waiting or processing): more get 503, so bodies cannot pile up. */
const MAX_INFLIGHT = 3;
let inflight = 0;

type BodyResult = { blob: Blob } | { error: 'slow' | 'too-large' };

/**
 * Reads the request body completely within the deadline and at most `limit` bytes; reports 'slow'
 * when the client is too slow or the connection fails, 'too-large' when it sends more than allowed.
 */
async function readBody(request: Request, limit: number, deadlineMs: number): Promise<BodyResult> {
  if (!request.body) return { blob: new Blob([]) };
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    void reader.cancel().catch(() => undefined);
  }, deadlineMs);
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        void reader.cancel().catch(() => undefined);
        return { error: 'too-large' };
      }
      chunks.push(value);
    }
  } catch {
    return { error: 'slow' };
  } finally {
    clearTimeout(timer);
  }
  if (timedOut) return { error: 'slow' };
  return { blob: new Blob(chunks as BlobPart[]) };
}

/**
 * Guards a plan file upload (import / replace / preview): Content-Length is required (411), the
 * public demo accepts plans without models only (the 40 MiB base size; models cannot be added
 * there), the body is read completely (60 s deadline) BEFORE the process-wide exclusive slot is
 * taken, and the processing then runs one upload at a time per process so that the memory of
 * parsing does not add up. `fn` receives the parsed multipart form.
 */
export async function withPlanUpload(
  request: Request,
  session: { roles: readonly AdminRole[] },
  fn: (form: FormData | null) => Promise<Response>,
): Promise<Response> {
  const raw = request.headers.get('content-length');
  const declared = raw === null ? NaN : Number(raw);
  if (!Number.isFinite(declared) || declared < 0) {
    return apiError('LENGTH_REQUIRED', 'Content-Length is required', 411);
  }
  const cap = demoRestricted(session) ? SEAT_MAP_FILE_BASE_BYTES : SEAT_MAP_FILE_MAX_BYTES;
  if (declared > cap + FRAMING_BYTES) {
    return apiError('SEATMAP_FILE_TOO_LARGE', 'The plan file is too large', 413);
  }
  if (inflight >= MAX_INFLIGHT) return busy();
  inflight += 1;
  try {
    const deadline = Math.min(BODY_MAX_MS, BODY_BASE_MS + (declared / BODY_BYTES_PER_SEC) * 1000);
    const read = await readBody(request, cap + FRAMING_BYTES, deadline);
    if ('error' in read) {
      return read.error === 'too-large'
        ? apiError('SEATMAP_FILE_TOO_LARGE', 'The plan file is too large', 413)
        : apiError('SEATMAP_UPLOAD_FAILED', 'The upload was incomplete or too slow', 408);
    }
    let blob: Blob | null = read.blob;
    const contentType = request.headers.get('content-type') ?? '';
    return await runExclusive(async () => {
      const response = new Response(blob, { headers: { 'content-type': contentType } });
      blob = null;
      return fn(await response.formData().catch(() => null));
    });
  } finally {
    inflight -= 1;
  }
}

function busy() {
  const res = apiError(
    'SEATMAP_UPLOAD_BUSY',
    'Other plan uploads are running, try again soon',
    503,
  );
  res.headers.set('retry-after', '30');
  return res;
}
