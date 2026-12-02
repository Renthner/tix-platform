import {
  exportSeatMap,
  exportSeatMapArchive,
  getSeatMapMeta,
  ExclusiveBusyError,
  holdExclusive,
  planArchiveStream,
} from '@tix/core';
import { events } from '@tix/db';
import { SEAT_MAP_ARCHIVE_EXTENSION, SEAT_MAP_FILE_EXTENSION } from '@tix/shared';
import { eq } from 'drizzle-orm';
import { adminForApi } from '@/server/auth';
import { getCore } from '@/server/core';
import { apiError, handle, uuidParam } from '@/server/http';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

/**
 * GET – downloads the plan as a portable `.tixplan.json` file (no orders, no customer data).
 * `?includeModels=1` adds the GLB models of the 3D view and 3D objects: the download then is a
 * `.tixplan.zip` (plan JSON version 4 + `models/*.glb`, streamed); a plan without models stays
 * a plain JSON file.
 */
export async function GET(req: Request, { params }: Params) {
  return handle(async () => {
    if (!(await adminForApi(['EVENT_MANAGER']))) return apiError('FORBIDDEN', 'Not allowed', 403);
    const id = uuidParam.parse((await params).id);
    const core = getCore();
    const meta = await getSeatMapMeta(core.db, id);
    if (!meta) return apiError('NOT_FOUND', 'Seat map not found', 404);
    // The hidden plan of an admission-only event holds its contingents, not a seating plan: it is
    // exported with the event (event export), never as a plan file.
    if (meta.eventId) {
      const [owner] = await core.db
        .select({ seatingMode: events.seatingMode })
        .from(events)
        .where(eq(events.id, meta.eventId));
      if (owner?.seatingMode === 'ADMISSION') {
        return apiError(
          'EVENT_ADMISSION_ONLY',
          'Admission-only events have no seating plan to export',
          409,
        );
      }
    }
    const appVersion = process.env.npm_package_version ?? 'unknown';
    const withModels = new URL(req.url).searchParams.get('includeModels') === '1';
    const base = (name: string) =>
      name
        .normalize('NFKD')
        .replace(/[^a-zA-Z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .toLowerCase()
        .slice(0, 60) || 'seat-plan';
    if (withModels) {
      // HEAD runs this handler too; it must not take the slot or build anything.
      if (req.method === 'HEAD') {
        return new Response(null, {
          headers: { 'content-type': 'application/zip', 'cache-control': 'no-store' },
        });
      }
      // The archive (all models in memory + compression) is built one at a time per process; the
      // slot is held until the stream has finished, failed, been cancelled or timed out, and is
      // given back when the client goes away.
      let release: (() => void) | null;
      try {
        release = await holdExclusive(req.signal, { maxWaiting: 2 });
      } catch (err) {
        if (err instanceof ExclusiveBusyError) {
          const res = apiError('EXPORT_BUSY', 'Too many exports are running, try again soon', 503);
          res.headers.set('retry-after', '30');
          return res;
        }
        throw err;
      }
      if (!release) return new Response(null, { status: 499 });
      const done = release;
      try {
        const { file, modelFiles } = await exportSeatMapArchive(core, id, { appVersion });
        const name = base(file.plan.name);
        if (modelFiles.size > 0) {
          const json = new TextEncoder().encode(JSON.stringify(file));
          return new Response(planArchiveStream(json, modelFiles, { onDone: done }), {
            headers: {
              'content-type': 'application/zip',
              'content-disposition': `attachment; filename="${name}${SEAT_MAP_ARCHIVE_EXTENSION}"`,
              'cache-control': 'no-store',
            },
          });
        }
        done();
        return jsonDownload(file, name);
      } catch (err) {
        done();
        throw err;
      }
    }
    const file = await exportSeatMap(core, id, { appVersion });
    return jsonDownload(file, base(file.plan.name));
  });
}

function jsonDownload(file: { plan: { name: string } }, name: string) {
  return new Response(JSON.stringify(file), {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'content-disposition': `attachment; filename="${name}${SEAT_MAP_FILE_EXTENSION}"`,
      'cache-control': 'no-store',
    },
  });
}
