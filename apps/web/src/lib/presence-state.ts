'use client';

/*
 * Presence bookkeeping without the realtime client: the HTTP beacon of every shop page imports
 * this module only, so pages without a live seat plan never load socket.io-client.
 */

/** Heartbeat of shop pages without a socket (cart, checkout): ~20 s, visible tabs only. */
export const HTTP_BEAT_MS = 20_000;

let socketPresence = 0;

/** True while a page reports presence through the socket (then the HTTP beacon stays quiet). */
export const socketPresenceActive = () => socketPresence > 0;

/** Counts a page that reports presence through the socket; returns the release function. */
export function holdSocketPresence(): () => void {
  socketPresence += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    socketPresence -= 1;
  };
}
