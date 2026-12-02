import { describe, expect, it } from 'vitest';
import {
  elementLayout,
  seatMapDocumentSchema,
  stairsBlocks3d,
  stairsElements,
  stairsLayout,
  stairsRiserCount,
  stairsStepCount,
  type ElementGeometry,
  type SeatView3d,
} from '../src';

const rect = (over: Partial<Extract<ElementGeometry, { type: 'rect' }>> = {}): ElementGeometry => ({
  type: 'rect',
  x: 100,
  y: 200,
  width: 60,
  height: 40,
  rotation: 0,
  cornerRadius: 0,
  ...over,
});

const point: ElementGeometry = { type: 'point', x: 0, y: 0, rotation: 0 };

const cfg = (rotation = 0): Pick<SeatView3d, 'planToWorld'> =>
  ({
    planToWorld: {
      default: { scaleX: 0.05, scaleY: 0.05, rotation, offsetX: 0, offsetZ: 0, floorY: 0.5 },
      sections: [],
    },
  }) as unknown as Pick<SeatView3d, 'planToWorld'>;

describe('stairsStepCount', () => {
  it('derives the count from the rise (~0.18 m risers) unless given', () => {
    expect(stairsStepCount({ riseMetres: 1.05 })).toBe(6);
    expect(stairsStepCount({ riseMetres: 0.05 })).toBe(1);
    expect(stairsStepCount({ riseMetres: 1.05, stepCount: 9 })).toBe(9);
  });

  it('counts stepCount + 1 risers for an explicit count, the derived count otherwise', () => {
    expect(stairsRiserCount({ riseMetres: 1.05, stepCount: 4 })).toBe(5);
    expect(stairsRiserCount({ riseMetres: 1.05 })).toBe(6);
  });
});

describe('stairsLayout', () => {
  it('draws step lines and an arrow towards -y at rotation 0', () => {
    const l = stairsLayout(rect(), { stairs: { riseMetres: 1.05 } })!;
    expect(l.stepCount).toBe(6);
    expect(l.stepLines).toHaveLength(6);
    const [from, to] = l.arrow.shaft;
    expect(to.y).toBeLessThan(from.y);
    expect(to.x).toBeCloseTo(from.x);
    expect(l.arrow.head[1]).toEqual(to);
    expect(l.stepLines[0]![0].x).toBeCloseTo(100);
    expect(l.stepLines[0]![1].x).toBeCloseTo(160);
  });

  it('draws stepCount + 1 riser lines for an explicit step count', () => {
    const l = stairsLayout(rect(), { stairs: { riseMetres: 1.05, stepCount: 4 } })!;
    expect(l.stepCount).toBe(4);
    expect(l.stepLines).toHaveLength(5);
  });

  it('turns the arrow with the rotation (90 degrees climbs towards +x)', () => {
    const l = stairsLayout(rect({ rotation: 90 }), { stairs: { riseMetres: 1 } })!;
    const [from, to] = l.arrow.shaft;
    expect(to.x).toBeGreaterThan(from.x);
    expect(to.y).toBeCloseTo(from.y);
  });

  it('caps the line count on small rectangles and ignores non-rect geometry', () => {
    const l = stairsLayout(rect({ height: 10 }), { stairs: { riseMetres: 3 } })!;
    expect(l.stepLines.length).toBeLessThanOrEqual(2);
    expect(stairsLayout(point, {})).toBeNull();
  });

  it('has a default fill and outline in elementLayout', () => {
    const l = elementLayout({ type: 'STAIRS', geometry: rect(), label: null, style: {} });
    expect(l.fill).toBe('#e2e8f0');
    expect(l.stroke).toBe('#475569');
  });
});

describe('stairsBlocks3d', () => {
  it('builds rising steps with the highest at the top edge (plan -y)', () => {
    const s = stairsBlocks3d(cfg(), {
      geometry: rect(),
      style: { stairs: { riseMetres: 1.05 } },
    })!;
    expect(s.steps).toHaveLength(6);
    expect(s.color).toBe('#111111');
    const first = s.steps[0]!;
    const last = s.steps[5]!;
    expect(first.height).toBeCloseTo(0.175);
    expect(last.height).toBeCloseTo(1.05);
    expect(last.y).toBeCloseTo(0.5 + 1.05 / 2);
    expect(first.width).toBeCloseTo(60 * 0.05);
    expect(first.depth).toBeCloseTo((40 * 0.05) / 6);
    // Plan y 200..240 -> world z 10..12: the highest step is at the smaller z.
    expect(last.z).toBeLessThan(first.z);
    expect(last.z).toBeCloseTo(10 + 2 / 6 / 2);
    expect(first.z).toBeCloseTo(12 - 2 / 6 / 2);
    expect(first.x).toBeCloseTo((100 + 30) * 0.05);
    expect(s.rails).toHaveLength(0);
    expect(s.treads).toHaveLength(0);
  });

  it('explicit stepCount = treads below the top surface (4 steps, stage is the 5th)', () => {
    const s = stairsBlocks3d(cfg(), {
      geometry: rect(),
      style: { stairs: { riseMetres: 1.05, stepCount: 4 } },
    })!;
    expect(s.steps.map((b) => +b.height.toFixed(4))).toEqual([0.21, 0.42, 0.63, 0.84]);
  });

  it('splits a tread cap off the step bodies when treadColor3d is set', () => {
    const s = stairsBlocks3d(cfg(), {
      geometry: rect(),
      style: { stairs: { riseMetres: 1.05, stepCount: 4, treadColor3d: '#ddbb88' } },
    })!;
    expect(s.treadColor).toBe('#ddbb88');
    expect(s.treads).toHaveLength(4);
    s.steps.forEach((b, k) => {
      expect(b.y + b.height / 2 + s.treads[k]!.height).toBeCloseTo(0.5 + 0.21 * (k + 1), 6);
      expect(s.treads[k]!.y + s.treads[k]!.height / 2).toBeCloseTo(0.5 + 0.21 * (k + 1), 6);
    });
  });

  it('follows the element rotation (90 degrees climbs towards +x)', () => {
    const s = stairsBlocks3d(cfg(), {
      geometry: rect({ rotation: 90 }),
      style: { stairs: { riseMetres: 1, stepCount: 4, color3d: '#334455' } },
    })!;
    expect(s.color).toBe('#334455');
    expect(s.steps[3]!.x).toBeGreaterThan(s.steps[0]!.x);
    expect(s.steps[3]!.z).toBeCloseTo(s.steps[0]!.z);
    expect(Math.cos(s.steps[0]!.yaw)).toBeCloseTo(0);
  });

  it('follows the plan mapping rotation too', () => {
    const s = stairsBlocks3d(cfg(90), {
      geometry: rect(),
      style: { stairs: { riseMetres: 1, stepCount: 4 } },
    })!;
    // Mapping rotated by 90 degrees: plan -y becomes world +x.
    expect(s.steps[3]!.x).toBeGreaterThan(s.steps[0]!.x);
  });

  it('starts from baseMetres: blocks stay solid from the floor, the top is base + rise', () => {
    const s = stairsBlocks3d(cfg(), {
      geometry: rect(),
      style: { stairs: { riseMetres: 0.75, baseMetres: 1.05, stepCount: 4 } },
    })!;
    const top = s.steps[s.steps.length - 1]!;
    // 4 treads + the top surface = 5 risers of 0.15 m.
    expect(top.y + top.height / 2).toBeCloseTo(0.5 + 1.05 + 0.6, 6);
    expect(s.steps[0]!.y + s.steps[0]!.height / 2).toBeCloseTo(0.5 + 1.05 + 0.15, 6);
    expect(s.steps[0]!.y - s.steps[0]!.height / 2).toBeCloseTo(0.5, 6);
  });

  it('adds handrails (two rails, four posts) when enabled', () => {
    const s = stairsBlocks3d(cfg(), {
      geometry: rect(),
      style: { stairs: { riseMetres: 1.05, handrails: true } },
    })!;
    expect(s.rails).toHaveLength(6);
    const rail = s.rails[0]!;
    expect(rail.pitch).toBeGreaterThan(0);
    expect(rail.depth).toBeGreaterThan(40 * 0.05);
  });

  it('returns null for non-rect geometry and filters stairs elements', () => {
    expect(stairsBlocks3d(cfg(), { geometry: point, style: {} })).toBeNull();
    const els = [
      { type: 'STAIRS', geometry: rect(), style: {} },
      { type: 'STAGE', geometry: rect(), style: {} },
      { type: 'STAIRS', geometry: point, style: {} },
    ];
    expect(stairsElements(els)).toHaveLength(1);
  });
});

describe('document schema', () => {
  const doc = (element: Record<string, unknown>) => ({
    version: 1,
    name: 'Plan',
    canvasWidth: 1000,
    canvasHeight: 800,
    elements: [{ id: '00000000-0000-4000-8000-000000000001', ...element }],
  });

  it('accepts STAIRS with rect geometry and stairs style', () => {
    const r = seatMapDocumentSchema.safeParse(
      doc({
        type: 'STAIRS',
        geometry: rect(),
        style: { stairs: { riseMetres: 1.05, stepCount: 6 } },
      }),
    );
    expect(r.success).toBe(true);
  });

  it('rejects non-rect stairs and bad stairs parameters', () => {
    const ellipse = { type: 'ellipse', cx: 1, cy: 1, rx: 5, ry: 5, rotation: 0 };
    expect(
      seatMapDocumentSchema.safeParse(doc({ type: 'STAIRS', geometry: ellipse })).success,
    ).toBe(false);
    const bad = (stairs: Record<string, unknown>) =>
      seatMapDocumentSchema.safeParse(doc({ type: 'STAIRS', geometry: rect(), style: { stairs } }))
        .success;
    expect(bad({ riseMetres: 0 })).toBe(false);
    expect(bad({ riseMetres: 1, stepCount: 1.5 })).toBe(false);
    expect(bad({ riseMetres: 1, unknown: true })).toBe(false);
  });
});
