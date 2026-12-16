import type { ElementGeometry, ElementStyle, Point, Prop3dStyle } from '../schemas/seat-map';
import {
  planFacingToWorld,
  planPointToWorld,
  resolvePlanTransform,
  type Vec3,
} from './view3d-math';
import type { SeatView3d } from './view3d';

/**
 * PROP_3D plan elements: any 3D object (PA, FOH, instrument, podium, balcony module …) placed,
 * rotated and sized in the 2D editor. Rect geometry = footprint + rotation; the model's origin is
 * put at the floor centre of the footprint (elevated by `baseMetres`), its front (glTF +Z) faces
 * plan "up" at rotation 0. ONE source of truth for the 2D symbol and the 3D placement.
 */

const RAD = Math.PI / 180;

type RectGeometry = Extract<ElementGeometry, { type: 'rect' }>;

export const PROP3D_DEFAULT_SIZE_PX = { width: 60, height: 40 } as const;

/** Default style of a new 3D object (no model chosen yet). */
export function defaultProp3dStyle(): ElementStyle {
  return { prop3d: { modelAssetId: null, baseMetres: 0, scale: 1, yawOffsetDeg: 0 } };
}

export function resolveProp3dStyle(style: Pick<ElementStyle, 'prop3d'>): Prop3dStyle {
  return {
    modelAssetId: style.prop3d?.modelAssetId ?? null,
    baseMetres: style.prop3d?.baseMetres ?? 0,
    scale: style.prop3d?.scale ?? 1,
    yawOffsetDeg: style.prop3d?.yawOffsetDeg ?? 0,
    ...(style.prop3d?.label ? { label: style.prop3d.label } : {}),
    ...(style.prop3d?.soundAssetIds?.length ? { soundAssetIds: style.prop3d.soundAssetIds } : {}),
    ...(style.prop3d?.wobble !== undefined ? { wobble: style.prop3d.wobble } : {}),
  };
}

export interface Prop3dElementInput {
  geometry: ElementGeometry;
  style: Pick<ElementStyle, 'prop3d'>;
}

/** PROP_3D elements the 3D view can place: rect footprint and a model chosen. */
export function prop3dElements<T extends { type: string } & Prop3dElementInput>(
  elements: readonly T[],
): T[] {
  return elements.filter(
    (e) => e.type === 'PROP_3D' && e.geometry.type === 'rect' && !!e.style.prop3d?.modelAssetId,
  );
}

/**
 * Drops the type-specific style keys that do not belong to the element's type (`stairs` outside
 * STAIRS, `prop3d` outside PROP_3D), so a 3D model reference can never hide in another element.
 */
export function stripForeignTypeStyle<S extends Pick<ElementStyle, 'stairs' | 'prop3d'>>(
  type: string,
  style: S,
): S {
  if ((type === 'STAIRS' || !style.stairs) && (type === 'PROP_3D' || !style.prop3d)) return style;
  const { stairs, prop3d, ...rest } = style;
  return {
    ...rest,
    ...(type === 'STAIRS' && stairs ? { stairs } : {}),
    ...(type === 'PROP_3D' && prop3d ? { prop3d } : {}),
  } as S;
}

/** Every model asset id referenced by PROP_3D elements (for validation / media usage). */
export function prop3dAssetIds(
  elements: readonly { type: string; style: Pick<ElementStyle, 'prop3d'> }[],
): string[] {
  const ids = new Set<string>();
  for (const e of elements) {
    if (e.type === 'PROP_3D' && e.style.prop3d?.modelAssetId) ids.add(e.style.prop3d.modelAssetId);
  }
  return [...ids];
}

/** Every sound asset id referenced by PROP_3D elements (for validation / media usage). */
export function prop3dSoundIds(
  elements: readonly { type: string; style: Pick<ElementStyle, 'prop3d'> }[],
): string[] {
  const ids = new Set<string>();
  for (const e of elements) {
    if (e.type !== 'PROP_3D') continue;
    for (const id of e.style.prop3d?.soundAssetIds ?? []) ids.add(id);
  }
  return [...ids];
}

function rotateAbout(g: RectGeometry, u: number, v: number): Point {
  const c = Math.cos(g.rotation * RAD);
  const s = Math.sin(g.rotation * RAD);
  return { x: g.x + u * c - v * s, y: g.y + u * s + v * c };
}

export interface Prop3dPlacement {
  /** Origin of the model: footprint centre, floor + `baseMetres`. */
  position: Vec3;
  /** three.js `rotation.y` (radians) for a +Z-fronted model. */
  yaw: number;
  scale: number;
  /** Footprint in world metres (width along the element's local x, depth along local y). */
  widthM: number;
  depthM: number;
}

/** World placement of a PROP_3D element (default plan → world mapping: rotation and scale included). */
export function prop3dPlacement(
  cfg: Pick<SeatView3d, 'planToWorld'>,
  element: Prop3dElementInput,
): Prop3dPlacement | null {
  const g = element.geometry;
  if (g.type !== 'rect') return null;
  const p = resolveProp3dStyle(element.style);
  const t = resolvePlanTransform(cfg, null);
  const centre = rotateAbout(g, g.width / 2, g.height / 2);
  const at = planPointToWorld(t, centre.x, centre.y);
  const o = planPointToWorld(t, g.x, g.y);
  const uPlan = rotateAbout(g, g.width, 0);
  const vPlan = rotateAbout(g, 0, g.height);
  const u = planPointToWorld(t, uPlan.x, uPlan.y);
  const v = planPointToWorld(t, vPlan.x, vPlan.y);
  const facing = planFacingToWorld(t, g.rotation);
  return {
    position: { x: at.x, y: t.floorY + p.baseMetres, z: at.z },
    yaw: facing.yaw + p.yawOffsetDeg * RAD,
    scale: p.scale,
    widthM: Math.hypot(u.x - o.x, u.z - o.z),
    depthM: Math.hypot(v.x - o.x, v.z - o.z),
  };
}

/**
 * Footprint (plan px) that matches a model of `modelWidthM` x `modelDepthM` metres at `scale`
 * under the default plan → world mapping (the model's X axis follows the element's width).
 */
export function footprintFitPx(
  cfg: Pick<SeatView3d, 'planToWorld'>,
  modelWidthM: number,
  modelDepthM: number,
  scale = 1,
): { width: number; height: number } {
  const t = resolvePlanTransform(cfg, null);
  const round = (n: number) => Math.max(1, Math.round(n * 10) / 10);
  return {
    width: round((modelWidthM * scale) / Math.max(t.scaleX, 1e-9)),
    height: round((modelDepthM * scale) / Math.max(t.scaleY, 1e-9)),
  };
}

/** Small cube icon in the top-left corner of the footprint (2D symbol; plan coordinates). */
export function prop3dIconPaths(geometry: ElementGeometry): Point[][] {
  if (geometry.type !== 'rect') return [];
  const size = Math.min(16, Math.min(geometry.width, geometry.height) * 0.35);
  if (size < 5) return [];
  const inset = Math.min(3, size * 0.25);
  const a = size / 2;
  const pt = (x: number, y: number) => rotateAbout(geometry, inset + x, inset + y);
  const q = size / 4;
  // Hexagon outline of an isometric cube + the three inner edges meeting at the centre.
  return [
    [pt(a, 0), pt(size, q), pt(size, size - q), pt(a, size), pt(0, size - q), pt(0, q), pt(a, 0)],
    [pt(0, q), pt(a, a), pt(size, q)],
    [pt(a, a), pt(a, size)],
  ];
}
