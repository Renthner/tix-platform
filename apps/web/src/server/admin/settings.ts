'use server';

import {
  EndpointNotAllowedError,
  assertMailHostAllowed,
  clearSecretSetting,
  getMediaAsset,
  getSetting,
  hasSecretSetting,
  saveSecretSetting,
  sanitizeCustomHtml,
  saveSetting,
  sendTestEmail,
  testPayPalConnection,
  type MailErrorKind,
} from '@tix/core';
import {
  SCAN_RESULT_COLOR_KEYS,
  START_PAGE_HTML_MAX,
  SPONSOR_MAX_ITEMS,
  START_PAGE_MAX_GALLERY,
  SUPPORTED_LOCALES,
  isPublicMediaKind,
} from '@tix/shared';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionState, FieldErrorCode } from '@/lib/action-state';
import { parseMoneyToCents } from '@/lib/money';
import { requireAdmin } from '@/server/auth';
import { demoLocked, demoLocksSettingSave } from '@/server/demo';
import { getCore } from '@/server/core';
import { applyDefaultLocale } from '@/server/default-locale';
import { sanitizeRichText } from '@/server/rich-text';
import { applySeoIndexing } from '@/server/seo-indexing';
import { audit } from './audit';
import { fieldError, flag, formError, success, text, zodFieldErrors } from './form';

/** Setting groups editable on /admin/settings. */
export type EditableSettingKey =
  | 'general'
  | 'branding'
  | 'sponsors'
  | 'checkout'
  | 'seatDisplay'
  | 'shopLayout'
  | 'cookieNotice'
  | 'startPage'
  | 'seo'
  | 'organizer'
  | 'invoicing'
  | 'bankTransfer'
  | 'paypal'
  | 'smtp'
  | 'emailHeader'
  | 'customerAccounts'
  | 'waitlist'
  | 'ticketSelfService'
  | 'security'
  | 'alerts'
  | 'scanner';

type Errors = Partial<Record<string, FieldErrorCode>>;

/**
 * Required integer field: empty → "required" (instead of silently applying the schema default).
 * Returns undefined when invalid; the error is collected.
 */
/** Optional integer: an empty field yields null (no value), garbage is rejected. */
function optionalIntOrNull(fd: FormData, name: string, errors: Errors): number | null {
  const raw = text(fd, name);
  if (raw === undefined) return null;
  const n = Number(raw);
  if (!Number.isInteger(n)) {
    errors[name] = 'invalid';
    return null;
  }
  return n;
}

function requiredInt(fd: FormData, name: string, errors: Errors): number | undefined {
  const raw = text(fd, name);
  if (raw === undefined) {
    errors[name] = 'required';
    return undefined;
  }
  const n = Number(raw);
  if (!Number.isInteger(n)) {
    errors[name] = 'invalid';
    return undefined;
  }
  return n;
}

/** Secret part of a settings group (write-only in the UI: new value or "remove"). */
interface SecretChange {
  key: 'paypal.credentials' | 'smtp.credentials';
  value: Record<string, string> | null;
  clear: boolean;
}

/** Optional logo / favicon asset id (any public image kind, also from the library): empty = none; unknown id / private kind is rejected. */
async function logoAssetField(
  fd: FormData,
  name: string,
  errors: Errors,
): Promise<string | undefined> {
  const id = text(fd, name);
  if (id === undefined) return undefined;
  const asset = z.uuid().safeParse(id).success ? await getMediaAsset(getCore(), id) : null;
  if (!asset || !isPublicMediaKind(asset.kind)) {
    errors[name] = 'invalid';
    return undefined;
  }
  return asset.id;
}

/** Optional media asset id of a public kind (served to anonymous visitors); unknown / private is rejected. */
async function publicImageField(
  fd: FormData,
  name: string,
  errors: Errors,
): Promise<string | undefined> {
  const id = text(fd, name);
  if (id === undefined) return undefined;
  const asset = z.uuid().safeParse(id).success ? await getMediaAsset(getCore(), id) : null;
  if (!asset || !isPublicMediaKind(asset.kind)) {
    errors[name] = 'invalid';
    return undefined;
  }
  return asset.id;
}

async function readInput(
  key: EditableSettingKey,
  fd: FormData,
  errors: Errors,
): Promise<{ input: Record<string, unknown>; secret?: SecretChange }> {
  switch (key) {
    case 'general':
      return {
        input: {
          shopName: text(fd, 'shopName') ?? '',
          defaultLocale: text(fd, 'defaultLocale'),
          defaultCurrency: text(fd, 'defaultCurrency')?.toUpperCase(),
          defaultTimeZone: text(fd, 'defaultTimeZone'),
          supportEmail: text(fd, 'supportEmail'),
          defaultEventDurationMinutes: requiredInt(fd, 'defaultEventDurationMinutes', errors),
          updateCheckEnabled: flag(fd, 'updateCheckEnabled'),
          updateRepository: text(fd, 'updateRepository') ?? '',
        },
      };
    case 'branding': {
      const logoAssetId = await logoAssetField(fd, 'logoAssetId', errors);
      const faviconAssetId = await logoAssetField(fd, 'faviconAssetId', errors);
      const stored = await getSetting(getCore(), 'branding');
      return {
        input: {
          logoAssetId,
          faviconAssetId,
          logoHeight: requiredInt(fd, 'logoHeight', errors),
          brandColor: text(fd, 'brandColor'),
          // Empty = computed from the brand colour.
          brandColorDark: text(fd, 'brandColorDark'),
          themeMode: text(fd, 'themeMode'),
          defaultTheme: text(fd, 'defaultTheme'),
          // Legacy legal links (edited in Settings → Legal pages since): kept as stored.
          imprintUrl: stored.imprintUrl,
          privacyUrl: stored.privacyUrl,
          termsUrl: stored.termsUrl,
          footerText: sanitizeRichText(text(fd, 'footerText')) || undefined,
        },
      };
    }
    case 'sponsors': {
      const general = await getSetting(getCore(), 'general');
      const count = Math.min(Number(text(fd, 'itemCount') ?? 0) || 0, SPONSOR_MAX_ITEMS);
      const items: Record<string, unknown>[] = [];
      for (let i = 0; i < count; i++) {
        const assetField = `item.${i}.assetId`;
        const id = text(fd, assetField);
        const asset =
          id && z.uuid().safeParse(id).success ? await getMediaAsset(getCore(), id) : null;
        if (!asset || !isPublicMediaKind(asset.kind)) {
          errors[assetField] = id ? 'invalid' : 'required';
        }
        const alt: Record<string, string> = {};
        for (const loc of SUPPORTED_LOCALES) {
          const value = text(fd, `item.${i}.alt.${loc}`);
          if (value !== undefined) alt[loc] = value;
        }
        const url = text(fd, `item.${i}.url`);
        // A link without any accessible name is not allowed: the default language needs alt text.
        if (url && !alt[general.defaultLocale])
          errors[`item.${i}.alt.${general.defaultLocale}`] = 'required';
        const duration = text(fd, `item.${i}.duration`);
        if (duration === undefined || !Number.isInteger(Number(duration))) {
          errors[`item.${i}.durationSeconds`] = duration === undefined ? 'required' : 'invalid';
        }
        items.push({
          id: (text(fd, `item.${i}.id`) ?? '').replace(/[^\w-]/g, '').slice(0, 40) || `s${i}`,
          assetId: id,
          assetWidth: asset?.width ?? null,
          assetHeight: asset?.height ?? null,
          alt,
          url,
          durationSeconds: duration === undefined ? undefined : Number(duration),
        });
      }
      const label: Record<string, string> = {};
      for (const loc of SUPPORTED_LOCALES) {
        const value = text(fd, `label.${loc}`);
        if (value !== undefined) label[loc] = value;
      }
      return {
        input: {
          enabled: flag(fd, 'enabled'),
          height: requiredInt(fd, 'height', errors),
          label,
          items,
        },
      };
    }
    case 'checkout': {
      const perCustomer = text(fd, 'maxTicketsPerCustomer');
      if (perCustomer !== undefined && !Number.isInteger(Number(perCustomer)))
        errors.maxTicketsPerCustomer = 'invalid';
      // Empty = unlimited.
      const perOrder = text(fd, 'maxTicketsPerOrder');
      if (perOrder !== undefined && !Number.isInteger(Number(perOrder)))
        errors.maxTicketsPerOrder = 'invalid';
      // Empty = unrestricted (0.00).
      const minimumRaw = text(fd, 'minimumOrderTotalAfterDiscounts');
      const minimumTotal = minimumRaw === undefined ? 0 : parseMoneyToCents(minimumRaw);
      if (minimumTotal === null) errors.minimumOrderTotalAfterDiscounts = 'money';
      return {
        input: {
          cartLockTtlSeconds: requiredInt(fd, 'cartLockTtlSeconds', errors),
          paymentGraceSeconds: requiredInt(fd, 'paymentGraceSeconds', errors),
          // Empty = off.
          maxCartLifetimeMinutes: optionalIntOrNull(fd, 'maxCartLifetimeMinutes', errors),
          checkoutsPerIpPer10Min: optionalIntOrNull(fd, 'checkoutsPerIpPer10Min', errors),
          seatRequestsPerIpPerMinute: optionalIntOrNull(fd, 'seatRequestsPerIpPerMinute', errors),
          maxTicketsPerOrder: perOrder === undefined ? null : Number(perOrder),
          maxTicketsPerCustomer: perCustomer === undefined ? null : Number(perCustomer),
          manualSeatSelectionEnabled: flag(fd, 'manualSeatSelectionEnabled'),
          bestAvailableEnabled: flag(fd, 'bestAvailableEnabled'),
          orphanSeatRuleEnabled: flag(fd, 'orphanSeatRuleEnabled'),
          companionSeatsRequireWheelchair: flag(fd, 'companionSeatsRequireWheelchair'),
          requireTermsAcceptance: flag(fd, 'requireTermsAcceptance'),
          requirePhone: flag(fd, 'requirePhone'),
          requireBillingAddress: flag(fd, 'requireBillingAddress'),
          refundFeesByDefault: flag(fd, 'refundFeesByDefault'),
          fullDiscountPolicy: text(fd, 'fullDiscountPolicy'),
          minimumOrderTotalAfterDiscounts: minimumTotal ?? undefined,
          maxDiscountPercent: requiredInt(fd, 'maxDiscountPercent', errors),
        },
      };
    }
    case 'seatDisplay':
      return {
        input: {
          inOtherCartColor: text(fd, 'inOtherCartColor'),
          soldColor: text(fd, 'soldColor'),
          blockedColor: text(fd, 'blockedColor'),
          selectionColor: text(fd, 'selectionColor'),
          markUnavailableWithCross: flag(fd, 'markUnavailableWithCross'),
          selectionStyle: text(fd, 'selectionStyle'),
          seatChangeCurrentColor: text(fd, 'seatChangeCurrentColor'),
          seatChangeReplacedColor: text(fd, 'seatChangeReplacedColor'),
          seatChangeNewColor: text(fd, 'seatChangeNewColor'),
        },
      };
    case 'cookieNotice': {
      // Only locales with a custom text are stored (empty = default text).
      const texts: Record<string, string> = {};
      for (const loc of SUPPORTED_LOCALES) {
        const value = text(fd, `text.${loc}`);
        if (value !== undefined) texts[loc] = value;
      }
      return { input: { enabled: flag(fd, 'enabled'), texts } };
    }
    case 'shopLayout': {
      const perRow = requiredInt(fd, 'eventsPerRow', errors);
      return { input: { eventsPerRow: perRow } };
    }
    case 'startPage': {
      const heroAssetId = await publicImageField(fd, 'heroAssetId', errors);
      const galleryAssetIds: string[] = [];
      const slots: number[] = [];
      for (let i = 0; i < START_PAGE_MAX_GALLERY; i++) {
        const id = await publicImageField(fd, `galleryAssetId${i}`, errors);
        if (id) {
          galleryAssetIds.push(id);
          slots.push(i);
        }
      }
      const texts: Record<string, Record<string, unknown>> = {};
      for (const loc of SUPPORTED_LOCALES) {
        texts[loc] = {
          headline: text(fd, `headline.${loc}`),
          subheadline: text(fd, `subheadline.${loc}`),
          body: sanitizeRichText(text(fd, `body.${loc}`)) || undefined,
          buttonLabel: text(fd, `buttonLabel.${loc}`),
          heroAlt: text(fd, `heroAlt.${loc}`),
          // Alt texts stay aligned with the images that remain after skipping empty slots.
          galleryAlt: slots.map((i) => text(fd, `galleryAlt${i}.${loc}`) ?? ''),
          // Over-long input is passed on unchanged so validation rejects it instead of truncating.
          html: (() => {
            const raw = text(fd, `html.${loc}`) ?? '';
            return raw.length > START_PAGE_HTML_MAX ? raw : sanitizeCustomHtml(raw) || undefined;
          })(),
        };
      }
      return {
        input: {
          mode: text(fd, 'mode'),
          layout: text(fd, 'layout'),
          heroAssetId,
          galleryAssetIds,
          buttonUrl: text(fd, 'buttonUrl'),
          buttonAlign: text(fd, 'buttonAlign'),
          texts,
        },
      };
    }
    case 'seo': {
      const shareImageAssetId = await publicImageField(fd, 'shareImageAssetId', errors);
      const texts: Record<string, Record<string, unknown>> = {};
      for (const loc of SUPPORTED_LOCALES) {
        texts[loc] = {
          siteTitle: text(fd, `siteTitle.${loc}`),
          description: text(fd, `description.${loc}`),
        };
      }
      // A pasted <meta ... content="TOKEN"> tag is reduced to the token.
      const token = (name: string) => {
        const raw = text(fd, name);
        return raw?.match(/content\s*=\s*["']([^"']*)["']/i)?.[1] ?? raw;
      };
      const handle = text(fd, 'twitterHandle');
      return {
        input: {
          indexing: flag(fd, 'indexing'),
          titleTemplate: text(fd, 'titleTemplate'),
          shareImageAssetId,
          twitterHandle: handle && !handle.startsWith('@') ? `@${handle}` : handle,
          verification: { google: token('verification.google'), bing: token('verification.bing') },
          texts,
        },
      };
    }
    case 'organizer':
      return {
        input: {
          legalName: text(fd, 'legalName'),
          street: text(fd, 'street'),
          postalCode: text(fd, 'postalCode'),
          city: text(fd, 'city'),
          country: text(fd, 'country')?.toUpperCase(),
          vatId: text(fd, 'vatId'),
          taxNumber: text(fd, 'taxNumber'),
          registerCourt: text(fd, 'registerCourt'),
          registerNumber: text(fd, 'registerNumber'),
          representatives: text(fd, 'representatives'),
          email: text(fd, 'email'),
          phone: text(fd, 'phone'),
          website: text(fd, 'website'),
        },
      };
    case 'invoicing': {
      const limit = parseMoneyToCents(text(fd, 'smallAmountInvoiceLimit') ?? '');
      if (limit === null) errors.smallAmountInvoiceLimit = 'money';
      // Only locales with a text are stored (empty = no note in that language).
      const zeroValueInvoiceNote: Record<string, string> = {};
      for (const loc of SUPPORTED_LOCALES) {
        const value = text(fd, `zeroValueInvoiceNote.${loc}`);
        if (value !== undefined) zeroValueInvoiceNote[loc] = value;
      }
      return {
        input: {
          smallAmountInvoiceLimit: limit ?? undefined,
          issueInvoices: flag(fd, 'issueInvoices'),
          orderNumberPattern: text(fd, 'orderNumberPattern') ?? '',
          invoiceNumberPattern: text(fd, 'invoiceNumberPattern') ?? '',
          creditNoteNumberPattern: text(fd, 'creditNoteNumberPattern') ?? '',
          invoiceFooter: text(fd, 'invoiceFooter'),
          zeroValueInvoice: text(fd, 'zeroValueInvoice'),
          zeroValueInvoiceNote,
          discountNoteOnAllInvoices: flag(fd, 'discountNoteOnAllInvoices'),
        },
      };
    }
    case 'bankTransfer': {
      const tolerance = text(fd, 'autoMatchTolerance');
      const toleranceCents = tolerance === undefined ? 0 : parseMoneyToCents(tolerance);
      if (toleranceCents === null) errors.autoMatchTolerance = 'money';
      const region = text(fd, 'holidayRegion');
      return {
        input: {
          enabled: flag(fd, 'enabled'),
          paymentReferencePrefix: text(fd, 'paymentReferencePrefix')?.toUpperCase() ?? '',
          paymentTermDays: requiredInt(fd, 'paymentTermDays', errors),
          countBusinessDaysOnly: flag(fd, 'countBusinessDaysOnly'),
          holidayRegion: region ?? null,
          reminderAfterDays: requiredInt(fd, 'reminderAfterDays', errors),
          adjustmentReminderDays: requiredInt(fd, 'adjustmentReminderDays', errors),
          cancelAfterDays: optionalIntOrNull(fd, 'cancelAfterDays', errors),
          disableDaysBeforeEvent: requiredInt(fd, 'disableDaysBeforeEvent', errors),
          autoMatchToleranceCents: toleranceCents ?? undefined,
        },
      };
    }
    case 'paypal': {
      const clientSecret = text(fd, 'clientSecret');
      return {
        input: {
          enabled: flag(fd, 'enabled'),
          environment: text(fd, 'environment'),
          clientId: text(fd, 'clientId'),
          webhookId: text(fd, 'webhookId'),
          brandName: text(fd, 'brandName'),
          approvalTimeoutSeconds: requiredInt(fd, 'approvalTimeoutSeconds', errors),
        },
        secret: {
          key: 'paypal.credentials',
          value: clientSecret ? { clientSecret } : null,
          clear: flag(fd, 'clearClientSecret'),
        },
      };
    }
    case 'smtp': {
      const password = fd.get('password');
      return {
        input: {
          host: text(fd, 'host'),
          port: requiredInt(fd, 'port', errors),
          security: text(fd, 'security'),
          username: text(fd, 'username'),
          fromName: text(fd, 'fromName'),
          fromEmail: text(fd, 'fromEmail'),
          replyTo: text(fd, 'replyTo'),
          bccAddress: text(fd, 'bccAddress'),
          maxMessageSizeMb: requiredInt(fd, 'maxMessageSizeMb', errors),
        },
        secret: {
          key: 'smtp.credentials',
          // Passwords are taken verbatim (leading/trailing spaces may be significant).
          value: typeof password === 'string' && password !== '' ? { password } : null,
          clear: flag(fd, 'clearPassword'),
        },
      };
    }
    case 'emailHeader':
      return {
        input: {
          logoDisplay: text(fd, 'logoDisplay'),
          layout: text(fd, 'layout'),
          align: text(fd, 'align'),
          // Empty = derived from the shop logo height.
          logoHeight: optionalIntOrNull(fd, 'logoHeight', errors),
          chipColor: text(fd, 'chipColor'),
          chipCorners: text(fd, 'chipCorners'),
          chipPadding: text(fd, 'chipPadding'),
          logoAssetId: await publicImageField(fd, 'logoAssetId', errors),
        },
      };
    case 'security':
      return {
        input: {
          requireTwoFactor: flag(fd, 'requireTwoFactor'),
          requireTwoFactorForSuperAdmins: flag(fd, 'requireTwoFactorForSuperAdmins'),
          adminSessionTtlHours: requiredInt(fd, 'adminSessionTtlHours', errors),
          minPasswordLength: requiredInt(fd, 'minPasswordLength', errors),
          maxFailedLogins: requiredInt(fd, 'maxFailedLogins', errors),
          lockoutMinutes: requiredInt(fd, 'lockoutMinutes', errors),
          inviteTtlHours: requiredInt(fd, 'inviteTtlHours', errors),
          passwordResetTtlMinutes: requiredInt(fd, 'passwordResetTtlMinutes', errors),
        },
      };
    case 'alerts':
      return {
        input: {
          enabled: flag(fd, 'enabled'),
          sendResolved: flag(fd, 'sendResolved'),
          cooldownHours: requiredInt(fd, 'cooldownHours', errors),
          maxMailsPerHour: requiredInt(fd, 'maxMailsPerHour', errors),
          digestTime: text(fd, 'digestTime'),
          diskUsedPercent: requiredInt(fd, 'diskUsedPercent', errors),
          storageCapacityGb: requiredInt(fd, 'storageCapacityGb', errors),
          diskPaths: text(fd, 'diskPaths') ?? '',
          failedJobsPerHour: requiredInt(fd, 'failedJobsPerHour', errors),
          queueBacklogMinutes: requiredInt(fd, 'queueBacklogMinutes', errors),
          failedEmailsPer24h: requiredInt(fd, 'failedEmailsPer24h', errors),
          backupOverdueFactor: requiredInt(fd, 'backupOverdueFactor', errors),
          reviewCaseDays: requiredInt(fd, 'reviewCaseDays', errors),
          bankSyncHours: requiredInt(fd, 'bankSyncHours', errors),
          paymentErrorHours: requiredInt(fd, 'paymentErrorHours', errors),
          refundOpenDays: requiredInt(fd, 'refundOpenDays', errors),
        },
      };
    case 'scanner':
      return {
        input: {
          allowCheckOut: flag(fd, 'allowCheckOut'),
          offlineModeAllowed: flag(fd, 'offlineModeAllowed'),
          lanSyncEnabled: flag(fd, 'lanSyncEnabled'),
          syncIntervalSeconds: requiredInt(fd, 'syncIntervalSeconds', errors),
          pairingCodeTtlMinutes: requiredInt(fd, 'pairingCodeTtlMinutes', errors),
          appUpdateSource: text(fd, 'appUpdateSource'),
          githubRepository: text(fd, 'githubRepository'),
          defaultUpdateChannel: text(fd, 'defaultUpdateChannel'),
          allowChannelOverride: flag(fd, 'allowChannelOverride'),
          serverUrl: text(fd, 'serverUrl'),
          resultColors: Object.fromEntries(
            SCAN_RESULT_COLOR_KEYS.map((k) => [k, text(fd, `resultColors.${k}`)]),
          ),
        },
      };
    case 'waitlist':
      return {
        input: {
          enabled: flag(fd, 'enabled'),
          evaluateIntervalMinutes: requiredInt(fd, 'evaluateIntervalMinutes', errors),
          renotifyAfterHours: requiredInt(fd, 'renotifyAfterHours', errors),
          confirmationTtlHours: requiredInt(fd, 'confirmationTtlHours', errors),
          maxEntriesPerEvent: requiredInt(fd, 'maxEntriesPerEvent', errors),
          maxTicketsPerEntry: requiredInt(fd, 'maxTicketsPerEntry', errors),
          trigger: text(fd, 'trigger'),
        },
      };
    case 'ticketSelfService':
      return {
        input: {
          enabled: flag(fd, 'enabled'),
          allowNameChange: flag(fd, 'allowNameChange'),
          allowTransfer: flag(fd, 'allowTransfer'),
          deadlineHoursBeforeStart: requiredInt(fd, 'deadlineHoursBeforeStart', errors),
          maxChangesPerTicket: optionalIntOrNull(fd, 'maxChangesPerTicket', errors),
        },
      };
    case 'customerAccounts':
      return {
        input: {
          enabled: flag(fd, 'enabled'),
          guestCheckoutEnabled: flag(fd, 'guestCheckoutEnabled'),
          loginLinkEnabled: flag(fd, 'loginLinkEnabled'),
          sessionTtlDays: requiredInt(fd, 'sessionTtlDays', errors),
          passwordMinLength: requiredInt(fd, 'passwordMinLength', errors),
          emailVerificationTtlHours: requiredInt(fd, 'emailVerificationTtlHours', errors),
          passwordResetTtlMinutes: requiredInt(fd, 'passwordResetTtlMinutes', errors),
          loginLinkTtlMinutes: requiredInt(fd, 'loginLinkTtlMinutes', errors),
        },
      };
  }
}

/** Cross-field checks that need the stored secret state. */
async function checkSecretRequirements(
  key: EditableSettingKey,
  input: Record<string, unknown>,
  secret: SecretChange | undefined,
  errors: Errors,
): Promise<void> {
  if (!secret) return;
  const stored = await hasSecretSetting(getCore(), secret.key);
  const willHaveSecret = secret.value !== null || (stored && !secret.clear);
  if (key === 'paypal' && input.enabled === true) {
    if (!input.clientId) errors.clientId = 'required';
    if (!willHaveSecret) errors.clientSecret = 'secretRequired';
  }
  if (key === 'smtp' && input.username && !willHaveSecret) errors.password = 'secretRequired';
}

/** Translates schema errors of the settings registry into form error codes. */
function mapZodErrors(err: z.ZodError): Errors {
  const fields = zodFieldErrors(err);
  for (const name of ['supportEmail', 'email', 'fromEmail', 'replyTo', 'bccAddress']) {
    if (fields[name] === 'invalid') fields[name] = 'email';
  }
  for (const url of ['imprintUrl', 'privacyUrl', 'termsUrl', 'website', 'buttonUrl']) {
    if (fields[url]) fields[url] = 'url';
  }
  // Start page: "texts.<locale>.<field>[.<n>]" → form field "<field>.<locale>" / "galleryAlt<n>.<locale>".
  for (const [key, code] of Object.entries(fields)) {
    const m = /^texts\.(\w+)\.(\w+)(?:\.(\d+))?$/.exec(key);
    if (!m) continue;
    delete fields[key];
    fields[m[2] === 'galleryAlt' ? `galleryAlt${m[3] ?? 0}.${m[1]}` : `${m[2]}.${m[1]}`] = code;
  }
  // Sponsors: "items.<n>.<field>" → form field "item.<n>.<field>".
  for (const [key, code] of Object.entries(fields)) {
    const m = /^items\.(\d+)\.(.+)$/.exec(key);
    if (!m) continue;
    delete fields[key];
    fields[`item.${m[1]}.${m[2]}`] = m[2] === 'url' ? 'url' : code;
  }
  // Cookie notice: "texts.<locale>" → form field "text.<locale>".
  for (const [key, code] of Object.entries(fields)) {
    const m = /^texts\.(\w+)$/.exec(key);
    if (!m) continue;
    delete fields[key];
    fields[`text.${m[1]}`] = code;
  }
  if (fields.defaultTimeZone) fields.defaultTimeZone = 'timeZone';
  if (fields.country) fields.country = 'country';
  for (const pattern of ['orderNumberPattern', 'invoiceNumberPattern', 'creditNoteNumberPattern']) {
    if (fields[pattern] === 'invalid') fields[pattern] = 'numberPattern';
  }
  if (fields.paymentReferencePrefix) fields.paymentReferencePrefix = 'prefixFormat';
  if (fields.autoMatchToleranceCents) {
    fields.autoMatchTolerance = fields.autoMatchToleranceCents;
    delete fields.autoMatchToleranceCents;
  }
  // Refinements of the dunning terms (cancel ≥ term, reminder < cancel).
  for (const name of ['cancelAfterDays', 'reminderAfterDays']) {
    if (fields[name] === 'invalid') fields[name] = 'dunningOrder';
  }
  return fields;
}

export async function saveSettingsAction(
  key: EditableSettingKey,
  _prev: ActionState,
  fd: FormData,
): Promise<ActionState> {
  const session = await requireAdmin(['SUPER_ADMIN']);
  const errors: Errors = {};
  const { input, secret } = await readInput(key, fd, errors);
  // Public demo: mail server, payments, security, scanner and custom HTML stay as seeded.
  if (demoLocksSettingSave(key, input as Record<string, unknown>)) return formError('demoMode');
  await checkSecretRequirements(key, input, secret, errors);
  // SSRF guard: the mail server must not be this machine, a metadata address or an internal service.
  if (key === 'smtp' && typeof input.host === 'string' && input.host) {
    try {
      await assertMailHostAllowed(input.host);
    } catch (err) {
      if (!(err instanceof EndpointNotAllowedError)) throw err;
      errors.host = 'hostNotAllowed';
    }
  }
  if (Object.keys(errors).length > 0) return fieldError(errors);

  const core = getCore();
  let saved: unknown;
  try {
    saved = await saveSetting(core, key, input, session.userId);
  } catch (err) {
    if (err instanceof z.ZodError) return fieldError(mapZodErrors(err));
    throw err;
  }
  let secretChange: 'replaced' | 'removed' | null = null;
  if (secret?.value) {
    await saveSecretSetting(core, secret.key, secret.value, session.userId);
    secretChange = 'replaced';
  } else if (secret?.clear) {
    await clearSecretSetting(core, secret.key);
    secretChange = 'removed';
  }
  // Secrets themselves never reach the audit log.
  await audit(core.db, session, 'settings.update', 'system_setting', key, {
    value: saved,
    ...(secretChange ? { secret: { key: secret!.key, change: secretChange } } : {}),
  });
  // The default language decides which locale has no URL prefix: effective immediately here.
  if (key === 'general') applyDefaultLocale((saved as { defaultLocale: string }).defaultLocale);
  // The proxy sends X-Robots-Tag from its own cache: effective immediately on this instance.
  if (key === 'seo') applySeoIndexing((saved as { indexing: boolean }).indexing);
  revalidatePath('/', 'layout');
  return success('saved');
}

// ─── PayPal connection test ─────────────────────────────────────────────────

export type PayPalTestState =
  | { status: 'idle' }
  | { status: 'notConfigured'; at: number }
  | {
      status: 'ok';
      environment: 'sandbox' | 'live';
      webhook: 'NONE' | 'OK' | 'NOT_FOUND' | 'UNKNOWN';
      at: number;
    }
  | { status: 'rejected'; at: number }
  | { status: 'failed'; message: string; at: number };

/** Requests an OAuth token with the SAVED PayPal credentials (and checks a saved webhook id). */
export async function testPayPalConnectionAction(
  _prev: PayPalTestState,
  _fd: FormData,
): Promise<PayPalTestState> {
  const session = await requireAdmin(['SUPER_ADMIN']);
  // Public demo: PayPal is never contacted.
  if (demoLocked()) return { status: 'notConfigured', at: Date.now() };
  const core = getCore();
  const result = await testPayPalConnection(core);
  await audit(core.db, session, 'settings.paypal.test', 'system_setting', 'paypal', {
    result: result.status,
    ...(result.status === 'OK' ? { environment: result.environment, webhook: result.webhook } : {}),
  });
  const at = Date.now();
  switch (result.status) {
    case 'NOT_CONFIGURED':
      return { status: 'notConfigured', at };
    case 'OK':
      return { status: 'ok', environment: result.environment, webhook: result.webhook, at };
    case 'CREDENTIALS_REJECTED':
      return { status: 'rejected', at };
    case 'ERROR':
      return { status: 'failed', message: result.message.slice(0, 300), at };
  }
}

// ─── SMTP test e-mail ───────────────────────────────────────────────────────

export type TestMailState =
  | { status: 'idle' }
  | { status: 'success'; to: string; at: number }
  | {
      status: 'error';
      code: 'email' | 'failed';
      message?: string;
      kind?: MailErrorKind;
      at: number;
    };

/** Sends the SMTP_TEST template synchronously with the saved SMTP settings. */
export async function sendTestEmailAction(
  _prev: TestMailState,
  fd: FormData,
): Promise<TestMailState> {
  const session = await requireAdmin(['SUPER_ADMIN']);
  const to = text(fd, 'testRecipient') ?? session.email;
  if (!z.email().safeParse(to).success) return { status: 'error', code: 'email', at: Date.now() };
  const locale = text(fd, 'locale');
  const core = getCore();
  const result = await sendTestEmail(core, { to, locale });
  await audit(core.db, session, 'settings.smtp.test', 'system_setting', 'smtp', {
    to,
    ok: result.ok,
    messageId: result.messageId,
    ...(result.ok ? {} : { error: result.error, kind: result.kind }),
  });
  return result.ok
    ? { status: 'success', to, at: Date.now() }
    : { status: 'error', code: 'failed', message: result.error, kind: result.kind, at: Date.now() };
}
