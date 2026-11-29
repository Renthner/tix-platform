/**
 * Applying buffered realtime seat deltas to the shop's seat inventory. Pure (unit-tested): the
 * seat selection buffers other buyers' changes and applies them once per animation frame.
 *
 * Own actions supersede buffered deltas: when the visitor selects / releases a seat, every delta
 * for that seat that had arrived before the action is outdated (e.g. the "free" broadcast of an
 * earlier release of the same seat would otherwise drop the re-selected seat at the next frame).
 */

/** Delta state per seat: F = free, L = locked (a cart), anything else = sold / blocked. */
export type DeltaSeatState = string;

export interface BufferedDelta {
  /** Arrival number (increasing). */
  seq: number;
  seats: readonly (readonly [string, DeltaSeatState])[];
  ga?: Record<string, number>;
  gaOpen?: Record<string, number>;
}

export interface SeatDraft {
  taken: Set<string>;
  locked: Set<string>;
  mine: Set<string>;
  pending: Set<string>;
  ga: Record<string, number>;
  gaOpen: Record<string, number>;
}

/**
 * Applies `deltas` in arrival order to `draft` (mutated). `ownActionSeq` holds, per seat, the
 * arrival number of the last delta received before the visitor's latest action on that seat;
 * older deltas of that seat are skipped.
 */
export function applySeatDeltas(
  draft: SeatDraft,
  deltas: readonly BufferedDelta[],
  ownActionSeq: ReadonlyMap<string, number>,
): void {
  for (const delta of deltas) {
    for (const [id, s] of delta.seats) {
      const ownAfter = ownActionSeq.get(id);
      if (ownAfter !== undefined && delta.seq <= ownAfter) continue;
      if (s === 'F') {
        draft.taken.delete(id);
        draft.locked.delete(id);
        if (!draft.pending.has(id)) draft.mine.delete(id);
      } else if (s === 'L') {
        if (!draft.mine.has(id) && !draft.pending.has(id)) draft.locked.add(id);
      } else {
        draft.taken.add(id);
        draft.locked.delete(id);
        draft.mine.delete(id);
      }
    }
    if (delta.ga) Object.assign(draft.ga, delta.ga);
    if (delta.gaOpen) Object.assign(draft.gaOpen, delta.gaOpen);
  }
}
