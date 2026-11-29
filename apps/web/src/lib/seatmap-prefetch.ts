'use client';

import type { PublicSeatMap } from '@tix/shared';
import { apiFetch } from '@/lib/api';

/**
 * Seat map request started early: the event shop fires it together with `POST /enter` when the
 * event has no waiting room, so the plan does not wait for the admission decision plus the seat
 * selection code. The seat selection takes it over once (fresh results only).
 */

/** A prefetched plan older than this is not used (prices may have changed meanwhile). */
const MAX_AGE_MS = 30_000;

const pending = new Map<string, { at: number; promise: Promise<PublicSeatMap> }>();

export const seatMapUrl = (eventId: string, locale: string) =>
  `/api/events/${eventId}/seatmap?locale=${encodeURIComponent(locale)}`;

/** `no-cache`: the browser revalidates with the plan's ETag (a cheap 304 when unchanged). */
export const fetchSeatMap = (eventId: string, locale: string) =>
  apiFetch<PublicSeatMap>(seatMapUrl(eventId, locale), { cache: 'no-cache' });

export function prefetchSeatMap(eventId: string, locale: string): void {
  const url = seatMapUrl(eventId, locale);
  if (pending.has(url)) return;
  const promise = fetchSeatMap(eventId, locale);
  // Failures surface when the seat selection takes the promise (and retries normally).
  promise.catch(() => undefined);
  pending.set(url, { at: Date.now(), promise });
}

/** The prefetched plan request (once), or null. */
export function takePrefetchedSeatMap(
  eventId: string,
  locale: string,
): Promise<PublicSeatMap> | null {
  const url = seatMapUrl(eventId, locale);
  const entry = pending.get(url);
  pending.delete(url);
  return entry && Date.now() - entry.at <= MAX_AGE_MS ? entry.promise : null;
}
