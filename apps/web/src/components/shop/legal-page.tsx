import { getSetting } from '@tix/core';
import {
  effectiveLegalEntry,
  legalPageContent,
  protectEmailsInHtml,
  type LegalPageKind,
} from '@tix/shared';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { resolveLocale } from '@/i18n/locale';
import { RICH_TEXT_CLASS } from '@/lib/rich-text-styles';
import { cn } from '@/lib/utils';
import { getCore } from '@/server/core';
import { descriptionToHtml } from '@/server/rich-text';
import { languageAlternates, localeUrl } from '@/server/seo';

/**
 * Built-in legal page (Settings → Legal pages): `/imprint`, `/privacy`, `/terms`. Only exists while
 * the page is set to "built-in page" and has text in some locale (the locale's own text, else the
 * shop default locale's); a page linked to an external URL answers 404 here.
 */
const loadLegalPage = cache(async (kind: LegalPageKind, locale: string) => {
  const core = getCore();
  const [pages, branding, general] = await Promise.all([
    getSetting(core, 'legalPages'),
    getSetting(core, 'branding'),
    getSetting(core, 'general'),
  ]);
  const entry = effectiveLegalEntry(kind, pages, branding);
  if (entry.mode !== 'PAGE') return null;
  const content = legalPageContent(entry, locale, general.defaultLocale);
  return content ? { ...content, defaultLocale: general.defaultLocale } : null;
});

export async function legalPageMetadata(
  kind: LegalPageKind,
  params: Promise<{ locale: string }>,
): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations('shop.legal');
  const page = await loadLegalPage(kind, locale);
  if (!page) return { title: t(`titles.${kind}`) };
  const path = `/${kind}`;
  return {
    title: t(`titles.${kind}`),
    alternates: {
      canonical: localeUrl(locale, path, page.defaultLocale),
      languages: languageAlternates(path, page.defaultLocale),
    },
  };
}

export async function LegalPage({
  kind,
  params,
}: {
  kind: LegalPageKind;
  params: Promise<{ locale: string }>;
}) {
  const locale = await resolveLocale(params);
  const page = await loadLegalPage(kind, locale);
  if (!page) notFound();
  const t = await getTranslations('shop.legal');
  return (
    <article className="mx-auto max-w-3xl space-y-6" data-testid={`legal-page-${kind}`}>
      <h1 className="text-2xl font-semibold">{t(`titles.${kind}`)}</h1>
      <div
        // Text of another language (no translation yet): announced in its own language.
        lang={page.locale !== locale ? page.locale : undefined}
        className={cn('tix-rt [overflow-wrap:anywhere]', RICH_TEXT_CLASS)}
        // Sanitised with the rich-text allowlist on save and again here.
        dangerouslySetInnerHTML={{ __html: protectEmailsInHtml(descriptionToHtml(page.html)) }}
      />
    </article>
  );
}
