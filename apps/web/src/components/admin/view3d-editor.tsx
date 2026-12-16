'use client';

import {
  fitPlanToWorld,
  seatView3dSchema,
  type CalibrationPoint,
  type SeatView3d,
  type Prop3dElementInput,
  type StairsElementInput,
} from '@tix/shared';
import { Plus, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/admin/confirm-dialog';
import { ModelPicker } from '@/components/admin/model-picker';
import { useUnsavedChangesGuard } from '@/components/admin/unsaved-changes';
import type { ViewerMode, ViewerSeat } from '@/components/shop/seat-view3d/engine';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Link } from '@/i18n/navigation';
import { saveSeatView3dAction } from '@/server/admin/seat-view3d';

const SeatView3d = dynamic(() => import('@/components/shop/seat-view3d/seat-view3d'), {
  ssr: false,
});

export interface EditorSeat extends ViewerSeat {
  rowId: string | null;
  label: string;
}

export interface View3dEditorProps {
  seatMapId: string;
  /** Stored config (already parsed with defaults) or null when none exists yet. */
  initial: SeatView3d | null;
  /** File names of the assets the stored config references. */
  assetNames: Record<string, string>;
  sections: { id: string; name: string }[];
  rows: { id: string; sectionId: string; label: string; sortOrder: number }[];
  seats: EditorSeat[];
  stagePlan: { x: number; y: number } | null;
  /** STAIRS elements of the plan (stable between renders). */
  stairs: readonly StairsElementInput[];
  /** PROP_3D elements of the plan with a model (stable between renders). */
  objects: readonly Prop3dElementInput[];
  categoryColors: Record<string, string>;
  /** Event maps: the event's "offer 3D view" switch, so the editor can point out when it is off. */
  event: { id: string; enabled: boolean } | null;
}

type Plan = SeatView3d['planToWorld']['default'];
type Prop = SeatView3d['props'][number];

const PREVIEW_COLORS = {
  inOtherCartColor: '#9ca3af',
  soldColor: '#6b7280',
  blockedColor: '#4b5563',
  selectionColor: '#2563eb',
};

/** Number input that keeps the typed text and only reports finite numbers. */
function Num({
  label,
  value,
  onChange,
  step = 0.1,
  hint,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  step?: number;
  hint?: string;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => {
    if (Number(text) !== value) setText(String(value));
    // Only an outside change of the value rewrites the text.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      <Input
        type="number"
        inputMode="decimal"
        step={step}
        value={text}
        title={hint}
        onChange={(e) => {
          setText(e.target.value);
          const n = Number(e.target.value);
          if (e.target.value.trim() !== '' && Number.isFinite(n)) onChange(n);
        }}
      />
    </div>
  );
}

function PlanFields({ value, onChange }: { value: Plan; onChange: (next: Plan) => void }) {
  const t = useTranslations('admin.view3d.plan');
  const set = (patch: Partial<Plan>) => onChange({ ...value, ...patch });
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      <Num
        label={t('scaleX')}
        value={value.scaleX}
        step={0.001}
        onChange={(v) => set({ scaleX: v })}
        hint={t('scaleHint')}
      />
      <Num
        label={t('scaleY')}
        value={value.scaleY}
        step={0.001}
        onChange={(v) => set({ scaleY: v })}
        hint={t('scaleHint')}
      />
      <Num
        label={t('rotation')}
        value={value.rotation}
        step={1}
        onChange={(v) => set({ rotation: v })}
      />
      <Num label={t('offsetX')} value={value.offsetX} onChange={(v) => set({ offsetX: v })} />
      <Num label={t('offsetZ')} value={value.offsetZ} onChange={(v) => set({ offsetZ: v })} />
      <Num label={t('floorY')} value={value.floorY} onChange={(v) => set({ floorY: v })} />
    </div>
  );
}

const selectClass =
  'block h-9 w-full rounded-md border border-input bg-background px-2 text-base md:text-sm';

/** Seat dropdown of one section: "row · seat". */
function SeatSelect({
  label,
  sectionId,
  seats,
  rows,
  value,
  onChange,
}: {
  label: string;
  sectionId: string;
  seats: EditorSeat[];
  rows: View3dEditorProps['rows'];
  value: string;
  onChange: (seatId: string) => void;
}) {
  const options = useMemo(() => {
    const rowById = new Map(rows.map((r) => [r.id, r]));
    return seats
      .filter((s) => s.s === sectionId)
      .map((s) => {
        const row = s.rowId ? rowById.get(s.rowId) : undefined;
        return { seat: s, row: row?.label ?? '', order: row?.sortOrder ?? 0 };
      })
      .sort((a, b) => a.order - b.order || a.row.localeCompare(b.row) || a.seat.x - b.seat.x)
      .map(({ seat, row }) => ({ id: seat.i, text: row ? `${row} · ${seat.label}` : seat.label }));
  }, [seats, rows, sectionId]);
  return (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      <select className={selectClass} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="" />
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.text}
          </option>
        ))}
      </select>
    </div>
  );
}

interface CalibRow {
  seatId: string;
  wx: string;
  wz: string;
}

export function View3dEditor(props: View3dEditorProps) {
  const t = useTranslations('admin.view3d');
  const { seatMapId, sections, rows, seats } = props;
  const emptyCfg = useMemo(() => seatView3dSchema.parse({}), []);
  const [cfg, setCfg] = useState<SeatView3d>(props.initial ?? emptyCfg);
  const [names, setNames] = useState<Record<string, string>>(props.assetNames);
  const baseline = useRef(JSON.stringify(props.initial ?? emptyCfg));
  const [hasStored, setHasStored] = useState(props.initial !== null);
  const [dirty, setDirty] = useState(false);
  const [pending, startTransition] = useTransition();
  const [serverIssues, setServerIssues] = useState<{ path: string; message: string }[]>([]);
  const [confirmClear, setConfirmClear] = useState(false);
  useUnsavedChangesGuard(dirty);

  const edit = (fn: (draft: SeatView3d) => SeatView3d) => {
    setCfg((prev) => {
      const next = fn(prev);
      setDirty(JSON.stringify(next) !== baseline.current);
      return next;
    });
  };
  const setName = (id: string | null, name: string | null) => {
    if (id && name) setNames((n) => ({ ...n, [id]: name }));
  };

  // Validation: live; the preview keeps the last valid config while a field is invalid.
  const parsed = useMemo(() => seatView3dSchema.safeParse(cfg), [cfg]);
  const lastValid = useRef<SeatView3d>(props.initial ?? emptyCfg);
  if (parsed.success) lastValid.current = parsed.data;
  const previewCfg = lastValid.current;
  const issues = parsed.success
    ? []
    : parsed.error.issues.slice(0, 8).map((i) => ({ path: i.path.join('.'), message: i.message }));

  const save = () => {
    if (!parsed.success) return;
    startTransition(async () => {
      const res = await saveSeatView3dAction(seatMapId, parsed.data);
      if (res.ok) {
        baseline.current = JSON.stringify(parsed.data);
        setDirty(false);
        setHasStored(true);
        setServerIssues([]);
        toast.success(t('saved'));
      } else {
        setServerIssues(res.issues ?? []);
        toast.error(t(`errors.${res.code === 'DEMO_MODE' ? 'demo' : 'save'}`));
      }
    });
  };
  const clear = () => {
    startTransition(async () => {
      const res = await saveSeatView3dAction(seatMapId, null);
      if (res.ok) {
        const empty = seatView3dSchema.parse({});
        setCfg(empty);
        baseline.current = JSON.stringify(empty);
        setDirty(false);
        setHasStored(false);
        toast.success(t('cleared'));
      } else toast.error(t(`errors.${res.code === 'DEMO_MODE' ? 'demo' : 'save'}`));
    });
  };

  // ── Section overrides ──────────────────────────────────────────────────────
  const sectionName = (id: string) => sections.find((s) => s.id === id)?.name ?? id;
  const overridden = new Set(cfg.planToWorld.sections.map((s) => s.sectionId));
  const setDefaultPlan = (plan: Plan) =>
    edit((c) => ({ ...c, planToWorld: { ...c.planToWorld, default: plan } }));
  const setSectionPlan = (sectionId: string, plan: Plan) =>
    edit((c) => ({
      ...c,
      planToWorld: {
        ...c.planToWorld,
        sections: c.planToWorld.sections.some((s) => s.sectionId === sectionId)
          ? c.planToWorld.sections.map((s) =>
              s.sectionId === sectionId ? { sectionId, ...plan } : s,
            )
          : [...c.planToWorld.sections, { sectionId, ...plan }],
      },
    }));
  const [addSection, setAddSection] = useState('');

  // ── Calibration ───────────────────────────────────────────────────────────
  const [calibSection, setCalibSection] = useState(sections[0]?.id ?? '');
  const [calibApply, setCalibApply] = useState<'default' | 'section'>('default');
  const [calib, setCalib] = useState<CalibRow[]>([
    { seatId: '', wx: '', wz: '' },
    { seatId: '', wx: '', wz: '' },
  ]);
  const seatById = useMemo(() => new Map(seats.map((s) => [s.i, s])), [seats]);
  const points: CalibrationPoint[] = calib.flatMap((r) => {
    const seat = seatById.get(r.seatId);
    const wx = Number(r.wx);
    const wz = Number(r.wz);
    return seat &&
      r.wx.trim() !== '' &&
      r.wz.trim() !== '' &&
      Number.isFinite(wx) &&
      Number.isFinite(wz)
      ? [{ px: seat.x, py: seat.y, wx, wz }]
      : [];
  });
  const [anisotropic, setAnisotropic] = useState(false);
  const fit = fitPlanToWorld(points, { anisotropic });
  const applyFit = () => {
    if (!fit) return;
    const base =
      calibApply === 'section'
        ? (cfg.planToWorld.sections.find((s) => s.sectionId === calibSection) ??
          cfg.planToWorld.default)
        : cfg.planToWorld.default;
    const next: Plan = {
      scaleX: fit.scaleX,
      scaleY: fit.scaleY,
      rotation: fit.rotation,
      offsetX: fit.offsetX,
      offsetZ: fit.offsetZ,
      floorY: base.floorY,
    };
    if (calibApply === 'section') setSectionPlan(calibSection, next);
    else setDefaultPlan(next);
  };

  // ── Props ─────────────────────────────────────────────────────────────────
  const setProp = (id: string, patch: Partial<Prop>) =>
    edit((c) => ({ ...c, props: c.props.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));
  const addProp = (kind: Prop['kind']) =>
    edit((c) => ({
      ...c,
      props: [
        ...c.props,
        {
          id: crypto.randomUUID(),
          label: '',
          kind,
          assetId: null,
          size: { w: 2, h: 1, d: 2 },
          position: { x: c.lookAt?.x ?? 0, y: 0.5, z: c.lookAt?.z ?? 0 },
          rotY: 0,
          scale: 1,
          color: '#6b7280',
        },
      ],
    }));

  // ── Preview ───────────────────────────────────────────────────────────────
  const [mode, setMode] = useState<ViewerMode>('overview');
  const [previewSection, setPreviewSection] = useState(sections[0]?.id ?? '');
  const [previewSeat, setPreviewSeat] = useState('');
  const effectiveMode: ViewerMode = mode === 'seat' && previewSeat ? 'seat' : 'overview';
  const viewerSeats: ViewerSeat[] = props.seats;
  const labels = useMemo(
    () => ({
      loading: t('preview.loading'),
      loadingPercent: (percent: number) => t('preview.loadingPercent', { percent }),
      noWebgl: t('preview.noWebgl'),
      loadFailed: t('preview.loadFailed'),
      contextLost: t('preview.contextLost'),
      canvasLabel: t('preview.canvasLabel'),
      controlsHint: t('preview.controlsHint'),
      dismissHint: t('preview.dismissHint'),
    }),
    [t],
  );
  const categoryColor = useMemo(
    () => (id: string | null) => (id ? (props.categoryColors[id] ?? null) : null),
    [props.categoryColors],
  );
  const statusOf = useMemo(() => () => 'free' as const, []);

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="space-y-6">
        {props.event && !props.event.enabled && (
          <Alert>
            <AlertDescription>
              {t('eventOff')}{' '}
              <Link className="underline" href={`/admin/events/${props.event.id}/sales`}>
                {t('eventOffLink')}
              </Link>
            </AlertDescription>
          </Alert>
        )}

        <Card>
          <CardHeader>
            <CardTitle>{t('model.title')}</CardTitle>
            <CardDescription>{t('model.description')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <ModelPicker
              label={t('model.hall')}
              value={cfg.modelAssetId}
              fileName={cfg.modelAssetId ? (names[cfg.modelAssetId] ?? null) : null}
              onChange={(id, name) => {
                setName(id, name);
                edit((c) => ({ ...c, modelAssetId: id }));
              }}
            />
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Num
                label={t('model.unitScale')}
                value={cfg.unitScale}
                step={0.001}
                hint={t('model.unitScaleHint')}
                onChange={(v) => edit((c) => ({ ...c, unitScale: v }))}
              />
              <Num
                label={t('model.x')}
                value={cfg.modelTransform.x}
                onChange={(v) =>
                  edit((c) => ({ ...c, modelTransform: { ...c.modelTransform, x: v } }))
                }
              />
              <Num
                label={t('model.y')}
                value={cfg.modelTransform.y}
                onChange={(v) =>
                  edit((c) => ({ ...c, modelTransform: { ...c.modelTransform, y: v } }))
                }
              />
              <Num
                label={t('model.z')}
                value={cfg.modelTransform.z}
                onChange={(v) =>
                  edit((c) => ({ ...c, modelTransform: { ...c.modelTransform, z: v } }))
                }
              />
              <Num
                label={t('model.rotY')}
                value={cfg.modelTransform.rotY}
                step={1}
                onChange={(v) =>
                  edit((c) => ({ ...c, modelTransform: { ...c.modelTransform, rotY: v } }))
                }
              />
            </div>
            <div className="space-y-1">
              <div className="max-w-xs">
                <Num
                  label={t('model.baseLight')}
                  value={cfg.baseLight}
                  step={0.05}
                  onChange={(v) => edit((c) => ({ ...c, baseLight: v }))}
                />
              </div>
              <p className="text-xs text-muted-foreground">{t('model.baseLightHint')}</p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t('camera.title')}</CardTitle>
            <CardDescription>{t('camera.description')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="max-w-xs">
              <Num
                label={t('camera.eyeHeight')}
                value={cfg.eyeHeight}
                onChange={(v) => edit((c) => ({ ...c, eyeHeight: v }))}
              />
            </div>
            <div className="space-y-2 rounded-md border p-3">
              <label className="flex items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  className="size-4"
                  checked={cfg.fov.enabled}
                  onChange={(e) =>
                    edit((c) => ({ ...c, fov: { ...c.fov, enabled: e.target.checked } }))
                  }
                />
                {t('camera.fov.enabled')}
              </label>
              <p className="text-xs text-muted-foreground">{t('camera.fov.hint')}</p>
              <div className="grid max-w-xl gap-3 sm:grid-cols-2">
                <Num
                  label={t('camera.fov.base')}
                  value={cfg.fov.base}
                  step={1}
                  onChange={(v) => edit((c) => ({ ...c, fov: { ...c.fov, base: v } }))}
                />
                <Num
                  label={t('camera.fov.referenceDistance')}
                  value={cfg.fov.referenceDistance}
                  onChange={(v) => edit((c) => ({ ...c, fov: { ...c.fov, referenceDistance: v } }))}
                />
                <Num
                  label={t('camera.fov.narrowingPerMetre')}
                  value={cfg.fov.narrowingPerMetre}
                  onChange={(v) => edit((c) => ({ ...c, fov: { ...c.fov, narrowingPerMetre: v } }))}
                />
                <Num
                  label={t('camera.fov.min')}
                  value={cfg.fov.min}
                  step={1}
                  onChange={(v) => edit((c) => ({ ...c, fov: { ...c.fov, min: v } }))}
                />
                <Num
                  label={t('camera.fov.max')}
                  value={cfg.fov.max}
                  step={1}
                  onChange={(v) => edit((c) => ({ ...c, fov: { ...c.fov, max: v } }))}
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4"
                checked={cfg.lookAt !== null}
                onChange={(e) =>
                  edit((c) => ({ ...c, lookAt: e.target.checked ? { x: 0, y: 1.5, z: 0 } : null }))
                }
              />
              {t('camera.fixedTarget')}
            </label>
            {cfg.lookAt ? (
              <div className="grid grid-cols-3 gap-3">
                <Num
                  label={t('camera.x')}
                  value={cfg.lookAt.x}
                  onChange={(v) => edit((c) => ({ ...c, lookAt: { ...c.lookAt!, x: v } }))}
                />
                <Num
                  label={t('camera.y')}
                  value={cfg.lookAt.y}
                  onChange={(v) => edit((c) => ({ ...c, lookAt: { ...c.lookAt!, y: v } }))}
                />
                <Num
                  label={t('camera.z')}
                  value={cfg.lookAt.z}
                  onChange={(v) => edit((c) => ({ ...c, lookAt: { ...c.lookAt!, z: v } }))}
                />
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                {props.stagePlan ? t('camera.autoStage') : t('camera.autoAhead')}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t('plan.title')}</CardTitle>
            <CardDescription>{t('plan.description')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="space-y-2">
              <h3 className="text-sm font-medium">{t('plan.default')}</h3>
              <PlanFields value={cfg.planToWorld.default} onChange={setDefaultPlan} />
            </div>
            {cfg.planToWorld.sections.map((s) => (
              <div key={s.sectionId} className="space-y-2 rounded-md border p-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-medium">
                    {t('plan.sectionTitle', { name: sectionName(s.sectionId) })}
                  </h3>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      edit((c) => ({
                        ...c,
                        planToWorld: {
                          ...c.planToWorld,
                          sections: c.planToWorld.sections.filter(
                            (x) => x.sectionId !== s.sectionId,
                          ),
                        },
                      }))
                    }
                  >
                    <Trash2 aria-hidden /> {t('plan.removeSection')}
                  </Button>
                </div>
                <PlanFields value={s} onChange={(plan) => setSectionPlan(s.sectionId, plan)} />
              </div>
            ))}
            {sections.some((s) => !overridden.has(s.id)) && (
              <div className="flex flex-wrap items-end gap-2">
                <div className="space-y-1">
                  <Label className="text-xs">{t('plan.addSection')}</Label>
                  <select
                    className={selectClass}
                    value={addSection}
                    onChange={(e) => setAddSection(e.target.value)}
                  >
                    <option value="" />
                    {sections
                      .filter((s) => !overridden.has(s.id))
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                  </select>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!addSection}
                  onClick={() => {
                    setSectionPlan(addSection, cfg.planToWorld.default);
                    setAddSection('');
                  }}
                >
                  <Plus aria-hidden /> {t('plan.addSectionButton')}
                </Button>
              </div>
            )}

            <div className="space-y-3 rounded-md border bg-muted/30 p-3">
              <h3 className="text-sm font-medium">{t('calibrate.title')}</h3>
              <p className="text-sm text-muted-foreground">{t('calibrate.description')}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label className="text-xs">{t('calibrate.section')}</Label>
                  <select
                    className={selectClass}
                    value={calibSection}
                    onChange={(e) => {
                      setCalibSection(e.target.value);
                      setCalib((rowsState) => rowsState.map((r) => ({ ...r, seatId: '' })));
                    }}
                  >
                    {sections.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">{t('calibrate.target')}</Label>
                  <select
                    className={selectClass}
                    value={calibApply}
                    onChange={(e) => setCalibApply(e.target.value as 'default' | 'section')}
                  >
                    <option value="default">{t('calibrate.targetDefault')}</option>
                    <option value="section">{t('calibrate.targetSection')}</option>
                  </select>
                </div>
              </div>
              {calib.map((row, i) => (
                <div
                  key={i}
                  className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2"
                >
                  <SeatSelect
                    label={t('calibrate.seat', { n: i + 1 })}
                    sectionId={calibSection}
                    seats={seats}
                    rows={rows}
                    value={row.seatId}
                    onChange={(seatId) =>
                      setCalib((c) => c.map((r, j) => (j === i ? { ...r, seatId } : r)))
                    }
                  />
                  <div className="space-y-1">
                    <Label className="text-xs">{t('calibrate.worldX')}</Label>
                    <Input
                      type="number"
                      step={0.1}
                      value={row.wx}
                      onChange={(e) =>
                        setCalib((c) =>
                          c.map((r, j) => (j === i ? { ...r, wx: e.target.value } : r)),
                        )
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">{t('calibrate.worldZ')}</Label>
                    <Input
                      type="number"
                      step={0.1}
                      value={row.wz}
                      onChange={(e) =>
                        setCalib((c) =>
                          c.map((r, j) => (j === i ? { ...r, wz: e.target.value } : r)),
                        )
                      }
                    />
                  </div>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    disabled={calib.length <= 2}
                    aria-label={t('calibrate.removeSeat', { n: i + 1 })}
                    onClick={() => setCalib((c) => c.filter((_, j) => j !== i))}
                  >
                    <Trash2 aria-hidden />
                  </Button>
                </div>
              ))}
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4"
                  checked={anisotropic}
                  disabled={points.length < 3}
                  onChange={(e) => setAnisotropic(e.target.checked)}
                />
                {t('calibrate.anisotropic')}
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={calib.length >= 8}
                  onClick={() => setCalib((c) => [...c, { seatId: '', wx: '', wz: '' }])}
                >
                  <Plus aria-hidden /> {t('calibrate.addSeat')}
                </Button>
                <Button type="button" size="sm" disabled={!fit} onClick={applyFit}>
                  {t('calibrate.apply')}
                </Button>
              </div>
              {fit ? (
                <p className="text-sm" data-testid="calibration-result">
                  {t('calibrate.result', {
                    scaleX: fit.scaleX.toFixed(5),
                    scaleY: fit.scaleY.toFixed(5),
                    rotation: fit.rotation.toFixed(2),
                    x: fit.offsetX.toFixed(2),
                    z: fit.offsetZ.toFixed(2),
                    rms: fit.rms.toFixed(3),
                  })}
                </p>
              ) : (
                <p className="text-sm text-muted-foreground">{t('calibrate.needTwo')}</p>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t('seatStyle.title')}</CardTitle>
            <CardDescription>{t('seatStyle.description')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <ModelPicker
              label={t('seatStyle.chair')}
              value={cfg.seatStyle.chairModelAssetId}
              fileName={
                cfg.seatStyle.chairModelAssetId
                  ? (names[cfg.seatStyle.chairModelAssetId] ?? null)
                  : null
              }
              onChange={(id, name) => {
                setName(id, name);
                edit((c) => ({ ...c, seatStyle: { ...c.seatStyle, chairModelAssetId: id } }));
              }}
            />
            <p className="text-sm text-muted-foreground">{t('seatStyle.fallback')}</p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Num
                label={t('seatStyle.scale')}
                value={cfg.seatStyle.scale}
                onChange={(v) => edit((c) => ({ ...c, seatStyle: { ...c.seatStyle, scale: v } }))}
              />
              <Num
                label={t('seatStyle.yOffset')}
                value={cfg.seatStyle.yOffset}
                step={0.01}
                onChange={(v) => edit((c) => ({ ...c, seatStyle: { ...c.seatStyle, yOffset: v } }))}
              />
              <Num
                label={t('seatStyle.rotYOffset')}
                value={cfg.seatStyle.rotYOffset}
                step={90}
                hint={t('seatStyle.rotYOffsetHint')}
                onChange={(v) =>
                  edit((c) => ({ ...c, seatStyle: { ...c.seatStyle, rotYOffset: v } }))
                }
              />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4"
                  checked={cfg.seatStyle.tint !== null}
                  onChange={(e) =>
                    edit((c) => ({
                      ...c,
                      seatStyle: { ...c.seatStyle, tint: e.target.checked ? '#d1d5db' : null },
                    }))
                  }
                />
                {t('seatStyle.tint')}
              </label>
              {cfg.seatStyle.tint && (
                <input
                  type="color"
                  aria-label={t('seatStyle.tint')}
                  value={cfg.seatStyle.tint}
                  onChange={(e) =>
                    edit((c) => ({ ...c, seatStyle: { ...c.seatStyle, tint: e.target.value } }))
                  }
                />
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t('props.title')}</CardTitle>
            <CardDescription>{t('props.description')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {cfg.props.length === 0 && (
              <p className="text-sm text-muted-foreground">{t('props.empty')}</p>
            )}
            {cfg.props.map((p, index) => (
              <div key={p.id} className="space-y-3 rounded-md border p-3" data-testid="view3d-prop">
                <div className="flex items-end gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <Label className="text-xs">{t('props.name', { n: index + 1 })}</Label>
                    <Input
                      value={p.label}
                      maxLength={120}
                      onChange={(e) => setProp(p.id, { label: e.target.value })}
                    />
                  </div>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={t('props.remove', { n: index + 1 })}
                    onClick={() =>
                      edit((c) => ({ ...c, props: c.props.filter((x) => x.id !== p.id) }))
                    }
                  >
                    <Trash2 aria-hidden />
                  </Button>
                </div>
                {p.kind === 'model' ? (
                  <ModelPicker
                    label={t('props.model')}
                    value={p.assetId}
                    fileName={p.assetId ? (names[p.assetId] ?? null) : null}
                    onChange={(id, name) => {
                      setName(id, name);
                      setProp(p.id, { assetId: id });
                    }}
                  />
                ) : (
                  <div className="space-y-1">
                    <Label className="text-xs">{t('props.color')}</Label>
                    <input
                      type="color"
                      aria-label={t('props.color')}
                      value={p.color}
                      onChange={(e) => setProp(p.id, { color: e.target.value })}
                    />
                  </div>
                )}
                <p className="text-xs text-muted-foreground">{t('props.sizeHint')}</p>
                <div className="grid grid-cols-3 gap-3">
                  <Num
                    label={t('props.w')}
                    value={p.size.w}
                    onChange={(v) => setProp(p.id, { size: { ...p.size, w: v } })}
                  />
                  <Num
                    label={t('props.h')}
                    value={p.size.h}
                    onChange={(v) => setProp(p.id, { size: { ...p.size, h: v } })}
                  />
                  <Num
                    label={t('props.d')}
                    value={p.size.d}
                    onChange={(v) => setProp(p.id, { size: { ...p.size, d: v } })}
                  />
                  <Num
                    label={t('props.x')}
                    value={p.position.x}
                    onChange={(v) => setProp(p.id, { position: { ...p.position, x: v } })}
                  />
                  <Num
                    label={t('props.y')}
                    value={p.position.y}
                    onChange={(v) => setProp(p.id, { position: { ...p.position, y: v } })}
                  />
                  <Num
                    label={t('props.z')}
                    value={p.position.z}
                    onChange={(v) => setProp(p.id, { position: { ...p.position, z: v } })}
                  />
                  <Num
                    label={t('props.rotY')}
                    value={p.rotY}
                    step={1}
                    onChange={(v) => setProp(p.id, { rotY: v })}
                  />
                  <Num
                    label={t('props.scale')}
                    value={p.scale}
                    onChange={(v) => setProp(p.id, { scale: v })}
                  />
                </div>
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => addProp('box')}>
                <Plus aria-hidden /> {t('props.addBox')}
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => addProp('model')}>
                <Plus aria-hidden /> {t('props.addModel')}
              </Button>
            </div>
          </CardContent>
        </Card>

        {(issues.length > 0 || serverIssues.length > 0) && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>
              <p className="font-medium">{t('invalid')}</p>
              <ul className="mt-1 list-disc pl-5">
                {[...issues, ...serverIssues].map((i, n) => (
                  <li key={n}>
                    {i.path ? `${i.path}: ` : ''}
                    {i.message}
                  </li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" disabled={pending || !parsed.success || !dirty} onClick={save}>
            {pending ? t('saving') : t('save')}
          </Button>
          {hasStored && (
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => setConfirmClear(true)}
            >
              {t('clear')}
            </Button>
          )}
          {dirty && <span className="text-sm text-muted-foreground">{t('unsaved')}</span>}
        </div>
        <ConfirmDialog
          open={confirmClear}
          onOpenChange={setConfirmClear}
          title={t('clearTitle')}
          description={t('clearDescription')}
          cancelLabel={t('cancel')}
          confirmLabel={t('clear')}
          onConfirm={clear}
        />
      </div>

      <div className="space-y-3 lg:sticky lg:top-4 lg:self-start">
        <h2 className="text-lg font-semibold">{t('preview.title')}</h2>
        <div className="flex flex-wrap items-end gap-2">
          <Button
            type="button"
            size="sm"
            variant={effectiveMode === 'overview' ? 'default' : 'outline'}
            aria-pressed={effectiveMode === 'overview'}
            onClick={() => setMode('overview')}
          >
            {t('preview.overview')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={effectiveMode === 'seat' ? 'default' : 'outline'}
            aria-pressed={effectiveMode === 'seat'}
            disabled={!previewSeat}
            onClick={() => setMode('seat')}
          >
            {t('preview.fromSeat')}
          </Button>
          <div className="w-40 space-y-1">
            <Label className="text-xs">{t('calibrate.section')}</Label>
            <select
              className={selectClass}
              value={previewSection}
              onChange={(e) => {
                setPreviewSection(e.target.value);
                setPreviewSeat('');
              }}
            >
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="w-40">
            <SeatSelect
              label={t('preview.seat')}
              sectionId={previewSection}
              seats={seats}
              rows={rows}
              value={previewSeat}
              onChange={(id) => {
                setPreviewSeat(id);
                if (id) setMode('seat');
              }}
            />
          </div>
        </div>
        <div
          className="h-[60vh] min-h-72 overflow-hidden rounded-lg border"
          data-testid="view3d-preview"
        >
          <SeatView3d
            cfg={previewCfg}
            seats={viewerSeats}
            stagePlan={props.stagePlan}
            stairs={props.stairs}
            objects={props.objects}
            colors={PREVIEW_COLORS}
            categoryColor={categoryColor}
            statusOf={statusOf}
            statusVersion={0}
            mode={effectiveMode}
            seatId={previewSeat || null}
            showGrid
            labels={labels}
          />
        </div>
        <p className="text-xs text-muted-foreground">{t('preview.hint')}</p>
      </div>
    </div>
  );
}
