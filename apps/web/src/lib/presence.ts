'use client';

import { emitRealtime, onConnectionChange } from '@/lib/realtime';
import { holdSocketPresence } from '@/lib/presence-state';

export { HTTP_BEAT_MS, socketPresenceActive } from '@/lib/presence-state';

/** Heartbeat of shoppers on pages WITH a realtime socket (event page): ~15 s. */
export const SOCKET_BEAT_MS = 15_000;

/**
 * Reports "this visitor is shopping event `eventId`" over the realtime socket: right away, after
 * every reconnect and every `SOCKET_BEAT_MS` while the tab is visible. Closing the socket
 * removes the visitor on the server. Returns the stop function.
 */
export function startSocketPresence(eventId: string): () => void {
  const release = holdSocketPresence();
  const beat = () => {
    if (document.visibilityState === 'visible') emitRealtime('presence:beat', eventId);
  };
  const timer = setInterval(beat, SOCKET_BEAT_MS);
  const offConnection = onConnectionChange((connected) => connected && beat());
  document.addEventListener('visibilitychange', beat);
  beat();
  return () => {
    release();
    clearInterval(timer);
    offConnection();
    document.removeEventListener('visibilitychange', beat);
  };
}
