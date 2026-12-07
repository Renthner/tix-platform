import { createHash, randomUUID } from 'node:crypto';
import {
  events,
  priceCategories,
  seatMaps,
  seats,
  svgSymbols,
  venues,
  withTransaction,
  type Transaction,
} from '@tix/db';
import {
  SEAT_MAP_FILE_FORMAT,
  SEAT_MAP_FILE_MAX_BYTES,
  SEAT_MAP_FILE_MIN_VERSION,
  SEAT_MAP_FILE_VERSION,
  SEAT_MAP_FILE_VERSION_BASE64_MODELS,
  seatView3dSchema,
  cleanTranslations,
  planToDocument,
  seatMapDocumentSchema,
  type PlanSeatView3d,
  type SeatView3d,
  omitDefaultBaseLight,
  seatMapFileSchema,
  type MediaAssetKind,
  type PlanImage,
  type SeatMapFile,
} from '@tix/shared';
import { and, count, eq, inArray, isNull } from 'drizzle-orm';
import { DomainError, requireCapability, type CoreContext } from '../context';
import { getMediaAsset, loadMediaBytes, uploadMediaAssetDetailed } from '../media';
import { deleteMediaAsset } from '../media-admin';
import { assertDemoUploadAllowed } from '../demo/mode';
import { sanitizeSvg } from '../symbols';
import { SaveAbort, applySeatMapDocument, getSeatMapMeta, loadSeatMapDocument } from './document';
import { getSeatMapView3d } from './view3d';
import {
  PlanModelExporter,
  attachModelBytes,
  attachSoundBytes,
  carryModelBytes,
  checkPlanModels,
  checkPlanSounds,
  pinPlanAssets,
  uploadPlanModels,
  uploadPlanSounds,
} from './export-models';
import { isZipBytes, readPlanArchive } from './export-archive';

/**
 * Seat plan export / import (`*.tixplan.json`, see `seatMapFileSchema`).
 *
 * Export is deterministic (entities are ordered by their editor order and keyed "s1", "r2" …),
 * so exporting an imported plan yields the same file apart from `exportedAt`, plan version
 * and name. Import always creates a NEW venue master plan; the plan is written through the
 * editor's own save routine so it is indistinguishable from an editor-created plan.
 */

type Doc = NonNullable<Awaited<ReturnType<typeof loadSeatMapDocument>>>;

const sorted = <T>(items: T[], ...keys: ((item: T) => string | number)[]): T[] =>
  [...items].sort((a, b) => {
    for (const k of keys) {
      const x = k(a);
      const y = k(b);
      if (x < y) return -1;
      if (x > y) return 1;
    }
    return 0;
  });

export async function exportImage(ctx: CoreContext, assetId: string): Promise<PlanImage> {
  const asset = await getMediaAsset(ctx, assetId);
  if (!asset) throw new DomainError('MEDIA_NOT_FOUND', 'An image of the plan is missing', 409);
  const bytes = await loadMediaBytes(ctx, assetId);
  return {
    fileName: asset.fileName,
    contentType: asset.mimeType as PlanImage['contentType'],
    width: asset.width,
    height: asset.height,
    dataBase64: Buffer.from(bytes.bytes).toString('base64'),
  };
}

/** Builds the export file of a venue master plan or an event plan (no orders, no customer data). */
export async function exportSeatMap(
  ctx: CoreContext,
  seatMapId: string,
  options: {
    appVersion?: string;
    /** Embed the GLB models as base64 (legacy file version 3). Default: off. */
    includeModels?: boolean;
  } = {},
): Promise<SeatMapFile> {
  return (
    await buildSeatMapExport(ctx, seatMapId, options, options.includeModels ? 'base64' : null)
  ).file;
}

/**
 * Export with the GLB models as separate files: the plan file (version 4, models referenced by
 * `models/<name>.glb`) plus the model bytes for the ZIP (`planArchiveStream`). Without models in
 * the plan `modelFiles` is empty and `file` is an ordinary plain-JSON export. Sounds of 3D
 * objects travel with the models (same map, `sounds/<name>`).
 */
export async function exportSeatMapArchive(
  ctx: CoreContext,
  seatMapId: string,
  options: { appVersion?: string } = {},
): Promise<{ file: SeatMapFile; modelFiles: Map<string, Uint8Array> }> {
  return buildSeatMapExport(ctx, seatMapId, options, 'files');
}

async function buildSeatMapExport(
  ctx: CoreContext,
  seatMapId: string,
  options: { appVersion?: string },
  models: 'base64' | 'files' | null,
): Promise<{ file: SeatMapFile; modelFiles: Map<string, Uint8Array> }> {
  requireCapability(ctx, 'storage');
  const meta = await getSeatMapMeta(ctx.db, seatMapId);
  const doc: Doc | null = await loadSeatMapDocument(ctx.db, seatMapId);
  if (!doc || !meta) throw new DomainError('NOT_FOUND', 'Seat map not found', 404);

  const counters: Record<string, number> = {};
  const next = (prefix: string) => `${prefix}${(counters[prefix] = (counters[prefix] ?? 0) + 1)}`;

  const entrances = sorted(
    doc.entrances,
    (e) => e.sortOrder,
    (e) => e.code,
  );
  const sections = sorted(
    doc.sections,
    (s) => s.sortOrder,
    (s) => s.name,
  );
  const sectionIdx = new Map(sections.map((s, i) => [s.id, i]));
  const rows = sorted(
    doc.rows,
    (r) => sectionIdx.get(r.sectionId) ?? 0,
    (r) => r.sortOrder,
    (r) => r.label,
  );
  const elements = sorted(
    doc.elements,
    (e) => e.zIndex,
    (e) => e.type,
    (e) => e.label ?? '',
    (e) => JSON.stringify(e.geometry),
  );
  const keyOf = new Map<string, string>();
  const keyed = (prefix: string, list: { id: string }[]) =>
    list.forEach((item) => keyOf.set(item.id, next(prefix)));
  keyed('e', entrances);
  keyed('s', sections);
  keyed('r', rows);
  keyed('el', elements);
  const rowIdx = new Map(rows.map((r, i) => [r.id, i]));
  const elementIdx = new Map(elements.map((e, i) => [e.id, i]));
  const seatList = sorted(
    doc.seats,
    (s) => sectionIdx.get(s.sectionId) ?? 0,
    (s) => (s.rowId ? (rowIdx.get(s.rowId) ?? 0) : 1e9),
    (s) => (s.tableElementId ? (elementIdx.get(s.tableElementId) ?? 0) : 1e9),
    (s) => s.position ?? 0,
    (s) => s.label,
    (s) => s.x,
    (s) => s.y,
  );
  keyed('p', seatList);

  // Symbols
  const symbolIds = new Set<string>();
  for (const s of doc.seats) if (s.symbolId) symbolIds.add(s.symbolId);
  for (const e of doc.elements) if (e.style.symbolId) symbolIds.add(e.style.symbolId);
  if (doc.settings.defaultSeatSymbolId) symbolIds.add(doc.settings.defaultSeatSymbolId);
  const symbolRows = symbolIds.size
    ? sorted(
        await ctx.db
          .select()
          .from(svgSymbols)
          .where(inArray(svgSymbols.id, [...symbolIds])),
        (s) => s.kind,
        (s) => s.name,
        (s) => s.markup,
      )
    : [];
  const symbolKey = new Map(symbolRows.map((s) => [s.id, next('sym')]));
  const sym = (id: string | null | undefined) => (id ? (symbolKey.get(id) ?? null) : null);

  // Categories (name / colour only)
  const categoryIds = new Set<string>();
  for (const s of doc.seats) if (s.priceCategoryId) categoryIds.add(s.priceCategoryId);
  for (const s of doc.sections) if (s.priceCategoryId) categoryIds.add(s.priceCategoryId);
  const categoryRows =
    meta.kind === 'TEMPLATE'
      ? sorted(
          doc.categories,
          (c) => c.sortOrder,
          (c) => c.name,
        )
      : categoryIds.size
        ? sorted(
            await ctx.db
              .select({
                id: priceCategories.id,
                name: priceCategories.name,
                color: priceCategories.color,
                translations: priceCategories.translations,
                sortOrder: priceCategories.sortOrder,
              })
              .from(priceCategories)
              .where(inArray(priceCategories.id, [...categoryIds])),
            (c) => c.sortOrder,
            (c) => c.name,
          )
        : [];
  const categoryKey = new Map(categoryRows.map((c) => [c.id, next('cat')]));
  const cat = (id: string | null) => (id ? (categoryKey.get(id) ?? null) : null);

  // Images
  const images: (PlanImage & { key: string })[] = [];
  const imageKey = new Map<string, string>();
  for (const e of elements) {
    if (!e.assetId || imageKey.has(e.assetId)) continue;
    const key = next('img');
    imageKey.set(e.assetId, key);
    images.push({ key, ...(await exportImage(ctx, e.assetId)) });
  }
  const background = doc.backgroundAssetId ? await exportImage(ctx, doc.backgroundAssetId) : null;

  const k = (id: string | null) => (id ? (keyOf.get(id) ?? null) : null);
  // 3D models: every distinct GLB once, referenced by key (view, chair, props, 3D objects).
  const exporter = models ? new PlanModelExporter(ctx, models) : null;
  const view3d = await exportView3d(ctx, seatMapId, keyOf, exporter);
  const elementModelKey = new Map<string, string | null>();
  const elementSoundKeys = new Map<string, string[]>();
  if (exporter) {
    for (const e of elements) {
      if (e.type === 'PROP_3D' && e.style.prop3d?.modelAssetId) {
        elementModelKey.set(e.id, await exporter.keyOf(e.style.prop3d.modelAssetId));
      }
      if (e.type === 'PROP_3D' && e.style.prop3d?.soundAssetIds?.length) {
        const keys: string[] = [];
        for (const id of e.style.prop3d.soundAssetIds) {
          const key = await exporter.soundKeyOf(id);
          if (key && !keys.includes(key)) keys.push(key);
        }
        elementSoundKeys.set(e.id, keys);
      }
    }
  }
  const file = {
    format: SEAT_MAP_FILE_FORMAT,
    // Files without models stay readable by installations that predate version 3.
    // Always the current version: elements and style keys of newer features (stairs, 3D objects,
    // label offsets, the 3D view …) would be misread by older installations, which therefore
    // answer "version not supported" instead of a confusing "invalid file".
    version:
      models === 'base64' && exporter?.models.length
        ? SEAT_MAP_FILE_VERSION_BASE64_MODELS
        : SEAT_MAP_FILE_VERSION,
    exportedAt: new Date().toISOString(),
    source: { appVersion: options.appVersion ?? 'unknown' },
    plan: {
      name: doc.name,
      canvasWidth: doc.canvasWidth,
      canvasHeight: doc.canvasHeight,
      settings: {
        ...doc.settings,
        defaultSeatSymbolId: sym(doc.settings.defaultSeatSymbolId),
      },
      entrances: entrances.map((e) => ({ ...e, id: keyOf.get(e.id)! })),
      sections: sections.map(({ priceCategoryId, ...s }) => ({
        ...s,
        id: keyOf.get(s.id)!,
        entranceId: k(s.entranceId),
        categoryKey: cat(priceCategoryId),
      })),
      rows: rows.map((r) => ({
        ...r,
        id: keyOf.get(r.id)!,
        sectionId: keyOf.get(r.sectionId)!,
      })),
      elements: elements.map(({ assetId, ...e }) => {
        const { symbolId, ...style } = e.style;
        const symbol = sym(symbolId);
        return {
          ...e,
          id: keyOf.get(e.id)!,
          sectionId: k(e.sectionId),
          imageKey: assetId ? (imageKey.get(assetId) ?? null) : null,
          style: {
            ...style,
            // Asset ids are never exported; with models the object points at the embedded model
            // and sounds.
            ...(style.prop3d
              ? {
                  prop3d: (({ soundAssetIds: _ids, ...prop3d }) => ({
                    ...prop3d,
                    modelAssetId: null,
                    ...(elementModelKey.get(e.id) ? { modelKey: elementModelKey.get(e.id) } : {}),
                    ...(elementSoundKeys.get(e.id)?.length
                      ? { soundKeys: elementSoundKeys.get(e.id) }
                      : {}),
                  }))(style.prop3d),
                }
              : {}),
            ...(symbol ? { symbolId: symbol } : {}),
          },
        };
      }),
      seats: seatList.map(({ priceCategoryId, ...s }) => ({
        ...s,
        id: keyOf.get(s.id)!,
        sectionId: keyOf.get(s.sectionId)!,
        rowId: k(s.rowId),
        tableElementId: k(s.tableElementId),
        companionOfSeatId: k(s.companionOfSeatId),
        symbolId: sym(s.symbolId),
        categoryKey: cat(priceCategoryId),
      })),
    },
    categories: categoryRows.map((c) => ({
      key: categoryKey.get(c.id)!,
      name: c.name,
      color: c.color,
      translations: c.translations,
    })),
    symbols: symbolRows.map((s) => ({
      key: symbolKey.get(s.id)!,
      name: s.name,
      kind: s.kind,
      viewBox: s.viewBox,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${s.viewBox}">${s.markup}</svg>`,
      colorize: s.colorize,
      builtinKey: s.builtinKey,
    })),
    images,
    background,
    ...(view3d ? { view3d } : {}),
    ...(exporter?.models.length ? { models: exporter.models } : {}),
    ...(exporter?.sounds.length ? { sounds: exporter.sounds } : {}),
  };
  return {
    file: omitDefaultBaseLight(seatMapFileSchema.parse(file)),
    modelFiles: exporter?.files ?? new Map<string, Uint8Array>(),
  };
}

/**
 * 3D scene of the plan for the file: sections by plan key, no asset ids (assets are not portable
 * between installations); with an exporter the models are referenced by key instead.
 */
async function exportView3d(
  ctx: CoreContext,
  seatMapId: string,
  keyOf: ReadonlyMap<string, string>,
  exporter: PlanModelExporter | null,
): Promise<PlanSeatView3d | null> {
  const view = await getSeatMapView3d(ctx, seatMapId);
  if (!view) return null;
  const modelKey = exporter ? await exporter.keyOf(view.modelAssetId) : null;
  const chairModelKey = exporter ? await exporter.keyOf(view.seatStyle.chairModelAssetId) : null;
  const props: PlanSeatView3d['props'] = [];
  for (const p of view.props) {
    const propKey = exporter && p.kind === 'model' ? await exporter.keyOf(p.assetId) : null;
    props.push({ ...p, assetId: null, ...(propKey ? { modelKey: propKey } : {}) });
  }
  return {
    ...view,
    ...(modelKey ? { modelKey } : {}),
    modelAssetId: null,
    seatStyle: {
      ...view.seatStyle,
      chairModelAssetId: null,
      ...(chairModelKey ? { chairModelKey } : {}),
    },
    planToWorld: {
      ...view.planToWorld,
      sections: view.planToWorld.sections.flatMap((s) => {
        const key = keyOf.get(s.sectionId);
        return key ? [{ ...s, sectionId: key }] : [];
      }),
    },
    props,
  };
}

/**
 * Scene of a file for the database: plan keys → the new section ids (`planToDocument` lists the
 * sections in file order), model keys → the media asset ids of the stored models (`modelIds`;
 * a reference that is not in the map stays empty until an admin picks a model).
 */
export function importedView3d(
  file: SeatMapFile,
  documentSections: readonly { id: string }[],
  modelIds: ReadonlyMap<string, string>,
): SeatView3d | null {
  if (!file.view3d) return null;
  const view = file.view3d;
  const ids = new Map(file.plan.sections.map((s, i) => [s.id, documentSections[i]!.id]));
  const asset = (key: string | null | undefined) => (key ? (modelIds.get(key) ?? null) : null);
  const { modelKey, seatStyle, props, ...rest } = view;
  const { chairModelKey, ...style } = seatStyle;
  const parsed = seatView3dSchema.safeParse({
    ...rest,
    modelAssetId: asset(modelKey),
    seatStyle: { ...style, chairModelAssetId: asset(chairModelKey) },
    planToWorld: {
      ...view.planToWorld,
      sections: view.planToWorld.sections.flatMap((s) => {
        const sectionId = ids.get(s.sectionId);
        return sectionId ? [{ ...s, sectionId }] : [];
      }),
    },
    props: props.map(({ modelKey: propKey, ...p }) => ({ ...p, assetId: asset(propKey) })),
  });
  if (!parsed.success) {
    throw new DomainError('SEATMAP_FILE_INVALID', 'The 3D view of the plan file is invalid', 422, {
      issues: parsed.error.issues
        .slice(0, 20)
        .map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }
  return parsed.data;
}

/**
 * Parses and validates an uploaded plan file: a ZIP archive (detected by its magic bytes, see
 * `readPlanArchive`) or plain JSON text (versions 1-4; version 3 with base64 models).
 */
export function parseSeatMapFile(text: string | Uint8Array): SeatMapFile {
  const size = typeof text === 'string' ? Buffer.byteLength(text) : text.byteLength;
  if (size > SEAT_MAP_FILE_MAX_BYTES) {
    throw new DomainError('SEATMAP_FILE_TOO_LARGE', 'The plan file is too large', 413);
  }
  const archive = typeof text !== 'string' && isZipBytes(text) ? readPlanArchive(text) : null;
  let raw: unknown;
  try {
    // One decode, no intermediate Buffer copy of the (up to 40 MiB) JSON.
    raw = JSON.parse(
      archive
        ? new TextDecoder().decode(archive.json)
        : typeof text === 'string'
          ? text
          : new TextDecoder().decode(text),
    );
  } catch {
    throw new DomainError('SEATMAP_FILE_INVALID', 'The file is not a seat plan file', 422);
  }
  const head = raw as { format?: unknown; version?: unknown } | null;
  if (!head || typeof head !== 'object' || head.format !== SEAT_MAP_FILE_FORMAT) {
    throw new DomainError('SEATMAP_FILE_INVALID', 'The file is not a seat plan file', 422);
  }
  if (
    typeof head.version !== 'number' ||
    head.version < SEAT_MAP_FILE_MIN_VERSION ||
    head.version > SEAT_MAP_FILE_VERSION
  ) {
    throw new DomainError(
      'SEATMAP_VERSION_UNSUPPORTED',
      'This plan file version is not supported',
      422,
    );
  }
  const parsed = seatMapFileSchema.safeParse(raw);
  if (!parsed.success) {
    throw new DomainError('SEATMAP_FILE_INVALID', 'The seat plan file is invalid', 422, {
      issues: parsed.error.issues
        .slice(0, 20)
        .map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }
  const file = parsed.data;
  // Archive models: attach the bytes of every referenced entry (the JSON must name them all and
  // the archive may hold nothing else), so hash / size / GLB rules below apply as for base64.
  const used = new Set<string>();
  const attached = new Map<string, Uint8Array>();
  attachModelBytes(file, attached);
  for (const model of file.models) {
    if (model.file === undefined) continue;
    const bytes = archive?.models.get(model.file);
    if (!archive || !bytes) {
      throw new DomainError(
        'SEATMAP_MODEL_INVALID',
        `The 3D model "${model.key}" is missing`,
        422,
        {
          key: model.key,
          reason: archive ? 'FILE_MISSING' : 'NEEDS_ARCHIVE',
        },
      );
    }
    if (used.has(model.file)) {
      throw new DomainError('SEATMAP_ARCHIVE_INVALID', 'The plan archive is invalid', 422, {
        reason: 'SHARED_ENTRY',
      });
    }
    used.add(model.file);
    // `file` stays (the schema wants exactly one of data / file when the plan is re-parsed); the
    // bytes themselves are kept as bytes next to the model (`attachModelBytes`).
    attached.set(model.key, bytes);
  }
  // Sounds of an archive: same rules (every entry named exactly once, nothing else).
  const attachedSounds = new Map<string, Uint8Array>();
  attachSoundBytes(file, attachedSounds);
  for (const sound of file.sounds ?? []) {
    if (sound.file === undefined) continue;
    const bytes = archive?.sounds.get(sound.file);
    if (!archive || !bytes) {
      throw new DomainError('SEATMAP_SOUND_INVALID', `The sound "${sound.key}" is missing`, 422, {
        key: sound.key,
        reason: archive ? 'FILE_MISSING' : 'NEEDS_ARCHIVE',
      });
    }
    if (used.has(sound.file)) {
      throw new DomainError('SEATMAP_ARCHIVE_INVALID', 'The plan archive is invalid', 422, {
        reason: 'SHARED_ENTRY',
      });
    }
    used.add(sound.file);
    attachedSounds.set(sound.key, bytes);
  }
  if (
    archive &&
    [...archive.models.keys(), ...archive.sounds.keys()].some((name) => !used.has(name))
  ) {
    throw new DomainError(
      'SEATMAP_ARCHIVE_INVALID',
      'The plan archive contains unused files',
      422,
      {
        reason: 'UNUSED_ENTRY',
      },
    );
  }
  // Hash, size and format rules of every embedded file (the preview fails like the import would).
  checkPlanModels(file);
  checkPlanSounds(file);
  return file;
}

export interface ImportSeatMapResult {
  seatMapId: string;
  seats: number;
  symbolsCreated: number;
  symbolsReused: number;
  /** Plan categories created on the new master plan. */
  categories: number;
}

export interface PreparedSymbol {
  key: string;
  name: string;
  kind: 'SEAT' | 'ELEMENT';
  viewBox: string;
  markup: string;
  colorize: boolean;
  builtinKey: string | null;
}

/** Symbols of a file, re-sanitised; nothing from the file is trusted. */
export function prepareSymbols(symbols: SeatMapFile['symbols']): PreparedSymbol[] {
  return symbols.map((s) => {
    const clean = sanitizeSvg(s.svg, s.colorize);
    return {
      key: s.key,
      name: s.name,
      kind: s.kind,
      viewBox: clean.viewBox,
      markup: clean.markup,
      colorize: s.colorize,
      builtinKey: s.builtinKey,
    };
  });
}

/** Structural validation with throw-away ids before anything is stored. */
export function assertPlanStructure(file: SeatMapFile): void {
  const dry = seatMapDocumentSchema.safeParse(
    planToDocument(file, {
      uuid: randomUUID,
      symbolIds: new Map(file.symbols.map((s) => [s.key, randomUUID()])),
      imageIds: new Map(file.images.map((i) => [i.key, randomUUID()])),
      modelIds: new Map(file.models.map((m) => [m.key, randomUUID()])),
      soundIds: new Map((file.sounds ?? []).map((s) => [s.key, randomUUID()])),
      backgroundAssetId: null,
    }),
  );
  if (!dry.success) {
    throw new DomainError('SEATMAP_FILE_INVALID', 'The seat plan file is invalid', 422, {
      issues: dry.error.issues
        .slice(0, 20)
        .map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }
}

/**
 * Stores one embedded image through the normal upload pipeline. Ids of assets this call
 * created (not re-used ones) are appended to `created` so a failed import can remove them.
 */
export async function uploadEmbeddedImage(
  ctx: CoreContext,
  image: PlanImage,
  kind: MediaAssetKind,
  userId: string | null,
  created: string[],
): Promise<string> {
  const bytes = new Uint8Array(Buffer.from(image.dataBase64, 'base64'));
  const { row, inserted } = await uploadMediaAssetDetailed(ctx, {
    kind,
    bytes,
    fileName: image.fileName,
    declaredMime: image.contentType,
    userId,
  });
  if (inserted) created.push(row.id);
  return row.id;
}

/**
 * Uploads the images and the background of a plan file (kind VENUE_BACKGROUND) and its 3D models
 * (kind VENUE_MODEL) and sounds (kind OBJECT_SOUND); models and sounds are verified before the
 * first upload, so a bad file stores nothing.
 */
export async function uploadPlanImages(
  ctx: CoreContext,
  file: SeatMapFile,
  userId: string | null,
  created: string[],
): Promise<{
  imageIds: Map<string, string>;
  backgroundAssetId: string | null;
  /** Model key of the file → VENUE_MODEL media asset id. */
  modelIds: Map<string, string>;
  /** Sound key of the file → OBJECT_SOUND media asset id. */
  soundIds: Map<string, string>;
}> {
  // Verify first: nothing (images included) is stored for a file with a bad model or sound.
  checkPlanModels(file);
  checkPlanSounds(file);
  const imageIds = new Map<string, string>();
  for (const image of file.images) {
    imageIds.set(
      image.key,
      await uploadEmbeddedImage(ctx, image, 'VENUE_BACKGROUND', userId, created),
    );
  }
  const backgroundAssetId = file.background
    ? await uploadEmbeddedImage(ctx, file.background, 'VENUE_BACKGROUND', userId, created)
    : null;
  const modelIds = await uploadPlanModels(ctx, file, userId, created);
  const soundIds = await uploadPlanSounds(ctx, file, userId, created);
  return { imageIds, backgroundAssetId, modelIds, soundIds };
}

/** Imports a plan file as a new master plan of the venue; never touches existing plans. */
export async function importSeatMap(
  ctx: CoreContext,
  input: { venueId: string; file: unknown; name?: string; userId: string | null },
): Promise<ImportSeatMapResult> {
  requireCapability(ctx, 'storage');
  const file = carryModelBytes(input.file, seatMapFileSchema.parse(input.file));

  const prepared = prepareSymbols(file.symbols);
  assertPlanStructure(file);

  // Images go through the normal upload pipeline (type, size, dimensions). Assets that this
  // import created are removed again when the database transaction fails.
  const created: string[] = [];
  try {
    const { imageIds, backgroundAssetId, modelIds, soundIds } = await uploadPlanImages(
      ctx,
      file,
      input.userId,
      created,
    );

    return await withTransaction(ctx.db, async (tx) => {
      const [venue] = await tx
        .select({ id: venues.id })
        .from(venues)
        .where(eq(venues.id, input.venueId));
      if (!venue) throw new DomainError('NOT_FOUND', 'Venue not found', 404);

      await pinPlanAssets(
        tx,
        imageIds.values(),
        modelIds.values(),
        soundIds.values(),
        backgroundAssetId,
      );
      const symbols = await resolveSymbols(tx, prepared, input.userId);
      const doc = planToDocument(file, {
        uuid: randomUUID,
        symbolIds: symbols.ids,
        imageIds,
        modelIds,
        soundIds,
        backgroundAssetId,
      });
      const name = (input.name ?? file.plan.name).trim().slice(0, 120) || file.plan.name;
      const [map] = await tx
        .insert(seatMaps)
        .values({
          venueId: input.venueId,
          kind: 'TEMPLATE',
          name,
          canvasWidth: file.plan.canvasWidth,
          canvasHeight: file.plan.canvasHeight,
        })
        .returning({ id: seatMaps.id });
      try {
        await applySeatMapDocument(
          tx,
          map!.id,
          seatMapDocumentSchema.parse({ ...doc, name }),
          input.userId,
        );
        const view3d = importedView3d(file, doc.sections, modelIds);
        if (view3d) await tx.update(seatMaps).set({ view3d }).where(eq(seatMaps.id, map!.id));
      } catch (err) {
        if (err instanceof SaveAbort) {
          throw new DomainError('SEATMAP_FILE_INVALID', err.result.error.message, 422, {
            issues: err.result.error.issues,
          });
        }
        throw err;
      }
      return {
        seatMapId: map!.id,
        seats: file.plan.seats.length,
        symbolsCreated: symbols.created,
        symbolsReused: symbols.reused,
        categories: file.categories.length,
      };
    });
  } catch (err) {
    for (const id of created) await deleteMediaAsset(ctx, id).catch(() => {});
    throw err;
  }
}

/**
 * Maps file symbols to library symbols: the target's own copy of a built-in, an existing
 * symbol with identical sanitised content, or a new symbol (name made unique with a suffix).
 */
export async function resolveSymbols(
  tx: Transaction,
  prepared: PreparedSymbol[],
  userId: string | null,
): Promise<{ ids: Map<string, string>; created: number; reused: number }> {
  const ids = new Map<string, string>();
  let created = 0;
  let reused = 0;
  if (prepared.length === 0) return { ids, created, reused };
  const names = new Set(
    (await tx.select({ name: svgSymbols.name }).from(svgSymbols)).map((r) => r.name.toLowerCase()),
  );
  for (const s of prepared) {
    if (s.builtinKey) {
      const [builtin] = await tx
        .select({ id: svgSymbols.id, kind: svgSymbols.kind })
        .from(svgSymbols)
        .where(eq(svgSymbols.builtinKey, s.builtinKey));
      if (builtin && builtin.kind === s.kind) {
        ids.set(s.key, builtin.id);
        reused += 1;
        continue;
      }
    }
    const [same] = await tx
      .select({ id: svgSymbols.id })
      .from(svgSymbols)
      .where(
        and(
          eq(svgSymbols.kind, s.kind),
          eq(svgSymbols.viewBox, s.viewBox),
          eq(svgSymbols.markup, s.markup),
          eq(svgSymbols.colorize, s.colorize),
        ),
      )
      .limit(1);
    if (same) {
      ids.set(s.key, same.id);
      reused += 1;
      continue;
    }
    let name = s.name.slice(0, 120);
    for (let n = 2; names.has(name.toLowerCase()); n += 1) {
      name = `${s.name.slice(0, 110)} (${n})`;
    }
    names.add(name.toLowerCase());
    // Public demo: no new symbols from visitors (reusing existing ones above is fine).
    await assertDemoUploadAllowed(tx, userId);
    const [row] = await tx
      .insert(svgSymbols)
      .values({
        name,
        kind: s.kind,
        viewBox: s.viewBox,
        markup: s.markup,
        colorize: s.colorize,
        createdByUserId: userId,
      })
      .returning({ id: svgSymbols.id });
    ids.set(s.key, row!.id);
    created += 1;
  }
  return { ids, created, reused };
}

export interface WriteEventSeatMapResult {
  seatMapId: string;
  seats: number;
  symbolsCreated: number;
  symbolsReused: number;
  /** Plan categories that matched a price category of the event by name. */
  categoriesReused: number;
  /** Plan categories that became new (unpriced) price categories of the event. */
  categoriesCreated: number;
  /** Seats and standing blocks of the plan without a price category. */
  unassigned: number;
}

/**
 * Writes a plan file as the EVENT seat map of an existing event (inside the caller's
 * transaction) and points the event at it. Plan categories are mapped to the event's price
 * categories by name; unknown names become new price categories with price 0, created
 * DEACTIVATED (a price of 0 would otherwise be sold as such; the admin prices and activates them). The new map starts at `version` so
 * clients and the Redis inventory never mistake it for an older state of another map.
 */
export async function writeEventSeatMap(
  tx: Transaction,
  params: {
    eventId: string;
    /** NULL for the hidden contingent plan of an admission-only event. */
    venueId: string | null;
    file: SeatMapFile;
    prepared: PreparedSymbol[];
    imageIds: ReadonlyMap<string, string>;
    /** Model key of the file → media asset id (`uploadPlanImages`). */
    modelIds: ReadonlyMap<string, string>;
    /** Sound key of the file → media asset id (`uploadPlanImages`). */
    soundIds: ReadonlyMap<string, string>;
    backgroundAssetId: string | null;
    userId: string | null;
    name: string;
    version?: number;
    /** The event is admission-only: the file may hold STANDING sections (contingents) only. */
    admission?: boolean;
  },
): Promise<WriteEventSeatMapResult> {
  const { file } = params;
  const version = params.version ?? 1;
  await pinPlanAssets(
    tx,
    params.imageIds.values(),
    params.modelIds.values(),
    params.soundIds.values(),
    params.backgroundAssetId,
  );
  const symbols = await resolveSymbols(tx, params.prepared, params.userId);

  const existing = await tx
    .select({
      id: priceCategories.id,
      name: priceCategories.name,
      sortOrder: priceCategories.sortOrder,
    })
    .from(priceCategories)
    .where(eq(priceCategories.eventId, params.eventId));
  const byName = new Map(existing.map((c) => [c.name, c.id]));
  let nextSort = existing.reduce((max, c) => Math.max(max, c.sortOrder + 1), 0);
  let categoriesCreated = 0;
  let categoriesReused = 0;
  for (const category of file.categories) {
    if (byName.has(category.name)) {
      categoriesReused += 1;
      continue;
    }
    const [row] = await tx
      .insert(priceCategories)
      .values({
        eventId: params.eventId,
        name: category.name.slice(0, 120),
        color: category.color,
        translations: cleanTranslations(category.translations, 'priceCategory'),
        basePrice: 0,
        // A price of 0 would be sold as such: stays out of the shop until priced and activated.
        isActive: false,
        sortOrder: nextSort,
      })
      .returning({ id: priceCategories.id });
    nextSort += 1;
    categoriesCreated += 1;
    byName.set(category.name, row!.id);
  }

  const doc = planToDocument(file, {
    uuid: randomUUID,
    symbolIds: symbols.ids,
    imageIds: params.imageIds,
    modelIds: params.modelIds,
    soundIds: params.soundIds,
    backgroundAssetId: params.backgroundAssetId,
  });
  // planToDocument lists the categories in file order: its id → the event's price category.
  const eventCategory = new Map(
    doc.categories.map((c, i) => [c.id, byName.get(file.categories[i]!.name) ?? null]),
  );
  const mapCategory = (id: string | null) => (id ? (eventCategory.get(id) ?? null) : null);

  const [map] = await tx
    .insert(seatMaps)
    .values({
      venueId: params.venueId,
      kind: 'EVENT',
      name: params.name,
      canvasWidth: file.plan.canvasWidth,
      canvasHeight: file.plan.canvasHeight,
      version,
    })
    .returning({ id: seatMaps.id });
  // The event must point at the map before the document is applied (category validation).
  await tx.update(events).set({ seatMapId: map!.id }).where(eq(events.id, params.eventId));
  try {
    await applySeatMapDocument(
      tx,
      map!.id,
      seatMapDocumentSchema.parse({
        ...doc,
        version,
        name: params.name,
        categories: [],
        sections: doc.sections.map((s) => ({
          ...s,
          priceCategoryId: mapCategory(s.priceCategoryId),
        })),
        seats: doc.seats.map((s) => ({ ...s, priceCategoryId: mapCategory(s.priceCategoryId) })),
      }),
      params.userId,
      { admissionImport: params.admission === true },
    );
    const view3d = importedView3d(file, doc.sections, params.modelIds);
    if (view3d) await tx.update(seatMaps).set({ view3d }).where(eq(seatMaps.id, map!.id));
  } catch (err) {
    if (err instanceof SaveAbort) {
      throw new DomainError('SEATMAP_FILE_INVALID', err.result.error.message, 422, {
        issues: err.result.error.issues,
      });
    }
    throw err;
  }
  const [unassignedSeats] = await tx
    .select({ n: count() })
    .from(seats)
    .where(
      and(eq(seats.seatMapId, map!.id), isNull(seats.removedAt), isNull(seats.priceCategoryId)),
    );
  return {
    seatMapId: map!.id,
    seats: file.plan.seats.length,
    symbolsCreated: symbols.created,
    symbolsReused: symbols.reused,
    categoriesReused,
    categoriesCreated,
    unassigned: unassignedSeats?.n ?? 0,
  };
}
