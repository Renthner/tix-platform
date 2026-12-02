'use client';

import {
  SEAT_FLAG,
  seatLook3d,
  type SeatColors3d,
  type SeatView3d,
  type Prop3dElementInput,
  type StairsElementInput,
} from '@tix/shared';
import type { SeatState3d } from '@tix/shared';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { SeatViewEngine, type ViewerErrorKind, type ViewerMode, type ViewerSeat } from './engine';

export type { ViewerSeat, ViewerMode } from './engine';

export interface SeatView3dLabels {
  loading: string;
  /** "Loading … 42 %" with the percentage filled in. */
  loadingPercent: (percent: number) => string;
  noWebgl: string;
  loadFailed: string;
  contextLost: string;
  /** Accessible description of the canvas (controls). */
  canvasLabel: string;
  /** Short controls hint of the whole-hall view (shown dismissible); omitted = no hint. */
  controlsHint?: string;
  dismissHint?: string;
}

export interface SeatView3dProps {
  cfg: SeatView3d;
  seats: readonly ViewerSeat[];
  stagePlan: { x: number; y: number } | null;
  /** STAIRS plan elements (memoised by the caller: a new array re-applies the scene). */
  stairs?: readonly StairsElementInput[];
  /** PROP_3D plan elements with a model (memoised by the caller). */
  objects?: readonly Prop3dElementInput[];
  colors: SeatColors3d;
  /** Category colour by id (free seats are shaded with it). */
  categoryColor: (categoryId: string | null) => string | null;
  statusOf: (seatId: string) => SeatState3d;
  /** Changes whenever `statusOf` results change. */
  statusVersion: number;
  mode: ViewerMode;
  /** Seat the first-person view belongs to; marked in the overview. */
  seatId: string | null;
  /** Reference grid even with a hall model (admin calibration). */
  showGrid?: boolean;
  labels: SeatView3dLabels;
  className?: string;
}

/**
 * The 3D view: loads the hall (and chair / prop models) with three.js, renders on demand and
 * releases everything on unmount. Not usable during SSR – import it with `next/dynamic`
 * (`ssr: false`) and only when the plan has a 3D config.
 */
export default function SeatView3d(props: SeatView3dProps) {
  const { labels } = props;
  const host = useRef<HTMLDivElement>(null);
  const engine = useRef<SeatViewEngine | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<ViewerErrorKind | null>(null);
  const [hintDismissed, setHintDismissed] = useState(false);
  const latest = useRef(props);
  latest.current = props;

  // Engine lifetime = component lifetime.
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let created: SeatViewEngine;
    try {
      created = new SeatViewEngine(el, {
        onProgress: setProgress,
        onReady: () => setReady(true),
        onError: setError,
      });
    } catch {
      setError('webgl');
      return;
    }
    engine.current = created;
    return () => {
      created.dispose();
      engine.current = null;
    };
  }, []);

  // Scene config (debounced: the admin editor changes numbers on every keystroke).
  const { cfg, seats, stagePlan, stairs, objects, showGrid } = props;
  useEffect(() => {
    const e = engine.current;
    if (!e) return;
    const timer = setTimeout(() => {
      // A changed config (e.g. the admin picked another model) gets a fresh try.
      setError((kind) => (kind === 'load' ? null : kind));
      void e
        .apply({ cfg, seats, stagePlan, stairs, objects }, { showGrid })
        .then(() => {
          // The colours / focus belong to the freshly built chairs.
          e.setColors(colorFn());
          e.setMode(latest.current.mode);
          e.setFocus(latest.current.seatId);
        })
        .catch(() => setError('load'));
    }, 120);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg, seats, stagePlan, stairs, objects, showGrid]);

  const colorFn = () => {
    const p = latest.current;
    return (seat: ViewerSeat) =>
      seatLook3d(
        p.statusOf(seat.i),
        (seat.f & SEAT_FLAG.BLOCKED) !== 0 || !seat.c,
        p.colors,
        p.categoryColor(seat.c),
        p.cfg.seatStyle.tint,
      );
  };

  const { statusVersion, colors } = props;
  const { soldColor, blockedColor, inOtherCartColor, selectionColor } = colors;
  const tint = cfg.seatStyle.tint;
  useEffect(() => {
    engine.current?.setColors(colorFn());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusVersion, soldColor, blockedColor, inOtherCartColor, selectionColor, tint]);

  const { mode, seatId } = props;
  useEffect(() => {
    engine.current?.setMode(mode);
  }, [mode]);
  useEffect(() => {
    engine.current?.setFocus(seatId);
  }, [seatId]);

  const message =
    error === 'webgl'
      ? labels.noWebgl
      : error === 'load'
        ? labels.loadFailed
        : error === 'context'
          ? labels.contextLost
          : null;

  return (
    <div
      className={cn('relative size-full min-h-64 overflow-hidden bg-[#0e1116]', props.className)}
    >
      <div
        ref={host}
        className="absolute inset-0"
        role="img"
        aria-label={labels.canvasLabel}
        hidden={!!message}
      />
      {!ready && !message && (
        <div
          role="status"
          className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#0e1116] p-6 text-center text-sm text-white"
        >
          <span>
            {progress === null ? labels.loading : labels.loadingPercent(Math.round(progress * 100))}
          </span>
          <div
            className="h-1.5 w-48 max-w-full overflow-hidden rounded-full bg-white/20"
            aria-hidden="true"
          >
            <div
              className={cn('h-full bg-white', progress === null && 'w-1/3 animate-pulse')}
              style={progress === null ? undefined : { width: `${Math.round(progress * 100)}%` }}
            />
          </div>
        </div>
      )}
      {ready && !message && !hintDismissed && props.mode === 'overview' && labels.controlsHint && (
        <div className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center px-2">
          <p className="pointer-events-auto flex max-w-full items-center gap-2 rounded-md bg-black/70 py-1 pr-1 pl-3 text-xs text-white">
            <span>{labels.controlsHint}</span>
            <button
              type="button"
              onClick={() => setHintDismissed(true)}
              aria-label={labels.dismissHint}
              className="inline-flex size-6 shrink-0 items-center justify-center rounded text-base leading-none hover:bg-white/20 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
            >
              <span aria-hidden="true">×</span>
            </button>
          </p>
        </div>
      )}
      {message && (
        <div
          role="alert"
          className="absolute inset-0 flex items-center justify-center bg-[#0e1116] p-6 text-center text-sm text-white"
        >
          {message}
        </div>
      )}
    </div>
  );
}
