// Before any schema is built (the browser CSP forbids zod's eval probe).
import '../zod-config';
import { z } from 'zod';
import { hexColorSchema } from '../schemas/common';

/**
 * Optional 3D scene config of a seat map (`seat_maps.view_3d`): a hall shell (binary glTF from
 * the media library), how plan coordinates map into that model's world and a few props. Chairs
 * are never part of the model – the viewer renders them at runtime from the seats.
 *
 * World units are metres, Y is up. Plan coordinates (canvas px, origin top-left) are mapped per
 * section: `world.x = offsetX + (cos(r) * px * scaleX - sin(r) * py * scaleY)`,
 * `world.z = offsetZ + (sin(r) * px * scaleX + cos(r) * py * scaleY)`, `world.y = floorY`
 * (r = `rotation` in degrees). A section without its own entry uses `planToWorld.default`.
 */

const uuid = z.uuid();
const metres = z.number().min(-100_000).max(100_000);
const degrees = z.number().min(-360).max(360);
const scale = z.number().positive().min(0.000001).max(100_000);
const size = z.number().positive().max(1_000);

export const VIEW3D_MAX_SECTIONS = 500;
export const VIEW3D_MAX_PROPS = 200;
/** Bounds of `baseLight`, the factor on the viewer's built-in lights. */
export const VIEW3D_BASE_LIGHT = { min: 0.05, max: 1.5 } as const;

const vec3 = z.strictObject({ x: metres, y: metres, z: metres });

const planTransformFields = {
  /** Metres per plan pixel along plan X (default: 1 px = 1 cm). */
  scaleX: scale.default(0.01),
  /** Metres per plan pixel along plan Y. */
  scaleY: scale.default(0.01),
  /** Rotation of the section's plan around the vertical axis, degrees. */
  rotation: degrees.default(0),
  offsetX: metres.default(0),
  offsetZ: metres.default(0),
  /** Height of the section's floor in the model (metres). */
  floorY: metres.default(0),
};

/** Local key of an embedded 3D model in a plan file (`models[].key`). */
const fileModelKey = z.string().min(1).max(40);
const modelKeyField = { modelKey: fileModelKey.nullable().optional() };

const view3dPropShape = {
  id: z.string().trim().min(1).max(64),
  label: z.string().trim().max(120).default(''),
  kind: z.enum(['box', 'model']),
  /** `model` props: a VENUE_MODEL media asset; null in portable plan files. */
  assetId: uuid.nullable().default(null),
  size: z.strictObject({ w: size, h: size, d: size }),
  position: vec3,
  rotY: degrees.default(0),
  /** Uniform scale on top of `size`. */
  scale: z.number().positive().min(0.001).max(1_000).default(1),
  color: hexColorSchema.default('#6b7280'),
};
const onlyModelPropsHaveAssets = {
  path: ['assetId'],
  message: 'Only model props reference an asset',
};

export const view3dPropSchema = z
  .strictObject(view3dPropShape)
  .refine((p) => p.kind === 'model' || p.assetId === null, onlyModelPropsHaveAssets);

/** Plan-file form of a prop: `modelKey` points at an embedded model (file version 3). */
const planView3dPropSchema = z
  .strictObject({ ...view3dPropShape, ...modelKeyField })
  .refine((p) => p.kind === 'model' || p.assetId === null, onlyModelPropsHaveAssets)
  .refine((p) => p.kind === 'model' || !p.modelKey, {
    path: ['modelKey'],
    message: 'Only model props reference a model',
  });

const view3dSeatStyleShape = {
  chairModelAssetId: uuid.nullable().default(null),
  scale: z.number().positive().min(0.001).max(1_000).default(1),
  /** Vertical offset of the chair model relative to the seat floor (metres). */
  yOffset: metres.default(0),
  /** Extra rotation around the vertical axis on top of the seat's own orientation (degrees). */
  rotYOffset: degrees.default(0),
  /** Colour multiplied onto the chair material; null = model colours. */
  tint: hexColorSchema.nullable().default(null),
};

/**
 * How every seat is drawn: an uploaded GLB chair (VENUE_MODEL asset) placed at the seat, or – when
 * `chairModelAssetId` is null – the viewer's built-in procedural chair as a fallback only.
 */
export const view3dSeatStyleSchema = z.strictObject(view3dSeatStyleShape);

/**
 * Default field of view of the first-person view by distance: the farther back a seat is (horizontal
 * distance eye -> look target), the narrower the start fov, so the stage does not look so far away.
 * `fov = clamp(base * (1 - narrowingPerMetre/100 * max(0, distance - referenceDistance)), min, max)`.
 * Defaults: one zoom step is a factor 1.15, so 6 steps at 27 m versus 0 at 3.3 m = 65 degrees * 0.431.
 */
export const view3dFovSchema = z
  .strictObject({
    enabled: z.boolean().default(true),
    /** Fov (degrees) at and below `referenceDistance`. */
    base: z.number().min(10).max(120).default(65),
    /** Distance (metres) up to which the base fov is used. */
    referenceDistance: z.number().min(0).max(1_000).default(3.3),
    /** Percent of the base fov removed per metre beyond the reference distance. */
    narrowingPerMetre: z.number().min(0).max(20).default(2.4),
    min: z.number().min(10).max(120).default(25),
    max: z.number().min(10).max(120).default(90),
  })
  .refine((f) => f.min <= f.max, { path: ['max'], message: 'max must be >= min' });
export type View3dFov = z.infer<typeof view3dFovSchema>;

/** Fields shared by the stored and the plan-file form; `sectionId` is a UUID in the database and a local plan key in plan files. */
function view3dShape<S extends z.ZodType<string>>(sectionId: S) {
  return {
    /** VENUE_MODEL media asset of the hall shell; null = no model yet. */
    modelAssetId: uuid.nullable().default(null),
    /** Metres per model unit (glTF is metres by spec; some exporters use cm / mm). */
    unitScale: z.number().positive().min(0.0001).max(1_000).default(1),
    modelTransform: z
      .strictObject({
        x: metres.default(0),
        y: metres.default(0),
        z: metres.default(0),
        rotY: degrees.default(0),
      })
      .prefault({}),
    /**
     * Factor on the viewer's built-in lights only (environment, hemisphere, sun, fill); below 1
     * darkens the hall so that emissive materials and lights of the models stand out.
     */
    baseLight: z.number().min(VIEW3D_BASE_LIGHT.min).max(VIEW3D_BASE_LIGHT.max).default(1),
    /** Eye height above the seat's floor (metres). */
    eyeHeight: z.number().min(0.2).max(5).default(1.2),
    /** Default first-person fov by seat distance. */
    fov: view3dFovSchema.prefault({}),
    /** Fixed view target (world metres); null = look towards the stage / front. */
    lookAt: vec3.nullable().default(null),
    planToWorld: z
      .strictObject({
        default: z.strictObject(planTransformFields).prefault({}),
        sections: z
          .array(z.strictObject({ sectionId, ...planTransformFields }))
          .max(VIEW3D_MAX_SECTIONS)
          .default([]),
      })
      .prefault({}),
  };
}

function checkView3d(
  v: { planToWorld: { sections: { sectionId: string }[] }; props: { id: string }[] },
  ctx: z.RefinementCtx,
) {
  const seen = new Set<string>();
  v.planToWorld.sections.forEach((s, i) => {
    if (seen.has(s.sectionId)) {
      ctx.addIssue({
        code: 'custom',
        path: ['planToWorld', 'sections', i, 'sectionId'],
        message: 'Duplicate section',
      });
    }
    seen.add(s.sectionId);
  });
  const props = new Set<string>();
  v.props.forEach((p, i) => {
    if (props.has(p.id)) {
      ctx.addIssue({ code: 'custom', path: ['props', i, 'id'], message: 'Duplicate prop id' });
    }
    props.add(p.id);
  });
}

/** Stored / API form: sections referenced by id. */
export const seatView3dSchema = z
  .strictObject({
    ...view3dShape(uuid),
    props: z.array(view3dPropSchema).max(VIEW3D_MAX_PROPS).default([]),
    seatStyle: view3dSeatStyleSchema.prefault({}),
  })
  .superRefine(checkView3d);
export type SeatView3d = z.infer<typeof seatView3dSchema>;
export type SeatView3dInput = z.input<typeof seatView3dSchema>;

/**
 * Portable plan-file form: sections referenced by local plan key, asset ids always null. Since
 * file version 3 the models are referenced by `modelKey` / `chairModelKey` / `props[].modelKey`
 * (keys of the file's embedded `models`).
 */
export const planSeatView3dSchema = z
  .strictObject({
    ...view3dShape(z.string().min(1).max(40)),
    ...modelKeyField,
    props: z.array(planView3dPropSchema).max(VIEW3D_MAX_PROPS).default([]),
    seatStyle: z
      .strictObject({
        ...view3dSeatStyleShape,
        chairModelKey: fileModelKey.nullable().optional(),
      })
      .prefault({}),
  })
  .superRefine(checkView3d);
export type PlanSeatView3d = z.infer<typeof planSeatView3dSchema>;

/** Every media asset id a 3D config references (hall model, chair model, model props). */
export function view3dAssetIds(
  view: Pick<SeatView3d, 'modelAssetId' | 'props' | 'seatStyle'>,
): string[] {
  const ids = new Set<string>();
  if (view.modelAssetId) ids.add(view.modelAssetId);
  if (view.seatStyle.chairModelAssetId) ids.add(view.seatStyle.chairModelAssetId);
  for (const p of view.props) if (p.assetId) ids.add(p.assetId);
  return [...ids];
}

/** Public payload of an event's 3D view (identical shape; only built when the view is usable). */
export type PublicSeatView3d = SeatView3d;
