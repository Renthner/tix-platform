import { coreLog } from '../log';

/**
 * Runs heavy jobs (plan files with 3D models) one at a time per process, so that several
 * concurrent uploads of ~100 MB cannot add up in memory. Waiters queue in order.
 *
 * A job that never settles cannot block the queue forever: after `holdMs` the slot is given to the
 * next job (logged); the stuck job keeps running on its own.
 */
let tail: Promise<unknown> = Promise.resolve();
let waiting = 0;

export const EXCLUSIVE_HOLD_MS = 15 * 60 * 1000;

export class ExclusiveBusyError extends Error {
  constructor() {
    super('Too many heavy jobs are waiting');
    this.name = 'ExclusiveBusyError';
  }
}

/** Jobs queued behind the running one. */
export function exclusiveWaiting(): number {
  return waiting;
}

export function runExclusive<T>(
  job: () => Promise<T>,
  options: { maxWaiting?: number; holdMs?: number } = {},
): Promise<T> {
  if (options.maxWaiting !== undefined && waiting >= options.maxWaiting) {
    return Promise.reject(new ExclusiveBusyError());
  }
  waiting += 1;
  const holdMs = options.holdMs ?? EXCLUSIVE_HOLD_MS;
  const previous = tail;
  let release: () => void = () => undefined;
  tail = previous.then(
    () =>
      new Promise<void>((resolve) => {
        release = resolve;
      }),
  );
  return previous.then(async () => {
    waiting -= 1;
    const timer = setTimeout(() => {
      coreLog.warn({ holdMs }, 'exclusive job exceeded its hold time; releasing the slot');
      release();
    }, holdMs);
    timer.unref?.();
    try {
      return await job();
    } finally {
      clearTimeout(timer);
      release();
    }
  });
}

/**
 * Takes the exclusive slot for as long as the caller holds it (streamed downloads). Returns the
 * (idempotent) release function, or null when `signal` aborted while waiting / right after
 * acquiring (the slot is already released then). Aborting later releases it as well.
 */
export async function holdExclusive(
  signal?: AbortSignal,
  options: { maxWaiting?: number; holdMs?: number } = {},
): Promise<(() => void) | null> {
  let release: () => void = () => undefined;
  const slot = new Promise<void>((resolve) => {
    release = resolve;
  });
  let entered: () => void = () => undefined;
  const enteredP = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const job = runExclusive(async () => {
    entered();
    await slot;
  }, options);
  // Rejects at once when the queue is full.
  job.catch(() => undefined);
  const aborted = new Promise<void>((resolve) => {
    if (signal?.aborted) resolve();
    else signal?.addEventListener('abort', () => resolve(), { once: true });
  });
  // Whatever happens to the caller later, the slot goes back (also while still waiting).
  signal?.addEventListener('abort', release, { once: true });
  await Promise.race([enteredP, aborted, job]);
  if (signal?.aborted) {
    release();
    return null;
  }
  return release;
}
