import type { ElementGeometry, ElementStyle, Point, StairsStyle } from '../schemas/seat-map';
import { planPointToWorld, resolvePlanTransform } from './view3d-math';
import type { SeatView3d } from './view3d';

/**
 * STAIRS plan elements (stage stairs). Rect geometry: `width` = stair width, `height` = run
 * length; at rotation 0 the stairs climb towards the top of the plan (towards −y, the stage).
 * ONE source of truth for the 2D plan symbol (editor + shop chart) and the 3D steps.
 */

/** Riser height used when the number of steps is derived from the rise. */
export const STAIRS_RISER_METRES = 0.18;
/** Default total rise of a new stairs element (stage height). */
export const STAIRS_DEFAULT_RISE_METRES = 1.05;
export const STAIRS_DEFAULT_COLOR_3D = '#111111';
/** Handrail height above the steps, metres. */
const RAIL_HEIGHT = 0.9;
const RAIL_THICKNESS = 0.05;
/** At most this many step lines are drawn in the 2D plan (readability), at least 4 px apart. */
const MAX_DRAWN_STEP_LINES = 40;
const MIN_LINE_GAP = 4;

const RAD = Math.PI / 180;

/** Thickness of the tread cap (top surface in its own colour), metres. */
const TREAD_THICKNESS = 0.02;

/**
 * Number of treads built. An explicit `stepCount` is the number of treads BELOW the top surface
 * (the top surface, i.e. the stage, is not built): 4 steps + the stage = 5 risers. Omitted =
 * derived from the rise (about 0.18 m per riser, the highest tread is the top surface).
 */
export function stairsStepCount(stairs: Pick<StairsStyle, 'riseMetres' | 'stepCount'>): number {
  return stairs.stepCount ?? Math.max(1, Math.round(stairs.riseMetres / STAIRS_RISER_METRES));
}

/** Number of equal risers: explicit stepCount + 1 (the last one climbs onto the top surface). */
export function stairsRiserCount(stairs: Pick<StairsStyle, 'riseMetres' | 'stepCount'>): number {
  return stairs.stepCount === undefined ? stairsStepCount(stairs) : stairs.stepCount + 1;
}

/** Default style of a new stairs element. */
export function defaultStairsStyle(): ElementStyle {
  return { stairs: { riseMetres: STAIRS_DEFAULT_RISE_METRES } };
}

type RectGeometry = Extract<ElementGeometry, { type: 'rect' }>;

function rotateAbout(g: RectGeometry, u: number, v: number): Point {
  const c = Math.cos(g.rotation * RAD);
  const s = Math.sin(g.rotation * RAD);
  return { x: g.x + u * c - v * s, y: g.y + u * s + v * c };
}

export interface StairsLayout {
  /** Step lines across the stairs (plan coordinates, already rotated). */
  stepLines: [Point, Point][];
  /** Arrow along the climbing direction: shaft, then the two barbs of the head. */
  arrow: { shaft: [Point, Point]; head: [Point, Point, Point] };
  /** Number of steps (not the number of drawn lines). */
  stepCount: number;
}

/** 2D symbol of stairs: parallel step lines + an arrow pointing the way up. null for non-rect. */
export function stairsLayout(
  geometry: ElementGeometry,
  style: Pick<ElementStyle, 'stairs'>,
): StairsLayout | null {
  if (geometry.type !== 'rect') return null;
  const { width: w, height: h } = geometry;
  const stepCount = stairsStepCount(style.stairs ?? { riseMetres: STAIRS_DEFAULT_RISE_METRES });
  const stairsStyle = style.stairs ?? { riseMetres: STAIRS_DEFAULT_RISE_METRES };
  const explicit = stairsStyle.stepCount !== undefined;
  const stepLines: [Point, Point][] = [];
  if (explicit) {
    // stepCount treads in the rect, stepCount + 1 riser lines (incl. both edges: the foot and
    // the edge up onto the top surface).
    const drawn = Math.max(
      1,
      Math.min(stepCount, MAX_DRAWN_STEP_LINES, Math.floor(h / MIN_LINE_GAP)),
    );
    for (let i = 0; i <= drawn; i += 1) {
      const v = (h * i) / drawn;
      stepLines.push([rotateAbout(geometry, 0, v), rotateAbout(geometry, w, v)]);
    }
  } else {
    const drawn = Math.max(
      1,
      Math.min(stepCount, MAX_DRAWN_STEP_LINES, Math.floor(h / MIN_LINE_GAP)),
    );
    // Lines between the steps; with `drawn` lines the rect is split into `drawn` + 1 bands.
    for (let i = 1; i <= drawn; i += 1) {
      const v = (h * i) / (drawn + 1);
      stepLines.push([rotateAbout(geometry, 0, v), rotateAbout(geometry, w, v)]);
    }
  }
  const cx = w / 2;
  const base = h * 0.82;
  const tip = h * 0.18;
  const barb = Math.min(w, h) * 0.18;
  return {
    stepLines,
    arrow: {
      shaft: [rotateAbout(geometry, cx, base), rotateAbout(geometry, cx, tip)],
      head: [
        rotateAbout(geometry, cx - barb, tip + barb),
        rotateAbout(geometry, cx, tip),
        rotateAbout(geometry, cx + barb, tip + barb),
      ],
    },
    stepCount,
  };
}

/** A box of the 3D stairs: centre, size (metres) and orientation (three.js Euler YXZ, radians). */
export interface StairsBox3d {
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  depth: number;
  yaw: number;
  pitch: number;
}

export interface Stairs3d {
  steps: StairsBox3d[];
  /** Thin tread caps on top of the steps (only with `treadColor3d`), drawn in `treadColor`. */
  treads: StairsBox3d[];
  treadColor: string | null;
  rails: StairsBox3d[];
  color: string;
}

export interface StairsElementInput {
  geometry: ElementGeometry;
  style: Pick<ElementStyle, 'stairs'>;
}

/** The STAIRS elements of a plan that can be built in 3D (rect geometry, stairs parameters). */
export function stairsElements<T extends { type: string } & StairsElementInput>(
  elements: readonly T[],
): T[] {
  return elements.filter((e) => e.type === 'STAIRS' && e.geometry.type === 'rect');
}

/**
 * Real steps of a STAIRS element: solid blocks rising from the default floor, the highest at the
 * "up" edge of the rectangle. Plan → world uses the default mapping (rotation and scale included).
 */
export function stairsBlocks3d(
  cfg: Pick<SeatView3d, 'planToWorld'>,
  element: StairsElementInput,
): Stairs3d | null {
  const g = element.geometry;
  if (g.type !== 'rect') return null;
  const stairs = element.style.stairs ?? { riseMetres: STAIRS_DEFAULT_RISE_METRES };
  const t = resolvePlanTransform(cfg, null);
  const n = stairsStepCount(stairs);
  const risers = stairsRiserCount(stairs);
  const rise = stairs.riseMetres;
  const { width: w, height: h } = g;
  const world = (u: number, v: number) => {
    const p = rotateAbout(g, u, v);
    return planPointToWorld(t, p.x, p.y);
  };
  // World directions of the local axes (independent of where on the rect they are measured).
  const o = world(0, 0);
  const uAxis = world(w, 0);
  const vAxis = world(0, h);
  const ux = uAxis.x - o.x;
  const uz = uAxis.z - o.z;
  const vx = vAxis.x - o.x;
  const vz = vAxis.z - o.z;
  const widthM = Math.hypot(ux, uz);
  const runM = Math.hypot(vx, vz);
  const yaw = Math.atan2(-uz, ux);
  // After the yaw a box's local +z points along (sin yaw, cos yaw); it must follow +v.
  const zFollowsV = Math.sin(yaw) * vx + Math.cos(yaw) * vz >= 0;
  const depth = runM / n;
  const floor = t.floorY;
  const base = stairs.baseMetres ?? 0;

  const steps: StairsBox3d[] = [];
  const treads: StairsBox3d[] = [];
  const treadColor = stairs.treadColor3d ?? null;
  for (let k = 0; k < n; k += 1) {
    // Step k = 0 is the lowest one at the bottom (+v) edge.
    const vc = h - ((k + 0.5) * h) / n;
    const c = world(w / 2, vc);
    // Solid from the hall floor up to the step top (the part below `base` hides in the deck).
    const height = base + ((k + 1) * rise) / risers;
    const cap = treadColor ? Math.min(TREAD_THICKNESS, height / 2) : 0;
    steps.push({
      x: c.x,
      y: floor + (height - cap) / 2,
      z: c.z,
      width: widthM,
      height: height - cap,
      depth,
      yaw,
      pitch: 0,
    });
    if (cap > 0) {
      treads.push({
        x: c.x,
        y: floor + height - cap / 2,
        z: c.z,
        width: widthM,
        height: cap,
        depth,
        yaw,
        pitch: 0,
      });
    }
  }

  const rails: StairsBox3d[] = [];
  if (stairs.handrails) {
    const lead = Math.hypot(runM, rise);
    const slope = Math.atan2(rise, runM);
    // Rails sit 5 cm inside the side edges (plan units along the width).
    const inset = Math.min((0.05 * w) / Math.max(widthM, 1e-6), w / 4);
    for (const u of [inset, w - inset]) {
      const bottom = world(u, h);
      const top = world(u, 0);
      rails.push({
        x: (bottom.x + top.x) / 2,
        y: floor + base + rise / 2 + RAIL_HEIGHT,
        z: (bottom.z + top.z) / 2,
        width: RAIL_THICKNESS,
        height: RAIL_THICKNESS,
        depth: lead,
        yaw,
        pitch: zFollowsV ? slope : -slope,
      });
      // Posts in the middle of the lowest and of the highest step.
      for (const k of n > 1 ? [0, n - 1] : [0]) {
        const post = world(u, h - ((k + 0.5) * h) / n);
        rails.push({
          x: post.x,
          y: floor + base + ((k + 1) * rise) / risers + RAIL_HEIGHT / 2,
          z: post.z,
          width: RAIL_THICKNESS,
          height: RAIL_HEIGHT,
          depth: RAIL_THICKNESS,
          yaw,
          pitch: 0,
        });
      }
    }
  }
  return { steps, treads, treadColor, rails, color: stairs.color3d ?? STAIRS_DEFAULT_COLOR_3D };
}
