import { resolveLegalLinks, type LegalLinks, type LegalTemplateInput } from '@tix/shared';
import type { CoreContext } from './context';
import { getSetting } from './settings';

/**
 * Legal pages (imprint, privacy, terms): where the shop links to (built-in page or external URL,
 * with the legacy `branding` URLs as fallback) and the facts the "Insert template" texts are
 * filled from. Pure logic lives in `@tix/shared` (legal-pages.ts / legal-templates.ts).
 */

/** Link targets of the three legal pages (null = not configured). */
export async function getLegalLinks(ctx: Pick<CoreContext, 'db'>): Promise<LegalLinks> {
  const [pages, branding] = await Promise.all([
    getSetting(ctx, 'legalPages'),
    getSetting(ctx, 'branding'),
  ]);
  return resolveLegalLinks(pages, branding);
}

/** Organiser data and the switched-on features of this installation, for the templates. */
export async function loadLegalTemplateInput(
  ctx: Pick<CoreContext, 'db' | 'appUrl'>,
): Promise<LegalTemplateInput> {
  const [
    general,
    organizer,
    paypal,
    bankTransfer,
    accounts,
    waitlist,
    selfService,
    apple,
    google,
    checkout,
    privacy,
  ] = await Promise.all([
    getSetting(ctx, 'general'),
    getSetting(ctx, 'organizer'),
    getSetting(ctx, 'paypal'),
    getSetting(ctx, 'bankTransfer'),
    getSetting(ctx, 'customerAccounts'),
    getSetting(ctx, 'waitlist'),
    getSetting(ctx, 'ticketSelfService'),
    getSetting(ctx, 'wallet.apple'),
    getSetting(ctx, 'wallet.google'),
    getSetting(ctx, 'checkout'),
    getSetting(ctx, 'privacy'),
  ]);
  return {
    shopName: general.shopName,
    appUrl: ctx.appUrl ?? null,
    supportEmail: general.supportEmail,
    organizer,
    features: {
      paypal: paypal.enabled,
      bankTransfer: bankTransfer.enabled,
      customerAccounts: accounts.enabled,
      waitlist: waitlist.enabled,
      ticketNameChange: selfService.enabled && selfService.allowNameChange,
      ticketTransfer: selfService.enabled && selfService.allowTransfer,
      appleWallet: apple.enabled,
      googleWallet: google.enabled,
      requirePhone: checkout.requirePhone,
      requireBillingAddress: checkout.requireBillingAddress,
    },
    retention: {
      emailRetentionDays: privacy.emailRetentionDays,
      invoiceRetentionYears: privacy.invoiceRetentionYears,
      webhookRetentionDays: privacy.webhookRetentionDays,
    },
  };
}
