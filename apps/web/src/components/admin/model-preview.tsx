'use client';

import { Box, RotateCcw, RotateCw } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { stepPreview } from '@/lib/glb-preview';
import { cn } from '@/lib/utils';

type Status = 'idle' | 'loading' | 'ready' | 'failed';

/**
 * Still image of a 3D model (media kind VENUE_MODEL) that can be turned in 90 degree steps. The
 * heavy part (three.js, the model) is loaded only once the preview scrolls into view; each step
 * renders one frame on the page's shared offscreen renderer (see `glb-preview-renderer`).
 */
export function ModelPreview({
  assetId,
  name,
  className,
}: {
  assetId: string;
  name: string;
  className?: string;
}) {
  const t = useTranslations('admin.mediaLibrary.preview');
  const box = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [step, setStep] = useState(0);
  const [status, setStatus] = useState<Status>('idle');
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '120px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    let release: (() => void) | undefined;
    setStatus('loading');
    (async () => {
      try {
        const renderer = await import('./glb-preview-renderer');
        release = renderer.holdPreviewRenderer();
        const blob = await renderer.renderModelPreview(assetId, step, controller.signal);
        if (controller.signal.aborted) return;
        const url = URL.createObjectURL(blob);
        setSrc((previous) => {
          if (previous) URL.revokeObjectURL(previous);
          return url;
        });
        setStatus('ready');
      } catch (err) {
        if (!(err instanceof DOMException && err.name === 'AbortError')) setStatus('failed');
      } finally {
        release?.();
      }
    })();
    return () => controller.abort();
  }, [visible, assetId, step]);

  // Free the last image when the preview goes away.
  const last = useRef<string | null>(null);
  last.current = src;
  useEffect(
    () => () => {
      if (last.current) URL.revokeObjectURL(last.current);
    },
    [],
  );

  return (
    <div
      ref={box}
      className={cn('relative flex h-full w-full items-center justify-center', className)}
    >
      {status === 'failed' ? (
        <div className="flex flex-col items-center gap-1 p-2 text-center text-xs text-muted-foreground">
          <Box className="size-10" aria-hidden />
          <span>{t('failed')}</span>
        </div>
      ) : src ? (
        // eslint-disable-next-line @next/next/no-img-element -- a blob: URL of a just rendered frame
        <img
          src={src}
          alt={t('alt', { name, angle: step * 90 })}
          className={cn(
            'max-h-full max-w-full object-contain',
            status === 'loading' && 'opacity-60',
          )}
        />
      ) : (
        <Box className="size-12 text-muted-foreground" aria-hidden />
      )}
      {status === 'loading' && (
        <span role="status" className="sr-only">
          {t('loading')}
        </span>
      )}
      {status !== 'failed' && (
        <div className="absolute inset-x-0 bottom-1 flex justify-center gap-1">
          <Button
            type="button"
            size="icon"
            variant="secondary"
            className="size-7"
            aria-label={t('rotateLeft')}
            onClick={() => setStep((s) => stepPreview(s, -1))}
          >
            <RotateCcw className="size-4" aria-hidden />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="secondary"
            className="size-7"
            aria-label={t('rotateRight')}
            onClick={() => setStep((s) => stepPreview(s, 1))}
          >
            <RotateCw className="size-4" aria-hidden />
          </Button>
        </div>
      )}
    </div>
  );
}
