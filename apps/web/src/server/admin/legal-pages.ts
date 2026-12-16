'use server';

import { getSetting, saveSetting } from '@tix/core';
import {
  LEGAL_PAGE_CONTENT_MAX,
  LEGAL_PAGE_KINDS,
  SUPPORTED_LOCALES,
  hasLegalText,
} from '@tix/shared';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionState, FieldErrorCode } from '@/lib/action-state';
import { requireAdmin } from '@/server/auth';
import { getCore } from '@/server/core';
import { demoLocksSettingSave } from '@/server/demo';
import { sanitizeRichText } from '@/server/rich-text';
import { audit } from './audit';
import { fieldError, formError, success, text, zodFieldErrors } from './form';

type Errors = Partial<Record<string, FieldErrorCode>>;

/**
 * Settings → Legal pages: per page (imprint, privacy, terms) a built-in page or an external URL.
 * Form fields: `<kind>.mode` (URL | PAGE), `<kind>.url`, `<kind>.content.<locale>` (rich text).
 * Both variants stay stored, so switching the mode never loses the other one.
 */
export async function saveLegalPagesAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const session = await requireAdmin(['SUPER_ADMIN']);
  const core = getCore();
  const errors: Errors = {};
  const { defaultLocale } = await getSetting(core, 'general');
  const input: Record<string, unknown> = {};
  for (const kind of LEGAL_PAGE_KINDS) {
    const content: Record<string, string> = {};
    for (const loc of SUPPORTED_LOCALES) {
      const raw = text(fd, `${kind}.content.${loc}`) ?? '';
      // Over-long input is passed on unchanged so validation rejects it instead of truncating.
      const html = raw.length > LEGAL_PAGE_CONTENT_MAX ? raw : sanitizeRichText(raw);
      if (hasLegalText(html)) content[loc] = html;
    }
    const mode = text(fd, `${kind}.mode`);
    if (mode === 'PAGE' && Object.keys(content).length === 0) {
      const loc = (SUPPORTED_LOCALES as readonly string[]).includes(defaultLocale)
        ? defaultLocale
        : SUPPORTED_LOCALES[0];
      errors[`${kind}.content.${loc}`] = 'required';
    }
    input[kind] = { mode, url: text(fd, `${kind}.url`), content };
  }
  if (demoLocksSettingSave('legalPages', input)) return formError('demoMode');
  if (Object.keys(errors).length > 0) return fieldError(errors);

  let saved: unknown;
  try {
    saved = await saveSetting(core, 'legalPages', input, session.userId);
  } catch (err) {
    if (err instanceof z.ZodError) {
      const fields = zodFieldErrors(err);
      for (const [key, code] of Object.entries(fields)) {
        if (/\.url$/.test(key)) fields[key] = 'url';
        else if (code === undefined) delete fields[key];
      }
      return fieldError(fields);
    }
    throw err;
  }
  // The texts can be long: the audit log keeps mode, URL and the text length per locale.
  const summary = Object.fromEntries(
    Object.entries(saved as Record<string, { mode: string; url?: string; content: object }>).map(
      ([kind, page]) => [
        kind,
        {
          mode: page.mode,
          url: page.url ?? null,
          contentLength: Object.fromEntries(
            Object.entries(page.content).map(([loc, html]) => [loc, String(html).length]),
          ),
        },
      ],
    ),
  );
  await audit(core.db, session, 'settings.update', 'system_setting', 'legalPages', {
    value: summary,
  });
  revalidatePath('/', 'layout');
  return success('saved');
}
