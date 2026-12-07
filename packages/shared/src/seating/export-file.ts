// Before any schema is built (the browser CSP forbids zod's eval probe).
import '../zod-config';
import { z } from 'zod';
import { SYMBOL_KINDS } from '../enums';
import { MEDIA_ACCEPTED_MIME, MEDIA_MAX_BYTES, MODEL_MAX_BYTES, SOUND_MAX_BYTES } from '../media';
import { hexColorSchema } from '../schemas/common';
import { planSeatView3dSchema } from './view3d';
import { translationsSchema } from '../translations-schema';
import {
  PROP3D_MAX_SOUNDS,
  elementStyleSchema,
  prop3dStyleSchema,
  seatMapSettingsSchema,
} from '../schemas/seat-map';
import {
  docElementSchema,
  docEntranceSchema,
  docRowSchema,
  docSeatSchema,
  docSectionSchema,
  seatMapDocumentSchema,
} from './document';

/**
 * Portable seat plan file (`*.tixplan.json`): one plan with all geometry, custom symbols and
 * images, but no database ids, orders or customer data. Entities refer to each other by short
 * local keys ("s1", "r3" …); the importer maps them to fresh UUIDs.
 *
 * Price categories are carried as name / colour references (`categoryKey` on sections and seats).
 * Master plans export their plan categories, event plans their price categories (without prices);
 * an import always creates plan categories on the new master plan.
 */

export const SEAT_MAP_FILE_FORMAT = 'tix-seatmap';
/** 2: content translations on sections / elements / entrances / plan settings. Version 1 files are still accepted. */
export const SEAT_MAP_FILE_VERSION = 4;
/** 3: models embedded as base64 (`data`); still readable, no longer written by the export. */
export const SEAT_MAP_FILE_VERSION_BASE64_MODELS = 3;
export const SEAT_MAP_FILE_MIN_VERSION = 1;
export const SEAT_MAP_FILE_EXTENSION = '.tixplan.json';
/**
 * Plan archive (`*.tixplan.zip`, file version 4): `plan.tixplan.json` + `models/<name>.glb`
 * (+ `sounds/<name>` for the sounds of 3D objects and an ignored `README.txt`). Each model and
 * sound of the JSON points at its entry with `file`.
 */
export const SEAT_MAP_ARCHIVE_EXTENSION = '.tixplan.zip';
export const SEAT_MAP_ARCHIVE_JSON_NAME = 'plan.tixplan.json';
export const SEAT_MAP_ARCHIVE_README_NAME = 'README.txt';
export const SEAT_MAP_ARCHIVE_MODELS_DIR = 'models/';
export const SEAT_MAP_ARCHIVE_SOUNDS_DIR = 'sounds/';
/** Entries of an archive (JSON, README, models, sounds and directory entries). */
export const SEAT_MAP_ARCHIVE_MAX_ENTRIES = 400;
/** Embedded 3D models (GLB, versions 3 and 4): at most this many entries … */
export const SEAT_MAP_MODELS_MAX_COUNT = 300;
/**
 * … and at most this many decoded bytes in total, models and sounds together (each file is also
 * limited to MODEL_MAX_BYTES / SOUND_MAX_BYTES).
 */
export const SEAT_MAP_MODELS_MAX_BYTES = 64 * 1024 * 1024;
/** Embedded sounds of 3D objects (together with the models below the archive entry limit). */
export const SEAT_MAP_SOUNDS_MAX_COUNT = 90;
/** Space for everything but the models (geometry, symbols, base64 images). */
export const SEAT_MAP_FILE_BASE_BYTES = 40 * 1024 * 1024;
/** Largest plan archive: the plan JSON + all models (stored, i.e. incompressible). */
export const SEAT_MAP_ARCHIVE_MAX_BYTES = SEAT_MAP_FILE_BASE_BYTES + SEAT_MAP_MODELS_MAX_BYTES;
/**
 * Hard cap of an uploaded plan file: the larger of a ZIP (plan JSON + models, 104 MiB) and a
 * version 3 JSON with base64 models (40 MiB + 4/3 of the models, about 125 MiB). Every layer that
 * reads the file (route body limit, parser, reverse proxy) derives from this constant.
 */
export const SEAT_MAP_FILE_MAX_BYTES =
  SEAT_MAP_FILE_BASE_BYTES + Math.ceil((SEAT_MAP_MODELS_MAX_BYTES * 4) / 3);
/** Uploads above this size are processed one at a time per process (see `runExclusive`). */
export const SEAT_MAP_FILE_HEAVY_BYTES = 4 * 1024 * 1024;

const key = z.string().min(1).max(40);
const nullableKey = key.nullable().default(null);
const base64 = z.string().max(Math.ceil((MEDIA_MAX_BYTES * 4) / 3) + 8);

export const planImageSchema = z.object({
  fileName: z.string().max(200),
  contentType: z.enum(MEDIA_ACCEPTED_MIME),
  width: z.number().int().positive().nullable().default(null),
  height: z.number().int().positive().nullable().default(null),
  dataBase64: base64,
});
export type PlanImage = z.infer<typeof planImageSchema>;

/**
 * An embedded 3D model (binary glTF) of version 3 files. Referenced by `key` from
 * `view3d.modelKey`, `view3d.seatStyle.chairModelKey`, `view3d.props[].modelKey` and
 * `elements[].style.prop3d.modelKey`; each distinct GLB (by hash) appears once.
 * Field names deliberately differ from images (`filename` / `data`).
 */
export const planModelSchema = z.object({
  key,
  filename: z.string().max(200),
  /** Lower-case hex SHA-256 of the decoded GLB bytes. */
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  sizeBytes: z.number().int().positive().max(MODEL_MAX_BYTES),
  /** Version 3: base64 of the GLB bytes. Exactly one of `data` / `file` is set. */
  data: z
    .string()
    .min(1)
    .max(Math.ceil((MODEL_MAX_BYTES * 4) / 3) + 8)
    .optional(),
  /** Version 4: archive path of the GLB (`models/<sha8>-<name>.glb`). Resolved by the archive reader. */
  file: z
    .string()
    .regex(/^models\/[A-Za-z0-9._-]{1,200}\.glb$/)
    .optional(),
});
export type PlanModel = z.infer<typeof planModelSchema>;

/**
 * An embedded sound of 3D objects, referenced by `key` from
 * `elements[].style.prop3d.soundKeys`; each distinct file (by hash) appears once.
 */
export const planSoundSchema = z.object({
  key,
  filename: z.string().max(200),
  /** Lower-case hex SHA-256 of the file bytes. */
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  sizeBytes: z.number().int().positive().max(SOUND_MAX_BYTES),
  /** Plain JSON file: base64 of the bytes. Exactly one of `data` / `file` is set. */
  data: z
    .string()
    .min(1)
    .max(Math.ceil((SOUND_MAX_BYTES * 4) / 3) + 8)
    .optional(),
  /** Archive: path of the file (`sounds/<sha8>-<name>.<ext>`). */
  file: z
    .string()
    .regex(/^sounds\/[A-Za-z0-9._-]{1,200}\.(mp3|ogg|wav|m4a)$/)
    .optional(),
});
export type PlanSound = z.infer<typeof planSoundSchema>;

export const planSymbolSchema = z.object({
  key,
  name: z.string().trim().min(1).max(120),
  kind: z.enum(SYMBOL_KINDS),
  viewBox: z.string().max(100),
  /** Complete SVG document; re-sanitised on import. */
  svg: z.string().max(60_000),
  colorize: z.boolean(),
  /** Key of a built-in symbol; the importer prefers the target's own copy of it. */
  builtinKey: z.string().max(80).nullable().default(null),
});
export type PlanSymbol = z.infer<typeof planSymbolSchema>;

export const planCategorySchema = z.object({
  key,
  name: z.string().trim().min(1).max(120),
  color: hexColorSchema,
  translations: translationsSchema.default({}),
});
export type PlanCategory = z.infer<typeof planCategorySchema>;

const planSection = docSectionSchema
  .omit({ priceCategoryId: true })
  .extend({ id: key, entranceId: nullableKey, categoryKey: nullableKey });
const planRow = docRowSchema.extend({ id: key, sectionId: key });
const planElement = docElementSchema.omit({ assetId: true }).extend({
  id: key,
  sectionId: nullableKey,
  imageKey: nullableKey,
  style: elementStyleSchema
    .extend({
      symbolId: key.optional(),
      // Media asset ids are not portable: models and sounds travel by key.
      prop3d: prop3dStyleSchema
        .omit({ soundAssetIds: true })
        .extend({
          modelKey: key.nullable().optional(),
          soundKeys: z.array(key).max(PROP3D_MAX_SOUNDS).optional(),
        })
        .optional(),
    })
    .default({}),
});
const planSeat = docSeatSchema.omit({ priceCategoryId: true }).extend({
  id: key,
  sectionId: key,
  rowId: nullableKey,
  tableElementId: nullableKey,
  companionOfSeatId: nullableKey,
  symbolId: nullableKey,
  categoryKey: nullableKey,
});
const planEntrance = docEntranceSchema.extend({ id: key });

export const seatMapFilePlanSchema = z.object({
  name: z.string().trim().min(1).max(120),
  canvasWidth: z.number().int().min(100).max(100_000),
  canvasHeight: z.number().int().min(100).max(100_000),
  settings: seatMapSettingsSchema
    .extend({ defaultSeatSymbolId: key.nullable().optional() })
    .prefault({}),
  entrances: z.array(planEntrance).max(200).default([]),
  sections: z.array(planSection).max(2_000).default([]),
  rows: z.array(planRow).max(10_000).default([]),
  elements: z.array(planElement).max(5_000).default([]),
  seats: z.array(planSeat).max(100_000).default([]),
});
export type SeatMapFilePlan = z.infer<typeof seatMapFilePlanSchema>;

export const seatMapFileSchema = z
  .object({
    format: z.literal(SEAT_MAP_FILE_FORMAT),
    version: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
    exportedAt: z.string().max(40),
    source: z.object({ appVersion: z.string().max(40) }),
    plan: seatMapFilePlanSchema,
    categories: z.array(planCategorySchema).max(200).default([]),
    symbols: z.array(planSymbolSchema).max(500).default([]),
    /** Images of IMAGE elements, referenced by `imageKey`. */
    images: z.array(planImageSchema.extend({ key })).max(50).default([]),
    background: planImageSchema.nullable().default(null),
    /**
     * Optional 3D seat view scene (added without a version bump: older readers ignore the field).
     * Sections are referenced by plan key. Media assets are not portable: `modelAssetId` and
     * prop `assetId`s are always null in a file; since version 3 the models travel in `models`
     * and are referenced by key (`modelKey` …).
     */
    view3d: planSeatView3dSchema.optional(),
    /** Versions 3 / 4: the GLB models of the 3D view and of 3D objects (optional at export). */
    models: z.array(planModelSchema).max(SEAT_MAP_MODELS_MAX_COUNT).default([]),
    /** Sounds of 3D objects; only present when the plan uses some and exports its files. */
    sounds: z.array(planSoundSchema).max(SEAT_MAP_SOUNDS_MAX_COUNT).optional(),
  })
  .superRefine((file, ctx) => {
    const symbols = new Set(file.symbols.map((s) => s.key));
    const images = new Set(file.images.map((i) => i.key));
    const categories = new Set(file.categories.map((c) => c.key));
    const fail = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: 'custom', path, message });
    const dupKeys = (name: string, keys: string[]) => {
      if (new Set(keys).size !== keys.length) fail([name], 'Duplicate key');
    };
    dupKeys(
      'symbols',
      file.symbols.map((s) => s.key),
    );
    dupKeys(
      'images',
      file.images.map((i) => i.key),
    );
    dupKeys(
      'categories',
      file.categories.map((c) => c.key),
    );
    const symbolRef = (id: string | null | undefined, path: (string | number)[]) => {
      if (id && !symbols.has(id)) fail(path, 'Unknown symbol key');
    };
    symbolRef(file.plan.settings.defaultSeatSymbolId, ['plan', 'settings', 'defaultSeatSymbolId']);
    file.plan.seats.forEach((s, i) => {
      symbolRef(s.symbolId, ['plan', 'seats', i, 'symbolId']);
      if (s.categoryKey && !categories.has(s.categoryKey))
        fail(['plan', 'seats', i, 'categoryKey'], 'Unknown category key');
    });
    file.plan.sections.forEach((s, i) => {
      if (s.categoryKey && !categories.has(s.categoryKey))
        fail(['plan', 'sections', i, 'categoryKey'], 'Unknown category key');
    });
    dupKeys(
      'models',
      file.models.map((m) => m.key),
    );
    const models = new Set(file.models.map((m) => m.key));
    const modelRef = (ref: string | null | undefined, path: (string | number)[]) => {
      if (!ref) return;
      if (file.version < 3) fail(path, 'Model references need file version 3');
      else if (!models.has(ref)) fail(path, 'Unknown model key');
    };
    if (file.models.length > 0 && file.version < 3) fail(['models'], 'Models need file version 3');
    file.models.forEach((m, i) => {
      if ((m.data === undefined) === (m.file === undefined))
        fail(['models', i], 'A model needs exactly one of data / file');
      if (m.file !== undefined && file.version < 4)
        fail(['models', i, 'file'], 'Model files need file version 4');
    });
    const soundList = file.sounds ?? [];
    dupKeys(
      'sounds',
      soundList.map((s) => s.key),
    );
    if (soundList.length > 0 && file.version < 3) fail(['sounds'], 'Sounds need file version 3');
    soundList.forEach((s, i) => {
      if ((s.data === undefined) === (s.file === undefined))
        fail(['sounds', i], 'A sound needs exactly one of data / file');
      if (s.file !== undefined && file.version < 4)
        fail(['sounds', i, 'file'], 'Sound files need file version 4');
    });
    const soundKeys = new Set(soundList.map((s) => s.key));
    file.plan.elements.forEach((e, i) =>
      e.style.prop3d?.soundKeys?.forEach((ref, j) => {
        if (!soundKeys.has(ref))
          fail(['plan', 'elements', i, 'style', 'prop3d', 'soundKeys', j], 'Unknown sound key');
      }),
    );
    const embedded = [...file.models, ...soundList].reduce((n, m) => n + m.sizeBytes, 0);
    if (embedded > SEAT_MAP_MODELS_MAX_BYTES) {
      fail(['models'], 'The models are too large in total');
    }
    modelRef(file.view3d?.modelKey, ['view3d', 'modelKey']);
    modelRef(file.view3d?.seatStyle.chairModelKey, ['view3d', 'seatStyle', 'chairModelKey']);
    file.view3d?.props.forEach((p, i) => modelRef(p.modelKey, ['view3d', 'props', i, 'modelKey']));
    file.plan.elements.forEach((e, i) =>
      modelRef(e.style.prop3d?.modelKey, ['plan', 'elements', i, 'style', 'prop3d', 'modelKey']),
    );
    const sectionKeys = new Set(file.plan.sections.map((s) => s.id));
    file.view3d?.planToWorld.sections.forEach((s, i) => {
      if (!sectionKeys.has(s.sectionId))
        fail(['view3d', 'planToWorld', 'sections', i, 'sectionId'], 'Unknown section key');
    });
    file.plan.elements.forEach((e, i) => {
      symbolRef(e.style.symbolId, ['plan', 'elements', i, 'style', 'symbolId']);
      if (e.type === 'STAIRS' && e.geometry.type !== 'rect')
        fail(['plan', 'elements', i, 'geometry'], 'Stairs need a rectangle');
      if (e.type === 'PROP_3D' && e.geometry.type !== 'rect')
        fail(['plan', 'elements', i, 'geometry'], '3D objects need a rectangle');
      if (e.type === 'IMAGE' && (!e.imageKey || !images.has(e.imageKey)))
        fail(['plan', 'elements', i, 'imageKey'], 'Image missing');
      if (e.imageKey && !images.has(e.imageKey))
        fail(['plan', 'elements', i, 'imageKey'], 'Unknown');
    });
  });
export type SeatMapFile = z.infer<typeof seatMapFileSchema>;

/**
 * For writing a file: leaves out `view3d.baseLight` at its default, so that older releases (strict
 * schema) can still import plans that do not use it. Apply after the last schema parse, which
 * fills the default in again.
 */
export function omitDefaultBaseLight(file: SeatMapFile): SeatMapFile {
  if (file.view3d?.baseLight !== 1) return file;
  const { baseLight: _, ...view3d } = file.view3d;
  return { ...file, view3d: view3d as NonNullable<SeatMapFile['view3d']> };
}

/**
 * The editor document the plan describes, with every local key mapped to the given id.
 * Used by the importer and to validate the structure of a file before anything is stored.
 */
export function planToDocument(
  file: SeatMapFile,
  map: {
    uuid: () => string;
    symbolIds: ReadonlyMap<string, string>;
    imageIds: ReadonlyMap<string, string>;
    /** Model key of the file → media asset id (3D models). */
    modelIds: ReadonlyMap<string, string>;
    /** Sound key of the file → media asset id; a key that is not in the map is dropped. */
    soundIds?: ReadonlyMap<string, string>;
    backgroundAssetId: string | null;
  },
) {
  const { plan } = file;
  const ids = new Map<string, string>();
  const id = (k: string): string => {
    let v = ids.get(k);
    if (!v) {
      v = map.uuid();
      ids.set(k, v);
    }
    return v;
  };
  const opt = (k: string | null | undefined) => (k ? id(k) : null);
  const sym = (k: string | null | undefined) => (k ? (map.symbolIds.get(k) ?? null) : null);
  return {
    version: 1,
    name: plan.name,
    canvasWidth: plan.canvasWidth,
    canvasHeight: plan.canvasHeight,
    backgroundAssetId: map.backgroundAssetId,
    settings: {
      ...plan.settings,
      ...(plan.settings.defaultSeatSymbolId
        ? { defaultSeatSymbolId: sym(plan.settings.defaultSeatSymbolId) }
        : {}),
    },
    entrances: plan.entrances.map((e) => ({ ...e, id: id(`e:${e.id}`) })),
    categories: file.categories.map((c, i) => ({
      id: id(`c:${c.key}`),
      name: c.name,
      color: c.color,
      translations: c.translations,
      sortOrder: i,
    })),
    sections: plan.sections.map(({ categoryKey, ...s }) => ({
      ...s,
      id: id(`s:${s.id}`),
      entranceId: opt(s.entranceId && `e:${s.entranceId}`),
      priceCategoryId: opt(categoryKey && `c:${categoryKey}`),
    })),
    rows: plan.rows.map((r) => ({ ...r, id: id(`r:${r.id}`), sectionId: id(`s:${r.sectionId}`) })),
    elements: plan.elements.map(({ imageKey, ...e }) => {
      const { symbolId, ...style } = e.style;
      const mapped = sym(symbolId);
      return {
        ...e,
        id: id(`el:${e.id}`),
        sectionId: opt(e.sectionId && `s:${e.sectionId}`),
        assetId: imageKey ? (map.imageIds.get(imageKey) ?? null) : null,
        style: {
          ...style,
          ...(style.prop3d
            ? (() => {
                const { modelKey, soundKeys, ...prop3d } = style.prop3d;
                // Two keys with identical bytes share one asset: no duplicate ids.
                const sounds = [
                  ...new Set((soundKeys ?? []).flatMap((k) => map.soundIds?.get(k) ?? [])),
                ];
                return {
                  prop3d: {
                    ...prop3d,
                    modelAssetId: modelKey ? (map.modelIds.get(modelKey) ?? null) : null,
                    ...(sounds.length ? { soundAssetIds: sounds } : {}),
                  },
                };
              })()
            : {}),
          ...(mapped ? { symbolId: mapped } : {}),
        },
      };
    }),
    seats: plan.seats.map(({ categoryKey, ...s }) => ({
      ...s,
      id: id(`p:${s.id}`),
      sectionId: id(`s:${s.sectionId}`),
      rowId: opt(s.rowId && `r:${s.rowId}`),
      tableElementId: opt(s.tableElementId && `el:${s.tableElementId}`),
      companionOfSeatId: opt(s.companionOfSeatId && `p:${s.companionOfSeatId}`),
      symbolId: sym(s.symbolId),
      priceCategoryId: opt(categoryKey && `c:${categoryKey}`),
    })),
  } satisfies z.input<typeof seatMapDocumentSchema>;
}

/** Counts shown in the import preview. */
export interface SeatMapFileSummary {
  name: string;
  exportedAt: string;
  sections: number;
  seatedSections: number;
  standingSections: number;
  rows: number;
  seats: number;
  elements: number;
  entrances: number;
  symbols: number;
  categories: { name: string; color: string }[];
  hasBackground: boolean;
  images: number;
  /** Embedded 3D models and their decoded size. */
  models: number;
  modelBytes: number;
}

export function summarizeSeatMapFile(file: SeatMapFile): SeatMapFileSummary {
  const { plan } = file;
  return {
    name: plan.name,
    exportedAt: file.exportedAt,
    sections: plan.sections.length,
    seatedSections: plan.sections.filter((s) => s.type === 'SEATED').length,
    standingSections: plan.sections.filter((s) => s.type === 'STANDING').length,
    rows: plan.rows.length,
    seats: plan.seats.length,
    elements: plan.elements.length,
    entrances: plan.entrances.length,
    symbols: file.symbols.length,
    categories: file.categories.map((c) => ({ name: c.name, color: c.color })),
    hasBackground: file.background !== null,
    images: file.images.length,
    models: file.models.length,
    modelBytes: file.models.reduce((n, m) => n + m.sizeBytes, 0),
  };
}
