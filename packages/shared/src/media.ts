import { MEDIA_ASSET_KINDS, type MediaAssetKind } from './enums';

/**
 * Media kinds that are delivered to anyone (shop pages, e-mails, seating chart):
 * event / venue images, logos and e-mail images. Everything else – ticket backgrounds,
 * wallet images, documents, misc – is private and only served to signed-in admins
 * (the generators read the bytes server-side).
 */
export const PUBLIC_MEDIA_KINDS: readonly MediaAssetKind[] = [
  'EVENT_IMAGE',
  'VENUE_BACKGROUND',
  'LOGO',
  'EMAIL_IMAGE',
];

export function isPublicMediaKind(kind: MediaAssetKind): boolean {
  return PUBLIC_MEDIA_KINDS.includes(kind);
}

/**
 * 3D hall models (binary glTF) are delivered to anyone like a public image (the shop's 3D seat
 * view fetches them), but they are not images: no variants, no image picker, no PDFs / e-mails.
 * Deliberately NOT part of `PUBLIC_MEDIA_KINDS` (which means "public raster image").
 */
export const MODEL_MEDIA_KINDS: readonly MediaAssetKind[] = ['VENUE_MODEL'];

export function isModelMediaKind(kind: MediaAssetKind): boolean {
  return MODEL_MEDIA_KINDS.includes(kind);
}

/**
 * Sounds of 3D objects (played on click in the shop's 3D view): delivered to anyone like the
 * models, but not images – no variants, no image picker.
 */
export const AUDIO_MEDIA_KINDS: readonly MediaAssetKind[] = ['OBJECT_SOUND'];

export function isAudioMediaKind(kind: MediaAssetKind): boolean {
  return AUDIO_MEDIA_KINDS.includes(kind);
}

/** Whether `/api/media/<id>` serves the asset without an admin session. */
export function isPubliclyServedMediaKind(kind: MediaAssetKind): boolean {
  return isPublicMediaKind(kind) || isModelMediaKind(kind) || isAudioMediaKind(kind);
}

/** Where a picked image is used: `public` = delivered to anyone (shop), `private` = admin / generators only. */
export type MediaVisibility = 'public' | 'private';

/**
 * Whether an existing library asset of `kind` may be picked in a context. Public contexts accept
 * public kinds only (a private asset would otherwise become world-readable through a shop
 * field); private contexts accept any image (documents are never images to pick).
 */
export function isMediaKindAllowed(kind: MediaAssetKind, visibility: MediaVisibility): boolean {
  // Documents, 3D models and sounds are never "images to pick" (they have their own pickers).
  if (kind === 'DOCUMENT' || isModelMediaKind(kind) || isAudioMediaKind(kind)) return false;
  return visibility === 'public' ? isPublicMediaKind(kind) : true;
}

/** Kinds pickable in a context, in `MEDIA_ASSET_KINDS` order. */
export function mediaKindsFor(visibility: MediaVisibility): MediaAssetKind[] {
  return MEDIA_ASSET_KINDS.filter((k) => isMediaKindAllowed(k, visibility));
}

/** Upload limits for raster images (enforced again server-side by `uploadMediaAsset`). */
export const MEDIA_MAX_BYTES = 10 * 1024 * 1024;
export const MEDIA_MAX_DIMENSION = 12_000;
export const MEDIA_MAX_PIXELS = 80_000_000;
/** 3D hall model (binary glTF 2.0): own size limit, no image dimensions. */
export const MODEL_MAX_BYTES = 64 * 1024 * 1024;
export const MODEL_MIME = 'model/gltf-binary';
/** Sound of a 3D object (a short effect): own size limit. */
export const SOUND_MAX_BYTES = 2 * 1024 * 1024;
export const SOUND_ACCEPTED_MIME = ['audio/mpeg', 'audio/ogg', 'audio/wav', 'audio/mp4'] as const;
export type SoundMime = (typeof SOUND_ACCEPTED_MIME)[number];
export const SOUND_EXTENSIONS = {
  'audio/mpeg': 'mp3',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
  'audio/mp4': 'm4a',
} as const satisfies Record<SoundMime, string>;
export type SoundExtension = (typeof SOUND_EXTENSIONS)[SoundMime];
/** `accept` attribute of sound file inputs. */
export const SOUND_ACCEPT_ATTRIBUTE =
  '.mp3,.ogg,.wav,.m4a,audio/mpeg,audio/ogg,audio/wav,audio/mp4';

/** Major brands of MP4 containers that carry audio (HEIC / AVIF share the `ftyp` box). */
const MP4_BRANDS = ['M4A ', 'M4B ', 'mp41', 'mp42', 'isom', 'iso2', 'iso4', 'iso5', 'iso6', 'dash'];

/**
 * Detects MP3, OGG, WAV or MP4 audio from the magic bytes (the declared MIME type and the file
 * extension are never trusted); null for anything else.
 */
export function detectAudio(bytes: Uint8Array): { mime: SoundMime; ext: SoundExtension } | null {
  const text = (offset: number, length: number) =>
    String.fromCharCode(...bytes.subarray(offset, offset + length));
  const found = (mime: SoundMime) => ({ mime, ext: SOUND_EXTENSIONS[mime] });
  if (bytes.byteLength < 12) return null;
  if (text(0, 4) === 'OggS') return found('audio/ogg');
  if (text(0, 4) === 'RIFF' && text(8, 4) === 'WAVE') return found('audio/wav');
  if (text(4, 4) === 'ftyp') return MP4_BRANDS.includes(text(8, 4)) ? found('audio/mp4') : null;
  if (text(0, 3) === 'ID3') return found('audio/mpeg');
  // MPEG audio frame: 11 sync bits, version not reserved (01), layer not reserved (00; that also
  // excludes raw AAC/ADTS), bitrate and sample rate not the invalid values.
  const [a = 0, b = 0, c = 0] = bytes;
  const frame =
    a === 0xff &&
    (b & 0xe0) === 0xe0 &&
    (b & 0x18) !== 0x08 &&
    (b & 0x06) !== 0 &&
    (c & 0xf0) !== 0xf0 &&
    (c & 0x0c) !== 0x0c;
  return frame ? found('audio/mpeg') : null;
}

/** Largest accepted upload of any kind (the route pre-checks against it before the kind is known). */
export const MEDIA_UPLOAD_MAX_BYTES = Math.max(MEDIA_MAX_BYTES, MODEL_MAX_BYTES);
export const MEDIA_ACCEPTED_MIME = ['image/png', 'image/jpeg', 'image/webp'] as const;

/**
 * Responsive variants of public raster images. Every upload gets modern-format copies (AVIF,
 * WebP) at these widths (never upscaled); the stored original / master stays the PNG / JPEG
 * that PDFs, wallet passes and e-mails use. `/api/media/<id>?w=&f=` only accepts values from
 * these lists.
 */
export const MEDIA_VARIANT_WIDTHS = [320, 640, 960, 1280, 1920, 2560] as const;
export const MEDIA_VARIANT_FORMATS = ['avif', 'webp'] as const;
export type MediaVariantFormat = (typeof MEDIA_VARIANT_FORMATS)[number];

export const MEDIA_VARIANT_MIME: Record<MediaVariantFormat, string> = {
  avif: 'image/avif',
  webp: 'image/webp',
};

/**
 * Widths of the variants generated for a source of `sourceWidth` px: every allow-listed width
 * below the source plus the source width itself (capped at the maximum), so the full resolution
 * is available in the modern formats as well. A source narrower than the smallest width yields
 * exactly one variant at the source width.
 */
export function mediaVariantWidths(sourceWidth: number): number[] {
  const max = MEDIA_VARIANT_WIDTHS[MEDIA_VARIANT_WIDTHS.length - 1]!;
  const top = Math.min(Math.max(Math.floor(sourceWidth), 1), max);
  return [...MEDIA_VARIANT_WIDTHS.filter((w) => w < top), top];
}

/**
 * `srcset` candidates for a source: URL parameter `w` (always an allow-listed width, the server
 * picks the smallest variant that is at least that wide) and the real pixel width as descriptor.
 */
export function mediaSrcSetWidths(sourceWidth: number): { param: number; descriptor: number }[] {
  return mediaVariantWidths(sourceWidth).map((descriptor) => ({
    param: MEDIA_VARIANT_WIDTHS.find((w) => w >= descriptor) ?? descriptor,
    descriptor,
  }));
}

/**
 * Parses the `?w=&f=` query of the media route. Both come from allow-lists; `f` is required when
 * `w` is given and `w` defaults to the widest size. `null` = no variant requested (the original),
 * `'invalid'` = anything else (the route answers 400).
 */
export function parseMediaVariantQuery(
  params: URLSearchParams,
): { format: MediaVariantFormat; width: number } | null | 'invalid' {
  const f = params.get('f');
  const w = params.get('w');
  if (f === null && w === null) return null;
  const format = MEDIA_VARIANT_FORMATS.find((v) => v === f);
  if (!format) return 'invalid';
  if (w === null) return { format, width: MEDIA_VARIANT_WIDTHS[MEDIA_VARIANT_WIDTHS.length - 1]! };
  const width = MEDIA_VARIANT_WIDTHS.find((v) => String(v) === w);
  return width ? { format, width } : 'invalid';
}

/** Cache lifetime of a response that may still be replaced by a better one. */
export const MEDIA_CACHE_SHORT = 'public, max-age=300';
export const MEDIA_CACHE_IMMUTABLE = 'public, max-age=31536000, immutable';
/**
 * The original under its id URL: the stored master can be replaced (one-off clean-up of legacy
 * files), so browsers revalidate (ETag) after an hour instead of caching it for a year.
 */
export const MEDIA_CACHE_ORIGINAL = 'public, max-age=3600, must-revalidate';

/**
 * `Cache-Control` of a public media response. The original revalidates (its master may be replaced
 * once). A variant is only
 * immutable when the answer to this exact request can no longer change: generation of the asset
 * has finished (`variantsProcessed`) and the chosen variant is the requested width or the widest
 * one of that format. While the worker is still converting, a request for 640 px could be
 * answered with a larger or smaller stand-in that must not stay in browser / CDN caches for a
 * year, so those answers are cached briefly only.
 */
export function publicMediaCacheControl(input: {
  /** A variant was requested via `?w=&f=`. */
  variantRequested: boolean;
  variant: { width: number; largestWidth: number } | null;
  requestedWidth: number | null;
  variantsProcessed: boolean;
}): string {
  if (!input.variantRequested) return MEDIA_CACHE_ORIGINAL;
  const { variant } = input;
  if (!variant || !input.variantsProcessed) return MEDIA_CACHE_SHORT;
  const final = variant.width === input.requestedWidth || variant.width === variant.largestWidth;
  return final ? MEDIA_CACHE_IMMUTABLE : MEDIA_CACHE_SHORT;
}
