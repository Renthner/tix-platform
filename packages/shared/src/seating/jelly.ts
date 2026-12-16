import type { Bounds3 } from './view3d-math';

/**
 * Cartoon jelly deformation of a clicked 3D object (see the 3D seat view): damped squash &
 * stretch, sideways sway, twist, a ripple travelling upwards, a small hop and a puff that follows
 * the loudness of the object's sound. Pure and in model space (Y up, floor = `bounds.min.y`).
 * All amplitudes are relative to the object's size, so small objects move visibly too.
 */

/** The click impulse has fully decayed after this many seconds. */
export const JELLY_SECONDS = 1.6;
/** Loudness below this counts as silence (so the shape can settle exactly). */
const SILENCE = 0.01;
const TAU = Math.PI * 2;
const HOP_SECONDS = 0.22;

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** 0..1 strength of the click impulse at `t` seconds; exactly 0 outside [0, JELLY_SECONDS). */
export function jellyEnvelope(t: number): number {
  if (!(t >= 0) || t >= JELLY_SECONDS) return 0;
  const attack = Math.min(1, t / 0.04);
  const tail = clamp((t - JELLY_SECONDS * 0.65) / (JELLY_SECONDS * 0.35), 0, 1);
  return attack * Math.exp(-2.2 * t) * (1 - tail * tail * (3 - 2 * tail));
}

export interface JellyScale {
  sy: number;
  sxz: number;
}

/** Volume-preserving squash (first) & stretch of the whole body. */
export function jellySquash(t: number, strength: number): JellyScale {
  const wave = jellyEnvelope(t) * clamp(strength, 0, 2) * Math.sin(TAU * 4.5 * t);
  const sy = clamp(1 - 0.34 * wave, 0.5, 1.6);
  return { sy, sxz: 1 / Math.sqrt(sy) };
}

/** Height of the hop above the floor, as a fraction of the object's height. */
export function jellyHop(t: number, strength: number): number {
  if (!(t > 0) || t >= HOP_SECONDS * 2) return 0;
  const amplitude = t < HOP_SECONDS ? 0.2 : 0.08;
  return amplitude * clamp(strength, 0, 2) * Math.abs(Math.sin((Math.PI * t) / HOP_SECONDS));
}

/** Whether the shape at this moment is exactly the original one. */
export function jellyIsRest(t: number, strength: number, loudness: number): boolean {
  return !(strength > 0) || (jellyEnvelope(t) === 0 && !(loudness >= SILENCE));
}

/**
 * Writes the deformed copy of `source` (xyz triples) into `target`. `t` = seconds since the click,
 * `strength` 0..2, `loudness` 0..1 of the playing sound. At rest the copy is exact.
 */
export function jellyDeform(
  source: ArrayLike<number>,
  target: { [index: number]: number },
  bounds: Bounds3,
  t: number,
  strength: number,
  loudness: number,
): void {
  const n = source.length;
  if (jellyIsRest(t, strength, loudness)) {
    for (let i = 0; i < n; i++) target[i] = source[i]!;
    return;
  }
  const s = clamp(strength, 0, 2);
  const env = jellyEnvelope(t) * s;
  const loud = loudness >= SILENCE ? Math.min(1, loudness) * s : 0;
  const floor = bounds.min.y;
  const height = Math.max(bounds.max.y - floor, 1e-6);
  const cx = (bounds.min.x + bounds.max.x) / 2;
  const cz = (bounds.min.z + bounds.max.z) / 2;
  const { sy, sxz } = jellySquash(t, strength);
  const hop = jellyHop(t, strength) * height;
  const swayX = env * 0.22 * height * Math.sin(TAU * 3.1 * t);
  const swayZ = env * 0.1 * height * Math.sin(TAU * 2.3 * t);
  const twist = env * 0.5 * Math.sin(TAU * 2 * t);

  for (let i = 0; i < n; i += 3) {
    const x = source[i]!;
    const y = source[i + 1]!;
    const z = source[i + 2]!;
    const above = Math.max(0, y - floor);
    const u = Math.min(1, above / height);
    const ripple = 1 + env * 0.16 * Math.sin(TAU * (1.2 * u - 3.5 * t));
    const puff = 1 + loud * 0.3 * Math.sin(Math.PI * (0.15 + 0.7 * u));
    const radial = sxz * ripple * puff;
    const rx = (x - cx) * radial;
    const rz = (z - cz) * radial;
    const angle = twist * u;
    const c = Math.cos(angle);
    const k = Math.sin(angle);
    const bend = u * u;
    target[i] = cx + rx * c + rz * k + swayX * bend;
    target[i + 1] = floor + above * sy * (1 + loud * 0.08) + hop;
    target[i + 2] = cz - rx * k + rz * c + swayZ * bend;
  }
}

/** Random sound out of `count`, never the same as `last` twice in a row. -1 if there is none. */
export function pickSoundIndex(
  count: number,
  last: number | null,
  random: () => number = Math.random,
): number {
  if (count < 1) return -1;
  if (count === 1) return 0;
  const avoid = last !== null && last >= 0 && last < count;
  const choices = avoid ? count - 1 : count;
  const index = Math.min(choices - 1, Math.floor(random() * choices));
  return avoid && index >= last ? index + 1 : index;
}
