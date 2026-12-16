import { describe, expect, it } from 'vitest';
import {
  elementLabelHandlePoint,
  elementLabelOffsetFor,
  elementLayout,
  elementStyleSchema,
  type ElementGeometry,
  type ElementStyle,
} from '../src';

const rect = (rotation = 0): ElementGeometry => ({
  type: 'rect',
  x: 0,
  y: 0,
  width: 200,
  height: 100,
  rotation,
  cornerRadius: 0,
});
const el = (geometry: ElementGeometry, style: ElementStyle = {}, label = 'Stage') => ({
  type: 'STAGE' as const,
  geometry,
  label,
  style,
});

describe('element label offset', () => {
  it('validates the style strictly', () => {
    expect(elementStyleSchema.safeParse({ labelOffset: { x: 5, y: -3 } }).success).toBe(true);
    expect(elementStyleSchema.safeParse({ labelOffset: { x: 5 } }).success).toBe(false);
    expect(elementStyleSchema.safeParse({ labelOffset: { x: 5, y: 1, z: 2 } }).success).toBe(false);
    expect(elementStyleSchema.safeParse({ labelOffset: { x: 1e9, y: 0 } }).success).toBe(false);
  });

  it('shifts the label from the default position', () => {
    const base = elementLayout(el(rect()));
    const moved = elementLayout(el(rect(), { labelOffset: { x: 30, y: -10 } }));
    expect(moved.text!.cx).toBeCloseTo(base.text!.cx + 30, 6);
    expect(moved.text!.cy).toBeCloseTo(base.text!.cy - 10, 6);
  });

  it('moves the symbol together with the label (shape and point branch)', () => {
    const sym = { symbolId: 'x', symbolSize: 20 };
    const base = elementLayout(el(rect(), sym));
    const moved = elementLayout(el(rect(), { ...sym, labelOffset: { x: 30, y: -10 } }));
    expect(moved.symbol!.cx).toBeCloseTo(base.symbol!.cx + 30, 6);
    expect(moved.symbol!.cy).toBeCloseTo(base.symbol!.cy - 10, 6);
    expect(moved.text!.cy - moved.symbol!.cy).toBeCloseTo(base.text!.cy - base.symbol!.cy, 6);
    const pt: ElementGeometry = { type: 'point', x: 50, y: 60, rotation: 0 };
    const pb = elementLayout({ type: 'FACILITY', geometry: pt, label: 'WC', style: sym });
    const pm = elementLayout({
      type: 'FACILITY',
      geometry: pt,
      label: 'WC',
      style: { ...sym, labelOffset: { x: 5, y: 7 } },
    });
    expect(pm.symbol!.cx).toBeCloseTo(pb.symbol!.cx + 5, 6);
    expect(pm.symbol!.cy).toBeCloseTo(pb.symbol!.cy + 7, 6);
  });

  it('keeps the symbol when there is no label to move', () => {
    const sym = { symbolId: 'x', symbolSize: 20 };
    const a = elementLayout(el(rect(), sym, ''));
    const b = elementLayout(el(rect(), { ...sym, labelOffset: { x: 30, y: 0 } }, ''));
    expect(b.symbol).toEqual(a.symbol);
  });

  it('rotates the offset with a rotated rectangle', () => {
    const base = elementLayout(el(rect(90)));
    const moved = elementLayout(el(rect(90), { labelOffset: { x: 30, y: 0 } }));
    expect(moved.text!.cx - base.text!.cx).toBeCloseTo(0, 6);
    expect(moved.text!.cy - base.text!.cy).toBeCloseTo(30, 6);
  });

  it('does not shrink with an offset but shrinks without', () => {
    const long = 'A very long stage name that cannot fit';
    const fitted = elementLayout(el(rect(), { fontSize: 22 }, long));
    expect(fitted.fontSize).toBeLessThan(22);
    expect(long.length * fitted.fontSize * 0.58).toBeLessThanOrEqual(200);
    const free = elementLayout(el(rect(), { fontSize: 22, labelOffset: { x: 0, y: 0 } }, long));
    expect(free.fontSize).toBe(22);
  });

  it('fits labels in polygons and ellipses', () => {
    const poly: ElementGeometry = {
      type: 'polygon',
      points: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 50, y: 60 },
      ],
    };
    const l = elementLayout(el(poly, { fontSize: 30 }, 'Triangle stage'));
    expect(l.fontSize).toBeLessThan(30);
    const ell: ElementGeometry = { type: 'ellipse', cx: 50, cy: 50, rx: 50, ry: 30, rotation: 0 };
    expect(elementLayout(el(ell, { fontSize: 30 }, 'Round stage')).fontSize).toBeLessThan(30);
  });

  it('handle point and offset are inverse (also rotated)', () => {
    for (const rot of [0, 30, 90]) {
      const e = el(rect(rot), { labelOffset: { x: 12, y: -7 } });
      const p = elementLabelHandlePoint(e)!;
      const back = elementLabelOffsetFor({ ...e, style: {} }, p);
      expect(back.x).toBeCloseTo(12, 0);
      expect(back.y).toBeCloseTo(-7, 0);
    }
  });
});
