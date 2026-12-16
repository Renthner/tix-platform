'use client';

import { useSyncExternalStore } from 'react';

/**
 * Per-browser switch for the editor's single-character shortcuts (tool letters, F, +/−), WCAG
 * 2.1.4: speech-input users can turn them off. Stored in localStorage (a UI preference, no
 * personal data); on by default.
 */
const STORAGE_KEY = 'tix.seatEditor.singleKeyShortcuts';
const listeners = new Set<() => void>();

export function singleKeyShortcutsEnabled(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setSingleKeyShortcutsEnabled(enabled: boolean) {
  try {
    window.localStorage.setItem(STORAGE_KEY, enabled ? 'on' : 'off');
  } catch {
    // Storage blocked: the switch still applies until the page is reloaded.
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => e.key === STORAGE_KEY && listener();
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

export function useSingleKeyShortcuts(): boolean {
  return useSyncExternalStore(subscribe, singleKeyShortcutsEnabled, () => true);
}
