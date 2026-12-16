import { describe, expect, it } from 'vitest';
import {
  defaultProp3dStyle,
  elementLayout,
  elementStyleSchema,
  footprintFitPx,
  planToDocument,
  prop3dAssetIds,
  prop3dElements,
  prop3dIconPaths,
  prop3dPlacement,
  seatMapDocumentSchema,
  seatMapFileSchema,
  stripForeignTypeStyle,
  type ElementGeometry,
  type SeatView3d,
} from '../src';

const MODEL = '11111111-1111-4111-8111-111111111111';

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

const cfg = (over: Record<string, number> = {}): Pick<SeatView3d, 'planToWorld'> =>
  ({
    planToWorld: {
      default: {
        scaleX: 0.05,
        scaleY: 0.05,
        rotation: 0,
        offsetX: 1,
        offsetZ: 2,
        floorY: 0.5,
        ...over,
      },
      sections: [],
    },
  }) as unknown as Pick<SeatView3d, 'planToWorld'>;

const prop = (style: Record<string, unknown> = {}, geometry: ElementGeometry = rect()) => ({
  geometry,
  style: { prop3d: { modelAssetId: MODEL, ...style } } as never,
});

describe('prop3dPlacement', () => {
  it('puts the model at the footprint centre, on the floor plus the base height', () => {
    const p = prop3dPlacement(cfg(), prop({ baseMetres: 2 }))!;
    // centre (130, 220) -> x 1 + 130 * 0.05, z 2 + 220 * 0.05, y 0.5 + 2
    expect(p.position.x).toBeCloseTo(7.5);
    expect(p.position.z).toBeCloseTo(13);
    expect(p.position.y).toBeCloseTo(2.5);
    expect(p.widthM).toBeCloseTo(3);
    expect(p.depthM).toBeCloseTo(2);
    expect(p.scale).toBe(1);
  });

  it('adds the yaw offset to the element rotation and respects the plan rotation', () => {
    const base = prop3dPlacement(cfg(), prop({}, rect({ rotation: 30 })))!;
    const turned = prop3dPlacement(cfg(), prop({ yawOffsetDeg: 90 }, rect({ rotation: 30 })))!;
    expect(turned.yaw - base.yaw).toBeCloseTo(Math.PI / 2);
    const planRotated = prop3dPlacement(cfg({ rotation: 90 }), prop())!;
    const plain = prop3dPlacement(cfg(), prop())!;
    expect(Math.abs(planRotated.yaw - plain.yaw)).toBeCloseTo(Math.PI / 2);
  });

  it('follows a non-uniform plan scale', () => {
    const p = prop3dPlacement(cfg({ scaleY: 0.1 }), prop())!;
    expect(p.widthM).toBeCloseTo(3);
    expect(p.depthM).toBeCloseTo(4);
  });

  it('returns null for non-rect geometry', () => {
    expect(prop3dPlacement(cfg(), prop({}, point))).toBeNull();
  });
});

describe('footprint, filters and icon', () => {
  it('fits the footprint to the model size at its scale', () => {
    expect(footprintFitPx(cfg(), 3, 1.5, 2)).toEqual({ width: 120, height: 60 });
  });

  it('lists only rect PROP_3D elements that have a model', () => {
    const els = [
      { type: 'PROP_3D', ...prop() },
      { type: 'PROP_3D', ...prop({ modelAssetId: null }) },
      { type: 'PROP_3D', ...prop({}, point) },
      { type: 'SHAPE', ...prop() },
    ];
    expect(prop3dElements(els)).toHaveLength(1);
    expect(prop3dAssetIds(els)).toEqual([MODEL]);
  });

  it('draws a small icon only when the footprint is big enough', () => {
    expect(prop3dIconPaths(rect()).length).toBeGreaterThan(0);
    expect(prop3dIconPaths(rect({ width: 8, height: 8 }))).toEqual([]);
    expect(defaultProp3dStyle().prop3d?.modelAssetId).toBeNull();
  });

  it('labels the 2D symbol with the element label or the object label', () => {
    const l = (label: string | null, objectLabel?: string) =>
      elementLayout({
        type: 'PROP_3D',
        geometry: rect(),
        label,
        style: {
          prop3d: {
            modelAssetId: null,
            baseMetres: 0,
            scale: 1,
            yawOffsetDeg: 0,
            label: objectLabel,
          },
        },
      }).label;
    expect(l('PA', 'ignored')).toBe('PA');
    expect(l(null, 'Delay tower')).toBe('Delay tower');
    expect(l(null)).toBeNull();
  });
});

describe('schemas', () => {
  const doc = (element: Record<string, unknown>) => ({
    version: 1,
    name: 'Plan',
    canvasWidth: 1000,
    canvasHeight: 800,
    elements: [{ id: '00000000-0000-4000-8000-000000000001', ...element }],
  });

  it('accepts the hidden flag on any element kind and prop3d defaults', () => {
    expect(elementStyleSchema.parse({ hiddenInShop2d: true }).hiddenInShop2d).toBe(true);
    const parsed = elementStyleSchema.parse({ prop3d: { modelAssetId: MODEL } });
    expect(parsed.prop3d).toMatchObject({ baseMetres: 0, scale: 1, yawOffsetDeg: 0 });
    for (const type of ['STAGE', 'TEXT', 'LINE', 'STAIRS', 'PROP_3D']) {
      const geometry =
        type === 'LINE'
          ? {
              type: 'polyline',
              points: [
                { x: 0, y: 0 },
                { x: 5, y: 5 },
              ],
            }
          : type === 'TEXT'
            ? { type: 'point', x: 1, y: 1, rotation: 0 }
            : rect();
      expect(
        seatMapDocumentSchema.safeParse(doc({ type, geometry, style: { hiddenInShop2d: true } }))
          .success,
      ).toBe(true);
    }
  });

  it('requires a rectangle for PROP_3D and rejects bad parameters', () => {
    const ellipse = { type: 'ellipse', cx: 1, cy: 1, rx: 5, ry: 5, rotation: 0 };
    expect(
      seatMapDocumentSchema.safeParse(doc({ type: 'PROP_3D', geometry: ellipse })).success,
    ).toBe(false);
    expect(
      seatMapDocumentSchema.safeParse(
        doc({ type: 'PROP_3D', geometry: rect(), style: defaultProp3dStyle() }),
      ).success,
    ).toBe(true);
    const bad = (prop3d: Record<string, unknown>) =>
      seatMapDocumentSchema.safeParse(doc({ type: 'PROP_3D', geometry: rect(), style: { prop3d } }))
        .success;
    expect(bad({ modelAssetId: 'nope' })).toBe(false);
    expect(bad({ scale: 0 })).toBe(false);
    expect(bad({ unknown: 1 })).toBe(false);
  });

  it('keeps PROP_3D in plan files and clears the model asset on import', () => {
    const file = seatMapFileSchema.parse({
      format: 'tix-seatmap',
      version: 2,
      exportedAt: 'x',
      source: { appVersion: '1' },
      plan: {
        name: 'P',
        canvasWidth: 1000,
        canvasHeight: 800,
        elements: [
          {
            id: 'e1',
            type: 'PROP_3D',
            geometry: rect(),
            style: { hiddenInShop2d: true, prop3d: { modelAssetId: MODEL } },
          },
        ],
      },
    });
    let n = 0;
    const out = planToDocument(file, {
      uuid: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
      symbolIds: new Map(),
      imageIds: new Map(),
      modelIds: new Map(),
      backgroundAssetId: null,
    });
    expect(out.elements[0]!.style.prop3d?.modelAssetId).toBeNull();
    expect(out.elements[0]!.style.hiddenInShop2d).toBe(true);
  });
});

describe('stripForeignTypeStyle', () => {
  const prop3d = { modelAssetId: null, baseMetres: 1, scale: 1, yawOffsetDeg: 0 };
  it("keeps a type's own keys and drops the other type's", () => {
    expect(stripForeignTypeStyle('PROP_3D', { prop3d }).prop3d).toEqual(prop3d);
    expect(stripForeignTypeStyle('SHAPE', { prop3d })).toEqual({});
    const style = { fill: '#112233', prop3d } as never;
    expect(stripForeignTypeStyle('STAIRS', style)).toEqual({ fill: '#112233' });
  });
});
