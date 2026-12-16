'use client';

import { PROP3D_MAX_SOUNDS, SOUND_ACCEPT_ATTRIBUTE } from '@tix/shared';
import { Images, Pause, Play, Trash2, Upload, Volume2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { formatBytes } from '@/lib/bytes';
import type { MediaListResponse, MediaUploadResponse } from '@/app/api/admin/media/route';

const ERROR_CODES = [
  'MEDIA_EMPTY',
  'MEDIA_TOO_LARGE',
  'MEDIA_UNSUPPORTED_TYPE',
  'FILE_REQUIRED',
  'FORBIDDEN',
  'DEMO_MODE',
] as const;

/** Plays one sound of the library at a time; stops when the component goes away. */
function usePreview(onError: () => void) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const stop = () => {
    audio.current?.pause();
    audio.current = null;
    setPlaying(null);
  };
  useEffect(() => () => audio.current?.pause(), []);
  const toggle = (id: string) => {
    const same = playing === id;
    stop();
    if (same) return;
    const next = new Audio(`/api/media/${id}`);
    audio.current = next;
    setPlaying(id);
    next.onended = () => setPlaying(null);
    next.play().catch((err: unknown) => {
      // Stopping or switching rejects the pending play(): not a failure.
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setPlaying(null);
      onError();
    });
  };
  return { playing, toggle, stop };
}

/**
 * The sounds of a 3D object (media kind OBJECT_SOUND): preview, remove, add from the media library
 * or upload (several files at once). Controlled: the parent keeps the asset ids; `onAdd` receives
 * only new ids so that late uploads never overwrite a newer list.
 */
export function SoundPicker({
  label,
  value,
  onAdd,
  onRemove,
}: {
  label: string;
  value: readonly string[];
  onAdd: (ids: string[]) => void;
  onRemove: (id: string) => void;
}) {
  const t = useTranslations('admin.view3d.soundPicker');
  const fileInput = useRef<HTMLInputElement>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<MediaListResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const preview = usePreview(() => setErrors([t('playFailed')]));
  const free = Math.max(0, PROP3D_MAX_SOUNDS - value.length);

  const remember = (items: readonly { id: string; fileName: string }[]) =>
    setNames((n) => ({ ...n, ...Object.fromEntries(items.map((i) => [i.id, i.fileName])) }));

  // File names of linked sounds that are not known yet.
  const missing = value.filter((id) => !names[id]).join(',');
  useEffect(() => {
    if (!missing) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ kind: 'OBJECT_SOUND', ids: missing });
    fetch(`/api/admin/media?${params}`, { signal: controller.signal })
      .then(async (res) => {
        if (res.ok) remember(((await res.json()) as MediaListResponse).items);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [missing]);

  useEffect(() => {
    const id = setTimeout(() => {
      setTerm(search.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(id);
  }, [search]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ kind: 'OBJECT_SOUND', page: String(page) });
    if (term) params.set('q', term);
    setFailed(false);
    fetch(`/api/admin/media?${params}`, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        setData((await res.json()) as MediaListResponse);
      })
      .catch((err: unknown) => {
        if (!(err instanceof DOMException && err.name === 'AbortError')) setFailed(true);
      });
    return () => controller.abort();
  }, [open, term, page]);

  const upload = async (files: File[]) => {
    if (files.length === 0) return;
    setBusy(true);
    setErrors([]);
    const problems: string[] = [];
    if (files.length > free) problems.push(t('tooMany', { max: PROP3D_MAX_SOUNDS }));
    const added: { id: string; fileName: string }[] = [];
    // One request per file (the route takes one and checks its size before reading it).
    for (const file of files.slice(0, free)) {
      let message = t('errors.generic');
      try {
        const body = new FormData();
        body.set('kind', 'OBJECT_SOUND');
        body.set('file', file);
        const res = await fetch('/api/admin/media?kind=OBJECT_SOUND', { method: 'POST', body });
        const json = (await res.json().catch(() => null)) as
          MediaUploadResponse | { error: { code: string } } | null;
        if (res.ok && json && !('error' in json)) {
          added.push(json.asset);
          continue;
        }
        const code = json && 'error' in json ? json.error.code : '';
        if ((ERROR_CODES as readonly string[]).includes(code)) {
          message = t(`errors.${code as (typeof ERROR_CODES)[number]}`);
        }
      } catch {
        // network error: the generic message
      }
      problems.push(`${file.name}: ${message}`);
    }
    remember(added);
    if (added.length > 0) onAdd(added.map((a) => a.id));
    setErrors(problems);
    setBusy(false);
    if (fileInput.current) fileInput.current.value = '';
  };

  const lastPage = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const playButton = (id: string, name: string) => (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="size-8 shrink-0"
      aria-label={preview.playing === id ? t('stop', { name }) : t('play', { name })}
      onClick={() => preview.toggle(id)}
    >
      {preview.playing === id ? (
        <Pause className="size-4" aria-hidden />
      ) : (
        <Play className="size-4" aria-hidden />
      )}
    </Button>
  );

  return (
    <div className="space-y-2">
      <div className="text-sm font-medium">{label}</div>
      {value.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t('none')}</p>
      ) : (
        <ul className="space-y-1">
          {value.map((id) => {
            const name = names[id] ?? id.slice(0, 8);
            return (
              <li
                key={id}
                className="flex items-center gap-1 rounded-md border bg-muted/30 py-1 pr-1 pl-2 text-sm"
              >
                <Volume2 className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1 break-all">{name}</span>
                {playButton(id, name)}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-8 shrink-0"
                  aria-label={t('remove', { name })}
                  onClick={() => {
                    if (preview.playing === id) preview.stop();
                    onRemove(id);
                  }}
                >
                  <Trash2 className="size-4" aria-hidden />
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileInput}
          type="file"
          multiple
          accept={SOUND_ACCEPT_ATTRIBUTE}
          className="sr-only"
          tabIndex={-1}
          disabled={busy || free === 0}
          onChange={(e) => void upload(Array.from(e.target.files ?? []))}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy || free === 0}
          onClick={() => fileInput.current?.click()}
        >
          <Upload className="size-4" aria-hidden />
          {busy ? t('uploading') : t('upload')}
        </Button>
        <Dialog
          open={open}
          onOpenChange={(next) => {
            if (!next) preview.stop();
            setOpen(next);
          }}
        >
          <DialogTrigger asChild>
            <Button type="button" variant="outline" size="sm" disabled={busy || free === 0}>
              <Images className="size-4" aria-hidden />
              {t('library')}
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle>{t('title')}</DialogTitle>
              <DialogDescription>{t('description')}</DialogDescription>
            </DialogHeader>
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('search')}
              aria-label={t('search')}
            />
            {failed && (
              <p role="alert" className="text-sm text-destructive">
                {t('loadFailed')}
              </p>
            )}
            {data && data.items.length === 0 && !failed && (
              <p className="text-sm text-muted-foreground">{t('empty')}</p>
            )}
            {data && data.items.length > 0 && (
              <ul className="grid max-h-[50dvh] gap-2 overflow-y-auto">
                {data.items.map((item) => {
                  const linked = value.includes(item.id);
                  return (
                    <li
                      key={item.id}
                      className="flex items-center gap-2 rounded-lg border bg-card p-2 text-sm"
                    >
                      {playButton(item.id, item.fileName)}
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium break-all">{item.fileName}</span>
                        <span className="block text-xs text-muted-foreground">
                          {formatBytes(item.sizeBytes)}
                        </span>
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={linked || free === 0}
                        onClick={() => {
                          remember([item]);
                          onAdd([item.id]);
                        }}
                      >
                        {linked ? t('added') : t('add')}
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
            {data && lastPage > 1 && (
              <div className="flex items-center justify-between text-sm">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  {t('previous')}
                </Button>
                <span>{t('page', { page, total: lastPage })}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page >= lastPage}
                  onClick={() => setPage((p) => p + 1)}
                >
                  {t('next')}
                </Button>
              </div>
            )}
          </DialogContent>
        </Dialog>
      </div>
      {errors.length > 0 && (
        <ul role="alert" className="space-y-1 text-sm text-destructive">
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
