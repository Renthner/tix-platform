import { describe, expect, it } from 'vitest';
import {
  PUBLIC_MEDIA_KINDS,
  VIEW3D_MAX_PROPS,
  isMediaKindAllowed,
  isPubliclyServedMediaKind,
  mediaKindsFor,
  planSeatView3dSchema,
  seatMapFileSchema,
  seatView3dSchema,
  view3dAssetIds,
} from '../src';

const A = '5b0e7a64-9c5e-4a3e-8d0a-2f6f0c7a1111';
const B = '5b0e7a64-9c5e-4a3e-8d0a-2f6f0c7a2222';
const S1 = '5b0e7a64-9c5e-4a3e-8d0a-2f6f0c7a3333';

const box = (id: string) => ({
  id,
  kind: 'box',
  size: { w: 1, h: 1, d: 1 },
  position: { x: 0, y: 0, z: 0 },
});

describe('seatView3dSchema', () => {
  it('fills every default from an empty object', () => {
    const v = seatView3dSchema.parse({});
    expect(v).toMatchObject({
      modelAssetId: null,
      unitScale: 1,
      eyeHeight: 1.2,
      lookAt: null,
      modelTransform: { x: 0, y: 0, z: 0, rotY: 0 },
      planToWorld: {
        default: { scaleX: 0.01, scaleY: 0.01, rotation: 0, floorY: 0 },
        sections: [],
      },
      props: [],
      seatStyle: { chairModelAssetId: null, scale: 1, yOffset: 0, rotYOffset: 0, tint: null },
    });
  });

  it('is strict about unknown keys and bounded', () => {
    expect(seatView3dSchema.safeParse({ extra: 1 }).success).toBe(false);
    expect(seatView3dSchema.safeParse({ unitScale: 0 }).success).toBe(false);
    expect(seatView3dSchema.safeParse({ eyeHeight: 50 }).success).toBe(false);
    expect(seatView3dSchema.safeParse({ modelAssetId: 'nope' }).success).toBe(false);
    expect(seatView3dSchema.safeParse({ seatStyle: { shape: 'sofa' } }).success).toBe(false);
    expect(seatView3dSchema.safeParse({ seatStyle: { chairModelAssetId: 'x' } }).success).toBe(
      false,
    );
    expect(seatView3dSchema.safeParse({ seatStyle: { tint: 'red' } }).success).toBe(false);
    const props = Array.from({ length: VIEW3D_MAX_PROPS + 1 }, (_, i) => box(`p${i}`));
    expect(seatView3dSchema.safeParse({ props }).success).toBe(false);
    expect(seatView3dSchema.safeParse({ props: props.slice(0, 3) }).success).toBe(true);
  });

  it('rejects duplicate sections and prop ids; only model props carry an asset', () => {
    expect(
      seatView3dSchema.safeParse({
        planToWorld: { sections: [{ sectionId: S1 }, { sectionId: S1 }] },
      }).success,
    ).toBe(false);
    expect(seatView3dSchema.safeParse({ props: [box('a'), box('a')] }).success).toBe(false);
    expect(seatView3dSchema.safeParse({ props: [{ ...box('a'), assetId: A }] }).success).toBe(
      false,
    );
    expect(
      seatView3dSchema.safeParse({ props: [{ ...box('a'), kind: 'model', assetId: A }] }).success,
    ).toBe(true);
  });

  it('lists the referenced assets once', () => {
    const v = seatView3dSchema.parse({
      modelAssetId: A,
      seatStyle: { chairModelAssetId: S1 },
      props: [
        { ...box('1'), kind: 'model', assetId: A },
        { ...box('2'), kind: 'model', assetId: B },
        box('3'),
      ],
    });
    expect(view3dAssetIds(v).sort()).toEqual([A, B, S1].sort());
  });

  it('plan files reference sections by key', () => {
    expect(
      planSeatView3dSchema.safeParse({ planToWorld: { sections: [{ sectionId: 's1' }] } }).success,
    ).toBe(true);
    expect(
      seatView3dSchema.safeParse({ planToWorld: { sections: [{ sectionId: 's1' }] } }).success,
    ).toBe(false);
  });
});

describe('seat map file with a 3D scene', () => {
  const base = {
    format: 'tix-seatmap',
    version: 2,
    exportedAt: '2026-01-01T00:00:00Z',
    source: { appVersion: 'test' },
    plan: {
      name: 'Hall',
      canvasWidth: 1000,
      canvasHeight: 800,
      sections: [
        {
          id: 's1',
          type: 'STANDING',
          name: 'Floor',
          ticketLabel: 'Floor',
          capacity: 10,
          geometry: { type: 'rect', x: 0, y: 0, width: 100, height: 100, rotation: 0 },
        },
      ],
    },
  };

  it('accepts an optional view3d and still parses files without one', () => {
    const plain = seatMapFileSchema.safeParse(base);
    expect(plain.success).toBe(true);
    const withView = {
      ...base,
      view3d: { planToWorld: { sections: [{ sectionId: 's1' }] } },
    };
    const parsed = seatMapFileSchema.parse(withView);
    expect(parsed.view3d?.planToWorld.sections[0]?.sectionId).toBe('s1');
    expect(seatMapFileSchema.parse(base).view3d).toBeUndefined();
  });

  it('rejects a scene that references an unknown section key', () => {
    const bad = { ...base, view3d: { planToWorld: { sections: [{ sectionId: 'nope' }] } } };
    expect(seatMapFileSchema.safeParse(bad).success).toBe(false);
  });
});

describe('VENUE_MODEL media kind', () => {
  it('is served publicly but is not a public image kind and never an image to pick', () => {
    expect(isPubliclyServedMediaKind('VENUE_MODEL')).toBe(true);
    expect(PUBLIC_MEDIA_KINDS).not.toContain('VENUE_MODEL');
    expect(isMediaKindAllowed('VENUE_MODEL', 'public')).toBe(false);
    expect(isMediaKindAllowed('VENUE_MODEL', 'private')).toBe(false);
    expect(mediaKindsFor('private')).not.toContain('VENUE_MODEL');
    expect(isPubliclyServedMediaKind('TICKET_BACKGROUND')).toBe(false);
  });
});
