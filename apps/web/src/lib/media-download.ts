/**
 * Content-Disposition of a media delivery: a plain ASCII `filename` (anything but letters, digits,
 * `_`, `.`, `-` replaced) plus the RFC 5987 `filename*` with the readable name, and `ext` enforced
 * (3D models always end in `.glb`, whatever the uploaded name was).
 */
export function mediaDownloadName(fileName: string, ext?: string): string {
  const cleaned = fileName
    .replace(/[\u0000-\u001f\u007f\\/]/g, '')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 150);
  const base = cleaned || 'download';
  if (!ext) return base;
  return base.toLowerCase().endsWith(`.${ext}`) ? base : `${base.replace(/\.[^.]*$/, '')}.${ext}`;
}

export function contentDisposition(
  disposition: 'attachment' | 'inline',
  fileName: string,
  ext?: string,
): string {
  const name = mediaDownloadName(fileName, ext);
  const ascii = name.replace(/[^\w.-]/g, '_');
  const encoded = encodeURIComponent(name).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return ascii === name
    ? `${disposition}; filename="${ascii}"`
    : `${disposition}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

/**
 * A single `Range: bytes=…` request against `size` bytes (Safari only plays media that answers
 * 206). `null` = serve everything (no, malformed or multi-part range), `'unsatisfiable'` = 416.
 */
export function parseByteRange(
  header: string | null,
  size: number,
): { start: number; end: number } | 'unsatisfiable' | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? '');
  if (!match || (!match[1] && !match[2])) return null;
  if (!match[1]) {
    const suffix = Math.min(Number(match[2]), size);
    return suffix > 0 ? { start: size - suffix, end: size - 1 } : 'unsatisfiable';
  }
  const start = Number(match[1]);
  const last = match[2] ? Number(match[2]) : size - 1;
  if (match[2] && last < start) return null;
  return start < size ? { start, end: Math.min(last, size - 1) } : 'unsatisfiable';
}
