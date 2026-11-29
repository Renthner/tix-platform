/**
 * Legal pages of the shop (imprint, privacy policy, terms): each one is either a built-in page
 * (rich text per locale, served at `/imprint`, `/privacy`, `/terms`) or a link to an external URL.
 *
 * Pure helpers without runtime imports. The setting itself is `legalPages` in `schemas/settings.ts`;
 * older installations only have the three URLs of the `branding` setting, which stay the fallback
 * for every page that was never saved on the legal-pages settings page.
 */

export const LEGAL_PAGE_KINDS = ['imprint', 'privacy', 'terms'] as const;
export type LegalPageKind = (typeof LEGAL_PAGE_KINDS)[number];

/** PAGE = built-in page with the stored rich text; URL = link to an external page. */
export const LEGAL_PAGE_MODES = ['URL', 'PAGE'] as const;
export type LegalPageMode = (typeof LEGAL_PAGE_MODES)[number];

/** Upper limit of one locale's sanitised HTML (privacy policies are long). */
export const LEGAL_PAGE_CONTENT_MAX = 200_000;

/** Shop path of a built-in legal page (without locale prefix). */
export const LEGAL_PAGE_PATHS: Record<LegalPageKind, `/${LegalPageKind}`> = {
  imprint: '/imprint',
  privacy: '/privacy',
  terms: '/terms',
};

export interface LegalPageEntry {
  mode: LegalPageMode;
  url?: string;
  /** Sanitised rich-text HTML per locale. */
  content: Partial<Record<string, string>>;
}

export type LegalPagesValue = Partial<Record<LegalPageKind, LegalPageEntry>>;

/** The legacy URL fields of the `branding` setting. */
export interface LegacyLegalUrls {
  imprintUrl?: string;
  privacyUrl?: string;
  termsUrl?: string;
}

const LEGACY_KEY: Record<LegalPageKind, keyof LegacyLegalUrls> = {
  imprint: 'imprintUrl',
  privacy: 'privacyUrl',
  terms: 'termsUrl',
};

/** True when the HTML carries visible text (an empty editor yields "" or "<p></p>"). */
export function hasLegalText(html: string | undefined | null): boolean {
  if (!html) return false;
  return (
    html
      .replace(/<[^>]*>/g, '')
      .replace(/&nbsp;|&#160;/g, ' ')
      .trim() !== ''
  );
}

/**
 * Content of a built-in page for `locale`: the locale's own text, else the shop default locale's,
 * else any locale that has one. Null when no locale has text.
 */
export function legalPageContent(
  entry: LegalPageEntry | undefined,
  locale: string,
  defaultLocale: string,
): { html: string; locale: string } | null {
  if (!entry) return null;
  const order = [locale, defaultLocale, ...Object.keys(entry.content)];
  for (const loc of order) {
    const html = entry.content[loc];
    if (hasLegalText(html)) return { html: html!, locale: loc };
  }
  return null;
}

/** Effective mode and URL of one page (never-saved pages fall back to the branding URL). */
export function effectiveLegalEntry(
  kind: LegalPageKind,
  pages: LegalPagesValue,
  legacy: LegacyLegalUrls,
): LegalPageEntry {
  const entry = pages[kind];
  if (entry) return entry;
  const url = legacy[LEGACY_KEY[kind]];
  return { mode: 'URL', ...(url ? { url } : {}), content: {} };
}

export type LegalLinkTarget =
  | { kind: LegalPageKind; internal: true; href: `/${LegalPageKind}` }
  | { kind: LegalPageKind; internal: false; href: string };

/**
 * Where the footer / checkout / e-mails link to for one page, or null when the page is missing:
 * a built-in page with text in any locale → its shop path; otherwise the external URL (also the
 * fallback of an empty built-in page).
 */
export function resolveLegalLink(
  kind: LegalPageKind,
  pages: LegalPagesValue,
  legacy: LegacyLegalUrls,
): LegalLinkTarget | null {
  const entry = effectiveLegalEntry(kind, pages, legacy);
  if (entry.mode === 'PAGE' && Object.values(entry.content).some((html) => hasLegalText(html))) {
    return { kind, internal: true, href: LEGAL_PAGE_PATHS[kind] };
  }
  if (entry.url) return { kind, internal: false, href: entry.url };
  return null;
}

export type LegalLinks = Record<LegalPageKind, LegalLinkTarget | null>;

export function resolveLegalLinks(pages: LegalPagesValue, legacy: LegacyLegalUrls): LegalLinks {
  return {
    imprint: resolveLegalLink('imprint', pages, legacy),
    privacy: resolveLegalLink('privacy', pages, legacy),
    terms: resolveLegalLink('terms', pages, legacy),
  };
}

/**
 * Absolute URL of a link target (e-mails, external consumers): internal pages get the explicit
 * locale prefix like every other link in e-mails. Null without an app URL for internal pages.
 */
export function absoluteLegalUrl(
  target: LegalLinkTarget | null,
  appUrl: string | null | undefined,
  locale: string,
): string | null {
  if (!target) return null;
  if (!target.internal) return target.href;
  if (!appUrl) return null;
  return `${appUrl.replace(/\/+$/, '')}/${locale}${target.href}`;
}
