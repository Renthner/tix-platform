import { getSeatMapMeta, getSeatMapView3d, loadSeatMapDocument } from '@tix/core';
import { events, mediaAssets, priceCategories, venues } from '@tix/db';
import {
  SEAT_FLAG,
  prop3dElements,
  stagePlanCenter,
  stairsElements,
  view3dAssetIds,
} from '@tix/shared';
import { asc, eq, inArray } from 'drizzle-orm';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { AdminPageHeader } from '@/components/admin/page-header';
import { View3dEditor } from '@/components/admin/view3d-editor';
import { redirect } from '@/i18n/navigation';
import { resolveLocale } from '@/i18n/locale';
import { requireAdmin } from '@/server/auth';
import { hubBreadcrumbs } from '@/server/admin/breadcrumbs';
import { getCore } from '@/server/core';

export async function generateMetadata() {
  const t = await getTranslations('admin.view3d');
  return { title: t('pageTitle') };
}

/** 3D seat view of a seat map: hall model, plan → world mapping, props (editor with live preview). */
export default async function SeatMapView3dPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { id } = await params;
  const locale = await resolveLocale(params);
  await requireAdmin(['EVENT_MANAGER']);
  const { db } = getCore();
  const meta = /^[0-9a-f-]{36}$/i.test(id) ? await getSeatMapMeta(db, id) : null;
  if (!meta) notFound();
  const doc = await loadSeatMapDocument(db, id);
  if (!doc) notFound();

  let event: { id: string; enabled: boolean } | null = null;
  let title = '';
  let backHref = meta.venueId ? `/admin/venues/${meta.venueId}` : '/admin/events';
  let hub: 'events' | 'venues' = 'venues';
  const colors = new Map(doc.categories.map((c) => [c.id, c.color]));
  if (meta.eventId) {
    const [owner] = await db
      .select({
        title: events.title,
        seatingMode: events.seatingMode,
        enabled: events.seatView3dEnabled,
      })
      .from(events)
      .where(eq(events.id, meta.eventId));
    // The hidden plan of an admission-only event has no seats to view from.
    if (owner?.seatingMode === 'ADMISSION') {
      redirect({ href: `/admin/events/${meta.eventId}/seating`, locale });
    }
    title = owner?.title ?? '';
    event = { id: meta.eventId, enabled: owner?.enabled ?? false };
    backHref = `/admin/events/${meta.eventId}/seating`;
    hub = 'events';
    const cats = await db
      .select({ id: priceCategories.id, color: priceCategories.color })
      .from(priceCategories)
      .where(eq(priceCategories.eventId, meta.eventId))
      .orderBy(asc(priceCategories.sortOrder));
    for (const c of cats) colors.set(c.id, c.color);
  } else if (meta.venueId) {
    const [venue] = await db
      .select({ name: venues.name })
      .from(venues)
      .where(eq(venues.id, meta.venueId));
    title = venue?.name ?? '';
  }

  const view = await getSeatMapView3d({ db }, id);
  const assetIds = view ? view3dAssetIds(view) : [];
  const assets = assetIds.length
    ? await db
        .select({ id: mediaAssets.id, fileName: mediaAssets.fileName })
        .from(mediaAssets)
        .where(inArray(mediaAssets.id, assetIds))
    : [];

  const [t, breadcrumbs] = await Promise.all([
    getTranslations('admin.view3d'),
    hubBreadcrumbs(hub),
  ]);

  return (
    <>
      <AdminPageHeader
        breadcrumbs={[...breadcrumbs, { label: title, href: backHref }]}
        title={t('pageTitle')}
        description={t('pageDescription')}
      />
      <div className="p-6">
        <View3dEditor
          seatMapId={id}
          initial={view}
          assetNames={Object.fromEntries(assets.map((a) => [a.id, a.fileName]))}
          sections={doc.sections
            .filter((s) => s.type !== 'STANDING')
            .map((s) => ({ id: s.id, name: s.name }))}
          rows={doc.rows.map((r) => ({
            id: r.id,
            sectionId: r.sectionId,
            label: r.label,
            sortOrder: r.sortOrder,
          }))}
          seats={doc.seats.map((s) => ({
            i: s.id,
            s: s.sectionId,
            x: s.x,
            y: s.y,
            o: s.rotation,
            c: s.priceCategoryId,
            f: s.blockReason ? SEAT_FLAG.BLOCKED : 0,
            rowId: s.rowId,
            label: s.label,
          }))}
          stagePlan={stagePlanCenter(doc.elements)}
          stairs={stairsElements(doc.elements).map(({ geometry, style }) => ({ geometry, style }))}
          objects={prop3dElements(doc.elements).map(({ geometry, style }) => ({ geometry, style }))}
          categoryColors={Object.fromEntries(colors)}
          event={event}
        />
      </div>
    </>
  );
}
