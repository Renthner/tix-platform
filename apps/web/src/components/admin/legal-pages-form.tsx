'use client';

import {
  LEGAL_PAGE_KINDS,
  LEGAL_PAGE_MODES,
  LEGAL_PAGE_PATHS,
  SUPPORTED_LOCALES,
  hasLegalText,
  type LegalPageKind,
  type LegalPageMode,
} from '@tix/shared';
import { FileText } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ConfirmDialog } from './confirm-dialog';
import { ActionFeedback, ActionForm, Field, NativeSelect, SubmitButton } from './form-controls';
import { RichTextEditor } from './rich-text-editor';
import { useSettingsForm, type Action } from './settings-forms';

export interface LegalPageFormValue {
  mode: LegalPageMode;
  url: string;
  content: Record<string, string>;
}

export interface LegalPagesFormValues {
  defaultLocale: string;
  pages: Record<LegalPageKind, LegalPageFormValue>;
}

/** Filled starting-point texts per page and locale (terms have none). */
export type LegalTemplates = Partial<Record<LegalPageKind, Record<string, string>>>;

type Contents = Record<LegalPageKind, Record<string, string>>;

export function LegalPagesSettingsForm({
  action,
  initial,
  templates,
}: {
  action: Action;
  initial: LegalPagesFormValues;
  templates: LegalTemplates;
}) {
  const t = useTranslations('admin.settings.legalPages');
  const tl = useTranslations('common.locale');
  const tc = useTranslations('common.actions');
  const tsw = useTranslations('translations.switcher');
  const { state, formAction, err } = useSettingsForm(action);
  const [modes, setModes] = useState<Record<LegalPageKind, LegalPageMode>>(
    () =>
      Object.fromEntries(LEGAL_PAGE_KINDS.map((k) => [k, initial.pages[k].mode])) as Record<
        LegalPageKind,
        LegalPageMode
      >,
  );
  // Current editor contents (decides whether "Insert template" asks before replacing text).
  const [contents, setContents] = useState<Contents>(
    () =>
      Object.fromEntries(
        LEGAL_PAGE_KINDS.map((k) => [k, { ...initial.pages[k].content }]),
      ) as Contents,
  );
  // Bumped per page + locale when a template replaces the text: remounts that editor.
  const [versions, setVersions] = useState<Record<string, number>>({});
  const [pendingTemplate, setPendingTemplate] = useState<LegalPageKind | null>(null);
  const [current, setCurrent] = useState<string>(
    (SUPPORTED_LOCALES as readonly string[]).includes(initial.defaultLocale)
      ? initial.defaultLocale
      : SUPPORTED_LOCALES[0],
  );
  // A validation error in a hidden language switches the dropdown to that language.
  const [seenAt, setSeenAt] = useState(0);
  if (state.status === 'error' && state.at !== seenAt) {
    setSeenAt(state.at);
    const withError = SUPPORTED_LOCALES.find((loc) =>
      Object.keys(state.fieldErrors ?? {}).some((k) => k.endsWith(`.content.${loc}`)),
    );
    if (withError && withError !== current) setCurrent(withError);
  }

  const onEdit = useCallback((kind: LegalPageKind, loc: string, html: string) => {
    setContents((c) => ({ ...c, [kind]: { ...c[kind], [loc]: html } }));
  }, []);

  const insertTemplate = (kind: LegalPageKind) => {
    const html = templates[kind]?.[current];
    if (!html) return;
    setContents((c) => ({ ...c, [kind]: { ...c[kind], [current]: html } }));
    setVersions((v) => ({ ...v, [`${kind}.${current}`]: (v[`${kind}.${current}`] ?? 0) + 1 }));
  };

  return (
    <ActionForm action={formAction} unsavedGuard={state} className="space-y-6">
      <ActionFeedback state={state} />
      <p className="text-sm text-muted-foreground">{t('intro')}</p>
      <label className="flex items-center gap-2 text-sm">
        <span className="text-muted-foreground">{tsw('label')}</span>
        <NativeSelect
          aria-label={tsw('label')}
          value={current}
          className="h-9 w-auto min-w-44"
          onChange={(e) => setCurrent(e.target.value)}
        >
          {SUPPORTED_LOCALES.map((loc) => (
            <option key={loc} value={loc}>
              {tl(loc)}
              {loc === initial.defaultLocale ? ` ${tsw('default')}` : ''}
            </option>
          ))}
        </NativeSelect>
      </label>
      {LEGAL_PAGE_KINDS.map((kind) => {
        const mode = modes[kind];
        const hasTemplate = !!templates[kind];
        return (
          <fieldset
            key={kind}
            data-testid={`legal-page-${kind}`}
            className="space-y-4 rounded-lg border p-4"
          >
            <legend className="px-1 text-base font-semibold">{t(`pages.${kind}.title`)}</legend>
            <p className="text-sm text-muted-foreground">{t(`pages.${kind}.hint`)}</p>
            <div className="flex flex-wrap gap-4" role="radiogroup" aria-label={t('mode')}>
              {LEGAL_PAGE_MODES.map((m) => (
                <label key={m} className="flex items-center gap-2 text-sm">
                  <input
                    type="radio"
                    name={`${kind}.mode`}
                    value={m}
                    checked={mode === m}
                    onChange={() => setModes((s) => ({ ...s, [kind]: m }))}
                  />
                  {t(`modes.${m}`)}
                </label>
              ))}
            </div>
            {/* Both variants stay in the form (hidden, not removed): switching never loses data. */}
            <div className={mode === 'URL' ? undefined : 'hidden'}>
              <Field
                label={t('url')}
                htmlFor={`${kind}.url`}
                error={err(`${kind}.url`)}
                hint={t('urlHint')}
              >
                <Input
                  id={`${kind}.url`}
                  name={`${kind}.url`}
                  type="url"
                  inputMode="url"
                  defaultValue={initial.pages[kind].url}
                  placeholder="https://"
                  maxLength={2_000}
                />
              </Field>
            </div>
            <div className={mode === 'PAGE' ? 'space-y-3' : 'hidden'}>
              <p className="text-sm text-muted-foreground">
                {t('publicAddress')}{' '}
                <code className="font-mono text-xs">{LEGAL_PAGE_PATHS[kind]}</code>
              </p>
              {hasTemplate && (
                <div className="space-y-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid={`legal-template-${kind}`}
                    onClick={() =>
                      hasLegalText(contents[kind][current])
                        ? setPendingTemplate(kind)
                        : insertTemplate(kind)
                    }
                  >
                    <FileText className="size-4" aria-hidden />
                    {t('insertTemplate', { language: tl(current as 'en' | 'de') })}
                  </Button>
                  <Alert>
                    <AlertDescription>
                      {t(`pages.${kind as 'imprint' | 'privacy'}.templateNote`)}
                    </AlertDescription>
                  </Alert>
                </div>
              )}
              {SUPPORTED_LOCALES.map((loc) => (
                <div key={loc} className={loc === current ? undefined : 'hidden'}>
                  <Field
                    label={`${t('content')} (${tl(loc)})`}
                    htmlFor={`${kind}.content.${loc}`}
                    error={err(`${kind}.content.${loc}`)}
                  >
                    <RichTextEditor
                      key={`${kind}.${loc}.${versions[`${kind}.${loc}`] ?? 0}`}
                      id={`${kind}.content.${loc}`}
                      name={`${kind}.content.${loc}`}
                      defaultValue={contents[kind][loc] ?? ''}
                      invalid={!!err(`${kind}.content.${loc}`)}
                      onChange={(html) => onEdit(kind, loc, html)}
                    />
                  </Field>
                </div>
              ))}
              <p className="text-xs text-muted-foreground">{t('fallbackHint')}</p>
            </div>
          </fieldset>
        );
      })}
      <ConfirmDialog
        open={pendingTemplate !== null}
        onOpenChange={(open) => !open && setPendingTemplate(null)}
        title={t('replaceTitle')}
        description={t('replaceDescription', { language: tl(current as 'en' | 'de') })}
        confirmLabel={t('replaceConfirm')}
        onConfirm={() => {
          if (pendingTemplate) insertTemplate(pendingTemplate);
          setPendingTemplate(null);
        }}
      />
      <SubmitButton>{tc('save')}</SubmitButton>
    </ActionForm>
  );
}
