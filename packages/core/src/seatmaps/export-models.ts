import type { Transaction } from '@tix/db';
import { sql } from 'drizzle-orm';
import {
  MODEL_MAX_BYTES,
  SEAT_MAP_ARCHIVE_MODELS_DIR,
  MODEL_MIME,
  SEAT_MAP_MODELS_MAX_BYTES,
  SEAT_MAP_MODELS_MAX_COUNT,
  type PlanModel,
  type SeatMapFile,
} from '@tix/shared';
import { DomainError, type CoreContext } from '../context';
import { getMediaAsset, loadMediaBytes, uploadMediaAssetDetailed } from '../media';
import { GLB_REJECTION_MESSAGE, checkGlbOnce, sha256Once } from '../media-glb';

/**
 * 3D models in plan files (file version 3): export collects every GLB the plan references once
 * (by hash), import verifies and stores them through the normal media upload path.
 */

const sha256Of = (bytes: Uint8Array) => sha256Once(bytes);

/** Keys of the models that the plan's 3D view and 3D objects actually reference. */
export function referencedModelKeys(file: SeatMapFile): Set<string> {
  const keys = new Set<string>();
  const add = (k: string | null | undefined) => {
    if (k) keys.add(k);
  };
  add(file.view3d?.modelKey);
  add(file.view3d?.seatStyle.chairModelKey);
  for (const p of file.view3d?.props ?? []) add(p.modelKey);
  for (const e of file.plan.elements) if (e.type === 'PROP_3D') add(e.style.prop3d?.modelKey);
  return keys;
}

function invalid(key: string, reason: string): DomainError {
  return new DomainError('SEATMAP_MODEL_INVALID', `The 3D model "${key}" is invalid`, 422, {
    key,
    reason,
  });
}

/**
 * Model bytes of a parsed file: an archive's models stay bytes (no base64 round trip), the legacy
 * base64 of version 3 is decoded once. Keyed by the file object; `carryModelBytes` hands them to
 * the copy that `seatMapFileSchema.parse` makes.
 */
const modelBytes = new WeakMap<object, Map<string, Uint8Array>>();

export function attachModelBytes(file: object, bytes: Map<string, Uint8Array>): void {
  modelBytes.set(file, bytes);
}

/** Moves the attached model bytes of `from` to `to` (a re-parsed copy); returns `to`. */
export function carryModelBytes<T extends object>(from: unknown, to: T): T {
  const bytes = from && typeof from === 'object' ? modelBytes.get(from) : undefined;
  if (bytes) modelBytes.set(to, bytes);
  return to;
}

/**
 * Verifies one embedded model like an upload would: declared size, SHA-256 and the GLB rules
 * (`checkGlb`: structure, no external URIs, no required extensions …). Hash and GLB check run once
 * per byte array (cached, also for the later upload). Returns the bytes.
 */
export function checkPlanModel(file: SeatMapFile, model: PlanModel): Uint8Array {
  let attached = modelBytes.get(file);
  let bytes = attached?.get(model.key);
  if (!bytes) {
    // Models of an archive get their bytes from the reader (`parseSeatMapFile`); a bare JSON
    // carries base64 (version 3).
    if (model.data === undefined) throw invalid(model.key, 'FILE_MISSING');
    bytes = new Uint8Array(Buffer.from(model.data, 'base64'));
    if (!attached) {
      attached = new Map();
      modelBytes.set(file, attached);
    }
    attached.set(model.key, bytes);
  }
  if (bytes.byteLength !== model.sizeBytes) throw invalid(model.key, 'SIZE_MISMATCH');
  if (bytes.byteLength > MODEL_MAX_BYTES) throw invalid(model.key, 'TOO_LARGE');
  if (sha256Once(bytes) !== model.sha256) throw invalid(model.key, 'HASH_MISMATCH');
  const check = checkGlbOnce(bytes);
  if (!check.ok) {
    throw new DomainError('SEATMAP_MODEL_INVALID', GLB_REJECTION_MESSAGE[check.reason], 422, {
      key: model.key,
      reason: check.reason,
    });
  }
  return bytes;
}

/** Checks every embedded model (one at a time) before anything is stored. */
export function checkPlanModels(file: SeatMapFile): void {
  for (const model of file.models) checkPlanModel(file, model);
}

/**
 * Stores the referenced models as VENUE_MODEL assets (an existing asset with the same hash is
 * re-used). Ids of assets this call created are appended to `created` for the cleanup on failure.
 */
export async function uploadPlanModels(
  ctx: CoreContext,
  file: SeatMapFile,
  userId: string | null,
  created: string[],
): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  const wanted = referencedModelKeys(file);
  const models = file.models.filter((m) => wanted.has(m.key));
  // The caller verified every model (`checkPlanModels`) before storing anything.
  for (const model of models) {
    const bytes = checkPlanModel(file, model);
    // Only a row THIS call inserted is cleaned up on failure (a re-used or concurrently created
    // one may already belong to another import).
    const { row, inserted } = await uploadMediaAssetDetailed(ctx, {
      kind: 'VENUE_MODEL',
      bytes,
      fileName: model.filename,
      declaredMime: MODEL_MIME,
      userId,
    });
    if (inserted) created.push(row.id);
    ids.set(model.key, row.id);
  }
  return ids;
}

/**
 * Pins the media assets a plan import is about to reference (`FOR SHARE`, inside the import
 * transaction): a concurrent cleanup of another failed import (`deleteMediaAsset` takes the row
 * `FOR UPDATE` and then checks usage) either finished before (the asset is gone: this import
 * fails and can be retried) or waits until this transaction has committed its references.
 */
export async function pinPlanAssets(
  tx: Transaction,
  ...groups: (Iterable<string> | string | null | undefined)[]
): Promise<void> {
  const ids = new Set<string>();
  for (const group of groups) {
    if (!group) continue;
    if (typeof group === 'string') ids.add(group);
    else for (const id of group) ids.add(id);
  }
  if (ids.size === 0) return;
  const rows = await tx.execute(
    sql`SELECT id FROM media_assets WHERE id IN (${sql.join(
      [...ids].map((id) => sql`${id}`),
      sql`, `,
    )}) ORDER BY id FOR SHARE`,
  );
  if (rows.rows.length !== ids.size) {
    throw new DomainError(
      'MEDIA_NOT_FOUND',
      'A file of the plan was removed while it was imported; please try again',
      409,
    );
  }
}

/** Archive path of a model: `models/<sha-8>-<sanitised name>.glb`. */
export function modelArchivePath(sha256: string, fileName: string, taken: ReadonlySet<string>) {
  const stem =
    fileName
      .replace(/\.glb$/i, '')
      .normalize('NFKD')
      .replace(/[^A-Za-z0-9._-]+/g, '-')
      .replace(/^[-.]+|[-.]+$/g, '')
      .slice(0, 80) || 'model';
  for (const n of [8, 16, 64]) {
    const path = `${SEAT_MAP_ARCHIVE_MODELS_DIR}${sha256.slice(0, n)}-${stem}.glb`;
    if (!taken.has(path)) return path;
  }
  return `${SEAT_MAP_ARCHIVE_MODELS_DIR}${sha256}.glb`;
}

/**
 * Collects the GLB models of a plan for the export; every distinct file appears once.
 * `base64`: bytes embedded in the JSON (file version 3, legacy); `files`: bytes kept in `files`
 * for the ZIP archive and referenced by path (version 4, no base64 inflation).
 */
export class PlanModelExporter {
  readonly models: PlanModel[] = [];
  /** Archive path → GLB bytes (mode `files`). */
  readonly files = new Map<string, Uint8Array>();
  private readonly byAsset = new Map<string, string | null>();
  private readonly bySha = new Map<string, string>();
  private total = 0;

  constructor(
    private readonly ctx: CoreContext,
    private readonly mode: 'base64' | 'files' = 'files',
  ) {}

  /** Model key of a media asset (null: not a stored VENUE_MODEL asset any more). */
  async keyOf(assetId: string | null | undefined): Promise<string | null> {
    if (!assetId) return null;
    if (this.byAsset.has(assetId)) return this.byAsset.get(assetId)!;
    const asset = await getMediaAsset(this.ctx, assetId);
    if (!asset || asset.kind !== 'VENUE_MODEL') {
      this.byAsset.set(assetId, null);
      return null;
    }
    const { bytes } = await loadMediaBytes(this.ctx, assetId);
    const sha256 = sha256Of(bytes);
    let key = this.bySha.get(sha256);
    if (!key) {
      this.total += bytes.byteLength;
      if (
        this.models.length + 1 > SEAT_MAP_MODELS_MAX_COUNT ||
        this.total > SEAT_MAP_MODELS_MAX_BYTES
      ) {
        throw new DomainError(
          'SEATMAP_MODELS_TOO_LARGE',
          'The 3D models of this plan are too large to export (limit: 300 models, 64 MiB in total)',
          413,
        );
      }
      key = `mdl${this.models.length + 1}`;
      this.bySha.set(sha256, key);
      const base = {
        key,
        filename: asset.fileName.slice(0, 200),
        sha256,
        sizeBytes: bytes.byteLength,
      };
      if (this.mode === 'base64') {
        this.models.push({ ...base, data: Buffer.from(bytes).toString('base64') });
      } else {
        const file = modelArchivePath(sha256, asset.fileName, new Set(this.files.keys()));
        this.files.set(file, bytes);
        this.models.push({ ...base, file });
      }
    }
    this.byAsset.set(assetId, key);
    return key;
  }
}
