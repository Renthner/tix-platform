'use server';

import { DomainError, eventTags, forgetSeatMapVersion, setSeatMapView3d } from '@tix/core';
import { z } from 'zod';
import { requireAdmin } from '@/server/auth';
import { demoRestricted } from '@/server/demo';
import { getCore } from '@/server/core';
import { audit } from './audit';
import { refreshShop } from './shop-refresh';

export type SaveSeatView3dResult =
  { ok: true } | { ok: false; code: string; issues?: { path: string; message: string }[] };

/**
 * Saves the 3D seat view scene of a seat map (`null` clears it). The scene is validated by
 * `seatView3dSchema`; hall model and prop assets must be VENUE_MODEL media of the library.
 */
export async function saveSeatView3dAction(
  seatMapId: string,
  config: unknown,
): Promise<SaveSeatView3dResult> {
  const session = await requireAdmin(['EVENT_MANAGER']);
  // Public demo: visitors may not change stored configuration.
  if (demoRestricted(session)) return { ok: false, code: 'DEMO_MODE' };
  if (!z.uuid().safeParse(seatMapId).success) return { ok: false, code: 'NOT_FOUND' };
  const core = getCore();
  try {
    const result = await setSeatMapView3d(core, seatMapId, config);
    await audit(core.db, session, 'seatmap.view3d', 'seat_map', seatMapId, {
      cleared: result.view3d === null,
      modelAssetId: result.view3d?.modelAssetId ?? null,
      props: result.view3d?.props.length ?? 0,
    });
    forgetSeatMapVersion(seatMapId);
    if (result.eventId) await refreshShop(eventTags(result.eventId));
    return { ok: true };
  } catch (err) {
    if (err instanceof DomainError) {
      const issues = err.details?.issues as { path: string; message: string }[] | undefined;
      return { ok: false, code: err.code, ...(issues ? { issues } : {}) };
    }
    throw err;
  }
}
