// Before any schema is built (the browser CSP forbids zod's eval probe).
import './zod-config';
import { z } from 'zod';
import { SUPPORTED_LOCALES } from './i18n';
import {
  TRANSLATABLE_FIELDS,
  TRANSLATION_FIELD_MAX,
  isBlankText,
  type TranslatableEntity,
  type Translations,
} from './translations';

/*
 * Validation of stored content translations. Kept apart from `translations.ts` so that the shop's
 * client code (which only resolves texts) does not pull zod into its bundle.
 */

/** Stored shape: only supported locales, string values. Unknown locales are rejected. */
export const translationsSchema = z.partialRecord(
  z.enum(SUPPORTED_LOCALES),
  z.record(z.string().min(1).max(64), z.string().max(TRANSLATION_FIELD_MAX)),
);

/** Drops translations of unsupported locales / unknown fields (import, legacy data). */
export function cleanTranslations(input: unknown, entity: TranslatableEntity): Translations {
  const parsed = translationsSchema.safeParse(input);
  if (!parsed.success) return {};
  const allowed = new Set<string>(TRANSLATABLE_FIELDS[entity].map((x) => x.name));
  const out: Translations = {};
  for (const [locale, fields] of Object.entries(parsed.data)) {
    const kept = Object.fromEntries(
      Object.entries(fields ?? {}).filter(([k, v]) => allowed.has(k) && !isBlankText(v)),
    );
    if (Object.keys(kept).length) out[locale] = kept;
  }
  return out;
}
