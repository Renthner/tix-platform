'use client';

import {
  defaultProp3dStyle,
  defaultStairsStyle,
  seatMapDocumentSchema,
  type Point,
  type SeatMapSaveError,
} from '@tix/shared';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { EditorCanvas, nudge, type CanvasHandle, type CreateRequest } from './canvas';
import {
  EntranceDialog,
  IssuesDialog,
  LabelDialog,
  RowDialog,
  SectionDialog,
  TableDialog,
  type IssueItem,
} from './dialogs';
import {
  buildRows,
  buildTable,
  computeStats,
  deleteSelection,
  newElement,
  newEntrance,
  newSection,
  normalizeCompanions,
} from './doc-ops';
import { sectionAt } from './geometry';
import {
  EMPTY_SELECTION,
  ENTITY_KINDS,
  STICKY_TOOLS,
  selectOnly,
  selectionCount,
  type Doc,
  type EntityKind,
  type Tool,
  type View,
} from './model';
import { useUnsavedChangesGuard } from '@/components/admin/unsaved-changes';
import { EditLocaleSwitcher } from '@/components/admin/edit-locale-switcher';
import { LayersPanel } from './layers-panel';
import {
  DEFAULT_VIEW_FILTER,
  elementPickable,
  structurePickable,
  tabTarget,
  type ViewFilter,
} from './pick';
import { PlanTranslationPanel } from './plan-translations';
import { PropertiesPanel } from './properties-panel';
import { useEditorState } from './state';
import { useSymbolImagesVersion } from './symbols';
import { singleKeyShortcutsEnabled } from './single-key-shortcuts';
import { StatusBar, TOOL_SHORTCUTS, ToolPalette, TopBar } from './toolbar';
import type { SeatMapEditorProps } from './types';

type Pending =
  | { kind: 'section'; request: Extract<CreateRequest, { kind: 'section' }> }
  | { kind: 'row'; request: Extract<CreateRequest, { kind: 'row' }>; sectionId: string }
  | { kind: 'table'; request: Extract<CreateRequest, { kind: 'table' }>; sectionId: string }
  | {
      kind: 'label';
      request: Extract<CreateRequest, { kind: 'element' }>;
      variant: 'TEXT' | 'EXIT' | 'FACILITY' | 'STAGE';
    }
  | { kind: 'entrance'; request: Extract<CreateRequest, { kind: 'entrance' }> };

/**
 * Re-inserts seats (and their missing parents) from the last saved document – used when
 * the server refuses to delete seats that are sold or reserved.
 */
function restoreFromSaved(doc: Doc, saved: Doc, seatIds: ReadonlySet<string>): Doc {
  const present = new Set(doc.seats.map((s) => s.id));
  const restore = saved.seats.filter((s) => seatIds.has(s.id) && !present.has(s.id));
  if (restore.length === 0) return doc;
  const sectionIds = new Set(doc.sections.map((s) => s.id));
  const rowIds = new Set(doc.rows.map((r) => r.id));
  const elementIds = new Set(doc.elements.map((e) => e.id));
  const sections = saved.sections.filter(
    (s) => !sectionIds.has(s.id) && restore.some((x) => x.sectionId === s.id),
  );
  const rows = saved.rows.filter((r) => !rowIds.has(r.id) && restore.some((x) => x.rowId === r.id));
  const elements = saved.elements.filter(
    (e) => !elementIds.has(e.id) && restore.some((x) => x.tableElementId === e.id),
  );
  return {
    ...doc,
    sections: [...doc.sections, ...sections],
    rows: [...doc.rows, ...rows],
    elements: [...doc.elements, ...elements],
    seats: [...doc.seats, ...restore],
  };
}

/** Persisted part of the view filter (per browser); per-element eye / lock are session only. */
const FILTER_STORAGE_KEY = 'tix.seatEditor.viewFilter';
type StoredFilter = Pick<ViewFilter, 'show3d' | 'lock3d' | 'showHiddenInShop'>;

function loadStoredFilter(): Partial<StoredFilter> {
  try {
    const raw = window.localStorage.getItem(FILTER_STORAGE_KEY);
    const v = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    const out: Partial<StoredFilter> = {};
    // `only3d` is a temporary focus mode and never restored (it would hide the plan unexpectedly).
    for (const key of ['show3d', 'lock3d', 'showHiddenInShop'] as const) {
      if (typeof v[key] === 'boolean') out[key] = v[key];
    }
    return out;
  } catch {
    return {};
  }
}

const isTypingTarget = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

/** Keys pressed inside an open dialog (confirmations) never reach the plan behind it. */
const inDialog = (target: EventTarget | null) =>
  target instanceof Element && target.closest('[role="dialog"], [role="alertdialog"]') !== null;

export function SeatMapEditor(props: SeatMapEditorProps) {
  const t = useTranslations('editor');
  const { state, dispatch, apply: applyRaw, select } = useEditorState(props.initialDocument);
  // Translation mode: only the text panel edits the plan, everything else is read-only.
  const translating =
    !!props.translation && props.translation.editLocale !== props.translation.baseLocale;
  const apply = useCallback<typeof applyRaw>(
    (update, coalesceKey, selection) => {
      if (!translating) applyRaw(update, coalesceKey, selection);
    },
    [applyRaw, translating],
  );
  const { doc, selection } = state;
  const isEventMap = props.kind === 'EVENT';
  const [tool, setTool] = useState<Tool>('select');
  const [view, setView] = useState<View>({ scale: 1, x: 0, y: 0 });
  const [pending, setPending] = useState<Pending | null>(null);
  const [issues, setIssues] = useState<IssueItem[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [pointer, setPointer] = useState<Point | null>(null);
  const canvasRef = useRef<CanvasHandle>(null);
  const [filter, setFilter] = useState<ViewFilter>(DEFAULT_VIEW_FILTER);
  // Restore the stored switches after hydration (localStorage is not available on the server).
  useEffect(() => {
    setFilter((f) => ({ ...f, ...loadStoredFilter() }));
  }, []);
  const updateFilter = useCallback((patch: Partial<ViewFilter>) => {
    setFilter((f) => {
      const next = { ...f, ...patch };
      try {
        const stored: StoredFilter = {
          show3d: next.show3d,
          lock3d: next.lock3d,
          showHiddenInShop: next.showHiddenInShop,
        };
        window.localStorage.setItem(FILTER_STORAGE_KEY, JSON.stringify(stored));
      } catch {
        // Storage blocked: the switches still apply for this page view.
      }
      return next;
    });
  }, []);

  // Hiding / locking an element or switching to "only 3D" must not leave invisible items selected
  // (delete / nudge / drag would act on them). Ticking "Hide in shop plan" on a selected element
  // counts too: the key changes with the hidden flag of the selected elements.
  const hiddenSelectionKey = [...selection.elements]
    .filter((id) => doc.elements.find((e) => e.id === id)?.style.hiddenInShop2d)
    .join(',');
  useEffect(() => {
    const keep = (kind: EntityKind, ids: ReadonlySet<string>) => {
      if (kind === 'elements') {
        return new Set(
          [...ids].filter((id) => {
            const el = doc.elements.find((e) => e.id === id);
            return !el || elementPickable(el, filter);
          }),
        );
      }
      return structurePickable(filter) ? ids : new Set<string>();
    };
    let changed = false;
    const next = { ...selection } as Record<EntityKind, ReadonlySet<string>>;
    for (const kind of ENTITY_KINDS) {
      const kept = keep(kind, selection[kind]);
      if (kept.size !== selection[kind].size) {
        next[kind] = kept;
        changed = true;
      }
    }
    if (changed) select(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, hiddenSelectionKey]);

  const dirty = doc !== state.saved;
  // Event plans assign the event's price categories, master plans their own plan categories.
  const categories = isEventMap ? props.categories : doc.categories;
  const categoryColors = useMemo(
    () => new Map(categories.map((c) => [c.id, c.color])),
    [categories],
  );
  const stats = useMemo(() => computeStats(doc), [doc]);
  const symbolMap = useMemo(() => new Map(props.symbols.map((s) => [s.id, s])), [props.symbols]);
  const imagesVersion = useSymbolImagesVersion();
  const modalOpen = pending !== null || issues !== null;

  // ── Unsaved changes guard (browser unload + in-app links, see admin layout) ──
  useUnsavedChangesGuard(dirty);

  // ── Save ──────────────────────────────────────────────────────────────────
  const save = useCallback(async () => {
    if (saving) return;
    const payload: Doc = { ...normalizeCompanions(doc), version: state.version };
    const parsed = seatMapDocumentSchema.safeParse(payload);
    if (!parsed.success) {
      setIssues(
        parsed.error.issues.map((i) => ({
          path: i.path.filter((p): p is string | number => typeof p !== 'symbol'),
          message: i.message,
        })),
      );
      toast.error(t('errors.invalidLocal'));
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/seat-maps/${props.seatMapId}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = (await res.json().catch(() => null)) as {
        version?: number;
        error?: SeatMapSaveError;
      } | null;
      if (res.ok && typeof body?.version === 'number') {
        dispatch({ type: 'saved', doc, version: body.version });
        toast.success(t('messages.saved'));
        return;
      }
      const error = body?.error;
      switch (error?.code) {
        case 'VERSION_CONFLICT':
          toast.error(t('errors.VERSION_CONFLICT'), {
            duration: Infinity,
            action: { label: t('actions.reload'), onClick: () => window.location.reload() },
          });
          break;
        case 'SEATS_IN_USE': {
          const ids = new Set(error.seatIds ?? []);
          apply((d) => restoreFromSaved(d, state.saved, ids), undefined, selectOnly('seats', ids));
          dispatch({ type: 'highlight', ids });
          toast.error(t('errors.SEATS_IN_USE', { count: ids.size }), { duration: 10_000 });
          break;
        }
        case 'VALIDATION_FAILED':
          setIssues(error.issues?.length ? error.issues : [{ path: [], message: error.message }]);
          break;
        case 'NOT_FOUND':
          toast.error(t('errors.NOT_FOUND'));
          break;
        default:
          toast.error(t('errors.unknown'));
      }
    } catch {
      toast.error(t('errors.network'));
    } finally {
      setSaving(false);
    }
  }, [saving, doc, state.version, state.saved, props.seatMapId, dispatch, apply, t]);

  // ── Creation flow ─────────────────────────────────────────────────────────
  const finishCreation = useCallback(() => {
    setPending(null);
    if (!STICKY_TOOLS.has(tool)) setTool('select');
  }, [tool]);

  const seatedSectionFor = useCallback(
    (p: Point): string | null => {
      const hit = sectionAt(doc, p, 'SEATED');
      if (hit) return hit.id;
      const selected = [...selection.sections].find(
        (id) => doc.sections.find((s) => s.id === id)?.type === 'SEATED',
      );
      return selected ?? doc.sections.find((s) => s.type === 'SEATED')?.id ?? null;
    },
    [doc, selection.sections],
  );

  const onCreate = useCallback(
    (request: CreateRequest) => {
      switch (request.kind) {
        case 'section':
          setPending({ kind: 'section', request });
          return;
        case 'row':
        case 'table': {
          const anchor =
            request.kind === 'row'
              ? {
                  x: (request.curve.start.x + request.curve.end.x) / 2,
                  y: (request.curve.start.y + request.curve.end.y) / 2,
                }
              : request.point;
          const sectionId = seatedSectionFor(anchor);
          if (!sectionId) {
            toast.error(t('errors.needSeatedSection'));
            return;
          }
          setPending(
            request.kind === 'row'
              ? { kind: 'row', request, sectionId }
              : { kind: 'table', request, sectionId },
          );
          return;
        }
        case 'entrance':
          setPending({ kind: 'entrance', request });
          return;
        case 'element': {
          const type = request.elementType;
          if (type === 'TEXT' || type === 'EXIT' || type === 'FACILITY' || type === 'STAGE') {
            setPending({ kind: 'label', request, variant: type });
            return;
          }
          const element = newElement(
            type,
            request.geometry,
            doc,
            type === 'STAIRS'
              ? { style: defaultStairsStyle() }
              : type === 'PROP_3D'
                ? { style: defaultProp3dStyle() }
                : {},
          );
          apply(
            (d) => ({ ...d, elements: [...d.elements, element] }),
            undefined,
            selectOnly('elements', [element.id]),
          );
          if (!STICKY_TOOLS.has(tool)) setTool('select');
        }
      }
    },
    [doc, apply, seatedSectionFor, t, tool],
  );

  // ── Keyboard shortcuts ────────────────────────────────────────────────────
  const editorRoot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (modalOpen || isTypingTarget(e.target) || inDialog(e.target)) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === 'z') {
        e.preventDefault();
        dispatch({ type: e.shiftKey ? 'redo' : 'undo' });
      } else if (mod && key === 'y') {
        e.preventDefault();
        dispatch({ type: 'redo' });
      } else if (mod && key === 's') {
        e.preventDefault();
        void save();
      } else if (mod && key === 'a') {
        e.preventDefault();
        select(
          selectOnly(
            'seats',
            doc.seats.map((s) => s.id),
          ),
        );
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectionCount(selection) === 0) return;
        e.preventDefault();
        apply((d) => deleteSelection(d, selection), undefined, EMPTY_SELECTION);
      } else if (e.key === 'Tab' && !mod && !e.altKey && tool === 'select' && !translating) {
        // Tab / Shift+Tab step through the selectable elements; at either end the browser's
        // normal focus order continues (no keyboard trap).
        const target = e.target;
        const inEditor =
          target === document.body ||
          (target instanceof Node && !!editorRoot.current?.contains(target));
        if (
          !inEditor ||
          (target instanceof HTMLElement && target.closest('aside, nav, header, footer'))
        )
          return;
        const ids = doc.elements
          .filter((el) => elementPickable(el, filter))
          .toSorted((a, b) => a.zIndex - b.zIndex)
          .map((el) => el.id);
        const current =
          selection.elements.size === 1 && selectionCount(selection) === 1
            ? [...selection.elements][0]!
            : null;
        const next = tabTarget(ids, current, e.shiftKey ? -1 : 1);
        if (next) {
          e.preventDefault();
          select(selectOnly('elements', [next]));
        } else if (current) {
          select(EMPTY_SELECTION);
        }
      } else if (e.key === 'Escape') {
        if (canvasRef.current?.cancel()) return;
        if (tool !== 'select') setTool('select');
        else select(EMPTY_SELECTION);
      } else if (e.key === 'Enter') {
        canvasRef.current?.finish();
      } else if (e.key.startsWith('Arrow')) {
        if (selectionCount(selection) === 0) return;
        e.preventDefault();
        const step = (doc.settings.snapToGrid ? doc.settings.gridSize : 1) * (e.shiftKey ? 10 : 1);
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        apply((d) => nudge(d, selection, dx, dy), 'nudge');
      } else if (!mod && !e.altKey) {
        // Single-character shortcuts (WCAG 2.1.4): only while the focus is in the editor (or
        // nowhere) and not switched off in the help panel.
        if (!singleKeyShortcutsEnabled()) return;
        const target = e.target;
        const inEditor =
          target === document.body ||
          (target instanceof Node && !!editorRoot.current?.contains(target));
        if (!inEditor) return;
        if (key === 'f') canvasRef.current?.fit();
        else if (key === '+' || key === '=') canvasRef.current?.zoomBy(1.25);
        else if (key === '-') canvasRef.current?.zoomBy(0.8);
        else if (TOOL_SHORTCUTS[key]) setTool(TOOL_SHORTCUTS[key]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalOpen, dispatch, save, select, apply, selection, doc, tool, filter, translating]);

  const focusIssue = (issue: IssueItem) => {
    const [collection, index] = issue.path;
    if (
      typeof collection === 'string' &&
      (ENTITY_KINDS as readonly string[]).includes(collection) &&
      typeof index === 'number'
    ) {
      const kind = collection as EntityKind;
      const entity = (doc[kind] as { id: string }[])[index];
      if (entity) select(selectOnly(kind, [entity.id]));
    }
    setIssues(null);
  };

  const hintKey = tool;

  return (
    <div ref={editorRoot} className="flex h-dvh flex-col">
      <TopBar
        title={props.title}
        planName={doc.name}
        isEventMap={isEventMap}
        backHref={props.backHref}
        parent={props.parent}
        dirty={dirty}
        saving={saving}
        canUndo={state.past.length > 0}
        canRedo={state.future.length > 0}
        zoom={view.scale}
        onUndo={() => dispatch({ type: 'undo' })}
        onRedo={() => dispatch({ type: 'redo' })}
        onZoomIn={() => canvasRef.current?.zoomBy(1.25)}
        onZoomOut={() => canvasRef.current?.zoomBy(0.8)}
        onFit={() => canvasRef.current?.fit()}
        onSave={() => void save()}
        localeSlot={
          props.translation && props.translation.options.length > 0 ? (
            <EditLocaleSwitcher
              compact
              baseLocale={props.translation.baseLocale}
              current={props.translation.editLocale}
              options={props.translation.options}
            />
          ) : null
        }
      />
      <div className="flex min-h-0 flex-1">
        {!translating && <ToolPalette tool={tool} onTool={setTool} />}
        <div className="relative min-w-0 flex-1">
          <EditorCanvas
            ref={canvasRef}
            doc={doc}
            selection={selection}
            highlight={state.highlight}
            categoryColors={categoryColors}
            tool={tool}
            view={view}
            onViewChange={setView}
            onSelect={select}
            onApply={apply}
            onCreate={onCreate}
            onPointerWorld={setPointer}
            symbols={symbolMap}
            imagesVersion={imagesVersion}
            hiddenNameSuffix={t('canvas.hiddenName')}
            filter={filter}
          />
        </div>
        <aside
          className="w-80 shrink-0 overflow-y-auto border-l bg-background"
          aria-label={t('panel.label')}
        >
          {translating && props.translation ? (
            <PlanTranslationPanel
              doc={doc}
              apply={applyRaw}
              editLocale={props.translation.editLocale}
              baseLocale={props.translation.baseLocale}
            />
          ) : (
            <LayersPanel
              doc={doc}
              selection={selection}
              filter={filter}
              onFilter={updateFilter}
              onSelect={select}
            />
          )}
          {!(translating && props.translation) && (
            <PropertiesPanel
              doc={doc}
              selection={selection}
              isEventMap
              planCategories={!isEventMap}
              categories={categories}
              symbols={props.symbols}
              view3dScale={props.view3dScale}
              apply={apply}
              select={select}
            />
          )}
        </aside>
      </div>
      <StatusBar
        stats={stats}
        isEventMap
        categories={categories}
        hint={t(`hints.tools.${hintKey}`)}
        selectedCount={selectionCount(selection)}
        pointer={pointer}
      />

      {pending?.kind === 'section' && (
        <SectionDialog
          doc={doc}
          onCancel={() => setPending(null)}
          onConfirm={(values) => {
            const section = newSection({ ...values, geometry: pending.request.geometry }, doc);
            apply(
              (d) => ({ ...d, sections: [...d.sections, section] }),
              undefined,
              selectOnly('sections', [section.id]),
            );
            finishCreation();
          }}
        />
      )}
      {pending?.kind === 'row' && (
        <RowDialog
          doc={doc}
          curve={pending.request.curve}
          defaultSectionId={pending.sectionId}
          onCancel={() => setPending(null)}
          onConfirm={(values) => {
            const created = buildRows(doc, { ...values, curve: pending.request.curve });
            apply(
              (d) => ({
                ...d,
                rows: [...d.rows, ...created.rows],
                seats: [...d.seats, ...created.seats],
              }),
              undefined,
              selectOnly(
                'rows',
                created.rows.map((r) => r.id),
              ),
            );
            finishCreation();
          }}
        />
      )}
      {pending?.kind === 'table' && (
        <TableDialog
          doc={doc}
          defaultSectionId={pending.sectionId}
          onCancel={() => setPending(null)}
          onConfirm={(values) => {
            const created = buildTable(doc, { ...values, center: pending.request.point });
            apply(
              (d) => ({
                ...d,
                elements: [...d.elements, created.element],
                seats: [...d.seats, ...created.seats],
              }),
              undefined,
              selectOnly('elements', [created.element.id]),
            );
            finishCreation();
          }}
        />
      )}
      {pending?.kind === 'label' && (
        <LabelDialog
          variant={pending.variant}
          onCancel={() => setPending(null)}
          onConfirm={(values) => {
            const element = newElement(pending.variant, pending.request.geometry, doc, {
              label: values.label || null,
              style: {
                ...(pending.variant === 'TEXT' || pending.variant === 'STAGE'
                  ? { fontSize: values.fontSize }
                  : {}),
                ...(values.icon ? { icon: values.icon } : {}),
              },
            });
            apply(
              (d) => ({ ...d, elements: [...d.elements, element] }),
              undefined,
              selectOnly('elements', [element.id]),
            );
            finishCreation();
          }}
        />
      )}
      {pending?.kind === 'entrance' && (
        <EntranceDialog
          doc={doc}
          onCancel={() => setPending(null)}
          onConfirm={(values) => {
            const entrance = newEntrance(values.name, values.code, pending.request.point, doc);
            apply(
              (d) => ({ ...d, entrances: [...d.entrances, entrance] }),
              undefined,
              selectOnly('entrances', [entrance.id]),
            );
            finishCreation();
          }}
        />
      )}
      {issues && (
        <IssuesDialog issues={issues} onClose={() => setIssues(null)} onFocus={focusIssue} />
      )}
    </div>
  );
}
