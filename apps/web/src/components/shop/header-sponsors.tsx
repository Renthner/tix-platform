'use client';

import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState, type CSSProperties } from 'react';
import { MediaImage } from '@/components/media-image';
import { cn } from '@/lib/utils';

export interface SponsorView {
  id: string;
  assetId: string;
  width: number | null;
  height: number | null;
  alt: string;
  /** https URL or shop path; opens in a new tab. */
  href?: string;
  /** How long this sponsor stays visible (seconds). */
  seconds: number;
}

/**
 * Sponsors directly next to the logo (phones and desktop alike; the controls follow on the right), with the optional label small and centred ABOVE the banner: one visible at a time, cross-fading to the next after its own
 * duration. Pauses while hovered or focused and has a visible pause / play button (WCAG 2.2.2 –
 * touch users cannot hover); with `prefers-reduced-motion` nothing rotates by itself (previous /
 * next buttons instead). The first sponsor is rendered by the server, so the banner is complete
 * without JavaScript. Not a live region: rotation is never announced. A link without alt text
 * (legacy data – the admin now requires it) is named "Sponsor" instead of staying nameless.
 */
export function HeaderSponsors({
  items,
  height,
  label,
  regionLabel,
  previousLabel,
  nextLabel,
}: {
  items: SponsorView[];
  /** Banner height in px (phones scale it down in CSS). */
  height: number;
  /** Short visible text above the banner (may be empty). */
  label: string;
  /** Accessible name of the region when there is no visible label. */
  regionLabel: string;
  previousLabel: string;
  nextLabel: string;
}) {
  const t = useTranslations('shop.layout');
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [stopped, setStopped] = useState(false);
  const [reduced, setReduced] = useState(false);
  const count = items.length;

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const active = count > 0 ? index % count : 0;
  useEffect(() => {
    if (count < 2 || paused || stopped || reduced) return;
    const timer = window.setTimeout(
      () => setIndex((active + 1) % count),
      Math.max(1, items[active]?.seconds ?? 5) * 1000,
    );
    return () => window.clearTimeout(timer);
  }, [active, count, items, paused, stopped, reduced]);

  if (count === 0) return null;
  const step = (delta: number) => setIndex((active + delta + count) % count);

  return (
    <div
      role="group"
      aria-label={label || regionLabel}
      aria-live="off"
      data-testid="header-sponsors"
      className="flex min-w-0 flex-col items-center justify-center gap-1 border-l pl-2 sm:pl-4"
      style={{ '--tix-h': `${height}px` } as CSSProperties}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPaused(false);
      }}
    >
      {label && (
        // Phones: 10 px and never wider than the banner (truncated), so the header stays one row
        // of about 44 px; from `sm` up the label may widen the block.
        <span
          className="w-0 min-w-full truncate text-center text-[10px] leading-none text-muted-foreground sm:w-auto sm:min-w-0 sm:text-[11px]"
          aria-hidden
        >
          {label}
        </span>
      )}
      <div className="flex min-w-0 max-w-full items-center gap-1">
        {reduced && count > 1 && (
          <button
            type="button"
            onClick={() => step(-1)}
            aria-label={previousLabel}
            className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-accent"
          >
            <ChevronLeft className="size-4" aria-hidden />
          </button>
        )}
        <div className="grid min-w-0 items-center justify-items-center">
          {items.map((item, i) => {
            const isActive = i === active;
            const image = (
              <MediaImage
                assetId={item.assetId}
                alt={item.alt}
                width={item.width}
                height={item.height}
                sizes={
                  item.width && item.height
                    ? `${Math.ceil((height * item.width) / item.height)}px`
                    : '200px'
                }
                loading={i === 0 ? 'eager' : 'lazy'}
                // Hidden slides sit in the viewport (opacity 0), so lazy loading does not defer
                // them: low priority keeps them from competing with the page's LCP image.
                fetchPriority={i === 0 ? undefined : 'low'}
                className="tix-header-image w-auto max-w-full object-contain"
              />
            );
            return (
              <div
                key={item.id}
                data-active={isActive ? 'true' : 'false'}
                aria-hidden={isActive ? undefined : true}
                inert={!isActive}
                className={cn(
                  'col-start-1 row-start-1 flex max-w-full min-w-0 items-center transition-opacity duration-500 motion-reduce:transition-none',
                  isActive ? 'opacity-100' : 'pointer-events-none opacity-0',
                )}
              >
                {item.href ? (
                  <a
                    href={item.href}
                    target="_blank"
                    rel="noopener sponsored"
                    className="flex min-w-0 rounded-sm"
                  >
                    {image}
                    <span className="sr-only">
                      {item.alt ? '' : t('sponsorLink')} {t('newTab')}
                    </span>
                  </a>
                ) : (
                  image
                )}
              </div>
            );
          })}
        </div>
        {reduced && count > 1 && (
          <button
            type="button"
            onClick={() => step(1)}
            aria-label={nextLabel}
            className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-accent"
          >
            <ChevronRight className="size-4" aria-hidden />
          </button>
        )}
        {!reduced && count > 1 && (
          <button
            type="button"
            onClick={() => setStopped((s) => !s)}
            aria-label={stopped ? t('sponsorPlay') : t('sponsorPause')}
            data-testid="sponsor-pause"
            className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-accent"
          >
            {stopped ? (
              <Play className="size-3.5" aria-hidden />
            ) : (
              <Pause className="size-3.5" aria-hidden />
            )}
          </button>
        )}
      </div>
    </div>
  );
}
