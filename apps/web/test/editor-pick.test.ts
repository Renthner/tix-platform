// Editor visibility filter and hit ordering (run via `pnpm --filter @tix/web test`).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_VIEW_FILTER,
  compareHitCandidates,
  cycleCandidate,
  elementPickable,
  elementVisible,
  tabTarget,
} from '../src/components/seatmap-editor/pick.ts';

const el = (id: string, type = 'SHAPE', hiddenInShop2d = false) => ({
  id,
  type,
  style: { hiddenInShop2d },
});

test('3D switches hide, lock and isolate props', () => {
  const p = el('p', 'PROP_3D');
  const s = el('s');
  assert.equal(elementVisible(p, DEFAULT_VIEW_FILTER), true);
  assert.equal(elementVisible(p, { ...DEFAULT_VIEW_FILTER, show3d: false }), false);
  assert.equal(elementVisible(s, { ...DEFAULT_VIEW_FILTER, show3d: false }), true);
  const locked = { ...DEFAULT_VIEW_FILTER, lock3d: true };
  assert.equal(elementVisible(p, locked), true);
  assert.equal(elementPickable(p, locked), false);
  assert.equal(elementPickable(s, locked), true);
  const only = { ...DEFAULT_VIEW_FILTER, only3d: true };
  assert.equal(elementVisible(s, only), false);
  assert.equal(elementPickable(p, only), true);
});

test('per-element eye and lock, hidden-in-shop switch', () => {
  const s = el('s', 'SHAPE', true);
  assert.equal(elementVisible(s, { ...DEFAULT_VIEW_FILTER, showHiddenInShop: false }), false);
  assert.equal(elementVisible(s, { ...DEFAULT_VIEW_FILTER, hidden: new Set(['s']) }), false);
  const f = { ...DEFAULT_VIEW_FILTER, locked: new Set(['s']) };
  assert.equal(elementVisible(s, f), true);
  assert.equal(elementPickable(s, f), false);
});

test('hit order: 2D before 3D, small before large, then z index', () => {
  const list = [
    { id: 'p', type: 'PROP_3D', zIndex: 9, area: 1 },
    { id: 'big', type: 'SHAPE', zIndex: 5, area: 1000 },
    { id: 'small', type: 'SHAPE', zIndex: 1, area: 10 },
    { id: 'small-top', type: 'SHAPE', zIndex: 2, area: 10 },
  ].sort(compareHitCandidates);
  assert.deepEqual(
    list.map((c) => c.id),
    ['small-top', 'small', 'big', 'p'],
  );
});

test('cycling wraps and starts at the first', () => {
  assert.equal(cycleCandidate(['a', 'b', 'c'], null), 'a');
  assert.equal(cycleCandidate(['a', 'b', 'c'], 'a'), 'b');
  assert.equal(cycleCandidate(['a', 'b', 'c'], 'c'), 'a');
  assert.equal(cycleCandidate(['a', 'b', 'c'], 'a', -1), 'c');
  assert.equal(cycleCandidate([], 'a'), null);
});

test('tab target leaves at both ends', () => {
  const ids = ['a', 'b'];
  assert.equal(tabTarget(ids, null, 1), 'a');
  assert.equal(tabTarget(ids, null, -1), 'b');
  assert.equal(tabTarget(ids, 'a', 1), 'b');
  assert.equal(tabTarget(ids, 'b', 1), null);
  assert.equal(tabTarget(ids, 'a', -1), null);
  assert.equal(tabTarget([], null, 1), null);
});
