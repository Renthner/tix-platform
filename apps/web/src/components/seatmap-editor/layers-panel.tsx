'use client';

import {
  Box,
  Eye,
  EyeOff,
  Lock,
  LockOpen,
  RectangleHorizontal,
  Type,
  type LucideIcon,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { elementPickable, elementVisible, type ViewFilter } from './pick';
import { selectOnly, toggleInSelection, type Doc, type EntityKind, type Selection } from './model';

const ELEMENT_ICONS: Partial<Record<string, LucideIcon>> = {
  PROP_3D: Box,
  TEXT: Type,
};

/** Display name of any plan entity (used by the element list and the "elements here" popup). */
export function entityLabel(
  doc: Doc,
  kind: EntityKind,
  id: string,
  typeName: (type: string) => string,
  kindName: (kind: EntityKind) => string,
): string {
  switch (kind) {
    case 'elements': {
      const e = doc.elements.find((x) => x.id === id);
      if (!e) return id;
      return e.label?.trim() ? `${typeName(e.type)} · ${e.label.trim()}` : typeName(e.type);
    }
    case 'sections':
      return `${kindName(kind)} · ${doc.sections.find((x) => x.id === id)?.name ?? ''}`;
    case 'rows':
      return `${kindName(kind)} · ${doc.rows.find((x) => x.id === id)?.label ?? ''}`;
    case 'entrances':
      return `${kindName(kind)} · ${doc.entrances.find((x) => x.id === id)?.name ?? ''}`;
    case 'seats':
      return `${kindName(kind)} · ${doc.seats.find((x) => x.id === id)?.label ?? ''}`;
  }
}

export function useEntityNames() {
  const t = useTranslations('editor');
  return {
    typeName: (type: string) => t(`options.elementType.${type}` as never),
    kindName: (kind: EntityKind) => t(`layers.kinds.${kind}` as never),
  };
}

/** Visibility / lock switches and the searchable element list (every element stays selectable). */
export function LayersPanel({
  doc,
  selection,
  filter,
  onFilter,
  onSelect,
}: {
  doc: Doc;
  selection: Selection;
  filter: ViewFilter;
  onFilter: (patch: Partial<ViewFilter>) => void;
  onSelect: (selection: Selection) => void;
}) {
  const t = useTranslations('editor.layers');
  const { typeName, kindName } = useEntityNames();
  const [query, setQuery] = useState('');

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return doc.elements
      .toSorted((a, b) => b.zIndex - a.zIndex)
      .map((e) => ({ e, text: entityLabel(doc, 'elements', e.id, typeName, kindName) }))
      .filter((r) => !q || r.text.toLowerCase().includes(q));
    // typeName / kindName only wrap the translation function.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, query]);

  const toggleSet = (key: 'hidden' | 'locked', id: string) => {
    const next = new Set(filter[key]);
    if (!next.delete(id)) next.add(id);
    onFilter({ [key]: next });
  };

  const switches: { id: string; label: string; checked: boolean; patch: Partial<ViewFilter> }[] = [
    {
      id: 'show3d',
      label: t('show3d'),
      checked: filter.show3d || filter.only3d,
      patch: filter.only3d ? { only3d: false } : { show3d: !filter.show3d },
    },
    { id: 'lock3d', label: t('lock3d'), checked: filter.lock3d, patch: { lock3d: !filter.lock3d } },
    { id: 'only3d', label: t('only3d'), checked: filter.only3d, patch: { only3d: !filter.only3d } },
    {
      id: 'showHidden',
      label: t('showHiddenInShop'),
      checked: filter.showHiddenInShop,
      patch: { showHiddenInShop: !filter.showHiddenInShop },
    },
  ];

  return (
    <section className="border-b p-3" aria-label={t('title')}>
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {t('title')}
      </h2>
      <div className="space-y-1.5">
        {switches.map((s) => (
          <div key={s.id} className="flex items-center justify-between gap-2">
            <Label htmlFor={`layers-${s.id}`} className="text-xs font-normal">
              {s.label}
            </Label>
            <Switch
              id={`layers-${s.id}`}
              size="sm"
              checked={s.checked}
              onCheckedChange={() => onFilter(s.patch)}
            />
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">{t('pickHint')}</p>
      <Input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t('search')}
        aria-label={t('search')}
        className="mt-2 h-8 text-xs"
      />
      <ul
        className="mt-2 max-h-56 overflow-y-auto"
        aria-label={t('listLabel', { count: rows.length })}
      >
        {rows.length === 0 && (
          <li className="px-1 py-2 text-xs text-muted-foreground">{t('empty')}</li>
        )}
        {rows.map(({ e, text }) => {
          const Icon = ELEMENT_ICONS[e.type] ?? RectangleHorizontal;
          const hidden = !elementVisible(e, filter);
          const locked = filter.locked.has(e.id) || (!hidden && !elementPickable(e, filter));
          const selected = selection.elements.has(e.id);
          return (
            <li
              key={e.id}
              className={cn(
                'flex items-center gap-1 rounded-sm px-1 text-xs',
                selected && 'bg-primary/10 text-primary',
                hidden && 'opacity-50',
              )}
            >
              <button
                type="button"
                className="flex min-w-0 flex-1 items-center gap-1.5 py-1 text-left focus-visible:outline-2 focus-visible:outline-focus"
                aria-pressed={selected}
                onClick={(ev) =>
                  onSelect(
                    ev.shiftKey
                      ? toggleInSelection(selection, 'elements', e.id)
                      : selectOnly('elements', [e.id]),
                  )
                }
              >
                <Icon className="size-3.5 shrink-0" aria-hidden />
                <span className="truncate">{text}</span>
              </button>
              <button
                type="button"
                className="rounded-sm p-1 hover:bg-muted"
                aria-label={filter.hidden.has(e.id) ? t('show') : t('hide')}
                aria-pressed={filter.hidden.has(e.id)}
                onClick={() => toggleSet('hidden', e.id)}
              >
                {filter.hidden.has(e.id) ? (
                  <EyeOff className="size-3.5" aria-hidden />
                ) : (
                  <Eye className="size-3.5" aria-hidden />
                )}
              </button>
              <button
                type="button"
                className="rounded-sm p-1 hover:bg-muted"
                aria-label={filter.locked.has(e.id) ? t('unlock') : t('lock')}
                aria-pressed={filter.locked.has(e.id)}
                onClick={() => toggleSet('locked', e.id)}
              >
                {locked ? (
                  <Lock className="size-3.5" aria-hidden />
                ) : (
                  <LockOpen className="size-3.5" aria-hidden />
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Right-click popup: every entity under the cursor, so any of them can be picked. */
export function HereMenu({
  x,
  y,
  items,
  selection,
  onPick,
  onClose,
}: {
  x: number;
  y: number;
  items: { kind: EntityKind; id: string; text: string }[];
  selection: Selection;
  onPick: (kind: EntityKind, id: string) => void;
  onClose: () => void;
}) {
  const t = useTranslations('editor.layers');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown, true);
    };
  }, [onClose]);
  return (
    <div
      ref={ref}
      role="menu"
      aria-label={t('here')}
      className="absolute z-20 max-h-72 min-w-44 overflow-y-auto rounded-md border bg-popover p-1 text-xs text-popover-foreground shadow-md"
      style={{ left: x, top: y }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="px-2 py-1 font-semibold text-muted-foreground">{t('here')}</div>
      {items.map((it) => (
        <button
          key={`${it.kind}:${it.id}`}
          type="button"
          role="menuitem"
          className={cn(
            'block w-full truncate rounded-sm px-2 py-1 text-left hover:bg-muted focus-visible:bg-muted',
            selection[it.kind].has(it.id) && 'font-semibold text-primary',
          )}
          onClick={() => {
            onPick(it.kind, it.id);
            onClose();
          }}
        >
          {it.text}
        </button>
      ))}
    </div>
  );
}
