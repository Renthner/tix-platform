'use client';

import { observeEpoch, shouldRunFullResync, spreadDelayMs } from '@tix/shared';
import { retryDelayMs } from '@/lib/retry';
// Type only: the client library is loaded on the first connect (only pages with live data need it).
import type { Socket } from 'socket.io-client';

/**
 * One Socket.io connection per browser tab, shared by all components. Subscriptions are
 * re-sent after every reconnect; listeners can be added/removed independently.
 *
 * Maintenance (backup restore): the gateway sends `maintenance:start` and closes the sockets (or
 * refuses the handshake with "maintenance"). The client then stops reconnecting, polls
 * `/api/maintenance` and reconnects once it is over. Every (re)connect after an interruption
 * fires the resync listeners: deltas were missed, so state must be refetched in full.
 *
 * Back/forward cache: the socket is closed on `pagehide` (an open connection keeps a page out of
 * the bfcache) and reopened when the page is restored; that reconnect runs the resync as well.
 */

type Listener = (payload: unknown) => void;

interface RealtimeState {
  socket: Socket | null;
  connecting: Promise<Socket> | null;
  rooms: Map<string, number>;
  listeners: Map<string, Set<Listener>>;
  statusListeners: Set<(connected: boolean) => void>;
  resyncListeners: Set<(info: ResyncInfo) => void>;
  /** Rooms the gateway acknowledged for the current connection. */
  joined: Set<string>;
  joinedListeners: Set<() => void>;
  maintenanceListeners: Set<(active: boolean) => void>;
  maintenance: boolean;
  maintenanceTimer: ReturnType<typeof setTimeout> | null;
  /** The connection was interrupted since the last successful (re)subscription. */
  needsResync: boolean;
  /** A maintenance interrupted the connection: the seat map itself may have changed (restore). */
  needsFullResync: boolean;
  /** Last epoch the gateway announced (null until the first announcement). */
  epoch: string | null;
  lastFullResyncAt: number | null;
  /** The socket was closed because the page went into the back/forward cache. */
  pausedForBfcache: boolean;
}

/** `full`: after maintenance (reload everything); otherwise availability is enough. */
export interface ResyncInfo {
  full: boolean;
}

const state: RealtimeState = {
  socket: null,
  connecting: null,
  rooms: new Map(),
  listeners: new Map(),
  statusListeners: new Set(),
  resyncListeners: new Set(),
  joined: new Set(),
  joinedListeners: new Set(),
  maintenanceListeners: new Set(),
  maintenance: false,
  maintenanceTimer: null,
  needsResync: false,
  needsFullResync: false,
  epoch: null,
  lastFullResyncAt: null,
  pausedForBfcache: false,
};

const MAINTENANCE_POLL_MS = 4_000;
const MAINTENANCE_RECONNECT_SPREAD_MS = 15_000;

function setMaintenance(active: boolean): void {
  if (state.maintenance === active) return;
  state.maintenance = active;
  for (const l of state.maintenanceListeners) l(active);
}

async function maintenanceOver(): Promise<boolean> {
  try {
    const response = await fetch('/api/maintenance', { cache: 'no-store' });
    if (!response.ok) return false;
    return (await response.json()).active === false;
  } catch {
    return false;
  }
}

const hasConsumers = () =>
  state.rooms.size > 0 || state.maintenanceListeners.size > 0 || state.resyncListeners.size > 0;

/** Maintenance poll: random first offset and jitter, so thousands of clients do not poll in step. */
function scheduleMaintenancePoll(delay: number): void {
  if (state.maintenanceTimer) return;
  state.maintenanceTimer = setTimeout(() => {
    state.maintenanceTimer = null;
    // Nobody is listening any more (page left): stop; a new consumer restarts the poll.
    if (!hasConsumers()) return;
    void maintenanceOver().then((over) => {
      if (!state.maintenance) return;
      if (!over) {
        scheduleMaintenancePoll(MAINTENANCE_POLL_MS + Math.random() * 1_000);
        return;
      }
      setMaintenance(false);
      // Spread the reconnects of everybody who was connected over a window of 15 s.
      setTimeout(() => state.socket?.connect(), spreadDelayMs(MAINTENANCE_RECONNECT_SPREAD_MS));
    });
  }, delay);
}

/** Gateway announced / refused with maintenance: wait until it is over, then reconnect. */
function enterMaintenance(): void {
  state.needsResync = true;
  state.needsFullResync = true;
  setMaintenance(true);
  state.socket?.disconnect();
  scheduleMaintenancePoll(Math.random() * MAINTENANCE_POLL_MS);
}

/** A consumer appeared while maintenance lasts and the poll had stopped. */
function resumeMaintenancePoll(): void {
  if (state.maintenance) scheduleMaintenancePoll(Math.random() * MAINTENANCE_POLL_MS);
}

async function fetchToken(): Promise<{ token: string; url: string | null }> {
  const response = await fetch('/api/session/realtime-token', {
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (!response.ok) throw new Error('realtime token unavailable');
  return (await response.json()) as { token: string; url: string | null };
}

/** Emits `<kind>:subscribe`; the gateway's acknowledgement marks the room as joined. */
function joinRoom(socket: Socket, room: string): void {
  const [kind, eventId] = room.split(':');
  socket.emit(`${kind}:subscribe`, eventId, () => {
    if (!state.rooms.has(room) || state.socket !== socket) return;
    state.joined.add(room);
    for (const l of state.joinedListeners) l();
  });
}

/** Closes the socket while the page sits in the back/forward cache, reopens it on restore. */
function watchBfcache(socket: Socket): void {
  window.addEventListener('pagehide', (e) => {
    if (!e.persisted || state.socket !== socket || !socket.active) return;
    state.pausedForBfcache = true;
    // The `disconnect` handler marks the state for a resync.
    socket.disconnect();
  });
  window.addEventListener('pageshow', (e) => {
    if (!e.persisted || !state.pausedForBfcache || state.socket !== socket) return;
    state.pausedForBfcache = false;
    if (state.maintenance) resumeMaintenancePoll();
    else socket.connect();
  });
}

let connectFailures = 0;
let connectRetryTimer: ReturnType<typeof setTimeout> | null = null;

function connect(): Promise<Socket> {
  if (state.socket) return Promise.resolve(state.socket);
  if (!state.connecting) {
    const attempt = Promise.all([fetchToken(), import('socket.io-client')]).then(
      ([{ token, url }, { io }]) => connectWith(io, token, url),
    );
    state.connecting = attempt;
    // Token endpoint refused (rate limit, 503) or the client chunk failed to load: never keep the
    // rejected promise – report "disconnected" (the shop shows its notice) and retry with backoff.
    attempt.then(
      () => {
        connectFailures = 0;
      },
      () => {
        if (state.connecting === attempt) state.connecting = null;
        // Whatever happens until the socket exists is missed: resync once it connects.
        state.needsResync = true;
        for (const l of state.statusListeners) l(false);
        if (connectRetryTimer) return;
        connectRetryTimer = setTimeout(() => {
          connectRetryTimer = null;
          const listening = [...state.listeners.values()].some((set) => set.size > 0);
          if (hasConsumers() || listening) connect().catch(() => undefined);
        }, retryDelayMs(connectFailures++));
      },
    );
  }
  return state.connecting;
}

function connectWith(
  io: typeof import('socket.io-client').io,
  token: string,
  url: string | null,
): Socket {
  // The token fetched above serves the first handshake; every later (re)connect attempt
  // fetches a fresh one (it may have expired meanwhile).
  let initialToken: string | null = token;
  const socket = io(url ?? undefined, {
    path: '/socket.io',
    transports: ['websocket', 'polling'],
    withCredentials: true,
    auth: (cb) => {
      if (initialToken) {
        cb({ token: initialToken });
        initialToken = null;
        return;
      }
      fetchToken()
        .then((t) => cb({ token: t.token }))
        .catch(() => cb({ token }));
    },
    reconnectionDelay: 1_000,
    reconnectionDelayMax: 10_000,
    randomizationFactor: 0.5,
  });
  socket.on('connect', () => {
    state.joined.clear();
    for (const room of state.rooms.keys()) joinRoom(socket, room);
    for (const l of state.statusListeners) l(true);
    if (state.needsResync) {
      const info: ResyncInfo = { full: state.needsFullResync };
      state.needsResync = false;
      state.needsFullResync = false;
      if (info.full) state.lastFullResyncAt = Date.now();
      for (const l of state.resyncListeners) l(info);
    }
  });
  // The seat state behind the gateway was replaced (restore): drop everything we show, also when
  // this tab never noticed the maintenance (sleeping device, long outage).
  socket.on('realtime:epoch', (payload: unknown) => {
    const seen = observeEpoch(state.epoch, (payload as { epoch?: unknown } | null)?.epoch);
    if (!seen) return;
    state.epoch = seen.known;
    if (!seen.changed || !shouldRunFullResync(Date.now(), state.lastFullResyncAt)) return;
    state.lastFullResyncAt = Date.now();
    for (const l of state.resyncListeners) l({ full: true });
  });
  socket.on('disconnect', (reason) => {
    state.needsResync = true;
    state.joined.clear();
    for (const l of state.joinedListeners) l();
    // Closed on purpose for the back/forward cache: no "connection lost" notice.
    if (!state.pausedForBfcache) for (const l of state.statusListeners) l(false);
    // The server closed the socket (no automatic retry): reconnect unless it is maintenance.
    if (reason === 'io server disconnect' && !state.maintenance) {
      setTimeout(
        () => {
          if (!state.maintenance) socket.connect();
        },
        1_000 + spreadDelayMs(2_000),
      );
    }
  });
  socket.on('maintenance:start', enterMaintenance);
  socket.on('connect_error', (err) => {
    // A refused extra connection of the same session needs no resync (nothing was missed).
    if (err.message !== 'too_many_connections') state.needsResync = true;
    if (err.message === 'maintenance') enterMaintenance();
    else for (const l of state.statusListeners) l(false);
  });
  for (const name of ['seats:delta', 'queue:update', 'session:message']) {
    socket.on(name, (payload: unknown) => {
      for (const l of state.listeners.get(name) ?? []) l(payload);
    });
  }
  watchBfcache(socket);
  state.socket = socket;
  return socket;
}

/** Subscribes to `seats:<eventId>` or `queue:<eventId>`; returns an unsubscribe function. */
export function subscribeRoom(kind: 'seats' | 'queue', eventId: string): () => void {
  const room = `${kind}:${eventId}`;
  state.rooms.set(room, (state.rooms.get(room) ?? 0) + 1);
  resumeMaintenancePoll();
  connect()
    .then((socket) => {
      if (socket.connected) joinRoom(socket, room);
    })
    // Retried inside connect(); the room is joined on the eventual `connect`.
    .catch(() => undefined);
  return () => {
    const count = (state.rooms.get(room) ?? 1) - 1;
    if (count > 0) {
      state.rooms.set(room, count);
      return;
    }
    state.rooms.delete(room);
    state.joined.delete(room);
    if (![...state.rooms.keys()].some((r) => r.endsWith(`:${eventId}`)))
      state.socket?.emit('unsubscribe', eventId);
  };
}

/** The gateway confirmed that this tab is in the room (true again after every reconnect). */
export const isRoomJoined = (kind: 'seats' | 'queue', eventId: string): boolean =>
  state.joined.has(`${kind}:${eventId}`);

export function onRoomJoinChange(listener: () => void): () => void {
  state.joinedListeners.add(listener);
  return () => state.joinedListeners.delete(listener);
}

export function onRealtime(
  event: 'seats:delta' | 'queue:update' | 'session:message',
  listener: Listener,
): () => void {
  const set = state.listeners.get(event) ?? new Set<Listener>();
  set.add(listener);
  state.listeners.set(event, set);
  connect().catch(() => undefined);
  return () => set.delete(listener);
}

export function onConnectionChange(listener: (connected: boolean) => void): () => void {
  state.statusListeners.add(listener);
  return () => state.statusListeners.delete(listener);
}

/** Called after a reconnect: refetch the full seat state, deltas were missed meanwhile. */
export function onResync(listener: (info: ResyncInfo) => void): () => void {
  state.resyncListeners.add(listener);
  resumeMaintenancePoll();
  return () => state.resyncListeners.delete(listener);
}

export function onMaintenanceChange(listener: (active: boolean) => void): () => void {
  state.maintenanceListeners.add(listener);
  resumeMaintenancePoll();
  return () => state.maintenanceListeners.delete(listener);
}

export const isRealtimeMaintenance = (): boolean => state.maintenance;

export function emitRealtime(event: 'shop:ping' | 'presence:beat', payload: string): void {
  if (state.socket?.connected) state.socket.emit(event, payload);
}
