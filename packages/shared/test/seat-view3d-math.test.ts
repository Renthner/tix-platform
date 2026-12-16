import { describe, expect, it } from 'vitest';
import {
  clampFov,
  clampLook,
  defaultFovForDistance,
  poseDistance,
  directionFromAngles,
  firstPersonPose,
  fitPlanToWorld,
  lookAngles,
  mixHex,
  planFacingToWorld,
  planPointToWorld,
  resolvePlanTransform,
  seatInstanceColor,
  seatLook3d,
  stagePlanCenter,
  planSeatView3dSchema,
  seatView3dSchema,
} from '../src';

const SECTION = '5b0e7a64-9c5e-4a3e-8d0a-2f6f0c7a3333';
const base = seatView3dSchema.parse({});

describe('plan to world', () => {
  it('maps with scale, rotation and offset', () => {
    const t = {
      ...base.planToWorld.default,
      scaleX: 0.5,
      scaleY: 0.5,
      rotation: 90,
      offsetX: 10,
      offsetZ: 20,
    };
    const p = planPointToWorld(t, 4, 0);
    expect(p.x).toBeCloseTo(10);
    expect(p.z).toBeCloseTo(22);
    expect(p.y).toBe(0);
  });

  it('uses the section entry, else the default', () => {
    const cfg = seatView3dSchema.parse({
      planToWorld: { default: { offsetX: 1 }, sections: [{ sectionId: SECTION, offsetX: 7 }] },
    });
    expect(resolvePlanTransform(cfg, SECTION).offsetX).toBe(7);
    expect(resolvePlanTransform(cfg, 'other').offsetX).toBe(1);
    expect(resolvePlanTransform(cfg, null).offsetX).toBe(1);
  });

  it('a seat with rotation 0 faces plan up (towards -z with identity mapping)', () => {
    const f = planFacingToWorld(base.planToWorld.default, 0);
    expect(f.dx).toBeCloseTo(0);
    expect(f.dz).toBeCloseTo(-1);
    // rotation.y that turns a +Z model to face -Z
    expect(Math.abs(f.yaw)).toBeCloseTo(Math.PI);
  });

  it('rotating the seat 90 degrees clockwise faces plan right (+x)', () => {
    const f = planFacingToWorld(base.planToWorld.default, 90);
    expect(f.dx).toBeCloseTo(1);
    expect(f.dz).toBeCloseTo(0);
  });
});

describe('first person pose', () => {
  const seat = { s: SECTION, x: 100, y: 200, o: 0 };

  it('eye is above the floor and a fixed lookAt wins', () => {
    const cfg = seatView3dSchema.parse({
      eyeHeight: 1.1,
      lookAt: { x: 5, y: 3, z: -4 },
      planToWorld: { default: { floorY: 2 } },
    });
    const pose = firstPersonPose(cfg, seat, { x: 0, y: 0 });
    expect(pose.position.y).toBeCloseTo(3.1);
    expect(pose.target).toEqual({ x: 5, y: 3, z: -4 });
  });

  it('looks at the stage element, else straight ahead', () => {
    const cfg = seatView3dSchema.parse({});
    const stage = firstPersonPose(cfg, seat, { x: 100, y: 0 });
    expect(stage.target.x).toBeCloseTo(stage.position.x);
    expect(stage.target.z).toBeLessThan(stage.position.z);
    const ahead = firstPersonPose(cfg, seat, null);
    expect(ahead.target.z).toBeCloseTo(ahead.position.z - 10);
  });

  it('look angles round trip', () => {
    const a = lookAngles({ x: 0, y: 0, z: 0 }, { x: 3, y: 1, z: 4 });
    const d = directionFromAngles(a.yaw, a.pitch);
    const len = Math.hypot(3, 1, 4);
    expect(d.x * len).toBeCloseTo(3);
    expect(d.y * len).toBeCloseTo(1);
    expect(d.z * len).toBeCloseTo(4);
  });

  it('clamps look and fov', () => {
    expect(clampLook(500, -500)).toEqual({ yaw: 140, pitch: -60 });
    expect(clampLook(-190, 0).yaw).toBe(170);
    expect(clampLook(180, 0).yaw).toBe(180);
    expect(clampLook(10, 10)).toEqual({ yaw: 10, pitch: 10 });
    expect(clampFov(5)).toBe(25);
    expect(clampFov(200)).toBe(90);
  });
});

describe('calibration', () => {
  const truth = { scaleX: 0.02, scaleY: 0.02, rotation: 35, offsetX: -12, offsetZ: 8, floorY: 0 };

  it('recovers the transform exactly from two seats', () => {
    const plan = [
      { x: 100, y: 50 },
      { x: 700, y: 420 },
    ];
    const points = plan.map((p) => {
      const w = planPointToWorld(truth, p.x, p.y);
      return { px: p.x, py: p.y, wx: w.x, wz: w.z };
    });
    const fit = fitPlanToWorld(points)!;
    expect(fit.scale).toBeCloseTo(0.02, 5);
    expect(fit.rotation).toBeCloseTo(35, 4);
    expect(fit.offsetX).toBeCloseTo(-12, 4);
    expect(fit.offsetZ).toBeCloseTo(8, 4);
    expect(fit.rms).toBeLessThan(1e-4);
  });

  it('fits noisy reference points with a small residual', () => {
    const plan = [
      { x: 0, y: 0 },
      { x: 500, y: 0 },
      { x: 0, y: 400 },
      { x: 500, y: 400 },
    ];
    const noise = [0.02, -0.03, 0.01, -0.02];
    const points = plan.map((p, i) => {
      const w = planPointToWorld(truth, p.x, p.y);
      return { px: p.x, py: p.y, wx: w.x + noise[i]!, wz: w.z - noise[i]! };
    });
    const fit = fitPlanToWorld(points)!;
    expect(fit.scale).toBeCloseTo(0.02, 3);
    expect(fit.rms).toBeLessThan(0.1);
  });

  it('recovers different x / y scales with >= 3 seats when anisotropic', () => {
    const base = {
      scaleX: 0.012,
      scaleY: 0.0174,
      rotation: 0,
      offsetX: -9.12,
      offsetZ: -16.087,
      floorY: 0,
    };
    for (const tr of [base, { ...base, rotation: 20 }]) {
      const points = [
        { x: 100, y: 50 },
        { x: 700, y: 80 },
        { x: 300, y: 600 },
        { x: 800, y: 700 },
      ].map((p) => {
        const w = planPointToWorld(tr, p.x, p.y);
        return { px: p.x, py: p.y, wx: w.x, wz: w.z };
      });
      const fit = fitPlanToWorld(points, { anisotropic: true })!;
      expect(fit.scaleX).toBeCloseTo(tr.scaleX, 5);
      expect(fit.scaleY).toBeCloseTo(tr.scaleY, 5);
      expect(fit.rotation).toBeCloseTo(tr.rotation, 3);
      expect(fit.offsetX).toBeCloseTo(tr.offsetX, 3);
      expect(fit.offsetZ).toBeCloseTo(tr.offsetZ, 3);
      expect(fit.rms).toBeLessThan(1e-3);
      expect(fitPlanToWorld(points)!.rms).toBeGreaterThan(0.05);
    }
  });

  it('stays uniform with two seats or a degenerate axis', () => {
    const a = fitPlanToWorld(
      [
        { px: 0, py: 0, wx: 0, wz: 0 },
        { px: 100, py: 50, wx: 2, wz: 1 },
      ],
      { anisotropic: true },
    )!;
    expect(a.scaleX).toBe(a.scaleY);
    const row = [0, 100, 200].map((x) => ({ px: x, py: 10, wx: x * 0.02, wz: 0 }));
    const b = fitPlanToWorld(row, { anisotropic: true })!;
    expect(b.scaleX).toBe(b.scaleY);
  });

  it('rejects too few or coincident points', () => {
    expect(fitPlanToWorld([{ px: 1, py: 1, wx: 0, wz: 0 }])).toBeNull();
    expect(
      fitPlanToWorld([
        { px: 1, py: 1, wx: 0, wz: 0 },
        { px: 1, py: 1, wx: 5, wz: 5 },
      ]),
    ).toBeNull();
  });

  it('normalises rotation to (-180, 180]', () => {
    const fit = fitPlanToWorld([
      { px: 0, py: 0, wx: 0, wz: 0 },
      { px: 10, py: 0, wx: -10, wz: 0 },
    ])!;
    expect(fit.rotation).toBe(180);
  });
});

describe('seat colours', () => {
  const colors = {
    inOtherCartColor: '#111111',
    soldColor: '#222222',
    blockedColor: '#333333',
    selectionColor: '#444444',
  };
  it('state colours win over category and tint', () => {
    expect(seatInstanceColor('taken', false, colors, '#ff0000', '#00ff00')).toBe('#222222');
    expect(seatInstanceColor('locked', false, colors, null, null)).toBe('#111111');
    expect(seatInstanceColor('mine', false, colors, null, null)).toBe('#444444');
    expect(seatInstanceColor('free', true, colors, null, null)).toBe('#333333');
  });
  it('free seats use the tint, else a light category colour', () => {
    expect(seatInstanceColor('free', false, colors, '#ff0000', '#00ff00')).toBe('#00ff00');
    expect(seatInstanceColor('free', false, colors, '#000000', null)).toBe(
      mixHex('#000000', '#ffffff', 0.55),
    );
    expect(seatInstanceColor('free', false, colors, null, null)).toBe('#ffffff');
  });
});

describe('seat look', () => {
  const colors = {
    inOtherCartColor: '#f59e0b',
    soldColor: '#9ca3af',
    blockedColor: '#6b7280',
    selectionColor: '#22d3ee',
  };
  it('free seats keep their model, category as marker, tint only when set', () => {
    expect(seatLook3d('free', false, colors, '#ff0000', null)).toEqual({
      kind: 'free',
      marker: '#ff0000',
      tint: null,
    });
    expect(seatLook3d('free', false, colors, '#ff0000', '#00ff00').tint).toBe('#00ff00');
  });
  it('other states', () => {
    expect(seatLook3d('taken', false, colors, '#ff0000', '#00ff00').kind).toBe('taken');
    expect(seatLook3d('free', true, colors, null, null).kind).toBe('taken');
    expect(seatLook3d('locked', false, colors, null, null).marker).toBe('#f59e0b');
    expect(seatLook3d('mine', false, colors, null, null).kind).toBe('mine');
    expect(seatLook3d('mine', false, colors, null, null).marker).toBe('#22d3ee');
    expect(
      seatLook3d('mine', false, { ...colors, selectionColor: '#0f172a' }, null, null).marker,
    ).toBe('#22d3ee');
    expect(
      seatLook3d('mine', false, { ...colors, selectionColor: '#ffcc00' }, null, null).marker,
    ).toBe('#ffcc00');
  });
});

describe('stage centre', () => {
  it('uses the first STAGE element', () => {
    const rect = (x: number) => ({
      type: 'rect' as const,
      x,
      y: 0,
      width: 100,
      height: 40,
      rotation: 0,
      cornerRadius: 0,
    });
    expect(
      stagePlanCenter([
        { type: 'TEXT', geometry: rect(0) },
        { type: 'STAGE', geometry: rect(200) },
      ]),
    ).toEqual({ x: 250, y: 20 });
    expect(stagePlanCenter([])).toBeNull();
  });
});

import {
  clampOrbitDistance,
  clampOrbitTarget,
  easeTowards,
  groundBasis,
  moveTargetOnGround,
  panTargetByDrag,
  zoomTargetShift,
} from '../src/seating/view3d-math';

describe('overview navigation maths', () => {
  const bounds = { min: { x: 0, y: 0, z: 0 }, max: { x: 40, y: 10, z: 20 } };

  it('groundBasis: az 0 looks along +z, right is -x', () => {
    const b = groundBasis(0);
    expect(b.forward.x).toBeCloseTo(0);
    expect(b.forward.z).toBeCloseTo(1);
    expect(b.right.x).toBeCloseTo(-1);
    expect(b.right.z).toBeCloseTo(0);
  });

  it('dragging right moves the target against the drag (scene follows the cursor)', () => {
    const t = panTargetByDrag({ x: 0, y: 1, z: 0 }, 0, Math.PI / 2, 10, 60, 600, 100, 0);
    expect(t.x).toBeGreaterThan(0); // right = -x, target moves along -right = +x
    expect(t.y).toBe(1);
    expect(t.z).toBeCloseTo(0);
  });

  it('dragging down moves the target forward on the ground', () => {
    const t = panTargetByDrag({ x: 0, y: 1, z: 0 }, 0, Math.PI / 2, 10, 60, 600, 0, 50);
    expect(t.z).toBeGreaterThan(0);
    expect(t.x).toBeCloseTo(0);
  });

  it('pan distance scales with the distance', () => {
    const near = panTargetByDrag({ x: 0, y: 0, z: 0 }, 0, 1, 5, 60, 600, 0, 100);
    const far = panTargetByDrag({ x: 0, y: 0, z: 0 }, 0, 1, 20, 60, 600, 0, 100);
    expect(far.z / near.z).toBeCloseTo(4);
  });

  it('keyboard move follows the viewing direction', () => {
    const t = moveTargetOnGround({ x: 0, y: 2, z: 0 }, Math.PI / 2, 1, 0, 3);
    expect(t.x).toBeCloseTo(3);
    expect(t.z).toBeCloseTo(0);
    expect(t.y).toBe(2);
  });

  it('clampOrbitTarget keeps the target in the hall plus margin and above the floor', () => {
    const t = clampOrbitTarget({ x: 500, y: -5, z: -500 }, bounds);
    expect(t.x).toBeCloseTo(44);
    expect(t.z).toBeCloseTo(-4);
    expect(t.y).toBeGreaterThan(0);
    const inside = clampOrbitTarget({ x: 10, y: 3, z: 5 }, bounds);
    expect(inside).toEqual({ x: 10, y: 3, z: 5 });
    expect(clampOrbitTarget({ x: 0, y: 99, z: 0 }, bounds).y).toBe(10);
  });

  it('clampOrbitDistance respects min and max', () => {
    expect(clampOrbitDistance(0.1, 20)).toBe(2);
    expect(clampOrbitDistance(1000, 20)).toBe(80);
    expect(clampOrbitDistance(30, 20)).toBe(30);
  });

  it('zoomTargetShift keeps the cursor point fixed', () => {
    const t = zoomTargetShift({ x: 1, y: 2, z: 3 }, { x: 5, y: 0, z: 5 }, { x: 4, y: 0, z: 7 });
    expect(t).toEqual({ x: 2, y: 2, z: 1 });
  });

  it('easeTowards approaches and snaps', () => {
    const a = easeTowards({ x: 0, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }, 0.05);
    expect(a.x).toBeGreaterThan(0);
    expect(a.x).toBeLessThan(10);
    expect(easeTowards({ x: 9.999, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }, 0.016)).toEqual({
      x: 10,
      y: 0,
      z: 0,
    });
  });
});

describe('default fov by distance', () => {
  const fov = base.fov;
  it('keeps the base fov at the reference distance and closer', () => {
    expect(defaultFovForDistance(fov, 3.3)).toBe(65);
    expect(defaultFovForDistance(fov, 1)).toBe(65);
  });
  it('is about six zoom steps (1.15 each) narrower at 27 m', () => {
    const v = defaultFovForDistance(fov, 27);
    expect(65 / v).toBeCloseTo(Math.pow(1.15, 6), 1);
  });
  it('clamps to min/max and honours disabled', () => {
    expect(defaultFovForDistance(fov, 500)).toBe(fov.min);
    expect(defaultFovForDistance({ ...fov, enabled: false }, 27)).toBe(65);
    expect(defaultFovForDistance({ ...fov, base: 120, max: 90 }, 0)).toBe(90);
  });
  it('measures the horizontal pose distance and rejects min > max', () => {
    expect(poseDistance({ position: { x: 0, y: 5, z: 0 }, target: { x: 3, y: 0, z: 4 } })).toBe(5);
    expect(seatView3dSchema.safeParse({ fov: { min: 50, max: 40 } }).success).toBe(false);
  });
  it('is part of the portable plan form with the same defaults', () => {
    expect(planSeatView3dSchema.parse({}).fov).toEqual(base.fov);
    expect(base.fov).toMatchObject({ enabled: true, base: 65, referenceDistance: 3.3 });
  });
});
