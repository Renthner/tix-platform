import type { ElementGeometry } from '../schemas/seat-map';
import { elementCenter } from './appearance';
import type { SeatView3d, View3dFov } from './view3d';

/**
 * Pure maths of the 3D seat view (no three.js): plan → world mapping, chair orientation, the
 * first-person camera pose, reference-seat calibration and seat colours. Shared by the shop
 * viewer, the admin editor and the unit tests.
 *
 * World: metres, Y up. Plan: canvas px, origin top-left, Y down. Conventions:
 * - A seat with rotation `o` = 0 faces plan "up" (towards −y, where stages usually are); the
 *   rotation turns it clockwise like the SVG `rotate()` used by the 2D chart.
 * - A chair model's front is glTF +Z. `rotYOffset` of the seat style corrects other models.
 */

export interface PlanTransform {
  scaleX: number;
  scaleY: number;
  rotation: number;
  offsetX: number;
  offsetZ: number;
  floorY: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

/** Transform of a section: its own entry or the default one. */
export function resolvePlanTransform(
  cfg: Pick<SeatView3d, 'planToWorld'>,
  sectionId: string | null | undefined,
): PlanTransform {
  const own = sectionId
    ? cfg.planToWorld.sections.find((s) => s.sectionId === sectionId)
    : undefined;
  return own ?? cfg.planToWorld.default;
}

/** Plan point → world position (on the section's floor). */
export function planPointToWorld(t: PlanTransform, x: number, y: number): Vec3 {
  const c = Math.cos(t.rotation * RAD);
  const s = Math.sin(t.rotation * RAD);
  return {
    x: t.offsetX + (c * x * t.scaleX - s * y * t.scaleY),
    y: t.floorY,
    z: t.offsetZ + (s * x * t.scaleX + c * y * t.scaleY),
  };
}

/**
 * World facing of a seat from its plan rotation (degrees). Returns the unit direction on the
 * ground plane and the three.js `rotation.y` (radians) that turns a +Z-facing model that way.
 */
export function planFacingToWorld(
  t: PlanTransform,
  seatRotation: number,
): { dx: number; dz: number; yaw: number } {
  const fx = Math.sin(seatRotation * RAD);
  const fy = -Math.cos(seatRotation * RAD);
  const c = Math.cos(t.rotation * RAD);
  const s = Math.sin(t.rotation * RAD);
  let dx = c * fx * t.scaleX - s * fy * t.scaleY;
  let dz = s * fx * t.scaleX + c * fy * t.scaleY;
  const len = Math.hypot(dx, dz) || 1;
  dx /= len;
  dz /= len;
  return { dx, dz, yaw: Math.atan2(dx, dz) };
}

export interface SeatPose {
  /** Position of the seat on its floor. */
  position: Vec3;
  dx: number;
  dz: number;
  /** three.js rotation.y of a chair at this seat (without `rotYOffset`). */
  yaw: number;
}

export function seatPose(
  cfg: Pick<SeatView3d, 'planToWorld'>,
  seat: { s: string; x: number; y: number; o: number },
): SeatPose {
  const t = resolvePlanTransform(cfg, seat.s);
  return { position: planPointToWorld(t, seat.x, seat.y), ...planFacingToWorld(t, seat.o) };
}

export interface CameraPose {
  position: Vec3;
  target: Vec3;
}

/**
 * First-person camera at a seat: the eye `eyeHeight` above the seat's floor, looking at the fixed
 * `lookAt` of the scene, else at the stage element (plan centre mapped through the default
 * transform), else straight ahead in the seat's facing direction.
 */
export function firstPersonPose(
  cfg: Pick<SeatView3d, 'planToWorld' | 'eyeHeight' | 'lookAt'>,
  seat: { s: string; x: number; y: number; o: number },
  stagePlan: { x: number; y: number } | null,
): CameraPose {
  const pose = seatPose(cfg, seat);
  const eye = { ...pose.position, y: pose.position.y + cfg.eyeHeight };
  if (cfg.lookAt) return { position: eye, target: { ...cfg.lookAt } };
  if (stagePlan) {
    const st = planPointToWorld(cfg.planToWorld.default, stagePlan.x, stagePlan.y);
    const away = Math.hypot(st.x - eye.x, st.z - eye.z);
    // A stage right on top of the seat gives no direction: fall back to the seat's facing.
    if (away > 0.5) return { position: eye, target: { x: st.x, y: eye.y - 0.3, z: st.z } };
  }
  return {
    position: eye,
    target: { x: eye.x + pose.dx * 10, y: eye.y - 0.3, z: eye.z + pose.dz * 10 },
  };
}

export const LOOK_LIMITS = {
  pitchUp: 50,
  pitchDown: 60,
  fovMin: 25,
  fovMax: 90,
} as const;

/**
 * Look offsets (degrees, relative to the base direction): the horizontal turn is free (a full 360°,
 * wrapped into (−180, 180]), only the vertical look is limited.
 */
export function clampLook(yawDeg: number, pitchDeg: number): { yaw: number; pitch: number } {
  const wrapped = ((((yawDeg + 180) % 360) + 360) % 360) - 180;
  return {
    yaw: wrapped === -180 ? 180 : wrapped,
    pitch: Math.max(-LOOK_LIMITS.pitchDown, Math.min(LOOK_LIMITS.pitchUp, pitchDeg)),
  };
}

export function clampFov(fov: number): number {
  return Math.max(LOOK_LIMITS.fovMin, Math.min(LOOK_LIMITS.fovMax, fov));
}

/** Horizontal distance (metres) between the eye and the look target of a first-person pose. */
export function poseDistance(pose: CameraPose): number {
  return Math.hypot(pose.target.x - pose.position.x, pose.target.z - pose.position.z);
}

/**
 * Default first-person fov for a view distance: linear narrowing (percent of the base fov per
 * metre beyond the reference distance), clamped to [min, max]. Disabled: the plain base fov.
 */
export function defaultFovForDistance(
  fov: Pick<
    View3dFov,
    'enabled' | 'base' | 'referenceDistance' | 'narrowingPerMetre' | 'min' | 'max'
  >,
  distance: number,
): number {
  if (!fov.enabled) return fov.base;
  const beyond = Math.max(0, distance - fov.referenceDistance);
  const v = fov.base * (1 - (fov.narrowingPerMetre / 100) * beyond);
  return Math.max(fov.min, Math.min(fov.max, v));
}

/** Unit view direction of a camera at `from` looking at `to`, plus yaw / pitch in radians. */
export function lookAngles(from: Vec3, to: Vec3): { yaw: number; pitch: number } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  return { yaw: Math.atan2(dx, dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
}

/** Direction vector for yaw / pitch (radians), the inverse of `lookAngles`. */
export function directionFromAngles(yaw: number, pitch: number): Vec3 {
  return {
    x: Math.sin(yaw) * Math.cos(pitch),
    y: Math.sin(pitch),
    z: Math.cos(yaw) * Math.cos(pitch),
  };
}

export interface CalibrationPoint {
  /** Seat position in the plan (px). */
  px: number;
  py: number;
  /** The same seat's real position in the model (metres). */
  wx: number;
  wz: number;
}

export interface CalibrationResult {
  /** Uniform scale (for an anisotropic fit: the geometric mean of `scaleX` and `scaleY`). */
  scale: number;
  scaleX: number;
  scaleY: number;
  /** Degrees in (−180, 180]. */
  rotation: number;
  offsetX: number;
  offsetZ: number;
  /** Root-mean-square distance (metres) between the fitted and the given world positions. */
  rms: number;
}

/**
 * Least-squares similarity fit (uniform scale + rotation + offset) of reference seats – the exact
 * form of the plan → world formula with `scaleX = scaleY`. In complex numbers world = o + m·plan
 * with m = scale·e^{i·rotation}; with two points the fit is exact. Returns null for fewer than two
 * points or when all plan points coincide.
 */
export function fitPlanToWorld(
  points: readonly CalibrationPoint[],
  options: { anisotropic?: boolean } = {},
): CalibrationResult | null {
  const n = points.length;
  if (n < 2) return null;
  const pcx = points.reduce((a, p) => a + p.px, 0) / n;
  const pcy = points.reduce((a, p) => a + p.py, 0) / n;
  const wcx = points.reduce((a, p) => a + p.wx, 0) / n;
  const wcz = points.reduce((a, p) => a + p.wz, 0) / n;
  let re = 0;
  let im = 0;
  let norm = 0;
  for (const p of points) {
    const ax = p.px - pcx;
    const ay = p.py - pcy;
    const bx = p.wx - wcx;
    const bz = p.wz - wcz;
    // conj(a) · b
    re += ax * bx + ay * bz;
    im += ax * bz - ay * bx;
    norm += ax * ax + ay * ay;
  }
  if (norm < 1e-9) return null;
  const mr = re / norm;
  const mi = im / norm;
  const scale = Math.hypot(mr, mi);
  if (scale < 1e-9) return null;
  const rotation = Math.atan2(mi, mr) * DEG;
  const offsetX = wcx - (mr * pcx - mi * pcy);
  const offsetZ = wcz - (mi * pcx + mr * pcy);
  let sq = 0;
  for (const p of points) {
    const ex = offsetX + (mr * p.px - mi * p.py) - p.wx;
    const ez = offsetZ + (mi * p.px + mr * p.py) - p.wz;
    sq += ex * ex + ez * ez;
  }
  const round = (v: number) => Math.round(v * 1e6) / 1e6;
  const similarity: CalibrationResult = {
    scale: round(scale),
    scaleX: round(scale),
    scaleY: round(scale),
    rotation: round(rotation === -180 ? 180 : rotation),
    offsetX: round(offsetX),
    offsetZ: round(offsetZ),
    rms: Math.sqrt(sq / n),
  };
  if (!options.anisotropic || n < 3) return similarity;

  // World = o + R(θ)·diag(sx, sy)·plan (no shear): alternate between the best θ for fixed scales
  // and the best scales for fixed θ; every step lowers the squared error. Start: the similarity.
  let theta = Math.atan2(mi, mr);
  let sx = scale;
  let sy = scale;
  let axx = 0;
  let ayy = 0;
  for (const p of points) {
    axx += (p.px - pcx) ** 2;
    ayy += (p.py - pcy) ** 2;
  }
  // A degenerate axis (all seats in one plan row / column) cannot tell its scale: stay uniform.
  if (axx < 1e-9 || ayy < 1e-9) return similarity;
  for (let iter = 0; iter < 500; iter++) {
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    let nx = 0;
    let ny = 0;
    for (const p of points) {
      const bx = p.wx - wcx;
      const bz = p.wz - wcz;
      nx += (c * bx + s * bz) * (p.px - pcx);
      ny += (-s * bx + c * bz) * (p.py - pcy);
    }
    const nsx = nx / axx;
    const nsy = ny / ayy;
    if (nsx < 1e-9 || nsy < 1e-9) return similarity;
    let r2 = 0;
    let i2 = 0;
    for (const p of points) {
      const ax = (p.px - pcx) * nsx;
      const ay = (p.py - pcy) * nsy;
      const bx = p.wx - wcx;
      const bz = p.wz - wcz;
      r2 += ax * bx + ay * bz;
      i2 += ax * bz - ay * bx;
    }
    const nt = Math.atan2(i2, r2);
    const done =
      Math.abs(nt - theta) < 1e-13 && Math.abs(nsx - sx) < 1e-13 && Math.abs(nsy - sy) < 1e-13;
    theta = nt;
    sx = nsx;
    sy = nsy;
    if (done) break;
  }
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const ox = wcx - (c * pcx * sx - s * pcy * sy);
  const oz = wcz - (s * pcx * sx + c * pcy * sy);
  let err = 0;
  for (const p of points) {
    const ex = ox + (c * p.px * sx - s * p.py * sy) - p.wx;
    const ez = oz + (s * p.px * sx + c * p.py * sy) - p.wz;
    err += ex * ex + ez * ez;
  }
  const deg = theta * DEG;
  return {
    scale: round(Math.sqrt(sx * sy)),
    scaleX: round(sx),
    scaleY: round(sy),
    rotation: round(deg === -180 ? 180 : deg),
    offsetX: round(ox),
    offsetZ: round(oz),
    rms: Math.sqrt(err / n),
  };
}

export type SeatState3d = 'free' | 'mine' | 'locked' | 'taken' | 'pending';

export interface SeatColors3d {
  inOtherCartColor: string;
  soldColor: string;
  blockedColor: string;
  selectionColor: string;
}

/** `#rrggbb` mixed towards another colour (`amount` 0 = a, 1 = b). */
export function mixHex(a: string, b: string, amount: number): string {
  const parse = (hex: string) => {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
    const v = m ? parseInt(m[1]!, 16) : 0x9ca3af;
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255] as const;
  };
  const [ar, ag, ab] = parse(a);
  const [br, bg, bb] = parse(b);
  const mix = (x: number, y: number) => Math.round(x + (y - x) * amount);
  return `#${[mix(ar, br), mix(ag, bg), mix(ab, bb)]
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('')}`;
}

/** Selection colour of the shop, or a bright cyan when it is too dark to stand out in the hall. */
export const SELECTION_FALLBACK_3D = '#22d3ee';
export function brightSelectionColor(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return SELECTION_FALLBACK_3D;
  const v = parseInt(m[1]!, 16);
  const lum = (0.2126 * ((v >> 16) & 255) + 0.7152 * ((v >> 8) & 255) + 0.0722 * (v & 255)) / 255;
  return lum < 0.45 ? SELECTION_FALLBACK_3D : `#${m[1]!.toLowerCase()}`;
}

export type SeatLookKind = 'free' | 'mine' | 'locked' | 'taken';

export interface SeatLook3d {
  kind: SeatLookKind;
  /** Colour of the marker disc on the seat pad (category / state), null = no marker. */
  marker: string | null;
  /** Optional tint multiplied onto the whole chair (admin `tint`, free seats only). */
  tint: string | null;
}

/**
 * How a seat is drawn in 3D: free seats keep the chair model's own materials (a tint only when the
 * admin set one) and show the category as a small marker; sold / blocked seats are greyed, seats in
 * another cart get an orange-ish marker and the own selection a bright one.
 */
export function seatLook3d(
  state: SeatState3d,
  blocked: boolean,
  colors: SeatColors3d,
  categoryColor: string | null,
  tint: string | null,
): SeatLook3d {
  if (blocked) return { kind: 'taken', marker: colors.blockedColor, tint: null };
  if (state === 'taken') return { kind: 'taken', marker: colors.soldColor, tint: null };
  if (state === 'locked') return { kind: 'locked', marker: colors.inOtherCartColor, tint: null };
  if (state === 'mine' || state === 'pending')
    return { kind: 'mine', marker: brightSelectionColor(colors.selectionColor), tint: null };
  return { kind: 'free', marker: categoryColor, tint };
}

/**
 * Colour multiplied onto a chair instance. Free seats keep the model's look (tinted with the
 * chair tint, else lightly with the category colour); the other states use the shop's seat colours.
 */
export function seatInstanceColor(
  state: SeatState3d,
  blocked: boolean,
  colors: SeatColors3d,
  categoryColor: string | null,
  tint: string | null,
): string {
  if (blocked) return colors.blockedColor;
  if (state === 'taken') return colors.soldColor;
  if (state === 'locked') return colors.inOtherCartColor;
  if (state === 'mine' || state === 'pending') return colors.selectionColor;
  if (tint) return tint;
  return categoryColor ? mixHex(categoryColor, '#ffffff', 0.55) : '#ffffff';
}

/** Plan centre of the (first) STAGE element: the default view target of the first-person camera. */
export function stagePlanCenter(
  elements: readonly { type: string; geometry: ElementGeometry }[],
): { x: number; y: number } | null {
  const stage = elements.find((e) => e.type === 'STAGE');
  const c = stage ? elementCenter(stage.geometry) : null;
  return c ? { x: c.x, y: c.y } : null;
}

// ── Overview (orbit) navigation ─────────────────────────────────────────────

export interface Bounds3 {
  min: Vec3;
  max: Vec3;
}

export const ORBIT_LIMITS = {
  /** Smallest distance of the eye to the target (metres). */
  distMin: 2,
  /** Largest distance as a multiple of the scene radius. */
  distMaxFactor: 4,
  elMin: 0.08,
  elMax: 1.5,
  /** The target may leave the hall bounds by this fraction of the larger floor side (min. 2 m). */
  marginFactor: 0.1,
  /** The target never sinks below the floor by more than this (keeps the eye above the floor). */
  floorClearance: 0.1,
} as const;

export function clampOrbitDistance(dist: number, sceneRadius: number): number {
  const max = Math.max(ORBIT_LIMITS.distMin, sceneRadius * ORBIT_LIMITS.distMaxFactor);
  return Math.max(ORBIT_LIMITS.distMin, Math.min(max, dist));
}

export function clampOrbitElevation(el: number): number {
  return Math.max(ORBIT_LIMITS.elMin, Math.min(ORBIT_LIMITS.elMax, el));
}

/** Orbit target kept inside the hall bounds plus a margin; the height stays between floor and roof. */
export function clampOrbitTarget(target: Vec3, bounds: Bounds3): Vec3 {
  const side = Math.max(bounds.max.x - bounds.min.x, bounds.max.z - bounds.min.z);
  const m = Math.max(2, side * ORBIT_LIMITS.marginFactor);
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  return {
    x: clamp(target.x, bounds.min.x - m, bounds.max.x + m),
    y: clamp(
      target.y,
      bounds.min.y + ORBIT_LIMITS.floorClearance,
      Math.max(bounds.min.y + ORBIT_LIMITS.floorClearance, bounds.max.y),
    ),
    z: clamp(target.z, bounds.min.z - m, bounds.max.z + m),
  };
}

/** Horizontal unit vectors of the orbit camera: where "forward" and "right" point on the ground. */
export function groundBasis(az: number): {
  forward: { x: number; z: number };
  right: { x: number; z: number };
} {
  const fx = Math.sin(az);
  const fz = Math.cos(az);
  return { forward: { x: fx, z: fz }, right: { x: -fz, z: fx } };
}

/** Metres on the target plane per screen pixel (perspective camera at `dist`). */
export function metresPerPixel(dist: number, fovDeg: number, viewportHeightPx: number): number {
  return (2 * dist * Math.tan((fovDeg * RAD) / 2)) / Math.max(1, viewportHeightPx);
}

/**
 * Pan by a pointer drag (pixels): the scene follows the cursor like in Blender / Google Earth, so
 * the target moves against the drag. Vertical drags move along the ground (stretched by the view
 * foreshortening, capped); the height of the target is untouched.
 */
export function panTargetByDrag(
  target: Vec3,
  az: number,
  el: number,
  dist: number,
  fovDeg: number,
  viewportHeightPx: number,
  dxPx: number,
  dyPx: number,
): Vec3 {
  const k = metresPerPixel(dist, fovDeg, viewportHeightPx);
  const { forward, right } = groundBasis(az);
  const stretch = 1 / Math.max(0.25, Math.sin(el));
  const sideways = -dxPx * k;
  const ahead = dyPx * k * stretch;
  return {
    x: target.x + right.x * sideways + forward.x * ahead,
    y: target.y,
    z: target.z + right.z * sideways + forward.z * ahead,
  };
}

/** Keyboard move on the ground (`forward` / `right` in -1..1 steps of `amount` metres). */
export function moveTargetOnGround(
  target: Vec3,
  az: number,
  forward: number,
  right: number,
  amount: number,
): Vec3 {
  const b = groundBasis(az);
  return {
    x: target.x + (b.forward.x * forward + b.right.x * right) * amount,
    y: target.y,
    z: target.z + (b.forward.z * forward + b.right.z * right) * amount,
  };
}

/** Zoom towards a ground point: shifts the target so the point under the cursor stays put. */
export function zoomTargetShift(target: Vec3, before: Vec3, after: Vec3): Vec3 {
  return {
    x: target.x + (before.x - after.x),
    y: target.y,
    z: target.z + (before.z - after.z),
  };
}

/** Exponential approach of `current` to `goal`; frame-rate independent. Snaps when close. */
export function easeTowards(current: Vec3, goal: Vec3, dtSeconds: number, rate = 10): Vec3 {
  const a = 1 - Math.exp(-rate * Math.max(0, dtSeconds));
  const next = {
    x: current.x + (goal.x - current.x) * a,
    y: current.y + (goal.y - current.y) * a,
    z: current.z + (goal.z - current.z) * a,
  };
  const close = Math.hypot(goal.x - next.x, goal.y - next.y, goal.z - next.z) < 0.01;
  return close ? { ...goal } : next;
}
