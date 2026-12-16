// Buffered realtime seat deltas (run via `pnpm --filter @tix/web test`).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applySeatDeltas, type SeatDraft } from '../src/components/shop/seat-deltas.ts';

const draft = (patch: Partial<SeatDraft> = {}): SeatDraft => ({
  taken: new Set(),
  locked: new Set(),
  mine: new Set(),
  pending: new Set(),
  ga: {},
  gaOpen: {},
  ...patch,
});

test('other buyers: lock, free and sale are applied in arrival order', () => {
  const d = draft();
  applySeatDeltas(
    d,
    [
      {
        seq: 1,
        seats: [
          ['a', 'L'],
          ['b', 'L'],
        ],
      },
      {
        seq: 2,
        seats: [
          ['a', 'F'],
          ['b', 'S'],
        ],
        ga: { s1: 3 },
      },
    ],
    new Map(),
  );
  assert.deepEqual([...d.locked], []);
  assert.deepEqual([...d.taken], ['b']);
  assert.deepEqual(d.ga, { s1: 3 });
});

test('re-selected seat: the buffered "free" of the earlier release does not drop it', () => {
  // Release X (broadcast F(X) seq 1 buffered), re-select X (own action after seq 1), the POST
  // resolves before the frame (X mine), then the own lock echo L(X) arrives (seq 2).
  const d = draft({ mine: new Set(['X']) });
  applySeatDeltas(
    d,
    [
      { seq: 1, seats: [['X', 'F']] },
      { seq: 2, seats: [['X', 'L']] },
    ],
    new Map([['X', 1]]),
  );
  assert.deepEqual([...d.mine], ['X']);
  assert.deepEqual([...d.locked], []);
});

test('deltas after the own action still apply (e.g. the seat sold elsewhere later)', () => {
  const d = draft({ mine: new Set(['X']) });
  applySeatDeltas(d, [{ seq: 5, seats: [['X', 'S']] }], new Map([['X', 4]]));
  assert.deepEqual([...d.mine], []);
  assert.deepEqual([...d.taken], ['X']);
});

test('pending seats are not dropped by a free and not marked as foreign locks', () => {
  const d = draft({ pending: new Set(['X']), mine: new Set(['X']) });
  applySeatDeltas(
    d,
    [
      { seq: 1, seats: [['X', 'F']] },
      { seq: 2, seats: [['X', 'L']] },
    ],
    new Map(),
  );
  assert.deepEqual([...d.mine], ['X']);
  assert.deepEqual([...d.locked], []);
});
