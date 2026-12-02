/**
 * Pure maths of the still preview of a 3D model in the media library: four yaw steps of 90
 * degrees around the vertical axis and the camera distance that fits the model's bounding sphere.
 */

export const PREVIEW_STEPS = 4;
export const PREVIEW_SIZE = { width: 320, height: 240 } as const;
export const PREVIEW_FOV_DEG = 35;
/** Direction from the model centre to the camera: front, right and above (3/4 view). */
export const PREVIEW_VIEW_DIR = { x: 0.62, y: 0.5, z: 0.82 } as const;

/** Next / previous 90 degree step (0..3), wrapping around. */
export function stepPreview(step: number, direction: 1 | -1): number {
  return (((step + direction) % PREVIEW_STEPS) + PREVIEW_STEPS) % PREVIEW_STEPS;
}

/** Yaw of a step in radians. */
export function stepYaw(step: number): number {
  return ((((step % PREVIEW_STEPS) + PREVIEW_STEPS) % PREVIEW_STEPS) * Math.PI) / 2;
}

/**
 * Distance from the centre at which a sphere of `radius` fits entirely into the view, for the
 * narrower of the vertical and horizontal field of view; `margin` leaves some air around it.
 */
export function fitDistance(
  radius: number,
  verticalFovDeg: number,
  aspect: number,
  margin = 1.12,
): number {
  const half = (verticalFovDeg * Math.PI) / 360;
  const horizontalHalf = Math.atan(Math.tan(half) * aspect);
  return (Math.max(radius, 1e-6) * margin) / Math.sin(Math.min(half, horizontalHalf));
}

/** Camera position for a model centred at `centre` with bounding sphere `radius`. */
export function previewCamera(
  centre: { x: number; y: number; z: number },
  radius: number,
  aspect: number,
): { x: number; y: number; z: number } {
  const d = fitDistance(radius, PREVIEW_FOV_DEG, aspect);
  const len = Math.hypot(PREVIEW_VIEW_DIR.x, PREVIEW_VIEW_DIR.y, PREVIEW_VIEW_DIR.z);
  return {
    x: centre.x + (PREVIEW_VIEW_DIR.x / len) * d,
    y: centre.y + (PREVIEW_VIEW_DIR.y / len) * d,
    z: centre.z + (PREVIEW_VIEW_DIR.z / len) * d,
  };
}
