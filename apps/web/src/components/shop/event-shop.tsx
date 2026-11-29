'use client';

import { Clock, KeyRound, Loader2, Megaphone, Users } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { toast } from '@/lib/toast';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { fallbackLang, localized, type Translations } from '@tix/shared';
import { apiFetch, errorCode } from '@/lib/api';
import { formatCountdown } from '@/lib/format';
import { retryDelayMs } from '@/lib/retry';
import { onRealtime, onResync, subscribeRoom } from '@/lib/realtime';
import { prefetchSeatMap } from '@/lib/seatmap-prefetch';
import { setShoppingWindow } from '@/lib/shopping-window';
import { cn } from '@/lib/utils';
import type { PublicDecision } from '@/server/shop';
import type { SeatColors } from './seat-chart/seat-chart';
import { SEAT_PLAN_PLACEHOLDER_CLASS } from './seat-plan-placeholder';
import type { ShopConfig } from './seat-selection';

/** The seat selection code (plan, list, selection) – loaded only for visitors who may shop. */
const loadSeatSelection = () => import('./seat-selection');
/** Early load (preload); a failure surfaces when the component itself is loaded. */
const preloadSeatSelection = () => void loadSeatSelection().catch(() => undefined);
const SeatSelection = dynamic(
  () =>
    loadSeatSelection().then(
      (m) => m.SeatSelection,
      // Chunk failed to load (deploy in between, network): offer a reload instead of a crash.
      () => SeatSelectionLoadFailed,
    ),
  { ssr: false, loading: SeatSelectionLoading },
);

export interface Announcement {
  id: string;
  message: string;
  translations?: Translations;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  publishedAt: string;
}

export interface QueueInfo {
  title: string | null;
  message: string | null;
  /** Language of title / message when they fall back to the shop default language. */
  titleLang?: string;
  messageLang?: string;
  admissionBatchSize: number;
  admissionIntervalSeconds: number;
}

interface Props {
  eventId: string;
  config: ShopConfig;
  seatColors: SeatColors;
  queue: QueueInfo;
  announcements: Announcement[];
  /** Shop default language (base language of announcement texts). */
  defaultLocale: string;
  /**
   * No waiting room configured and the sale is open: visitors are normally let in right away, so
   * the seat selection code and the seat map are requested together with the admission check.
   */
  directEntry?: boolean;
}

type QueueBroadcast =
  | { type: 'cursor'; eventId: string; cursor: number; waiting: number }
  | { type: 'state'; eventId: string; state: string }
  | ({ type: 'announcement'; eventId: string } & Announcement);

const POLL_MS = 20_000;
/** Minimum time between two position announcements while waiting (screen readers). */
const ANNOUNCE_EVERY_MS = 60_000;
/** Minimum length of an access code (the API rejects shorter ones). */
const MIN_CODE_LENGTH = 4;

/** Entry point of an event shop: waiting room / code gate → seat selection. */
export function EventShop({
  eventId,
  config,
  seatColors,
  queue,
  announcements: initialAnnouncements,
  defaultLocale,
  directEntry = false,
}: Props) {
  const locale = useLocale();
  const t = useTranslations('queue');
  const tErr = useTranslations('common.errors');
  const tLoad = useTranslations('shop.loadState');
  const [decision, setDecision] = useState<PublicDecision | null>(null);
  const [announcements, setAnnouncements] = useState(initialAnnouncements);
  const claiming = useRef(false);

  const showError = useCallback(
    (err: unknown) => {
      const code = errorCode(err);
      toast.error(tErr.has(code as never) ? tErr(code as never) : tErr('INTERNAL_ERROR'));
    },
    [tErr],
  );

  // Failed (re-)entry: shown inline while there is no decision yet; retried with backoff.
  const [enterFailure, setEnterFailure] = useState<{ n: number } | null>(null);

  const enter = useCallback(async () => {
    try {
      setDecision(
        await apiFetch<PublicDecision>(`/api/events/${eventId}/enter`, { method: 'POST' }),
      );
      setEnterFailure(null);
    } catch {
      setEnterFailure((prev) => ({ n: (prev?.n ?? -1) + 1 }));
    }
  }, [eventId]);

  useEffect(() => {
    if (!enterFailure) return;
    const id = setTimeout(() => void enter(), retryDelayMs(enterFailure.n));
    return () => clearTimeout(id);
  }, [enter, enterFailure]);

  const claim = useCallback(async () => {
    if (claiming.current) return;
    claiming.current = true;
    try {
      setDecision(
        await apiFetch<PublicDecision>(`/api/events/${eventId}/claim`, { method: 'POST' }),
      );
    } catch (err) {
      showError(err);
      void enter();
    } finally {
      claiming.current = false;
    }
  }, [enter, eventId, showError]);

  useEffect(() => {
    void enter();
  }, [enter]);

  // Direct admission is likely: load the seat selection code and the plan in parallel with /enter
  // instead of one after the other (waiting-room events keep the plan request back).
  useEffect(() => {
    if (!directEntry) return;
    preloadSeatSelection();
    prefetchSeatMap(eventId, locale);
  }, [directEntry, eventId, locale]);

  // Waiting visitors load the seat selection code only shortly before their turn.
  const nearTurn =
    decision?.status === 'GRANTED' ||
    decision?.status === 'ADMITTED' ||
    (decision?.status === 'QUEUED' && decision.position <= queue.admissionBatchSize * 2);
  useEffect(() => {
    if (nearTurn) preloadSeatSelection();
  }, [nearTurn]);

  // Live queue updates, admission notification and announcements.
  useEffect(() => {
    const unsubscribe = subscribeRoom('queue', eventId);
    const offQueue = onRealtime('queue:update', (payload) => {
      const message = payload as QueueBroadcast;
      if (message.eventId !== eventId) return;
      if (message.type === 'announcement') {
        setAnnouncements((list) =>
          [
            {
              id: message.id,
              message: message.message,
              translations: message.translations,
              severity: message.severity,
              publishedAt: message.publishedAt,
            },
            ...list.filter((a) => a.id !== message.id),
          ].slice(0, 5),
        );
      } else if (message.type === 'cursor') {
        setDecision((d) => {
          if (d?.status !== 'QUEUED') return d;
          const position = Math.max(1, d.number - message.cursor);
          return {
            ...d,
            position,
            waiting: message.waiting,
            estimatedWaitSeconds:
              Math.ceil(position / queue.admissionBatchSize) * queue.admissionIntervalSeconds,
          };
        });
      } else if (message.type === 'state' && message.state === 'DRAWN') {
        void enter();
      }
    });
    const offSession = onRealtime('session:message', (payload) => {
      const message = payload as { type: string; eventId: string };
      if (message.type === 'admitted' && message.eventId === eventId) void claim();
    });
    // After a reconnect queue updates were missed: ask for the current decision again.
    // Random delay: after maintenance everybody resyncs at once, spread the load.
    let resyncTimer: ReturnType<typeof setTimeout> | undefined;
    const offResync = onResync(() => {
      clearTimeout(resyncTimer);
      resyncTimer = setTimeout(() => void enter(), Math.random() * 5_000);
    });
    return () => {
      offQueue();
      offSession();
      offResync();
      clearTimeout(resyncTimer);
      unsubscribe();
    };
  }, [claim, enter, eventId, queue.admissionBatchSize, queue.admissionIntervalSeconds]);

  // Polling fallback while waiting (WebSocket blocked by proxies, sleeping tabs …).
  useEffect(() => {
    if (
      decision?.status !== 'QUEUED' &&
      decision?.status !== 'LOBBY' &&
      decision?.status !== 'ADMITTED'
    )
      return;
    const id = setInterval(async () => {
      try {
        const next = await apiFetch<PublicDecision>(`/api/events/${eventId}/queue`);
        if (next.status === 'ADMITTED') void claim();
        else setDecision(next);
      } catch {
        /* next poll retries */
      }
    }, POLL_MS);
    return () => clearInterval(id);
  }, [claim, decision?.status, eventId]);

  // The pass expiry is a time limit only for waiting-room events: shown and warned about globally.
  const grantedWindow =
    decision?.status === 'GRANTED' && decision.shoppingWindow ? decision.passExpiresAt : null;
  useEffect(() => {
    setShoppingWindow(grantedWindow === null ? null : { eventId, expiresAt: grantedWindow });
  }, [eventId, grantedWindow]);
  useEffect(() => () => setShoppingWindow(null), []);

  // Admission after waiting: one assertive announcement, focus moves to the seat selection (or the
  // "enter the shop" button) and the tab title says so - also for visitors waiting in another tab.
  const waited = useRef(false);
  const [admission, setAdmission] = useState<{ text: string; focus: boolean } | null>(null);
  const status = decision?.status;
  useEffect(() => {
    if (status === 'QUEUED' || status === 'LOBBY') waited.current = true;
    if (!waited.current || !decision) return;
    if (decision.status === 'ADMITTED') {
      setAdmission({ text: t('announce.admitted'), focus: true });
    } else if (decision.status === 'GRANTED') {
      waited.current = false;
      const minutes = Math.max(1, Math.round((decision.passExpiresAt - Date.now()) / 60_000));
      setAdmission({
        text: decision.shoppingWindow
          ? t('announce.granted', { minutes })
          : t('announce.grantedNoWindow'),
        focus: true,
      });
    }
    // Only status changes matter (position updates must not re-announce).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);
  useDocumentTitlePrefix(
    decision?.status === 'QUEUED'
      ? t('title.queued', { position: decision.position })
      : decision?.status === 'LOBBY'
        ? t('title.lobby')
        : admission
          ? t('title.yourTurn')
          : null,
  );

  const announcementList = announcements.length > 0 && (
    <div className="space-y-2">
      {announcements.map((a) => (
        <Alert
          key={a.id}
          variant={a.severity === 'INFO' ? 'default' : 'destructive'}
          role={a.severity === 'INFO' ? 'status' : 'alert'}
        >
          <Megaphone className="size-4" />
          <AlertDescription lang={fallbackLang(a, 'message', locale, defaultLocale)}>
            {localized(a, 'message', locale, defaultLocale, a.message)}
          </AlertDescription>
        </Alert>
      ))}
    </div>
  );

  // Always mounted (only filled): regions inserted pre-filled are often not announced.
  const admissionRegion = (
    <div role="alert" className="sr-only" data-testid="queue-admission-announcement">
      {admission?.text}
    </div>
  );

  if (!decision && enterFailure) {
    return withRegion(
      admissionRegion,
      <div className="mx-auto max-w-xl space-y-3">
        <Alert variant="destructive" role="alert">
          <AlertTitle>{tLoad('failed')}</AlertTitle>
          <AlertDescription>{tLoad('retrying')}</AlertDescription>
        </Alert>
        <Button variant="outline" onClick={() => void enter()}>
          {tLoad('retry')}
        </Button>
      </div>,
    );
  }

  if (!decision) {
    return withRegion(
      admissionRegion,
      <div
        role="status"
        className={cn(
          'flex items-center justify-center text-muted-foreground',
          // Likely followed by the plan: reserve its footprint (no layout shift below the shop).
          directEntry && !config.admission ? SEAT_PLAN_PLACEHOLDER_CLASS : 'h-48',
        )}
      >
        <Loader2 className="mr-2 size-4 animate-spin" /> {t('checking')}
      </div>,
    );
  }

  if (decision.status === 'GRANTED') {
    return withRegion(
      admissionRegion,
      <div className="space-y-4">
        {announcementList}
        <SeatSelection
          eventId={eventId}
          config={config}
          colors={seatColors}
          focusHeading={admission?.focus === true}
          onPassLost={() => {
            setDecision(null);
            void enter();
          }}
        />
      </div>,
    );
  }

  return withRegion(
    admissionRegion,
    <div className="mx-auto max-w-xl space-y-4">
      {announcementList}
      {decision.status === 'QUEUED' && <QueueCard decision={decision} queue={queue} />}
      {decision.status === 'ADMITTED' && (
        <Card>
          <CardHeader>
            <CardTitle as="h2">{t('admitted.title')}</CardTitle>
          </CardHeader>
          <CardContent>
            <Button
              className="w-full"
              onClick={claim}
              ref={(el) => {
                if (el && admission?.focus) el.focus();
              }}
            >
              {t('admitted.enter')}
            </Button>
          </CardContent>
        </Card>
      )}
      {decision.status === 'LOBBY' && (
        <CountdownCard
          title={queue.title ?? t('lobby.title')}
          titleLang={queue.title ? queue.titleLang : undefined}
          description={queue.message ?? t('lobby.description')}
          descriptionLang={queue.message ? queue.messageLang : undefined}
          target={decision.saleOpensAt}
          onElapsed={enter}
        />
      )}
      {decision.status === 'NOT_STARTED' && (
        <CountdownCard
          title={t('notStarted.title')}
          description={decision.lobbyOpensAt ? t('notStarted.lobby') : t('notStarted.description')}
          target={decision.lobbyOpensAt ?? decision.saleOpensAt}
          onElapsed={enter}
        />
      )}
      {decision.status === 'CODE_REQUIRED' && (
        <AccessCodeForm eventId={eventId} reason={decision.reason} onDecision={setDecision} />
      )}
      {decision.status === 'CLOSED' && (
        <Alert>
          <AlertTitle>{t(`closed.${decision.reason}`)}</AlertTitle>
        </Alert>
      )}
    </div>,
  );
}

/** Shown while the seat selection code loads (the plan's footprint, see SEAT_PLAN_PLACEHOLDER_CLASS). */
function SeatSelectionLoading() {
  const t = useTranslations('shop.selection');
  return (
    <div
      role="status"
      className={cn(
        'flex items-center justify-center text-muted-foreground',
        SEAT_PLAN_PLACEHOLDER_CLASS,
      )}
    >
      <Loader2 className="mr-2 size-4 animate-spin" /> {t('loading')}
    </div>
  );
}

/** The seat selection code could not be loaded: a reload fetches the current build. */
function SeatSelectionLoadFailed() {
  const t = useTranslations('shop.loadState');
  return (
    <div className="mx-auto max-w-xl space-y-3 py-8">
      <Alert variant="destructive" role="alert">
        <AlertTitle>{t('codeFailed')}</AlertTitle>
      </Alert>
      <Button variant="outline" onClick={() => window.location.reload()}>
        {t('reload')}
      </Button>
    </div>
  );
}

/** Keeps the live region at the same tree position whatever the shop renders below it. */
function withRegion(region: ReactNode, content: ReactNode) {
  return (
    <>
      {region}
      {content}
    </>
  );
}

/** Prefixes the tab title ("(#12)", "Your turn!") while set; restores it afterwards. */
function useDocumentTitlePrefix(prefix: string | null) {
  useEffect(() => {
    if (!prefix) return;
    const base = document.title;
    const prefixed = `${prefix} · ${base}`;
    document.title = prefixed;
    return () => {
      // Only restore when nobody else changed the title meanwhile (soft navigation).
      if (document.title === prefixed) document.title = base;
    };
  }, [prefix]);
}

function QueueCard({
  decision,
  queue,
}: {
  decision: Extract<PublicDecision, { status: 'QUEUED' }>;
  queue: QueueInfo;
}) {
  const t = useTranslations('queue');
  const initial = useRef(decision.position);
  if (decision.position > initial.current) initial.current = decision.position;
  const progress = initial.current > 1 ? 1 - (decision.position - 1) / initial.current : 0.98;
  const minutes = Math.max(1, Math.round(decision.estimatedWaitSeconds / 60));

  // Screen readers hear milestones only (first position, then at most once a minute, pause /
  // resume) - the numbers themselves update silently on every queue broadcast.
  const [spoken, setSpoken] = useState('');
  const last = useRef<{ at: number; position: number; paused: boolean } | null>(null);
  useEffect(() => {
    const prev = last.current;
    const now = Date.now();
    let text: string | null = null;
    if (!prev) text = t('waiting.announcePosition', { position: decision.position, minutes });
    else if (prev.paused !== decision.paused)
      text = decision.paused ? t('waiting.paused') : t('waiting.resumed');
    else if (now - prev.at >= ANNOUNCE_EVERY_MS && prev.position !== decision.position)
      text = t('waiting.announcePosition', { position: decision.position, minutes });
    if (text === null) return;
    last.current = { at: now, position: decision.position, paused: decision.paused };
    setSpoken(text);
  }, [decision.paused, decision.position, minutes, t]);

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2" lang={queue.title ? queue.titleLang : undefined}>
          {queue.title ?? t('waiting.title')}
        </CardTitle>
        <CardDescription lang={queue.message ? queue.messageLang : undefined}>
          {queue.message ?? t('waiting.description')}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div role="status" className="sr-only" data-testid="queue-announcement">
          {spoken}
        </div>
        <div className="grid grid-cols-2 gap-4 text-center" aria-live="off">
          <div className="rounded-lg bg-muted p-4">
            <Users className="mx-auto mb-1 size-5 text-muted-foreground" aria-hidden />
            <div className="text-3xl font-semibold tabular-nums">{decision.position}</div>
            <div className="text-xs text-muted-foreground">{t('waiting.position')}</div>
          </div>
          <div className="rounded-lg bg-muted p-4">
            <Clock className="mx-auto mb-1 size-5 text-muted-foreground" aria-hidden />
            <div className="text-3xl font-semibold tabular-nums">~{minutes}</div>
            <div className="text-xs text-muted-foreground">{t('waiting.minutes')}</div>
          </div>
        </div>
        <div
          className="h-2 w-full overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-label={t('waiting.progress')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
        >
          <div
            className="h-full w-full origin-left rounded-full bg-primary transition-transform duration-1000 motion-reduce:transition-none"
            style={{ transform: `scaleX(${Math.round(progress * 100) / 100})` }}
          />
        </div>
        {decision.paused && <p className="text-sm text-warning">{t('waiting.paused')}</p>}
        <p className="text-xs text-muted-foreground">{t('waiting.keepOpen')}</p>
      </CardContent>
    </Card>
  );
}

function CountdownCard({
  title,
  titleLang,
  description,
  descriptionLang,
  target,
  onElapsed,
}: {
  title: string;
  titleLang?: string;
  description: string;
  descriptionLang?: string;
  target: string | null;
  onElapsed: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const fired = useRef(false);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const remaining = target ? new Date(target).getTime() - now : null;
  useEffect(() => {
    if (remaining !== null && remaining <= 0 && !fired.current) {
      fired.current = true;
      // Small random delay spreads the T-0 thundering herd.
      setTimeout(onElapsed, 500 + Math.random() * 2500);
    }
  }, [onElapsed, remaining]);
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2" lang={titleLang}>
          {title}
        </CardTitle>
        <CardDescription lang={descriptionLang}>{description}</CardDescription>
      </CardHeader>
      {remaining !== null && (
        <CardContent>
          <div className="text-center text-4xl font-semibold tabular-nums">
            {formatCountdown(remaining)}
          </div>
        </CardContent>
      )}
    </Card>
  );
}

function AccessCodeForm({
  eventId,
  reason,
  onDecision,
}: {
  eventId: string;
  reason: 'PRESALE' | 'VIP_ONLY';
  onDecision: (decision: PublicDecision) => void;
}) {
  const t = useTranslations('queue.code');
  const tErr = useTranslations('common.errors');
  const [code, setCode] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (pending) return;
    if (code.trim().length < MIN_CODE_LENGTH) {
      setError(t('tooShort', { min: MIN_CODE_LENGTH }));
      inputRef.current?.focus();
      return;
    }
    setPending(true);
    setError(null);
    try {
      onDecision(
        await apiFetch<PublicDecision>(`/api/events/${eventId}/code`, {
          method: 'POST',
          json: { code },
        }),
      );
    } catch (err) {
      const c = errorCode(err);
      setError(tErr.has(c as never) ? tErr(c as never) : tErr('INTERNAL_ERROR'));
      inputRef.current?.focus();
    } finally {
      setPending(false);
    }
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2" className="flex items-center gap-2">
          <KeyRound className="size-5" aria-hidden /> {t(`title.${reason}`)}
        </CardTitle>
        <CardDescription>{t(`description.${reason}`)}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="space-y-3" noValidate>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-code`}>{t('label')}</Label>
            <p id={`${id}-hint`} className="text-xs text-muted-foreground">
              {t('hint', { min: MIN_CODE_LENGTH })}
            </p>
            <Input
              ref={inputRef}
              id={`${id}-code`}
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder={t('placeholder')}
              autoComplete="off"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="go"
              aria-invalid={error ? true : false}
              aria-describedby={error ? `${id}-hint ${id}-error` : `${id}-hint`}
              required
            />
            {error && (
              <p id={`${id}-error`} role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>
          <Button
            type="submit"
            className="w-full aria-disabled:opacity-60"
            aria-disabled={pending || undefined}
          >
            {t('submit')}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
