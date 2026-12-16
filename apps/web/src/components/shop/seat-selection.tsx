'use client';

import {
  MAX_SEATS_PER_REQUEST,
  SEAT_FLAG,
  computeWaitlistCategoryStates,
  publicPriceRanges,
  type BestAvailableArrangement,
  type EventAvailability,
  type PublicSeat,
  type PublicSection,
  type PublicSeatMap,
  type SeatDeltaMessage,
} from '@tix/shared';
import {
  Box,
  Eye,
  List,
  Loader2,
  Map as MapIcon,
  Minus,
  Plus,
  Sparkles,
  TriangleAlert,
  X,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from '@/lib/toast';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useRouter } from '@/i18n/navigation';
import { apiFetch, errorCode, errorMessage } from '@/lib/api';
import { useMoney } from '@/lib/format';
import { cn } from '@/lib/utils';
import { publishWaitlistStates, useWaitlistWatched } from '@/lib/waitlist-live';
import { startSocketPresence } from '@/lib/presence';
import { MaintenanceNotice } from '@/components/shop/maintenance-notice';
import { retryDelayMs } from '@/lib/retry';
import { fetchSeatMap, takePrefetchedSeatMap } from '@/lib/seatmap-prefetch';
import {
  emitRealtime,
  isRealtimeMaintenance,
  isRoomJoined,
  onConnectionChange,
  onRealtime,
  onResync,
  onRoomJoinChange,
  subscribeRoom,
} from '@/lib/realtime';
import { AdmissionTicketList } from './admission-ticket-list';
import { SEAT_PLAN_PLACEHOLDER_CLASS } from './seat-plan-placeholder';
import { applySeatDeltas, type BufferedDelta } from './seat-deltas';
import { useCart } from './cart-context';
import { ReservationInlineNotice } from './reservation-notices';
import {
  SeatChart,
  type SeatAvailability,
  type SeatColors,
  type SeatStatus,
} from './seat-chart/seat-chart';
import { SeatList } from './seat-chart/seat-list';
import { SeatViewDialog } from './seat-view3d/seat-view-dialog';
import { SeatStateLegend, SeatSwatch, StandingSwatch } from './seat-chart/seat-legend';

/** Upper bound of standing spots per request (matches the API). */
const GA_MAX_PER_REQUEST = 100;

export interface ShopConfig {
  manualSeatSelectionEnabled: boolean;
  bestAvailableEnabled: boolean;
  /** Null = unlimited. */
  maxTicketsPerOrder: number | null;
  orphanSeatRuleEnabled: boolean;
  /** Companion seats only together with their wheelchair space. */
  companionRequiresWheelchair: boolean;
  /**
   * Admission-only event (no seating plan): a ticket list per contingent replaces plan, list view,
   * legend and best-available.
   */
  admission?: boolean;
}

interface Inventory {
  taken: Set<string>;
  locked: Set<string>;
  mine: Set<string>;
  pending: Set<string>;
  ga: Record<string, number>;
  /** Sellable standing spots per area (holds not subtracted); feeds the waiting-list block. */
  gaOpen: Record<string, number>;
  gaMine: Record<string, number>;
  version: number;
}

const emptyInventory = (): Inventory => ({
  taken: new Set(),
  locked: new Set(),
  mine: new Set(),
  pending: new Set(),
  ga: {},
  gaOpen: {},
  gaMine: {},
  version: 0,
});

const PING_INTERVAL_MS = 30_000;

/** Shared empty highlight set (a fresh `new Set()` would re-render every seat of the plan). */
const NO_HIGHLIGHT: ReadonlySet<string> = new Set();
/**
 * Remote seat deltas buffered while the tab is hidden: past this many, the buffer is dropped and
 * the availability is refetched once the tab is visible again.
 */
const MAX_BUFFERED_DELTAS = 2_000;
/** A realtime change this soon after the visitor's own action on that seat is its echo (not announced). */
const OWN_ECHO_WINDOW_MS = 3_000;

/** Seats that break a selection rule after "Continue to cart" (server check). */
interface RuleViolation {
  orphan: string[];
  companion: string[];
}

export function SeatSelection({
  eventId,
  config,
  colors,
  onPassLost,
  focusHeading = false,
}: {
  eventId: string;
  config: ShopConfig;
  /** Seat state colours from the `seatDisplay` setting. */
  colors: SeatColors;
  /** Called when the shop pass expired → the parent re-runs the waiting-room gate. */
  onPassLost: () => void;
  /** Move focus to the section heading once loaded (admission from the waiting room). */
  focusHeading?: boolean;
}) {
  const locale = useLocale();
  const t = useTranslations('shop.selection');
  const tChart = useTranslations('shop.chart');
  const tErr = useTranslations('common.errors');
  const tLoad = useTranslations('shop.loadState');
  const tPrice = useTranslations('shop.selectionPrice');
  const tView = useTranslations('shop.view3d');
  const money = useMoney();
  const router = useRouter();
  const { refresh: refreshCart } = useCart();

  const [map, setMap] = useState<PublicSeatMap | null>(null);
  const [inv, setInv] = useState<Inventory>(emptyInventory);
  const [statusVersion, setStatusVersion] = useState(0);
  // Seat rule violations stay visible (inline alert, marked seats) until the selection changes.
  const [violation, setViolation] = useState<RuleViolation | null>(null);
  const highlighted = useMemo<ReadonlySet<string>>(
    () => (violation ? new Set([...violation.orphan, ...violation.companion]) : NO_HIGHLIGHT),
    [violation],
  );
  const [focusRequest, setFocusRequest] = useState<{ seatId: string; n: number } | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const selectionHeadingRef = useRef<HTMLDivElement | null>(null);
  /** Remove button to focus after a selection item was removed (key) or the heading. */
  const focusAfterRemove = useRef<string | null>(null);
  const [activeSection, setActiveSection] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<'plan' | 'list'>('plan');
  const viewToggleRef = useRef<HTMLButtonElement | null>(null);
  // 3D view dialog (only when the plan has a 3D scene): the seat it opened for, null = hall overview.
  const [view3d, setView3d] = useState<{ seatId: string | null } | null>(null);
  // Screen reader announcements (polite live region); the counter makes repeated texts re-announce.
  const [announcement, setAnnouncement] = useState({ text: '', n: 0 });
  const announce = useCallback(
    (text: string) => setAnnouncement((prev) => ({ text, n: prev.n + 1 })),
    [],
  );
  /** Seat in focus on the plan and whether it is currently unavailable (realtime announcements). */
  const watchedSeat = useRef<{ id: string; unavailable: boolean } | null>(null);
  const invRef = useRef(inv);
  invRef.current = inv;

  const showError = useCallback(
    (err: unknown) => {
      const code = errorCode(err);
      // A seat taken meanwhile is also visible on the plan and announced: a short toast suffices
      // (several clicks in a busy sale must not stack persistent toasts). Other errors persist.
      const transient = code === 'SEAT_LOCKED' || code === 'SEAT_UNAVAILABLE';
      toast.error(errorMessage(tErr, err), transient ? { duration: 6_000 } : undefined);
    },
    [tErr],
  );

  const update = useCallback((fn: (draft: Inventory) => void) => {
    setInv((prev) => {
      const next: Inventory = {
        ...prev,
        taken: new Set(prev.taken),
        locked: new Set(prev.locked),
        mine: new Set(prev.mine),
        pending: new Set(prev.pending),
        ga: { ...prev.ga },
        gaOpen: { ...prev.gaOpen },
        gaMine: { ...prev.gaMine },
      };
      fn(next);
      return next;
    });
    setStatusVersion((v) => v + 1);
  }, []);

  const applyAvailability = useCallback((availability: EventAvailability) => {
    setInv({
      taken: new Set(availability.taken),
      locked: new Set(availability.locked),
      mine: new Set(availability.mine),
      pending: new Set(),
      ga: availability.ga,
      gaOpen: availability.gaOpen ?? {},
      gaMine: availability.gaMine,
      version: availability.version,
    });
    setStatusVersion((v) => v + 1);
  }, []);

  const mapRef = useRef<PublicSeatMap | null>(null);
  const loadAll = useCallback(async () => {
    // Started by the event shop already when the visitor is let in directly (no waiting room).
    const prefetched = takePrefetchedSeatMap(eventId, locale);
    let [nextMap, availability] = await Promise.all([
      prefetched ?? fetchSeatMap(eventId, locale),
      apiFetch<EventAvailability>(`/api/events/${eventId}/availability`),
    ]);
    // The prefetched plan predates a plan change: load the current one.
    if (prefetched && nextMap.version !== availability.version) {
      nextMap = await fetchSeatMap(eventId, locale);
    }
    mapRef.current = nextMap;
    setMap(nextMap);
    applyAvailability(availability);
  }, [applyAvailability, eventId, locale]);

  const loadAvailability = useCallback(async () => {
    const availability = await apiFetch<EventAvailability>(`/api/events/${eventId}/availability`);
    // The plan changed meanwhile (long disconnect, back/forward cache): reload plan + state.
    if (mapRef.current && availability.version !== mapRef.current.version) {
      await loadAll();
      return;
    }
    applyAvailability(availability);
  }, [applyAvailability, eventId, loadAll]);

  /** Visitor's own seat actions: buffered deltas that arrived before them are outdated. */
  const deltaSeq = useRef(0);
  const ownActionSeq = useRef(new Map<string, number>());
  /** When the visitor last acted on a seat: the broadcast echo of that action is not announced. */
  const ownActionAt = useRef(new Map<string, number>());
  const markOwnAction = useCallback((ids: readonly string[]) => {
    const now = Date.now();
    for (const id of ids) {
      ownActionSeq.current.set(id, deltaSeq.current);
      ownActionAt.current.set(id, now);
    }
  }, []);

  // Initial load: on failure show an inline error and retry with backoff (or on button click).
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadNonce, setLoadNonce] = useState(0);
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    const run = async () => {
      try {
        await loadAll();
        if (!cancelled) setLoadFailed(false);
      } catch {
        if (cancelled) return;
        setLoadFailed(true);
        timer = setTimeout(() => void run(), retryDelayMs(attempt++));
      }
    };
    void run();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [loadAll, loadNonce]);

  // Live connection lost for more than a few seconds (maintenance has its own notice).
  const [connectionLost, setConnectionLost] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = onConnectionChange((connected) => {
      clearTimeout(timer);
      if (connected) setConnectionLost(false);
      else timer = setTimeout(() => setConnectionLost(true), 5_000);
    });
    return () => {
      off();
      clearTimeout(timer);
    };
  }, []);

  // ── Live updates ─────────────────────────────────────────────────────────
  // True once the gateway confirmed the seat room; exposed as `data-realtime` (browser tests wait
  // for it before another visitor acts, see apps/e2e/shop.spec.ts).
  const [realtimeJoined, setRealtimeJoined] = useState(false);
  useEffect(() => {
    const sync = () => setRealtimeJoined(isRoomJoined('seats', eventId));
    sync();
    return onRoomJoinChange(sync);
  }, [eventId]);

  useEffect(() => {
    const unsubscribe = subscribeRoom('seats', eventId);
    // Other buyers' changes arrive up to ten times a second in a rush. They are buffered and
    // applied once per animation frame as a non-urgent update, so the visitor's own taps (urgent
    // updates) are never queued behind them; while the tab is hidden nothing renders at all.
    let buffer: BufferedDelta[] = [];
    let frame: number | null = null;
    let stale = false;
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    /** Refetches the state (plan too when `full`); retried with backoff until it succeeds. */
    const refetch = (full: boolean, attempt = 0) => {
      clearTimeout(retryTimer);
      void (full ? loadAll() : loadAvailability()).catch(() => {
        if (cancelled) return;
        retryTimer = setTimeout(() => refetch(full, attempt + 1), retryDelayMs(attempt));
      });
    };
    const flush = () => {
      frame = null;
      if (stale) {
        stale = false;
        buffer = [];
        refetch(false);
        return;
      }
      const deltas = buffer;
      buffer = [];
      if (deltas.length === 0) return;
      const own = ownActionSeq.current;
      startTransition(() => {
        update((draft) => applySeatDeltas(draft, deltas, own));
      });
    };
    const schedule = () => {
      if (frame === null && document.visibilityState === 'visible') {
        frame = requestAnimationFrame(flush);
      }
    };
    const onVisibility = () => {
      if (buffer.length > 0 || stale) schedule();
    };
    document.addEventListener('visibilitychange', onVisibility);
    const off = onRealtime('seats:delta', (payload) => {
      const delta = payload as SeatDeltaMessage;
      if (delta.eventId !== eventId) return;
      const seq = ++deltaSeq.current;
      if (delta.version !== undefined && delta.version !== invRef.current.version) {
        // New plan: the full reload replaces whatever is buffered.
        buffer = [];
        stale = false;
        refetch(true);
        return;
      }
      if (stale) return;
      buffer.push({ seq, seats: delta.seats, ga: delta.ga, gaOpen: delta.gaOpen });
      if (buffer.length > MAX_BUFFERED_DELTAS) {
        buffer = [];
        stale = true;
      }
      schedule();
    });
    // After a reconnect (network drop, maintenance) deltas were missed: refetch everything.
    // Carts and seat locks are gone after a restore: the cart is refetched as well. The seat map is
    // only reloaded after maintenance (it can have changed); a plain reconnect needs availability only.
    const offResync = onResync(({ full }) => {
      // Buffered deltas predate the refetched state.
      buffer = [];
      stale = false;
      refetch(full);
      void refreshCart();
    });
    const ping = setInterval(() => emitRealtime('shop:ping', eventId), PING_INTERVAL_MS);
    emitRealtime('shop:ping', eventId);
    const stopPresence = startSocketPresence(eventId);
    return () => {
      off();
      offResync();
      unsubscribe();
      clearInterval(ping);
      stopPresence();
      document.removeEventListener('visibilitychange', onVisibility);
      if (frame !== null) cancelAnimationFrame(frame);
      cancelled = true;
      clearTimeout(retryTimer);
    };
  }, [eventId, loadAll, loadAvailability, refreshCart, update]);

  // Ticket counts for the waiting-list block of the page (only while the block listens).
  const waitlistWatched = useWaitlistWatched(eventId);
  useEffect(() => {
    if (!waitlistWatched || !map) return;
    publishWaitlistStates(
      eventId,
      computeWaitlistCategoryStates(map, {
        taken: inv.taken,
        held: new Set([...inv.locked, ...inv.mine, ...inv.pending]),
        ga: inv.ga,
        gaOpen: inv.gaOpen,
      }),
    );
  }, [eventId, inv, map, waitlistWatched]);

  const status = useCallback(
    (seatId: string): SeatStatus => {
      const current = invRef.current;
      if (current.pending.has(seatId)) return 'pending';
      if (current.mine.has(seatId)) return 'mine';
      if (current.taken.has(seatId)) return 'taken';
      if (current.locked.has(seatId)) return 'locked';
      return 'free';
    },
    // statusVersion forces a new function identity → seat layer re-renders
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [statusVersion],
  );

  // ── Derived data ─────────────────────────────────────────────────────────
  const lookups = useMemo(() => {
    if (!map) return null;
    return {
      sections: new Map(map.sections.map((s) => [s.id, s])),
      rows: new Map(map.rows.map((r) => [r.id, r])),
      categories: new Map(map.categories.map((c) => [c.id, c])),
      seats: new Map(map.seats.map((s) => [s.i, s])),
      priceRange: publicPriceRanges(map).byCategory,
    };
  }, [map]);

  /** "€29.00 – €59.00" (or one price) over the tariffs offered in a category. */
  const priceRangeLabel = useCallback(
    (categoryId: string) => {
      const range = lookups?.priceRange.get(categoryId);
      if (!range || !map) return '';
      return range.min === range.max
        ? money(range.min, map.currency)
        : t('priceRange', {
            min: money(range.min, map.currency),
            max: money(range.max, map.currency),
          });
    },
    [lookups, map, money, t],
  );

  /** Type of special seats, shown next to the seat number (tooltip, selection list). */
  const seatTypeLabel = useCallback(
    (seat: PublicSeat) =>
      (seat.f & SEAT_FLAG.WHEELCHAIR) !== 0
        ? t('seatType.wheelchair')
        : (seat.f & SEAT_FLAG.COMPANION) !== 0
          ? config.companionRequiresWheelchair && seat.w?.length
            ? t('companionSeatTitle')
            : t('seatType.companion')
          : null,
    [config.companionRequiresWheelchair, t],
  );

  // Seat texts are the same for every state: built once per seat (per plan and language) and
  // cached, so a seat state change formats no messages or prices for the thousands of others.
  const seatTitle = useMemo(() => {
    const cache = new Map<string, string>();
    return (seat: PublicSeat) => {
      if (!lookups || !map) return '';
      const cached = cache.get(seat.i);
      if (cached !== undefined) return cached;
      const section = lookups.sections.get(seat.s);
      const row = seat.r ? lookups.rows.get(seat.r) : undefined;
      const category = seat.c ? lookups.categories.get(seat.c) : undefined;
      const parts = [
        section?.showLabelOnTicket ? section.ticketLabel : null,
        row ? t('row', { label: row.label }) : null,
        t('seat', { label: seat.l }),
        category
          ? `${category.name} · ${t('from', { price: money(lookups.priceRange.get(category.id)?.min ?? 0, map.currency) })}`
          : null,
        seatTypeLabel(seat),
      ];
      const title = parts.filter(Boolean).join(' · ');
      cache.set(seat.i, title);
      return title;
    };
  }, [lookups, map, money, seatTypeLabel, t]);

  /** "Block, row A, seat 5" – used in announcements and accessible names. */
  const seatName = useCallback(
    (seat: PublicSeat) => {
      const section = lookups?.sections.get(seat.s);
      const row = seat.r ? lookups?.rows.get(seat.r) : undefined;
      return [
        section?.name,
        row ? t('row', { label: row.label }) : null,
        t('seat', { label: seat.l }),
      ]
        .filter(Boolean)
        .join(', ');
    },
    [lookups, t],
  );

  /**
   * Accessible name of a seat on the plan / in the list: place, type, category + price, state – and
   * a rule conflict (orphan / companion seat) after "Continue to cart" found one.
   */
  /** State-independent part of a seat's accessible name (place, type, category + price), cached. */
  const seatBaseLabel = useMemo(() => {
    const cache = new Map<string, string>();
    return (seat: PublicSeat) => {
      const cached = cache.get(seat.i);
      if (cached !== undefined) return cached;
      const category = seat.c ? lookups?.categories.get(seat.c) : undefined;
      const base = [
        seatName(seat),
        seatTypeLabel(seat),
        category ? `${category.name}, ${priceRangeLabel(category.id)}` : null,
      ]
        .filter(Boolean)
        .join(', ');
      cache.set(seat.i, base);
      return base;
    };
  }, [lookups, priceRangeLabel, seatName, seatTypeLabel]);
  const stateWords = useMemo(
    () => ({
      available: t('state.available'),
      selected: t('state.selected'),
      unavailable: t('state.unavailable'),
      conflict: t('rule.conflict'),
    }),
    [t],
  );
  const seatLabel = useCallback(
    (seat: PublicSeat, availability: SeatAvailability) =>
      [
        seatBaseLabel(seat),
        stateWords[availability],
        highlighted.has(seat.i) ? stateWords.conflict : null,
      ]
        .filter(Boolean)
        .join(', '),
    [highlighted, seatBaseLabel, stateWords],
  );

  /** Accessible name of a standing section on the plan (keyboard control, opens its quantity panel). */
  const standingLabel = useCallback(
    (section: PublicSection) => {
      const category = section.priceCategoryId
        ? lookups?.categories.get(section.priceCategoryId)
        : undefined;
      return [
        t('standingLabel', { name: section.name }),
        category ? `${category.name}, ${priceRangeLabel(category.id)}` : null,
        t('standing.remaining', { count: inv.ga[section.id] ?? 0 }),
      ]
        .filter(Boolean)
        .join(', ');
    },
    [inv.ga, lookups, priceRangeLabel, t],
  );

  const isSeatUnavailable = useCallback((seat: PublicSeat) => {
    const current = invRef.current;
    return (
      (seat.f & SEAT_FLAG.BLOCKED) !== 0 || current.taken.has(seat.i) || current.locked.has(seat.i)
    );
  }, []);

  // Realtime changes announce only for the seat that has keyboard focus (no flood).
  useEffect(() => {
    const watched = watchedSeat.current;
    const seat = watched ? lookups?.seats.get(watched.id) : undefined;
    if (!watched || !seat) return;
    const unavailable = isSeatUnavailable(seat);
    if (unavailable === watched.unavailable) return;
    watched.unavailable = unavailable;
    // The echo of the visitor's own select/release would replace "… released." / "… selected."
    // (the action is announced by itself) with a second, misleading message.
    if (Date.now() - (ownActionAt.current.get(watched.id) ?? 0) < OWN_ECHO_WINDOW_MS) return;
    announce(
      t(unavailable ? 'announce.nowUnavailable' : 'announce.nowAvailable', {
        seat: seatName(seat),
      }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusVersion]);

  const handleFocusSeat = useCallback(
    (id: string | null) => {
      const seat = id ? lookups?.seats.get(id) : undefined;
      watchedSeat.current = id && seat ? { id, unavailable: isSeatUnavailable(seat) } : null;
    },
    [isSeatUnavailable, lookups],
  );

  const selectedSeats = useMemo(
    () =>
      lookups
        ? [...inv.mine, ...inv.pending]
            .map((id) => lookups.seats.get(id))
            .filter((s): s is PublicSeat => !!s)
            .sort((a, b) =>
              `${a.s}|${a.r}|${(a.p ?? 0).toString().padStart(6, '0')}`.localeCompare(
                `${b.s}|${b.r}|${(b.p ?? 0).toString().padStart(6, '0')}`,
              ),
            )
        : [],
    [inv.mine, inv.pending, lookups],
  );
  const gaTotal = Object.values(inv.gaMine).reduce((a, b) => a + b, 0);
  const selectionCount = selectedSeats.length + gaTotal;

  /**
   * Price of one seat / standing spot in the default tariff – the one the cart starts with (same
   * choice as the cart: tariffs bound to wheelchair / companion seats first, then the default
   * tariff). Reductions are picked in the cart.
   */
  const defaultPrice = useCallback(
    (categoryId: string | null, flags: number | null): number | null => {
      if (!map || !categoryId) return null;
      const allowed = map.ticketTypes.filter((tt) => {
        if (tt.prices[categoryId] === undefined) return false;
        if (tt.requiredSeatFeature === 'WHEELCHAIR_SPACE')
          return flags !== null && (flags & SEAT_FLAG.WHEELCHAIR) !== 0;
        if (tt.requiredSeatFeature === 'COMPANION_SEAT')
          return flags !== null && (flags & SEAT_FLAG.COMPANION) !== 0;
        return true;
      });
      const type =
        allowed.find((tt) => tt.requiredSeatFeature !== null) ??
        allowed.find((tt) => tt.isDefault) ??
        allowed[0];
      return type ? (type.prices[categoryId] ?? null) : null;
    },
    [map],
  );
  const selectionTotal = useMemo(() => {
    if (!map || !lookups) return 0;
    let total = 0;
    for (const seat of selectedSeats) total += defaultPrice(seat.c, seat.f) ?? 0;
    for (const [sectionId, n] of Object.entries(inv.gaMine)) {
      const categoryId = lookups.sections.get(sectionId)?.priceCategoryId ?? null;
      total += (defaultPrice(categoryId, null) ?? 0) * n;
    }
    return total;
  }, [defaultPrice, inv.gaMine, lookups, map, selectedSeats]);

  // Touch has no hover: a tapped seat shows its details in a line above the plan for a few seconds.
  const [seatInfo, setSeatInfo] = useState<{ id: string; n: number } | null>(null);
  useEffect(() => {
    if (!seatInfo) return;
    const id = setTimeout(() => setSeatInfo(null), 8_000);
    return () => clearTimeout(id);
  }, [seatInfo]);

  // ── Actions ──────────────────────────────────────────────────────────────
  const toggleSeat = useCallback(
    async (seat: PublicSeat) => {
      if (!config.manualSeatSelectionEnabled) return;
      setViolation(null);
      const current = invRef.current;
      if (current.pending.has(seat.i)) return;
      if (current.mine.has(seat.i)) {
        markOwnAction([seat.i]);
        update((d) => d.mine.delete(seat.i));
        try {
          await apiFetch(`/api/events/${eventId}/seats`, {
            method: 'DELETE',
            json: { seatIds: [seat.i] },
          });
          announce(t('announce.released', { seat: seatName(seat) }));
        } catch (err) {
          showError(err);
          announce(t('announce.failed', { seat: seatName(seat), error: errorMessage(tErr, err) }));
        }
        void refreshCart();
        return;
      }
      if (isSeatUnavailable(seat)) {
        announce(t('announce.unavailable', { seat: seatName(seat) }));
        return;
      }
      markOwnAction([seat.i]);
      update((d) => d.pending.add(seat.i));
      try {
        await apiFetch(`/api/events/${eventId}/seats`, {
          method: 'POST',
          json: { seatIds: [seat.i] },
        });
        // Deltas received while the request ran (e.g. the release broadcast of an earlier
        // deselect of this seat) are older than this result.
        markOwnAction([seat.i]);
        update((d) => {
          d.pending.delete(seat.i);
          d.mine.add(seat.i);
        });
        announce(t('announce.selected', { seat: seatName(seat) }));
        void refreshCart();
      } catch (err) {
        if (
          watchedSeat.current?.id === seat.i &&
          ['SEAT_LOCKED', 'SEAT_UNAVAILABLE'].includes(errorCode(err) ?? '')
        ) {
          // Announced below with the error; avoid a second "now not available" message.
          watchedSeat.current.unavailable = true;
        }
        announce(t('announce.failed', { seat: seatName(seat), error: errorMessage(tErr, err) }));
        update((d) => {
          d.pending.delete(seat.i);
          if (errorCode(err) === 'SEAT_LOCKED') d.locked.add(seat.i);
          if (errorCode(err) === 'SEAT_UNAVAILABLE') d.taken.add(seat.i);
        });
        showError(err);
        if (errorCode(err) === 'PASS_REQUIRED') onPassLost();
      }
    },
    [
      announce,
      config.manualSeatSelectionEnabled,
      eventId,
      isSeatUnavailable,
      markOwnAction,
      onPassLost,
      refreshCart,
      seatName,
      showError,
      t,
      tErr,
      update,
    ],
  );

  const setGa = useCallback(
    async (sectionId: string, quantity: number) => {
      setBusy(true);
      setViolation(null);
      try {
        const result = await apiFetch<{ held: number; remaining: number }>(
          `/api/events/${eventId}/general-admission`,
          {
            method: 'PUT',
            json: { sectionId, quantity },
          },
        );
        update((d) => {
          d.gaMine[sectionId] = result.held;
          d.ga[sectionId] = result.remaining;
        });
        void refreshCart();
      } catch (err) {
        showError(err);
      } finally {
        setBusy(false);
      }
    },
    [eventId, refreshCart, showError, update],
  );

  const [bestCategory, setBestCategory] = useState<string>('');
  const [bestQuantity, setBestQuantity] = useState(2);
  const requestBest = useCallback(async () => {
    if (!bestCategory) return;
    setBusy(true);
    try {
      const result = await apiFetch<{ seatIds: string[]; arrangement: BestAvailableArrangement }>(
        `/api/events/${eventId}/best-available`,
        {
          method: 'POST',
          json: { categoryId: bestCategory, quantity: bestQuantity },
        },
      );
      markOwnAction(result.seatIds);
      update((d) => {
        for (const id of result.seatIds) {
          d.mine.add(id);
          d.locked.delete(id);
        }
      });
      // Found seats are shown in the normal "your selection" style – the red highlight is
      // reserved for rule violations (orphan / companion seat).
      setViolation(null);
      if (result.arrangement === 'ROW') {
        toast.success(t('bestAvailable.found', { count: result.seatIds.length }));
      } else {
        // Not side by side: still selected, but tell the customer.
        toast.info(
          t(`bestAvailable.notTogether.${result.arrangement}`, { count: result.seatIds.length }),
          {
            duration: 10_000,
          },
        );
      }
      void refreshCart();
    } catch (err) {
      showError(err);
      if (errorCode(err) === 'PASS_REQUIRED') onPassLost();
    } finally {
      setBusy(false);
    }
  }, [
    bestCategory,
    bestQuantity,
    eventId,
    markOwnAction,
    onPassLost,
    refreshCart,
    showError,
    t,
    update,
  ]);

  const continueToCart = useCallback(async () => {
    setBusy(true);
    try {
      const check = await apiFetch<{
        ok: boolean;
        orphanSeatIds: string[];
        companionSeatIds: string[];
        companionOwnerCheckSeatIds: string[];
      }>(`/api/events/${eventId}/selection`, {
        method: 'POST',
      });
      if (!check.ok) {
        // Persistent inline alert next to "Continue" (not a toast): names the seats and offers to
        // move focus to them.
        setViolation({ orphan: check.orphanSeatIds, companion: check.companionSeatIds });
        return;
      }
      if (check.companionOwnerCheckSeatIds.length > 0) {
        // Wheelchair space already sold: allowed, but only for the same customer (checkout).
        toast.info(t('companionOwnerCheck'), { duration: 15_000 });
      }
      router.push('/cart');
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  }, [eventId, router, showError, t]);

  /** Seats of the current rule violation in plan order, named ("Stalls, row C, seat 5"). */
  const violationSeats = useCallback(
    (ids: string[]) =>
      ids
        .map((id) => lookups?.seats.get(id))
        .filter((s): s is PublicSeat => !!s)
        .sort((a, b) =>
          `${a.s}|${a.r}|${(a.p ?? 0).toString().padStart(6, '0')}`.localeCompare(
            `${b.s}|${b.r}|${(b.p ?? 0).toString().padStart(6, '0')}`,
          ),
        ),
    [lookups],
  );

  /** "Show seats": focus the first seat that breaks the rule (plan or list view). */
  const showRuleSeats = useCallback(() => {
    if (!violation) return;
    const first = violationSeats([...violation.orphan, ...violation.companion])[0];
    if (!first) return;
    if (view === 'list') {
      const el = document.querySelector<HTMLElement>(`[data-seat-list="${first.i}"]`);
      const group = el?.closest('details');
      if (group && !group.open) group.open = true;
      el?.focus();
      el?.scrollIntoView({ block: 'nearest' });
    } else {
      setFocusRequest((prev) => ({ seatId: first.i, n: (prev?.n ?? 0) + 1 }));
    }
  }, [view, violation, violationSeats]);

  // Admission from the waiting room: focus the seat selection heading once it is rendered.
  const headingFocused = useRef(false);
  useEffect(() => {
    // Only the heading of the loaded view: the loading placeholder's heading is replaced (focus
    // would drop to <body>).
    if (!focusHeading || headingFocused.current || !map || !headingRef.current) return;
    headingFocused.current = true;
    headingRef.current.focus();
  }, [focusHeading, map]);

  // After removing a selection item keep keyboard focus in the list (next / previous remove
  // button, or the selection heading once it is empty).
  useEffect(() => {
    const key = focusAfterRemove.current;
    if (!key) return;
    focusAfterRemove.current = null;
    const target =
      key === 'heading'
        ? selectionHeadingRef.current
        : document.querySelector<HTMLElement>(`[data-remove-key="${key}"]`);
    (target ?? selectionHeadingRef.current)?.focus();
  }, [selectedSeats, inv.gaMine]);

  /** Remembers where focus goes after the item `key` is removed from the selection list. */
  const rememberFocusAfterRemove = (key: string) => {
    const keys = [
      ...selectedSeats.map((s) => s.i),
      ...Object.entries(inv.gaMine)
        .filter(([, n]) => n > 0)
        .map(([id]) => `ga:${id}`),
    ];
    const index = keys.indexOf(key);
    focusAfterRemove.current = keys[index + 1] ?? keys[index - 1] ?? 'heading';
  };

  const heading = (
    <h2 ref={headingRef} tabIndex={-1} className="sr-only" id={`seat-selection-heading-${eventId}`}>
      {config.admission ? t('heading.admission') : t('heading.seats')}
    </h2>
  );

  const ruleAlert = violation && (
    <Alert variant="destructive" role="alert" data-testid="seat-rule-alert">
      <TriangleAlert className="size-4" aria-hidden />
      <AlertTitle className="line-clamp-none">{t('rule.title')}</AlertTitle>
      <AlertDescription className="space-y-2">
        {violation.orphan.length > 0 && (
          <p>
            {t('orphanRule')}{' '}
            {t('rule.orphanSeats', {
              seats: violationSeats(violation.orphan).map(seatName).join('; '),
            })}
          </p>
        )}
        {violation.companion.length > 0 && (
          <p>
            {t('companionRule')}{' '}
            {t('rule.companionSeats', {
              seats: violationSeats(violation.companion).map(seatName).join('; '),
            })}
          </p>
        )}
        <Button
          type="button"
          size="sm"
          variant="outline"
          data-testid="seat-rule-show"
          onClick={showRuleSeats}
        >
          {t('rule.show')}
        </Button>
      </AlertDescription>
    </Alert>
  );

  // ── Render ───────────────────────────────────────────────────────────────
  if (!map || !lookups) {
    if (loadFailed) {
      return (
        <div className="mx-auto max-w-xl space-y-3 py-8">
          {heading}
          <Alert variant="destructive" role="alert">
            <AlertTitle>{tLoad('failed')}</AlertTitle>
            <AlertDescription>{tLoad('retrying')}</AlertDescription>
          </Alert>
          <Button variant="outline" onClick={() => setLoadNonce((n) => n + 1)}>
            {tLoad('retry')}
          </Button>
        </div>
      );
    }
    return (
      <>
        {heading}
        <div
          role="status"
          className={cn(
            'flex items-center justify-center text-muted-foreground',
            config.admission ? 'h-48' : SEAT_PLAN_PLACEHOLDER_CLASS,
          )}
        >
          <Loader2 className="mr-2 size-4 animate-spin" /> {t('loading')}
        </div>
      </>
    );
  }

  const standingSections = map.sections.filter((s) => s.type === 'STANDING' && s.priceCategoryId);
  const activeGa = activeSection ? lookups.sections.get(activeSection) : undefined;
  const seatedCategories = map.categories.filter((c) => map.seats.some((s) => s.c === c.id));
  // Best-available is offered per category (the operator may switch it off, e.g. wheelchair places).
  const bestCategories = seatedCategories.filter((c) => c.bestAvailable);
  const admission = config.admission === true;

  return (
    <div
      className={cn(
        'grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px]',
        // Room for the sticky bar on phones.
        selectionCount > 0 && 'max-lg:pb-20',
      )}
    >
      <div className="space-y-3" data-realtime={realtimeJoined ? 'connected' : 'connecting'}>
        {heading}
        <MaintenanceNotice />
        {connectionLost && !isRealtimeMaintenance() && (
          <Alert role="status">
            <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
              {tLoad('liveLost')}
              <Button size="sm" variant="outline" onClick={() => window.location.reload()}>
                {tLoad('reload')}
              </Button>
            </AlertDescription>
          </Alert>
        )}
        <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
          {announcement.text}
          {announcement.n % 2 === 0 ? '' : '\u00a0'}
        </div>
        {admission && (
          <AdmissionTicketList
            map={map}
            remaining={inv.ga}
            mine={inv.gaMine}
            busy={busy}
            maxPerRow={Math.min(
              config.maxTicketsPerOrder ?? GA_MAX_PER_REQUEST,
              GA_MAX_PER_REQUEST,
            )}
            priceLabel={priceRangeLabel}
            onChange={(sectionId, quantity) => void setGa(sectionId, quantity)}
          />
        )}
        {!admission && (
          <>
            <div className="flex flex-wrap justify-end gap-2">
              {map.view3d && (
                <Button
                  variant="outline"
                  size="sm"
                  data-testid="seat-view3d-hall"
                  onClick={() => setView3d({ seatId: null })}
                >
                  <Box /> {tView('hallButton')}
                </Button>
              )}
              <Button
                ref={viewToggleRef}
                variant="outline"
                size="sm"
                data-testid="seat-view-toggle"
                onClick={() => setView((v) => (v === 'plan' ? 'list' : 'plan'))}
              >
                {view === 'plan' ? <List /> : <MapIcon />}
                {view === 'plan' ? t('view.toList') : t('view.toPlan')}
              </Button>
            </div>
            {view === 'list' && (
              <SeatList
                map={map}
                status={status}
                statusVersion={statusVersion}
                seatLabel={seatLabel}
                highlighted={highlighted}
                onToggle={(seat) => void toggleSeat(seat)}
                onSectionClick={setActiveSection}
                gaRemaining={inv.ga}
                standingEnabled
              />
            )}
            {/* Stays mounted while the list is shown (the legend swatches use the plan's symbols). */}
            <div className={view === 'list' ? 'hidden' : undefined}>
              <SeatChart
                map={map}
                colors={colors}
                status={status}
                statusVersion={statusVersion}
                gaRemaining={inv.ga}
                gaMine={inv.gaMine}
                highlighted={highlighted}
                focusRequest={focusRequest}
                interactive={config.manualSeatSelectionEnabled || standingSections.length > 0}
                onSeatClick={toggleSeat}
                onSectionClick={setActiveSection}
                seatTitle={seatTitle}
                seatLabel={seatLabel}
                keyboardHelp={tChart('keyboardHelp')}
                standingLabel={standingLabel}
                onUnavailableSeat={(seat) => void toggleSeat(seat)}
                onFocusSeat={handleFocusSeat}
                onSeatInfo={(seat) =>
                  setSeatInfo((prev) => ({ id: seat.i, n: (prev?.n ?? 0) + 1 }))
                }
                onEscape={() => viewToggleRef.current?.focus()}
              />
            </div>
            {seatInfo &&
              (() => {
                const seat = lookups.seats.get(seatInfo.id);
                if (!seat) return null;
                const availability: SeatAvailability = inv.mine.has(seat.i)
                  ? 'selected'
                  : isSeatUnavailable(seat)
                    ? 'unavailable'
                    : 'available';
                return (
                  <p
                    role="status"
                    data-testid="seat-info"
                    className="rounded-md border bg-muted/50 px-3 py-2 text-sm lg:hidden"
                  >
                    {seatTitle(seat)} · {t(`state.${availability}`)}
                    {map.view3d && seat.c && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="ml-2"
                        data-testid="seat-info-view3d"
                        onClick={() => setView3d({ seatId: seat.i })}
                      >
                        <Eye /> {tView('seatButton')}
                      </Button>
                    )}
                  </p>
                );
              })()}
            <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
              {map.categories.map((c) => {
                const seated = map.seats.some((seat) => seat.c === c.id);
                return (
                  <span key={c.id} className="flex items-center gap-1.5">
                    {seated || !map.sections.some((sec) => sec.priceCategoryId === c.id) ? (
                      <SeatSwatch map={map} colors={colors} kind="free" categoryId={c.id} />
                    ) : (
                      <StandingSwatch color={c.color} />
                    )}
                    {c.name} ·{' '}
                    {t('from', {
                      price: money(lookups.priceRange.get(c.id)?.min ?? c.basePrice, map.currency),
                    })}
                  </span>
                );
              })}
              <SeatStateLegend map={map} colors={colors} />
            </div>
          </>
        )}
      </div>

      <aside className="space-y-4">
        {!admission && config.bestAvailableEnabled && bestCategories.length > 0 && (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle as="h3" className="flex items-center gap-2 text-base">
                <Sparkles className="size-4" aria-hidden /> {t('bestAvailable.title')}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-1.5">
                <Label id="best-available-category-label" htmlFor="best-available-category">
                  {t('bestAvailable.category')}
                </Label>
                <Select value={bestCategory} onValueChange={setBestCategory}>
                  <SelectTrigger
                    id="best-available-category"
                    aria-label={`${t('bestAvailable.category')}: ${
                      bestCategories.find((c) => c.id === bestCategory)
                        ? `${bestCategories.find((c) => c.id === bestCategory)!.name} · ${priceRangeLabel(bestCategory)}`
                        : t('bestAvailable.choose')
                    }`}
                    className="w-full"
                  >
                    <SelectValue placeholder={t('bestAvailable.choose')} />
                  </SelectTrigger>
                  <SelectContent>
                    {bestCategories.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name} · {priceRangeLabel(c.id)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <QuantityStepper
                label={t('bestAvailable.quantity')}
                value={bestQuantity}
                min={1}
                max={Math.min(
                  config.maxTicketsPerOrder ?? MAX_SEATS_PER_REQUEST,
                  MAX_SEATS_PER_REQUEST,
                )}
                onChange={setBestQuantity}
              />
              <Button
                className="w-full"
                disabled={!bestCategories.some((c) => c.id === bestCategory) || busy}
                onClick={requestBest}
              >
                {t('bestAvailable.submit')}
              </Button>
            </CardContent>
          </Card>
        )}

        {!admission && activeGa && activeGa.priceCategoryId && (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle as="h3" className="flex items-center justify-between text-base">
                {activeGa.name}
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={t('close')}
                  onClick={() => setActiveSection(null)}
                >
                  <X />
                </Button>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm text-muted-foreground">
                {t('standing.remaining', { count: inv.ga[activeGa.id] ?? 0 })} ·{' '}
                {t('from', {
                  price: money(
                    lookups.priceRange.get(activeGa.priceCategoryId)?.min ?? 0,
                    map.currency,
                  ),
                })}
              </p>
              <QuantityStepper
                label={t('standing.quantity')}
                value={inv.gaMine[activeGa.id] ?? 0}
                min={0}
                max={Math.min(
                  config.maxTicketsPerOrder ?? GA_MAX_PER_REQUEST,
                  GA_MAX_PER_REQUEST,
                  (inv.ga[activeGa.id] ?? 0) + (inv.gaMine[activeGa.id] ?? 0),
                )}
                disabled={busy}
                onChange={(q) => void setGa(activeGa.id, q)}
              />
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader className="pb-3">
            <CardTitle
              as="h3"
              ref={selectionHeadingRef}
              tabIndex={-1}
              className="flex items-center justify-between text-base outline-hidden"
            >
              {t('yourSelection')}
              <Badge variant="secondary">
                {config.maxTicketsPerOrder === null
                  ? t('countUnlimited', { count: selectionCount })
                  : t('count', { count: selectionCount, max: config.maxTicketsPerOrder })}
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {selectionCount === 0 && (
              <p className="text-sm text-muted-foreground">
                {admission
                  ? t('admission.empty')
                  : config.manualSeatSelectionEnabled
                    ? t('emptyManual')
                    : t('emptyBest')}
              </p>
            )}
            <ul className="space-y-2 text-sm">
              {selectedSeats.map((seat) => {
                const section = lookups.sections.get(seat.s);
                const row = seat.r ? lookups.rows.get(seat.r) : undefined;
                const category = seat.c ? lookups.categories.get(seat.c) : undefined;
                const price = defaultPrice(seat.c, seat.f);
                const seatLabel = [
                  section?.showLabelOnTicket ? section.ticketLabel : null,
                  row ? t('row', { label: row.label }) : null,
                  t('seat', { label: seat.l }),
                  (seat.f & (SEAT_FLAG.WHEELCHAIR | SEAT_FLAG.COMPANION)) !== 0
                    ? (seat.f & SEAT_FLAG.WHEELCHAIR) !== 0
                      ? t('seatType.wheelchair')
                      : t('seatType.companion')
                    : null,
                ]
                  .filter(Boolean)
                  .join(' · ');
                const conflict = highlighted.has(seat.i);
                return (
                  <li key={seat.i} className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className="inline-block size-2.5 rounded-full"
                        style={{ background: category?.color }}
                      />
                      {seatLabel}
                      {conflict && (
                        <span className="flex items-center gap-1 text-xs font-medium text-destructive">
                          <TriangleAlert className="size-3.5" aria-hidden />
                          {t('rule.conflict')}
                        </span>
                      )}
                    </span>
                    <span className="flex shrink-0 items-center gap-1">
                      {price !== null && (
                        <span className="tabular-nums text-muted-foreground">
                          {money(price, map.currency)}
                        </span>
                      )}
                      {map.view3d && (
                        <Button
                          size="icon"
                          variant="ghost"
                          data-testid="seat-view3d-open"
                          aria-label={tView('seatAria', { item: seatLabel })}
                          title={tView('seatButton')}
                          onClick={() => setView3d({ seatId: seat.i })}
                        >
                          <Eye className="size-4" aria-hidden />
                        </Button>
                      )}
                      <Button
                        size="icon"
                        variant="ghost"
                        data-remove-key={seat.i}
                        aria-label={t('removeItem', { item: seatLabel })}
                        onClick={() => {
                          rememberFocusAfterRemove(seat.i);
                          void toggleSeat(seat);
                        }}
                      >
                        <X className="size-4" aria-hidden />
                      </Button>
                    </span>
                  </li>
                );
              })}
              {Object.entries(inv.gaMine)
                .filter(([, n]) => n > 0)
                .map(([sectionId, n]) => (
                  <li key={sectionId} className="flex items-center justify-between gap-2">
                    <span>
                      {lookups.sections.get(sectionId)?.name} × {n}
                    </span>
                    <span className="flex shrink-0 items-center gap-1">
                      {(() => {
                        const unit = defaultPrice(
                          lookups.sections.get(sectionId)?.priceCategoryId ?? null,
                          null,
                        );
                        return unit !== null ? (
                          <span className="tabular-nums text-muted-foreground">
                            {money(unit * n, map.currency)}
                          </span>
                        ) : null;
                      })()}
                      <Button
                        size="icon"
                        variant="ghost"
                        data-remove-key={`ga:${sectionId}`}
                        aria-label={t('removeItem', {
                          item: `${lookups.sections.get(sectionId)?.name ?? ''} × ${n}`,
                        })}
                        onClick={() => {
                          rememberFocusAfterRemove(`ga:${sectionId}`);
                          void setGa(sectionId, 0);
                        }}
                      >
                        <X className="size-4" aria-hidden />
                      </Button>
                    </span>
                  </li>
                ))}
            </ul>
            {config.orphanSeatRuleEnabled && selectedSeats.length > 0 && (
              <p className="text-xs text-muted-foreground">{t('orphanHint')}</p>
            )}
            {selectionCount > 0 && (
              <div className="flex items-center justify-between border-t pt-3 text-sm font-medium">
                <span>{tPrice('subtotal')}</span>
                <span className="tabular-nums" data-testid="selection-subtotal">
                  {money(selectionTotal, map.currency)}
                </span>
              </div>
            )}
            {ruleAlert}
            <Button
              className="w-full"
              disabled={selectionCount === 0 || busy}
              onClick={continueToCart}
            >
              {t('continue')}
            </Button>
            <ReservationInlineNotice />
            <p className="text-xs text-muted-foreground">{t('tariffHint')}</p>
          </CardContent>
        </Card>
      </aside>

      {map.view3d && (
        <SeatViewDialog
          map={map}
          colors={colors}
          status={status}
          statusVersion={statusVersion}
          open={view3d !== null}
          onOpenChange={(open) => {
            if (!open) setView3d(null);
          }}
          seatId={view3d?.seatId ?? null}
          seatTitle={(id) => {
            const seat = lookups.seats.get(id);
            return seat ? seatTitle(seat) : '';
          }}
        />
      )}

      {selectionCount > 0 && (
        <div
          data-testid="selection-bar"
          className="fixed inset-x-0 bottom-0 z-20 flex items-center justify-between gap-3 border-t bg-background/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-2px_8px_rgba(0,0,0,0.08)] backdrop-blur lg:hidden"
        >
          {violation ? (
            // The aside above carries the (single) live alert; the bar only repeats it briefly.
            <p className="flex min-w-0 items-center gap-1.5 text-sm font-medium text-destructive">
              <TriangleAlert className="size-4 shrink-0" aria-hidden />
              {t('rule.short')}
            </p>
          ) : (
            <p className="min-w-0 text-sm font-medium">
              {tPrice('bar', { count: selectionCount })} ·{' '}
              <span className="tabular-nums">{money(selectionTotal, map.currency)}</span>
            </p>
          )}
          {violation ? (
            <Button variant="outline" onClick={showRuleSeats}>
              {t('rule.show')}
            </Button>
          ) : (
            <Button disabled={busy} onClick={continueToCart}>
              {t('continue')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function QuantityStepper({
  label,
  value,
  min,
  max,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  disabled?: boolean;
  onChange: (value: number) => void;
}) {
  const t = useTranslations('shop.selection');
  return (
    <div className="flex items-center justify-between">
      <Label>{label}</Label>
      <div className="flex items-center gap-2">
        <Button
          size="icon"
          variant="outline"
          aria-label={t('decrease')}
          disabled={disabled || value <= min}
          onClick={() => onChange(value - 1)}
        >
          <Minus />
        </Button>
        <span className="w-6 text-center tabular-nums" aria-live="polite">
          {value}
        </span>
        <Button
          size="icon"
          variant="outline"
          aria-label={t('increase')}
          disabled={disabled || value >= max}
          onClick={() => onChange(value + 1)}
        >
          <Plus />
        </Button>
      </div>
    </div>
  );
}
