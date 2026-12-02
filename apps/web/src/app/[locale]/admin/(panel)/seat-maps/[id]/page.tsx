import { getSeatMapMeta, getSeatMapView3d, listSymbols, loadSeatMapDocument } from '@tix/core';
import { events, priceCategories, venues } from '@tix/db';
import { asc, eq } from 'drizzle-orm';
import { getTranslations } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { resolveLocale } from '@/i18n/locale';
import { notFound } from 'next/navigation';
import { translationCompleteness, translationLocales } from '@tix/shared';
import { SeatMapEditorLoader } from '@/components/seatmap-editor/loader';
import { NAV_HREFS } from '@/lib/admin-nav-model';
import { requireAdmin } from '@/server/auth';
import { getBaseContentLocale, getEditLocale } from '@/server/admin/edit-locale';
import { getCore } from '@/server/core';

export async function generateMetadata() {
  const t = await getTranslations('editor');
  return { title: t('pageTitle') };
}

export default async function SeatMapEditorPage({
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

  if (meta.eventId) {
    // The hidden plan of an admission-only event is edited as contingents in the event.
    const [owner] = await db
      .select({ seatingMode: events.seatingMode })
      .from(events)
      .where(eq(events.id, meta.eventId));
    if (owner?.seatingMode === 'ADMISSION') {
      redirect({ href: `/admin/events/${meta.eventId}/seating`, locale });
    }
  }
  const [venue] = meta.venueId
    ? await db.select({ name: venues.name }).from(venues).where(eq(venues.id, meta.venueId))
    : [];
  let title = venue?.name ?? '';
  let backHref = meta.venueId ? `/admin/venues/${meta.venueId}` : NAV_HREFS.events;
  const tNav = await getTranslations('admin.nav');
  let parent: { label: string; href: string } = { label: tNav('venues'), href: NAV_HREFS.venues };
  let categories: { id: string; name: string; color: string }[] = [];
  if (meta.eventId) {
    const [event] = await db
      .select({ title: events.title })
      .from(events)
      .where(eq(events.id, meta.eventId));
    title = event?.title ?? title;
    backHref = `/admin/events/${meta.eventId}/seating`;
    parent = { label: tNav('events'), href: NAV_HREFS.events };
    categories = await db
      .select({ id: priceCategories.id, name: priceCategories.name, color: priceCategories.color })
      .from(priceCategories)
      .where(eq(priceCategories.eventId, meta.eventId))
      .orderBy(asc(priceCategories.sortOrder), asc(priceCategories.name));
  }

  const symbols = (await listSymbols(db)).map((s) => ({
    id: s.id,
    name: s.name,
    kind: s.kind,
    viewBox: s.viewBox,
    markup: s.markup,
    colorize: s.colorize,
  }));

  // Scale of the 3D view's default plan mapping (fits footprints of 3D objects to their model).
  const view3d = await getSeatMapView3d({ db }, id);
  const view3dScale = view3d
    ? {
        scaleX: view3d.planToWorld.default.scaleX,
        scaleY: view3d.planToWorld.default.scaleY,
      }
    : undefined;

  // Content language: texts of blocks, elements and entrances (+ wheelchair / companion label texts).
  const baseLocale = await getBaseContentLocale();
  const editLocale = (await getEditLocale()) ?? baseLocale;
  const items = [
    ...doc.sections.map((s) => ({
      translations: s.translations,
      base: { name: s.name, ticketLabel: s.ticketLabel },
    })),
    ...doc.elements.map((el) => ({ translations: el.translations, base: { label: el.label } })),
    ...doc.categories.map((c) => ({ translations: c.translations, base: { name: c.name } })),
    ...doc.entrances.map((en) => ({ translations: en.translations, base: { name: en.name } })),
    {
      translations: doc.settings.translations,
      base: {
        wheelchairLabelText:
          doc.settings.wheelchairLabel?.mode === 'TEXT' ? doc.settings.wheelchairLabel.text : null,
        companionLabelText:
          doc.settings.companionLabel?.mode === 'TEXT' ? doc.settings.companionLabel.text : null,
      },
    },
  ];
  const options = translationLocales(baseLocale).map((locale) => ({
    locale,
    ...translationCompleteness(items, locale),
  }));

  return (
    <SeatMapEditorLoader
      translation={{ baseLocale, editLocale, options }}
      symbols={symbols}
      view3dScale={view3dScale}
      seatMapId={id}
      kind={meta.kind}
      initialDocument={doc}
      categories={categories}
      title={title}
      backHref={backHref}
      parent={parent}
    />
  );
}
