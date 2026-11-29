import { FlaskConical } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { demoMode } from '@/server/demo';

/**
 * Notice of a public demo installation (`TIX_DEMO_MODE=1`): reset schedule, "no real tickets",
 * and in the shop a link to the admin. Renders nothing outside demo mode. Server component, read
 * per request (the configuration comes from the environment of the running container).
 */
export async function DemoBanner({ variant }: { variant: 'shop' | 'admin' }) {
  const demo = demoMode();
  if (!demo.enabled) return null;
  const [t, locale] = await Promise.all([getTranslations('common.demo'), getLocale()]);
  const schedule =
    demo.resetTimes.length > 0
      ? t('schedule', {
          times: new Intl.ListFormat(locale, { type: 'conjunction' }).format(demo.resetTimes),
          timeZone: demo.resetTimeZone,
        })
      : t('scheduleUnknown');
  return (
    <div
      role="note"
      data-testid="demo-banner"
      className="border-b border-warning-border bg-warning-soft px-4 py-2 text-sm text-warning"
    >
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-3 gap-y-1">
        <FlaskConical className="size-4 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1">
          {variant === 'shop' ? t('banner', { schedule }) : t('adminBanner', { schedule })}
        </span>
        {variant === 'shop' && (
          <Link href="/admin/login" className="shrink-0 font-medium underline">
            {t('adminLink')}
          </Link>
        )}
      </div>
    </div>
  );
}
