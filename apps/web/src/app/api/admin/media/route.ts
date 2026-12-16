import { listMediaAssets, uploadMediaAsset } from '@tix/core';
import {
  MEDIA_ASSET_KINDS,
  MEDIA_MAX_BYTES,
  MODEL_MAX_BYTES,
  PROP3D_MAX_SOUNDS,
  SOUND_MAX_BYTES,
  isAudioMediaKind,
  isModelMediaKind,
  mediaKindsFor,
  type MediaAssetKind,
} from '@tix/shared';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { audit } from '@/server/admin/audit';
import { adminForApi } from '@/server/auth';
import { getCore } from '@/server/core';
import { demoRestricted } from '@/server/demo';
import { apiError, assertSameOrigin, handle } from '@/server/http';

export const dynamic = 'force-dynamic';

/** Kinds the generic picker may upload (documents are never uploaded through it). */
const UPLOADABLE_KINDS = MEDIA_ASSET_KINDS.filter((k) => k !== 'DOCUMENT');

export interface MediaUploadResponse {
  asset: {
    id: string;
    kind: MediaAssetKind;
    url: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    width: number | null;
    height: number | null;
    altText: string | null;
  };
}

const listQuerySchema = z.object({
  visibility: z.enum(['public', 'private']).default('private'),
  /** `VENUE_MODEL` / `OBJECT_SOUND`: list those instead of the images of `visibility`. */
  kind: z.enum(['VENUE_MODEL', 'OBJECT_SOUND']).optional(),
  /** Comma-separated asset ids: only these (names of already linked sounds). */
  ids: z
    .string()
    .transform((v) => v.split(','))
    .pipe(z.array(z.uuid()).max(PROP3D_MAX_SOUNDS))
    .optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

export interface MediaListResponse {
  items: {
    id: string;
    kind: MediaAssetKind;
    fileName: string;
    sizeBytes: number;
    width: number | null;
    height: number | null;
  }[];
  total: number;
  page: number;
  pageSize: number;
}

/** GET `?visibility=public|private&q=&page=` (or `?kind=VENUE_MODEL|OBJECT_SOUND`, `&ids=`) – paginated library listing for the picker dialogs. */
export async function GET(request: Request) {
  return handle(async () => {
    const session = await adminForApi(['EVENT_MANAGER']);
    if (!session) return apiError('FORBIDDEN', 'Not allowed', 403);
    const query = listQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!query.success) return apiError('INVALID_QUERY', 'Invalid query', 400);
    const result = await listMediaAssets(getCore(), {
      kinds: query.data.kind ? [query.data.kind] : mediaKindsFor(query.data.visibility),
      ids: query.data.ids,
      search: query.data.q,
      page: query.data.page,
      pageSize: 24,
    });
    const body: MediaListResponse = {
      items: result.items.map((a) => ({
        id: a.id,
        kind: a.kind,
        fileName: a.fileName,
        sizeBytes: a.sizeBytes,
        width: a.width,
        height: a.height,
      })),
      total: result.total,
      page: result.page,
      pageSize: result.pageSize,
    };
    return NextResponse.json(body, { headers: { 'cache-control': 'no-store' } });
  });
}

/** Upload limit and message of a kind; kinds with their own limit must be named in the query. */
function uploadLimit(kind: MediaAssetKind | null): { bytes: number; message: string } {
  if (kind && isModelMediaKind(kind)) {
    return { bytes: MODEL_MAX_BYTES, message: 'The model is too large (max 64 MB)' };
  }
  if (kind && isAudioMediaKind(kind)) {
    return { bytes: SOUND_MAX_BYTES, message: 'The sound is too large (max 2 MB)' };
  }
  return { bytes: MEDIA_MAX_BYTES, message: 'The image is too large (max 10 MB)' };
}

/**
 * POST multipart/form-data `kind` + `file` (+ optional `altText`) – stores an image, 3D model or
 * sound and returns the catalogue row. A route handler instead of a server action: files exceed the
 * server-action body limit. `Content-Length` is required. The size limit applies before the body
 * is read: `?kind=` selects it (3D models, `VENUE_MODEL`, 64 MB, and sounds, `OBJECT_SOUND`, 2 MB,
 * must be given here); without it the image limit (10 MB) applies. A `kind` form field must match the query kind.
 */
export async function POST(request: Request) {
  return handle(async () => {
    const session = await adminForApi(['EVENT_MANAGER']);
    if (!session) return apiError('FORBIDDEN', 'Not allowed', 403);
    // Defence in depth on top of the SameSite=strict admin cookie.
    assertSameOrigin(request);
    const kindParam = new URL(request.url).searchParams.get('kind');
    const queryKind =
      kindParam === null
        ? null
        : z.enum(UPLOADABLE_KINDS as [MediaAssetKind, ...MediaAssetKind[]]).safeParse(kindParam);
    if (queryKind && !queryKind.success) return apiError('KIND_INVALID', 'Unknown media kind', 422);
    const needsQuery = (k: MediaAssetKind) => isModelMediaKind(k) || isAudioMediaKind(k);
    // Public demo: no files from visitors; refuse uploads before reading them.
    if (queryKind?.data && needsQuery(queryKind.data) && demoRestricted(session)) {
      return apiError('DEMO_MODE', 'Not available in the public demo', 403);
    }
    const limit = uploadLimit(queryKind?.data ?? null);
    const tooLarge = () => apiError('MEDIA_TOO_LARGE', limit.message, 413);
    const rawLength = request.headers.get('content-length');
    const declaredLength = rawLength === null ? NaN : Number(rawLength);
    if (!Number.isFinite(declaredLength) || declaredLength < 0) {
      return apiError('LENGTH_REQUIRED', 'Content-Length is required', 411);
    }
    // Multipart framing adds a little to the file size.
    if (declaredLength > limit.bytes + 1024 * 1024) return tooLarge();
    const form = await request.formData().catch(() => null);
    if (!form) return apiError('INVALID_BODY', 'Multipart body expected', 400);
    const kind = z
      .enum(UPLOADABLE_KINDS as [MediaAssetKind, ...MediaAssetKind[]])
      .safeParse(form.get('kind'));
    if (!kind.success) return apiError('KIND_INVALID', 'Unknown media kind', 422);
    if (queryKind?.data ? queryKind.data !== kind.data : needsQuery(kind.data)) {
      // The limit was chosen from the query: it must describe the kind that is stored.
      return apiError('KIND_INVALID', 'The kind must be given as ?kind= as well', 422);
    }
    const file = form.get('file');
    if (!(file instanceof File) || file.size === 0) {
      return apiError('FILE_REQUIRED', 'No file uploaded', 422);
    }
    if (file.size > limit.bytes) return tooLarge();
    const altText = form.get('altText');
    const core = getCore();
    const asset = await uploadMediaAsset(core, {
      kind: kind.data,
      bytes: new Uint8Array(await file.arrayBuffer()),
      fileName: file.name,
      declaredMime: file.type,
      altText: typeof altText === 'string' ? altText : null,
      userId: session.userId,
    });
    await audit(core.db, session, 'media.upload', 'media_asset', asset.id, {
      kind: asset.kind,
      file: asset.fileName,
      bytes: asset.sizeBytes,
    });
    const body: MediaUploadResponse = {
      asset: {
        id: asset.id,
        kind: asset.kind,
        url: `/api/media/${asset.id}`,
        fileName: asset.fileName,
        mimeType: asset.mimeType,
        sizeBytes: asset.sizeBytes,
        width: asset.width,
        height: asset.height,
        altText: asset.altText,
      },
    };
    return NextResponse.json(body, { headers: { 'cache-control': 'no-store' } });
  });
}
