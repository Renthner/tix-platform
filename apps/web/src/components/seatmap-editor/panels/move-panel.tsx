'use client';

import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { collectMoveSet, translateEntities } from '../doc-ops';
import { PanelSection, SwitchField } from '../fields';
import { type PanelProps } from './types';

/**
 * Moves the selection by one grid step per click (×10 with "large steps") – the single-pointer
 * alternative to dragging on the canvas (WCAG 2.5.7). Same operation and undo step as the arrow
 * keys.
 */
export function MovePanel({ doc, selection, apply }: PanelProps) {
  const t = useTranslations('editor.move');
  const [large, setLarge] = useState(false);
  const step = (doc.settings.snapToGrid ? doc.settings.gridSize : 1) * (large ? 10 : 1);
  const move = (dx: number, dy: number) =>
    apply((d) => translateEntities(d, collectMoveSet(d, selection), dx, dy), 'nudge');
  const button = (label: string, dx: number, dy: number, icon: ReactNode, place: string) => (
    <Button
      type="button"
      variant="outline"
      size="icon"
      className={`size-8 ${place}`}
      aria-label={label}
      title={label}
      onClick={() => move(dx, dy)}
    >
      {icon}
    </Button>
  );
  return (
    <PanelSection title={t('title')}>
      <div role="group" aria-label={t('title')} className="grid w-fit grid-cols-3 gap-1">
        {button(t('up'), 0, -step, <ArrowUp aria-hidden />, 'col-start-2 row-start-1')}
        {button(t('left'), -step, 0, <ArrowLeft aria-hidden />, 'col-start-1 row-start-2')}
        {button(t('right'), step, 0, <ArrowRight aria-hidden />, 'col-start-3 row-start-2')}
        {button(t('down'), 0, step, <ArrowDown aria-hidden />, 'col-start-2 row-start-3')}
      </div>
      <SwitchField
        label={t('large')}
        hint={t('hint', { step })}
        checked={large}
        onChange={setLarge}
      />
    </PanelSection>
  );
}
