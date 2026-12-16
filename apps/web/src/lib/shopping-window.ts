'use client';

import { useSyncExternalStore } from 'react';

/**
 * Shopping window of the event shop that is open on this page (the queue pass of a waiting-room
 * event): set by EventShop while its pass is a real time limit, read by the reservation notices.
 * Only one event shop is mounted per page.
 */
export interface ShoppingWindow {
  eventId: string;
  expiresAt: number;
}

let current: ShoppingWindow | null = null;
const listeners = new Set<() => void>();

export function setShoppingWindow(next: ShoppingWindow | null): void {
  if (current?.eventId === next?.eventId && current?.expiresAt === next?.expiresAt) return;
  current = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useShoppingWindow(): ShoppingWindow | null {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
}
