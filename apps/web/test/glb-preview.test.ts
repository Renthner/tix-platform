// Rotation steps and camera fit of the 3D model preview (run via `pnpm --filter @tix/web test`).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PREVIEW_FOV_DEG,
  fitDistance,
  previewCamera,
  stepPreview,
  stepYaw,
} from '../src/lib/glb-preview.ts';

test('rotation steps wrap around in both directions', () => {
  assert.equal(stepPreview(0, 1), 1);
  assert.equal(stepPreview(3, 1), 0);
  assert.equal(stepPreview(0, -1), 3);
  assert.equal(stepPreview(2, -1), 1);
  let step = 0;
  for (let i = 0; i < 4; i += 1) step = stepPreview(step, 1);
  assert.equal(step, 0);
});

test('a step is a quarter turn', () => {
  assert.equal(stepYaw(0), 0);
  assert.ok(Math.abs(stepYaw(1) - Math.PI / 2) < 1e-12);
  assert.ok(Math.abs(stepYaw(3) - (3 * Math.PI) / 2) < 1e-12);
  assert.ok(Math.abs(stepYaw(-1) - (3 * Math.PI) / 2) < 1e-12);
});

test('the fit distance keeps the bounding sphere inside the narrower field of view', () => {
  const r = 2;
  const wide = fitDistance(r, 40, 4 / 3, 1);
  const tall = fitDistance(r, 40, 0.5, 1);
  // sphere radius = d * sin(half fov) at the limiting axis
  assert.ok(Math.abs(wide * Math.sin((40 * Math.PI) / 360) - r) < 1e-9);
  assert.ok(tall > wide);
  assert.ok(fitDistance(r, 40, 4 / 3, 1.2) > wide);
  assert.ok(Number.isFinite(fitDistance(0, 40, 1)));
});

test('the camera looks at the centre from front-right above at the fit distance', () => {
  const centre = { x: 1, y: 2, z: 3 };
  const cam = previewCamera(centre, 1.5, 4 / 3);
  const dx = cam.x - centre.x;
  const dy = cam.y - centre.y;
  const dz = cam.z - centre.z;
  assert.ok(dx > 0 && dy > 0 && dz > 0);
  assert.ok(Math.abs(Math.hypot(dx, dy, dz) - fitDistance(1.5, PREVIEW_FOV_DEG, 4 / 3)) < 1e-9);
});
