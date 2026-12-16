'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { Button } from '@/components/ui/button';
import { DialogClose, DialogContent } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

function snapshot(root: HTMLElement): string {
  const entries: [string, string][] = [];
  root.querySelectorAll('form').forEach((form) => {
    for (const [key, value] of new FormData(form)) {
      entries.push([key, typeof value === 'string' ? value : `file:${value.name}:${value.size}`]);
    }
  });
  return JSON.stringify(entries);
}

/**
 * `DialogContent` for form dialogs with uncontrolled fields: an accidental click outside or
 * Escape no longer throws edits away. While a form inside differs from its state when the dialog
 * opened, those dismissals are refused and a "Discard changes?" line asks first (Discard closes,
 * Keep editing stays). Cancel / X stay explicit closes. The line's space is always reserved, so
 * nothing moves under the pointer when it appears.
 */
export function GuardedDialogContent({
  children,
  onEscapeKeyDown,
  onInteractOutside,
  ...props
}: ComponentProps<typeof DialogContent>) {
  const t = useTranslations('common.unsaved');
  const ref = useRef<HTMLDivElement>(null);
  const baseline = useRef<string | null>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    // Rich-text editors render their hidden field after mount: take the baseline once settled.
    const timer = window.setTimeout(() => {
      if (ref.current) baseline.current = snapshot(ref.current);
    }, 300);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (asking) keepRef.current?.focus();
  }, [asking]);

  const dirty = () =>
    !!ref.current && baseline.current !== null && snapshot(ref.current) !== baseline.current;
  const guard = (event: Event) => {
    if (event.defaultPrevented || !dirty()) return;
    event.preventDefault();
    setAsking(true);
  };

  return (
    <DialogContent
      ref={ref}
      {...props}
      onEscapeKeyDown={(e) => {
        onEscapeKeyDown?.(e);
        guard(e);
      }}
      onInteractOutside={(e) => {
        onInteractOutside?.(e);
        guard(e);
      }}
    >
      {children}
      <div
        role="status"
        className={cn(
          'flex min-h-9 flex-wrap items-center justify-end gap-2 text-sm',
          !asking && 'invisible',
        )}
      >
        {asking && (
          <>
            <span className="mr-auto font-medium">{t('title')}</span>
            <Button
              ref={keepRef}
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setAsking(false)}
            >
              {t('stay')}
            </Button>
            <DialogClose asChild>
              <Button type="button" size="sm" variant="destructive">
                {t('leave')}
              </Button>
            </DialogClose>
          </>
        )}
      </div>
    </DialogContent>
  );
}
