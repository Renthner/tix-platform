import {
  computeSaleState,
  getSetting,
  getShopEventList,
  getShopMediaAsset,
  saleOpensAt,
} from '@tix/core';
import { applyTitleTemplate, localized, SHOP_EVENTS_PER_ROW_MAX } from '@tix/shared';
import { CalendarDays, MapPin } from 'lucide-react';
import { getFormatter, getTranslations } from 'next-intl/server';
import { headers } from 'next/headers';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Link } from '@/i18n/navigation';
import { cn } from '@/lib/utils';
import { resolveLocale } from '@/i18n/locale';
import { getCore } from '@/server/core';
import { reportPageCacheBoundary } from '@/server/page-cache';
import { loadContentLocale, loadSeoContext, pageSeo, publicBaseUrl } from '@/server/seo';
import { MediaImage } from '@/components/media-image';
import { EventFilter } from '@/components/shop/event-filter';
import { StartPage, hasStartPageContent } from '@/components/shop/start-page';

/** More events than this: search, month and city filters appear above the cards. */
const FILTER_MIN_EVENTS = 6;
const GRID_ID = 'event-grid';

export const dynamic = 'force-dynamic';

/** Narrowest card image ratio (w/h = 3:4). Taller portrait covers are cropped slightly
 *  (object-cover, centred) so they don't produce huge cards. Without stored size: 16:9. */
const MIN_COVER_ASPECT = 3 / 4;
function coverAspect(width: number | null, height: number | null): number {
  if (!width || !height) return 16 / 9;
  return Math.max(width / height, MIN_COVER_ASPECT);
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const content = await loadContentLocale((await params).locale);
  const [t, tc, branding, ctx] = await Promise.all([
    getTranslations('shop.home'),
    getTranslations('common'),
    getSetting(getCore(), 'branding'),
    loadSeoContext(content.locale),
  ]);
  const logo = branding.logoAssetId
    ? await getShopMediaAsset(getCore(), branding.logoAssetId)
    : null;
  const description = ctx.description ?? tc('meta.description');
  return {
    title: t('title'),
    ...pageSeo({
      path: '/',
      locale: content.locale,
      defaultLocale: content.defaultLocale,
      title: applyTitleTemplate(ctx.seo.titleTemplate, t('title'), ctx.siteTitle),
      description,
      siteName: ctx.siteTitle,
      // Configured share image first, else the shop logo.
      image:
        ctx.shareImage ??
        (logo
          ? {
              url: `${publicBaseUrl()}/api/media/${logo.id}`,
              width: logo.width,
              height: logo.height,
            }
          : undefined),
      twitterSite: ctx.seo.twitterHandle,
    }),
  };
}

export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await resolveLocale(params);
  const content = await loadContentLocale(locale);
  const L = (e: Parameters<typeof localized>[0], field: string, base: string | null) =>
    localized(e, field, content.locale, content.defaultLocale, base);
  const [t, format] = await Promise.all([getTranslations('shop'), getFormatter()]);
  // Cached read model (tag invalidated by admin changes); sale state is computed below.
  const rows = await getShopEventList(getCore());
  // HTML page cache (called once all data is loaded): a shared render must not outlive the next
  // sale-state change of a listed event (sale start/end, or the event leaving the list at its start).
  const reportCacheHint = async () =>
    reportPageCacheBoundary(
      await headers(),
      rows.flatMap(({ event }) => [
        event.presaleStartsAt,
        event.publicSaleStartsAt,
        event.saleEndsAt,
        event.startsAt,
      ]),
    );

  // No event published: the configured start page replaces the built-in text.
  if (rows.length === 0) {
    const startPage = await getSetting(getCore(), 'startPage');
    if (hasStartPageContent(startPage, content.locale, content.defaultLocale)) {
      await reportCacheHint();
      return (
        <StartPage
          settings={startPage}
          locale={content.locale}
          defaultLocale={content.defaultLocale}
        />
      );
    }
  }

  const perRow = Math.min(
    (await getSetting(getCore(), 'shopLayout')).eventsPerRow,
    SHOP_EVENTS_PER_ROW_MAX,
  );
  // Phones always show 1 card per row; wider screens 2 (sm) / 3 (md) / 4 (lg) at most, the
  // setting applies from xl on. The cards adapt to their own width (container queries):
  // compact below 20rem, side-by-side image and text from 48rem (e.g. 1 per row).
  const gridVars = {
    '--cols-sm': Math.min(perRow, 2),
    '--cols-md': Math.min(perRow, 3),
    '--cols-lg': Math.min(perRow, 4),
    '--cols-xl': perRow,
  } as React.CSSProperties;

  // Rendered width of a card image per breakpoint (mirrors the grid columns above).
  const cardImageSizes = [
    `(min-width: 1280px) ${Math.round(100 / perRow)}vw`,
    `(min-width: 1024px) ${Math.round(100 / Math.min(perRow, 4))}vw`,
    `(min-width: 768px) ${Math.round(100 / Math.min(perRow, 3))}vw`,
    `(min-width: 640px) ${Math.round(100 / Math.min(perRow, 2))}vw`,
    '100vw',
  ].join(', ');

  // Filter options (month in the event's time zone, venue city).
  const monthKey = (startsAt: Date, timeZone: string) =>
    new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit' }).format(
      startsAt,
    );
  const monthOptions = [
    ...new Map(
      rows.map(({ event }) => [
        monthKey(event.startsAt, event.timeZone),
        format.dateTime(event.startsAt, {
          month: 'long',
          year: 'numeric',
          timeZone: event.timeZone,
        }),
      ]),
    ),
  ]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([value, label]) => ({ value, label }));
  const cityOptions = [
    ...new Set(rows.map(({ venue }) => venue?.city).filter((c): c is string => !!c)),
  ].sort((a, b) => a.localeCompare(b, locale));

  await reportCacheHint();
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">{t('home.title')}</h1>
      {rows.length === 0 && <p className="text-muted-foreground">{t('home.empty')}</p>}
      {rows.length > FILTER_MIN_EVENTS && (
        <EventFilter gridId={GRID_ID} months={monthOptions} cities={cityOptions} />
      )}
      <div
        id={GRID_ID}
        style={gridVars}
        data-testid="event-grid"
        className={cn(
          'grid grid-cols-1 items-start gap-4 sm:grid-cols-[repeat(var(--cols-sm),minmax(0,1fr))] md:grid-cols-[repeat(var(--cols-md),minmax(0,1fr))] lg:grid-cols-[repeat(var(--cols-lg),minmax(0,1fr))] xl:grid-cols-[repeat(var(--cols-xl),minmax(0,1fr))]',
          perRow >= 5 && 'xl:gap-3',
        )}
      >
        {rows.map(({ event, venue, cover, fromPrice: price }, index) => {
          const state = computeSaleState(event);
          const when = (dateStyle: 'full' | 'medium') =>
            format.dateTime(event.startsAt, {
              dateStyle,
              timeStyle: 'short',
              timeZone: event.timeZone,
            });
          return (
            <Card
              key={event.id}
              data-testid="event-card"
              data-event-card=""
              data-search={[
                L(event, 'title', event.title),
                event.subtitle ? L(event, 'subtitle', event.subtitle) : '',
                venue ? L(venue, 'name', venue.name) : '',
                venue?.city ?? '',
              ]
                .join(' ')
                .toLowerCase()}
              data-month={monthKey(event.startsAt, event.timeZone)}
              data-city={venue?.city ?? ''}
              className="@container/event gap-0 overflow-hidden py-0"
            >
              <div className="flex flex-col @3xl/event:flex-row">
                {cover?.id && (
                  <Link
                    href={`/events/${event.slug}`}
                    tabIndex={-1}
                    aria-hidden
                    className="block aspect-(--cover-aspect) overflow-hidden bg-muted @3xl/event:max-h-96 @3xl/event:w-2/5 @3xl/event:shrink-0 @3xl/event:self-start"
                    style={
                      {
                        '--cover-aspect': coverAspect(cover.width, cover.height),
                      } as React.CSSProperties
                    }
                  >
                    <MediaImage
                      assetId={cover.id}
                      alt=""
                      width={cover.width}
                      height={cover.height}
                      sizes={cardImageSizes}
                      // The first cover is the LCP image (on phones one card per row): fetched
                      // right away with high priority. The others stay lazy – on phones they are
                      // below the fold, on desktop lazy images in view still load after layout.
                      loading={index === 0 ? 'eager' : 'lazy'}
                      fetchPriority={index === 0 ? 'high' : undefined}
                      className="size-full object-cover"
                    />
                  </Link>
                )}
                <div className="flex min-w-0 flex-1 flex-col gap-3 py-4 @xs/event:gap-5 @xs/event:py-6 @3xl/event:justify-center @3xl/event:py-8">
                  <CardHeader className="gap-1.5 px-4 @xs/event:gap-2 @xs/event:px-6 @3xl/event:px-8">
                    <div className="flex flex-col-reverse items-start gap-1.5 @xs/event:flex-row @xs/event:justify-between @xs/event:gap-2">
                      <CardTitle
                        as="h2"
                        className="text-base leading-snug break-words hyphens-auto @xs/event:text-lg @3xl/event:text-2xl"
                      >
                        {L(event, 'title', event.title)}
                      </CardTitle>
                      <Badge
                        variant={state === 'ON_SALE' ? 'default' : 'secondary'}
                        className="shrink-0"
                      >
                        {t(`saleState.${state}`)}
                      </Badge>
                    </div>
                    {event.subtitle && (
                      <p className="line-clamp-2 text-sm text-muted-foreground @3xl/event:line-clamp-none @3xl/event:text-base">
                        {L(event, 'subtitle', event.subtitle)}
                      </p>
                    )}
                  </CardHeader>
                  <CardContent className="flex-1 space-y-1 px-4 text-xs text-muted-foreground @xs/event:px-6 @xs/event:text-sm @3xl/event:flex-none @3xl/event:px-8 @3xl/event:text-base">
                    <p className="flex items-start gap-2">
                      <CalendarDays className="mt-0.5 size-4 shrink-0" aria-hidden />
                      <span className="hidden @xs/event:inline">{when('full')}</span>
                      <span className="@xs/event:hidden">{when('medium')}</span>
                    </p>
                    {venue && (
                      <p className="flex items-start gap-2">
                        <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden />
                        <span className="min-w-0 break-words">
                          {[L(venue, 'name', venue.name), venue.city].filter(Boolean).join(', ')}
                        </span>
                      </p>
                    )}
                    {(state === 'NOT_STARTED' || state === 'PRESALE') && saleOpensAt(event) && (
                      <p className="font-medium text-foreground">
                        {t(state === 'PRESALE' ? 'home.publicSaleStarts' : 'home.saleStarts', {
                          date: format.dateTime(saleOpensAt(event)!, {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                            timeZone: event.timeZone,
                          }),
                        })}
                      </p>
                    )}
                    {price !== undefined && price !== null && (
                      <p>
                        {t('home.fromPrice', {
                          price: format.number(price / 100, {
                            style: 'currency',
                            currency: event.currency,
                          }),
                        })}
                      </p>
                    )}
                  </CardContent>
                  <CardFooter className="px-4 @xs/event:px-6 @3xl/event:px-8">
                    <Button
                      asChild
                      className="w-full @3xl/event:w-auto @3xl/event:min-w-48"
                      variant={state === 'ON_SALE' || state === 'PRESALE' ? 'default' : 'outline'}
                    >
                      <Link
                        href={`/events/${event.slug}`}
                        aria-label={t('home.ticketsFor', { event: L(event, 'title', event.title) })}
                      >
                        {t('home.tickets')}
                      </Link>
                    </Button>
                  </CardFooter>
                </div>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
