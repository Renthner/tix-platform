import { describe, expect, it } from 'vitest';
import {
  JELLY_SECONDS,
  jellyDeform,
  jellyEnvelope,
  jellyHop,
  jellySquash,
  pickSoundIndex,
} from '../src/seating/jelly';

// A 30 cm object whose floor is not at y = 0.
const bounds = { min: { x: -0.1, y: 0.5, z: -0.1 }, max: { x: 0.1, y: 0.8, z: 0.1 } };
const source: number[] = [];
for (const x of [-0.1, 0, 0.07, 0.1])
  for (const y of [0.5, 0.55, 0.65, 0.8]) for (const z of [-0.1, 0.03, 0.1]) source.push(x, y, z);

function deform(t: number, strength: number, loudness: number): number[] {
  const out = new Array<number>(source.length).fill(NaN);
  jellyDeform(source, out, bounds, t, strength, loudness);
  return out;
}
const maxShift = (out: number[]) => Math.max(...out.map((v, i) => Math.abs(v - source[i]!)));

describe('jelly deformation', () => {
  it('is exactly the original once the impulse has ended and it is silent', () => {
    expect(deform(JELLY_SECONDS, 1, 0)).toEqual(source);
    expect(deform(10, 2, 0.005)).toEqual(source);
    expect(deform(-1, 1, 0)).toEqual(source);
    expect(jellyEnvelope(JELLY_SECONDS)).toBe(0);
  });

  it('is exactly the original with strength 0', () => {
    for (const t of [0, 0.1, 0.5, 3]) expect(deform(t, 0, 1)).toEqual(source);
  });

  it('moves a small object clearly right after the click', () => {
    const peak = Math.max(...[0.05, 0.11, 0.16, 0.22, 0.3].map((t) => maxShift(deform(t, 1, 0))));
    expect(peak).toBeGreaterThan(0.04);
    expect(jellyHop(0.11, 1)).toBeGreaterThan(0.1);
  });

  it('never goes below the floor', () => {
    for (let t = 0; t <= 2; t += 0.017) {
      for (const strength of [0.5, 1, 2]) {
        const out = deform(t, strength, 1);
        for (let i = 1; i < out.length; i += 3) {
          expect(out[i]).toBeGreaterThanOrEqual(bounds.min.y);
        }
        expect(out.every(Number.isFinite)).toBe(true);
      }
    }
  });

  it('squashes and stretches without changing the volume', () => {
    for (let t = 0; t < JELLY_SECONDS; t += 0.03) {
      const { sy, sxz } = jellySquash(t, 2);
      expect(sy * sxz * sxz).toBeCloseTo(1, 10);
    }
  });

  it('puffs with the loudness even after the impulse', () => {
    expect(maxShift(deform(5, 1, 0.8))).toBeGreaterThan(0.01);
    expect(deform(5, 1, 0.8)).not.toEqual(deform(5, 1, 0.3));
  });
});

describe('pickSoundIndex', () => {
  it('handles none and one', () => {
    expect(pickSoundIndex(0, null)).toBe(-1);
    expect(pickSoundIndex(1, 0)).toBe(0);
  });

  it('never repeats the previous sound and reaches all others', () => {
    for (let last = 0; last < 4; last++) {
      const seen = new Set<number>();
      for (const r of [0, 0.2, 0.4, 0.6, 0.8, 0.999999]) {
        seen.add(pickSoundIndex(4, last, () => r));
      }
      expect([...seen].sort()).toEqual([0, 1, 2, 3].filter((i) => i !== last));
    }
  });

  it('may choose any sound the first time or after the list shrank', () => {
    expect(pickSoundIndex(3, null, () => 0.999999)).toBe(2);
    expect(pickSoundIndex(2, 5, () => 0.999999)).toBe(1);
  });
});
