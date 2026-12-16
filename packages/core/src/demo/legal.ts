import {
  LEGAL_PAGE_KINDS,
  SUPPORTED_LOCALES,
  escapeHtml,
  renderImprintTemplate,
  renderPrivacyTemplate,
  type LegalPageKind,
  type LegalTemplateInput,
  type LegalTemplateOrganizer,
} from '@tix/shared';
import type { CoreContext } from '../context';
import { loadLegalTemplateInput } from '../legal-pages';
import { saveSetting } from '../settings';

/**
 * Legal pages of the demo shop: built-in imprint and privacy policy made from the templates,
 * filled with the data of the person running the demo (env, see `apps/worker/src/cli/demo-seed.ts`)
 * plus a demo notice. External URLs (`TIX_DEMO_IMPRINT_URL` …) win over the built-in pages.
 */

export interface DemoLegalOperator {
  name: string;
  /** Postal address, one line per address line ("Street 1\n12345 Town"). */
  address: string;
  email: string;
  phone?: string;
}

export interface DemoLegalOptions {
  /** Person / organisation running the demo (imprint, controller). Missing = the fictional organiser. */
  operator?: DemoLegalOperator;
  /** Hosting description per language (plain text); missing languages use the English one. */
  hostingNote?: Partial<Record<'en' | 'de', string>>;
  supervisoryAuthority?: string;
  logRetention?: string;
  /** Times of the automatic reset ("04:00"), shown in the demo notice. */
  resetTimes?: string[];
  resetTimeZone?: string;
}

/** Operator address lines → the organiser fields the templates know. */
export function operatorOrganizer(op: DemoLegalOperator): LegalTemplateOrganizer {
  const lines = op.address
    .split(/\r?\n|\\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  return {
    legalName: op.name.trim(),
    street: lines[0],
    // "12345 Town" (and any further lines) – printed as one line.
    city: lines.slice(1).join(', ') || undefined,
    email: op.email.trim(),
    phone: op.phone?.trim() || undefined,
  };
}

function demoImprintIntro(de: boolean): string {
  return de
    ? '<p>Dieser Ticketshop ist eine öffentliche Demo einer Open-Source-Ticketing-Software. Der Veranstalter „Lindenhafen Live“, alle Veranstaltungen, Orte und Bestellungen sind frei erfunden; es werden keine echten Tickets verkauft.</p><p>Verantwortlich für diese Demo-Installation:</p>'
    : '<p>This ticket shop is a public demo of open-source ticketing software. The organiser “Lindenhafen Live”, all events, venues and orders are fictional; no real tickets are sold.</p><p>Responsible for this demo installation:</p>';
}

function demoPrivacyNotice(de: boolean, options: DemoLegalOptions): string {
  const times = options.resetTimes?.length
    ? escapeHtml(options.resetTimes.join(', ')) +
      (options.resetTimeZone ? ` (${escapeHtml(options.resetTimeZone)})` : '')
    : null;
  const reset = de
    ? times
      ? `Alle eingegebenen Daten werden bei der automatischen Zurücksetzung der Demo gelöscht (täglich um ${times}).`
      : 'Alle eingegebenen Daten werden bei der regelmäßigen automatischen Zurücksetzung der Demo gelöscht.'
    : times
      ? `Everything you enter is deleted when the demo is reset automatically (daily at ${times}).`
      : 'Everything you enter is deleted when the demo is reset automatically at regular intervals.';
  return de
    ? `<h2>Hinweis zur Demo</h2><p>Dies ist eine öffentliche Demo: Es werden keine echten Tickets verkauft und keine Zahlungen abgewickelt. <strong>Bitte geben Sie keine echten personenbezogenen Daten ein</strong> – verwenden Sie erfundene Namen und Beispieladressen (z. B. name@example.org). Was Sie eingeben (Bestellungen, Namen, E-Mail-Adressen), sehen auch andere Besucher im öffentlichen Demo-Adminbereich. ${reset} E-Mails verlassen die Demo nicht: Sie landen in einem internen Mail-Fänger (Mailpit) und werden nie zugestellt.</p>`
    : `<h2>About this demo</h2><p>This is a public demo: no real tickets are sold and no payments are processed. <strong>Please do not enter real personal data</strong> – use invented names and example addresses (e.g. name@example.org). What you enter (orders, names, e-mail addresses) is visible to other visitors in the public demo admin. ${reset} E-mails never leave the demo: they end up in an internal mail catcher (Mailpit) and are never delivered.</p>`;
}

/** Built-in imprint + privacy policy (all shop locales) for the demo. */
export function buildDemoLegalContent(
  input: LegalTemplateInput,
  options: DemoLegalOptions & { demoMode: boolean },
): Record<'imprint' | 'privacy', Record<string, string>> {
  const filledInput: LegalTemplateInput = options.operator
    ? { ...input, organizer: operatorOrganizer(options.operator), supportEmail: undefined }
    : input;
  const imprint: Record<string, string> = {};
  const privacy: Record<string, string> = {};
  for (const locale of SUPPORTED_LOCALES) {
    const de = locale === 'de';
    imprint[locale] = renderImprintTemplate(filledInput, locale, {
      omitOptionalSections: true,
      introHtml: options.demoMode ? demoImprintIntro(de) : undefined,
    });
    privacy[locale] = renderPrivacyTemplate(filledInput, locale, {
      omitOptionalSections: true,
      hostingText: (de ? options.hostingNote?.de : undefined) ?? options.hostingNote?.en,
      supervisoryAuthorityText: options.supervisoryAuthority,
      logRetentionText: options.logRetention,
      emailDeliveryText: options.demoMode
        ? de
          ? 'einen internen Mail-Fänger der Demo (Mailpit); es werden keine E-Mails zugestellt'
          : 'an internal mail catcher of the demo (Mailpit); no e-mails are delivered'
        : undefined,
      updatedOn: new Intl.DateTimeFormat(de ? 'de-DE' : 'en-GB', { dateStyle: 'long' }).format(
        new Date(),
      ),
      extraHtml: options.demoMode ? demoPrivacyNotice(de, options) : undefined,
    });
  }
  return { imprint, privacy };
}

/**
 * Saves the `legalPages` setting of the demo (after all other settings, so the privacy policy
 * describes the seeded configuration). An external URL replaces the built-in page.
 */
export async function seedDemoLegalPages(
  ctx: CoreContext,
  options: DemoLegalOptions & {
    demoMode: boolean;
    legalLinks?: { imprintUrl?: string; privacyUrl?: string; termsUrl?: string };
  },
): Promise<void> {
  const content = buildDemoLegalContent(await loadLegalTemplateInput(ctx), options);
  const urls: Record<LegalPageKind, string | undefined> = {
    imprint: options.legalLinks?.imprintUrl,
    privacy: options.legalLinks?.privacyUrl,
    terms: options.legalLinks?.termsUrl,
  };
  const value = Object.fromEntries(
    LEGAL_PAGE_KINDS.map((kind) => {
      const url = urls[kind];
      if (url) return [kind, { mode: 'URL', url }];
      // The demo has no terms of its own: the checkout checkbox stays without a link.
      if (kind === 'terms') return [kind, { mode: 'URL' }];
      return [kind, { mode: 'PAGE', content: content[kind] }];
    }),
  );
  await saveSetting(ctx, 'legalPages', value, null);
}
