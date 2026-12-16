import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coverSizes } from '../src/lib/cover-sizes.ts';

test('landscape cover alone in its row: page width up to the container', () => {
  assert.equal(coverSizes(1920, 1080), '(min-width: 910px) 910px, 100vw');
  assert.equal(coverSizes(4000, 1000), '(min-width: 1280px) 1280px, 100vw');
});

test('portrait poster: capped by the height limit', () => {
  // 512 px high → 362 px wide
  assert.equal(coverSizes(1000, 1414), '(min-width: 362px) 362px, 100vw');
});

test('unknown size: page width up to the container', () => {
  assert.equal(coverSizes(null, null), '(min-width: 1280px) 1280px, 100vw');
});

test('shared row: the block share from md on, capped by the height limit', () => {
  assert.equal(
    coverSizes(4000, 1000, { fraction: 0.5 }),
    '(min-width: 1280px) 640px, (min-width: 768px) 50vw, (min-width: 1280px) 1280px, 100vw',
  );
  // 16:9 in a third: column reaches the 910 px cap only beyond the container.
  assert.equal(
    coverSizes(1920, 1080, { fraction: 1 / 3 }),
    '(min-width: 1280px) 427px, (min-width: 768px) 33vw, (min-width: 910px) 910px, 100vw',
  );
  // Portrait in a half: the cap (362 px) is reached below md already.
  assert.equal(
    coverSizes(1000, 1414, { fraction: 0.5 }),
    '(min-width: 1280px) 362px, (min-width: 768px) 362px, (min-width: 362px) 362px, 100vw',
  );
  // Cap reached between md and the container width.
  assert.equal(
    coverSizes(1000, 1000, { fraction: 0.5 }),
    '(min-width: 1280px) 512px, (min-width: 1024px) 512px, (min-width: 768px) 50vw, (min-width: 512px) 512px, 100vw',
  );
});
