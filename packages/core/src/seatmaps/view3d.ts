import { mediaAssets, seatMapSections, seatMaps } from '@tix/db';
import { seatView3dSchema, view3dAssetIds, type SeatView3d } from '@tix/shared';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { DomainError, type CoreContext } from '../context';
import { getSeatMapMeta } from './document';

/**
 * 3D seat view scene of a seat map (`seat_maps.view_3d`). Separate from the editor document: it
 * has its own save path so a plan save never overwrites it and vice versa. The public payload
 * (`getPublicSeatMap`) carries it only when the event has the view switched on; a change bumps
 * the event's public map generation in the database (trigger), so cached snapshots are never
 * reused. Callers still drop the shop caches (`refreshShop`) so every instance notices at once.
 */

export async function getSeatMapView3d(
  ctx: Pick<CoreContext, 'db'>,
  seatMapId: string,
): Promise<SeatView3d | null> {
  const [row] = await ctx.db
    .select({ view3d: seatMaps.view3d })
    .from(seatMaps)
    .where(eq(seatMaps.id, seatMapId));
  if (!row) throw new DomainError('NOT_FOUND', 'Seat map not found', 404);
  if (!row.view3d) return null;
  const parsed = seatView3dSchema.safeParse(row.view3d);
  return parsed.success ? parsed.data : null;
}

export interface SetSeatMapView3dResult {
  view3d: SeatView3d | null;
  /** The event that owns the map (EVENT maps), for cache invalidation. */
  eventId: string | null;
}

/**
 * Validates and stores the scene (`null` clears it). Every referenced media asset must exist and
 * be a VENUE_MODEL; every section reference must belong to the map; model props need an asset.
 */
export async function setSeatMapView3d(
  ctx: Pick<CoreContext, 'db'>,
  seatMapId: string,
  input: unknown,
): Promise<SetSeatMapView3dResult> {
  const meta = await getSeatMapMeta(ctx.db, seatMapId);
  if (!meta) throw new DomainError('NOT_FOUND', 'Seat map not found', 404);

  let view: SeatView3d | null = null;
  if (input !== null) {
    const parsed = seatView3dSchema.safeParse(input);
    if (!parsed.success) {
      throw new DomainError('VIEW3D_INVALID', 'The 3D view configuration is invalid', 422, {
        issues: parsed.error.issues
          .slice(0, 20)
          .map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }
    view = parsed.data;

    if (view.props.some((p) => p.kind === 'model' && !p.assetId)) {
      throw new DomainError('VIEW3D_INVALID', 'A model prop needs a model file', 422);
    }
    const assetIds = view3dAssetIds(view);
    if (assetIds.length > 0) {
      const found = await ctx.db
        .select({ id: mediaAssets.id, kind: mediaAssets.kind })
        .from(mediaAssets)
        .where(inArray(mediaAssets.id, assetIds));
      const byId = new Map(found.map((a) => [a.id, a.kind]));
      for (const id of assetIds) {
        const kind = byId.get(id);
        if (!kind) throw new DomainError('MEDIA_NOT_FOUND', 'A 3D model file was not found', 422);
        if (kind !== 'VENUE_MODEL') {
          throw new DomainError('VIEW3D_INVALID', 'Only 3D hall models can be used here', 422);
        }
      }
    }
    const sectionIds = view.planToWorld.sections.map((s) => s.sectionId);
    if (sectionIds.length > 0) {
      const known = await ctx.db
        .select({ id: seatMapSections.id })
        .from(seatMapSections)
        .where(
          and(
            eq(seatMapSections.seatMapId, seatMapId),
            isNull(seatMapSections.removedAt),
            inArray(seatMapSections.id, sectionIds),
          ),
        );
      // Sections removed from the plan since the scene was edited drop out silently.
      const knownIds = new Set(known.map((s) => s.id));
      view = {
        ...view,
        planToWorld: {
          ...view.planToWorld,
          sections: view.planToWorld.sections.filter((s) => knownIds.has(s.sectionId)),
        },
      };
    }
  }

  await ctx.db.update(seatMaps).set({ view3d: view }).where(eq(seatMaps.id, seatMapId));
  return { view3d: view, eventId: meta.eventId };
}
