'use client';

import {
  prop3dElements,
  stagePlanCenter,
  stairsElements,
  type PublicSeatMap,
  type SeatState3d,
} from '@tix/shared';
import { Armchair, Building2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { SeatColors, SeatStatus } from '../seat-chart/seat-chart';
import type { SeatView3dLabels, ViewerMode } from './seat-view3d';

// three.js only loads when somebody opens the view (and never on the server).
const SeatView3d = dynamic(() => import('./seat-view3d'), { ssr: false });

function toState(status: SeatStatus): SeatState3d {
  return status === 'free' ||
    status === 'mine' ||
    status === 'locked' ||
    status === 'taken' ||
    status === 'pending'
    ? status
    : 'free';
}

/**
 * "View from this seat" dialog of the public seating chart: first-person view from one seat or an
 * orbit overview of the hall, with the live seat states. Full screen on phones.
 */
export function SeatViewDialog({
  map,
  colors,
  status,
  statusVersion,
  open,
  onOpenChange,
  seatId,
  seatTitle,
}: {
  map: PublicSeatMap;
  colors: SeatColors;
  status: (seatId: string) => SeatStatus;
  statusVersion: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Seat of the first-person view; null = hall overview only. */
  seatId: string | null;
  seatTitle: (seatId: string) => string;
}) {
  const t = useTranslations('shop.view3d');
  const [mode, setMode] = useState<ViewerMode>('seat');
  // Every opening starts with what was asked for.
  useEffect(() => {
    if (open) setMode(seatId ? 'seat' : 'overview');
  }, [open, seatId]);

  const cfg = map.view3d;
  const stagePlan = useMemo(() => stagePlanCenter(map.elements), [map.elements]);
  const stairs = useMemo(() => stairsElements(map.elements), [map.elements]);
  const objects = useMemo(() => prop3dElements(map.elements), [map.elements]);
  const categoryColors = useMemo(
    () => new Map(map.categories.map((c) => [c.id, c.color])),
    [map.categories],
  );
  const labels: SeatView3dLabels = useMemo(
    () => ({
      loading: t('loading'),
      loadingPercent: (percent) => t('loadingPercent', { percent }),
      noWebgl: t('noWebgl'),
      loadFailed: t('loadFailed'),
      contextLost: t('contextLost'),
      canvasLabel: t('canvasLabel'),
      controlsHint: t('controlsHint'),
      dismissHint: t('dismissHint'),
    }),
    [t],
  );
  if (!cfg) return null;
  const seatMode = mode === 'seat' && !!seatId;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="seat-view-dialog"
        className="gap-0 p-0 max-sm:top-0 max-sm:left-0 max-sm:h-dvh max-sm:max-h-none max-sm:max-w-none max-sm:grid-rows-[auto_auto_minmax(0,1fr)_auto] max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none sm:max-w-4xl"
      >
        <DialogHeader className="space-y-1 p-4 pr-12">
          <DialogTitle>
            {seatMode && seatId ? t('titleSeat', { seat: seatTitle(seatId) }) : t('titleHall')}
          </DialogTitle>
          <DialogDescription>{t('help')}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-2 px-4 pb-3">
          <Button
            size="sm"
            variant={seatMode ? 'default' : 'outline'}
            aria-pressed={seatMode}
            disabled={!seatId}
            onClick={() => setMode('seat')}
          >
            <Armchair aria-hidden /> {t('fromSeat')}
          </Button>
          <Button
            size="sm"
            variant={!seatMode ? 'default' : 'outline'}
            aria-pressed={!seatMode}
            onClick={() => setMode('overview')}
          >
            <Building2 aria-hidden /> {t('overview')}
          </Button>
        </div>
        <div className="h-[60dvh] min-h-64 max-sm:h-auto max-sm:flex-1 sm:h-[65dvh]">
          {open && (
            <SeatView3d
              cfg={cfg}
              seats={map.seats}
              stagePlan={stagePlan}
              stairs={stairs}
              objects={objects}
              colors={colors}
              categoryColor={(id) => (id ? (categoryColors.get(id) ?? null) : null)}
              statusOf={(id) => toState(status(id))}
              statusVersion={statusVersion}
              mode={seatMode ? 'seat' : 'overview'}
              seatId={seatId}
              labels={labels}
            />
          )}
        </div>
        <p className="p-3 text-xs text-muted-foreground">{t('hint')}</p>
      </DialogContent>
    </Dialog>
  );
}
