'use client';

import {
  PROP3D_MAX_SOUNDS,
  PROP3D_MAX_WOBBLE,
  STAIRS_DEFAULT_RISE_METRES,
  elementLabelHandlePoint,
  footprintFitPx,
  resolveProp3dStyle,
  type DocElement,
  type DocEntrance,
  type Prop3dStyle,
  type StairsStyle,
} from '@tix/shared';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { ModelPicker } from '@/components/admin/model-picker';
import { SoundPicker } from '@/components/admin/sound-picker';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { glbBounds } from '../glb-bounds';
import { collectMoveSet, deleteSelection, patchEntity, translateEntities } from '../doc-ops';
import { ColorField, NumberField, PanelSection, SwitchField, TextField } from '../fields';
import { EMPTY_SELECTION, selectOnly } from '../model';
import { SymbolPicker } from '../symbol-picker';
import { type PanelProps } from './types';
import { DeleteButton } from './shared';

export function ElementPanel({
  doc,
  element,
  apply,
  select,
  symbols,
  view3dScale,
}: PanelProps & { element: DocElement }) {
  const t = useTranslations('editor');
  const [modelName, setModelName] = useState<string | null>(null);
  const [fitting, setFitting] = useState(false);
  const id = element.id;
  // The remembered file name belongs to one element (and one model).
  useEffect(() => setModelName(null), [id]);
  const set = (patch: Partial<DocElement>, key: string) =>
    apply((d) => patchEntity(d, 'elements', id, patch), `element:${id}:${key}`);
  const setStyle = (patch: Partial<DocElement['style']>, key: string) =>
    apply((d) => {
      const e = d.elements.find((x) => x.id === id);
      return e ? patchEntity(d, 'elements', id, { style: { ...e.style, ...patch } }) : d;
    }, `element:${id}:style:${key}`);
  const g = element.geometry;
  const moveBy = (dx: number, dy: number, key: string) =>
    apply(
      (d) => translateEntities(d, collectMoveSet(d, selectOnly('elements', [id])), dx, dy),
      `element:${id}:${key}`,
    );
  const tableSeats =
    element.type === 'TABLE' ? doc.seats.filter((s) => s.tableElementId === id) : [];
  const labelPoint = elementLabelHandlePoint(element);
  const labelOffset = element.style.labelOffset;
  const supportsSymbol = element.type !== 'IMAGE' && g.type !== 'path';
  const stairs: StairsStyle = element.style.stairs ?? { riseMetres: STAIRS_DEFAULT_RISE_METRES };
  const setStairs = (patch: Partial<StairsStyle>, key: string) =>
    setStyle({ stairs: { ...stairs, ...patch } }, `stairs:${key}`);
  const prop3d = resolveProp3dStyle(element.style);
  const setProp3d = (patch: Partial<Prop3dStyle>, key: string) =>
    setStyle({ prop3d: { ...prop3d, ...patch } }, `prop3d:${key}`);
  // From the latest document (uploads finish later); every add / remove is its own undo step.
  const changeSounds = (change: (ids: string[]) => string[]) =>
    apply((d) => {
      const e = d.elements.find((x) => x.id === id);
      if (!e) return d;
      const current = resolveProp3dStyle(e.style);
      const next = change(current.soundAssetIds ?? []).slice(0, PROP3D_MAX_SOUNDS);
      const style = {
        ...e.style,
        prop3d: { ...current, soundAssetIds: next.length ? next : undefined },
      };
      return patchEntity(d, 'elements', id, { style });
    });
  const fitFootprint = async () => {
    if (!prop3d.modelAssetId || g.type !== 'rect') return;
    setFitting(true);
    try {
      const size = await glbBounds(prop3d.modelAssetId);
      const fit = footprintFitPx(
        {
          planToWorld: {
            default: {
              scaleX: view3dScale?.scaleX ?? 0.01,
              scaleY: view3dScale?.scaleY ?? 0.01,
              rotation: 0,
              offsetX: 0,
              offsetZ: 0,
              floorY: 0,
            },
            sections: [],
          },
        },
        size.x,
        size.z,
        prop3d.scale,
      );
      set({ geometry: { ...g, ...fit } }, 'fit');
    } catch {
      toast.error(t('errors.modelFitFailed'));
    } finally {
      setFitting(false);
    }
  };
  return (
    <>
      <PanelSection title={t('panel.element')}>
        <Badge variant="secondary">{t(`options.elementType.${element.type}`)}</Badge>
        <TextField
          label={t('fields.label')}
          value={element.label ?? ''}
          maxLength={200}
          onChange={(v) => set({ label: v || null }, 'label')}
        />
        {(g.type === 'rect' || g.type === 'point') && (
          // Position as numbers (a single-pointer alternative to dragging, WCAG 2.5.7); moved like
          // a drag, so seats of a table move along.
          <div className="grid grid-cols-2 gap-2">
            <NumberField
              label={t('fields.x')}
              value={Math.round(g.x * 10) / 10}
              onChange={(v) => v !== null && moveBy(v - g.x, 0, 'x')}
            />
            <NumberField
              label={t('fields.y')}
              value={Math.round(g.y * 10) / 10}
              onChange={(v) => v !== null && moveBy(0, v - g.y, 'y')}
            />
          </div>
        )}
        {(g.type === 'rect' || g.type === 'point') && (
          <NumberField
            label={t('fields.rotation')}
            value={g.rotation}
            min={-360}
            max={360}
            onChange={(v) => v !== null && set({ geometry: { ...g, rotation: v } }, 'rotation')}
          />
        )}
        <NumberField
          label={t('fields.zIndex')}
          value={element.zIndex}
          integer
          onChange={(v) => v !== null && set({ zIndex: v }, 'z')}
        />
      </PanelSection>
      {element.type === 'PROP_3D' && (
        <PanelSection title={t('panel.prop3d')}>
          <ModelPicker
            label={t('fields.prop3dModel')}
            value={prop3d.modelAssetId}
            fileName={modelName}
            onChange={(modelAssetId, name) => {
              setModelName(name);
              setProp3d({ modelAssetId }, 'model');
            }}
          />
          <Button
            variant="outline"
            size="sm"
            className="w-full"
            disabled={!prop3d.modelAssetId || fitting || g.type !== 'rect'}
            onClick={() => void fitFootprint()}
          >
            {t('actions.fitFootprint')}
          </Button>
          <p className="text-xs text-muted-foreground">{t('hints.prop3dFootprint')}</p>
          <NumberField
            label={t('fields.prop3dBase')}
            hint={t('hints.prop3dBase')}
            value={prop3d.baseMetres}
            min={-100}
            max={1000}
            step={0.01}
            onChange={(v) => v !== null && setProp3d({ baseMetres: v }, 'base')}
          />
          <NumberField
            label={t('fields.prop3dScale')}
            hint={t('hints.prop3dScale')}
            value={prop3d.scale}
            min={0.001}
            max={1000}
            step={0.01}
            onChange={(v) => v !== null && v > 0 && setProp3d({ scale: v }, 'scale')}
          />
          <NumberField
            label={t('fields.prop3dYaw')}
            hint={t('hints.prop3dYaw')}
            value={prop3d.yawOffsetDeg}
            min={-360}
            max={360}
            onChange={(v) => v !== null && setProp3d({ yawOffsetDeg: v }, 'yaw')}
          />
          <SoundPicker
            key={id}
            label={t('fields.prop3dSounds')}
            value={prop3d.soundAssetIds ?? []}
            onAdd={(added) => changeSounds((ids) => [...new Set([...ids, ...added])])}
            onRemove={(removed) => changeSounds((ids) => ids.filter((x) => x !== removed))}
          />
          <p className="text-xs text-muted-foreground">{t('hints.prop3dSounds')}</p>
          <NumberField
            label={t('fields.prop3dWobble')}
            hint={t('hints.prop3dWobble')}
            value={prop3d.wobble ?? 1}
            min={0}
            max={PROP3D_MAX_WOBBLE}
            step={0.1}
            onChange={(v) =>
              v !== null &&
              v >= 0 &&
              v <= PROP3D_MAX_WOBBLE &&
              // 1 is the default and is not stored.
              setProp3d({ wobble: v === 1 ? undefined : v }, 'wobble')
            }
          />
        </PanelSection>
      )}
      {element.type === 'STAIRS' && (
        <PanelSection title={t('panel.stairs')}>
          <NumberField
            label={t('fields.stairsRise')}
            hint={t('hints.stairsRise')}
            value={stairs.riseMetres}
            min={0.01}
            max={20}
            step={0.01}
            onChange={(v) => v !== null && v > 0 && setStairs({ riseMetres: v }, 'rise')}
          />
          <NumberField
            label={t('fields.stairsBase')}
            hint={t('hints.stairsBase')}
            value={stairs.baseMetres ?? null}
            min={0}
            max={20}
            step={0.01}
            allowEmpty
            onChange={(v) => setStairs({ baseMetres: v && v > 0 ? v : undefined }, 'base')}
          />
          <NumberField
            label={t('fields.stairsStepCount')}
            hint={t('hints.stairsStepCount')}
            value={stairs.stepCount ?? null}
            min={1}
            max={200}
            integer
            allowEmpty
            onChange={(v) => setStairs({ stepCount: v ?? undefined }, 'steps')}
          />
          <SwitchField
            label={t('fields.stairsHandrails')}
            checked={stairs.handrails === true}
            onChange={(v) => setStairs({ handrails: v ? true : undefined }, 'rails')}
          />
          <ColorField
            label={t('fields.stairsColor')}
            value={stairs.color3d ?? null}
            allowEmpty
            emptyLabel={t('options.automatic')}
            onChange={(v) => setStairs({ color3d: v ?? undefined }, 'color')}
          />
          <ColorField
            label={t('fields.stairsTreadColor')}
            value={stairs.treadColor3d ?? null}
            allowEmpty
            emptyLabel={t('options.automatic')}
            onChange={(v) => setStairs({ treadColor3d: v ?? undefined }, 'treadColor')}
          />
        </PanelSection>
      )}
      {supportsSymbol && element.type !== 'STAIRS' && (
        <PanelSection title={t('panel.symbol')}>
          <SymbolPicker
            label={t('fields.symbol')}
            symbols={symbols}
            kind="ELEMENT"
            value={element.style.symbolId ?? null}
            previewColor={element.style.symbolColor ?? '#334155'}
            noneLabel={t('options.none')}
            onChange={(symbolId) => setStyle({ symbolId: symbolId ?? undefined }, 'symbol')}
          />
          {element.style.symbolId && (
            <>
              <ColorField
                label={t('fields.symbolColor')}
                value={element.style.symbolColor ?? null}
                allowEmpty
                emptyLabel={t('options.automatic')}
                onChange={(v) => setStyle({ symbolColor: v ?? undefined }, 'symbolColor')}
              />
              <NumberField
                label={t('fields.symbolSize')}
                hint={t('hints.symbolSize')}
                value={element.style.symbolSize ?? null}
                min={1}
                max={10_000}
                allowEmpty
                onChange={(v) => setStyle({ symbolSize: v ?? undefined }, 'symbolSize')}
              />
            </>
          )}
          {element.type === 'FACILITY' && (
            <TextField
              label={t('fields.icon')}
              hint={t('hints.icon')}
              value={element.style.icon ?? ''}
              maxLength={64}
              onChange={(v) => setStyle({ icon: v || undefined }, 'icon')}
            />
          )}
        </PanelSection>
      )}
      <PanelSection title={t('panel.style')}>
        <SwitchField
          label={t('fields.hiddenInShop2d')}
          hint={t('hints.hiddenInShop2d')}
          checked={element.style.hiddenInShop2d === true}
          onChange={(v) => setStyle({ hiddenInShop2d: v ? true : undefined }, 'hidden2d')}
        />
        <ColorField
          label={t('fields.fill')}
          value={element.style.fill ?? null}
          allowEmpty
          emptyLabel={t('options.automatic')}
          onChange={(v) => setStyle({ fill: v ?? undefined }, 'fill')}
        />
        <ColorField
          label={t('fields.stroke')}
          value={element.style.stroke ?? null}
          allowEmpty
          emptyLabel={t('options.automatic')}
          onChange={(v) => setStyle({ stroke: v ?? undefined }, 'stroke')}
        />
        <ColorField
          label={t('fields.textColor')}
          value={element.style.textColor ?? null}
          allowEmpty
          emptyLabel={t('options.automatic')}
          onChange={(v) => setStyle({ textColor: v ?? undefined }, 'text')}
        />
        <div className="grid grid-cols-2 gap-2">
          <NumberField
            label={t('fields.fontSize')}
            value={element.style.fontSize ?? null}
            min={1}
            max={500}
            allowEmpty
            onChange={(v) => setStyle({ fontSize: v ?? undefined }, 'font')}
          />
          <NumberField
            label={t('fields.strokeWidth')}
            value={element.style.strokeWidth ?? null}
            min={0}
            max={1000}
            allowEmpty
            onChange={(v) => setStyle({ strokeWidth: v ?? undefined }, 'sw')}
          />
        </div>
        <SwitchField
          label={t('fields.bold')}
          checked={element.style.fontWeight === 'bold'}
          onChange={(v) => setStyle({ fontWeight: v ? 'bold' : undefined }, 'bold')}
        />
        {labelPoint && (
          <>
            <div className="grid grid-cols-2 gap-2">
              <NumberField
                label={t('fields.labelOffsetX')}
                value={labelOffset?.x ?? 0}
                min={-100_000}
                max={100_000}
                onChange={(v) =>
                  v !== null && setStyle({ labelOffset: { x: v, y: labelOffset?.y ?? 0 } }, 'lox')
                }
              />
              <NumberField
                label={t('fields.labelOffsetY')}
                value={labelOffset?.y ?? 0}
                min={-100_000}
                max={100_000}
                onChange={(v) =>
                  v !== null && setStyle({ labelOffset: { x: labelOffset?.x ?? 0, y: v } }, 'loy')
                }
              />
            </div>
            <p className="text-xs text-muted-foreground">{t('hints.labelOffset')}</p>
            {labelOffset && (
              <Button
                variant="outline"
                size="sm"
                className="w-full"
                onClick={() => setStyle({ labelOffset: undefined }, 'lo-reset')}
              >
                {t('actions.resetLabelPosition')}
              </Button>
            )}
          </>
        )}
      </PanelSection>
      <PanelSection title={t('panel.actions')}>
        {tableSeats.length > 0 && (
          <Button
            variant="outline"
            size="sm"
            className="w-full"
            onClick={() =>
              select(
                selectOnly(
                  'seats',
                  tableSeats.map((s) => s.id),
                ),
              )
            }
          >
            {t('actions.selectSeats', { count: tableSeats.length })}
          </Button>
        )}
        <DeleteButton
          label={t('actions.deleteElement')}
          onClick={() =>
            apply(
              (d) => deleteSelection(d, selectOnly('elements', [id])),
              undefined,
              EMPTY_SELECTION,
            )
          }
        />
      </PanelSection>
    </>
  );
}

export function EntrancePanel({ entrance, apply }: PanelProps & { entrance: DocEntrance }) {
  const t = useTranslations('editor');
  const id = entrance.id;
  return (
    <>
      <PanelSection title={t('panel.entrance')}>
        <TextField
          label={t('fields.name')}
          value={entrance.name}
          maxLength={120}
          onChange={(name) =>
            apply((d) => patchEntity(d, 'entrances', id, { name }), `entrance:${id}:name`)
          }
        />
        <TextField
          label={t('fields.code')}
          hint={t('hints.entranceCode')}
          value={entrance.code}
          maxLength={16}
          onChange={(code) =>
            apply((d) => patchEntity(d, 'entrances', id, { code }), `entrance:${id}:code`)
          }
        />
      </PanelSection>
      <PanelSection title={t('panel.actions')}>
        <DeleteButton
          label={t('actions.deleteEntrance')}
          onClick={() =>
            apply(
              (d) => deleteSelection(d, selectOnly('entrances', [id])),
              undefined,
              EMPTY_SELECTION,
            )
          }
        />
      </PanelSection>
    </>
  );
}
