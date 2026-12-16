import { loadTranslationItems, type TranslationScope } from '@tix/core';
import { getBaseContentLocale } from '@/server/admin/edit-locale';
import { saveTranslationsAction } from '@/server/admin/translations';
import { getCore } from '@/server/core';
import { sanitizeTranslationGroups } from '@/server/rich-text';
import { TranslationPane } from './translation-pane';

/** Server wrapper: loads the texts of an event tab and renders the translation form. */
export async function EventTranslationPane({
  eventId,
  scope,
  editLocale,
}: {
  eventId: string;
  scope: TranslationScope;
  editLocale: string;
}) {
  const [loaded, baseLocale] = await Promise.all([
    loadTranslationItems(getCore(), eventId, scope, editLocale),
    getBaseContentLocale(),
  ]);
  // Rich base texts are rendered as HTML by the pane: sanitise them here.
  const groups = sanitizeTranslationGroups(loaded);
  return (
    <TranslationPane
      action={saveTranslationsAction.bind(null, eventId, scope)}
      scope={scope}
      editLocale={editLocale}
      baseLocale={baseLocale}
      groups={groups}
    />
  );
}
