/**
 * `sizes` of the event cover on the event page. The cover is shown in full (`object-contain`)
 * with its height capped, so a portrait poster renders far narrower than the page; in a row
 * shared with other blocks it gets its share of the width (from `md` on). Pure; unit-tested.
 */
export interface CoverSizesOptions {
  /** Share of the row width the block gets from `md` on (1 = alone in its row). */
  fraction?: number;
  /** CSS height cap of the cover (`max-h-[32rem]`). */
  maxHeightPx?: number;
  /** Width of the page container (`max-w-7xl`). */
  containerPx?: number;
  /** Viewport width from which blocks sit side by side (`md`). */
  sideBySidePx?: number;
}

export function coverSizes(
  width: number | null,
  height: number | null,
  {
    fraction = 1,
    maxHeightPx = 512,
    containerPx = 1280,
    sideBySidePx = 768,
  }: CoverSizesOptions = {},
): string {
  // Widest the image can render at the height cap.
  const cap = width && height ? Math.max(1, Math.round((maxHeightPx * width) / height)) : Infinity;
  const parts: string[] = [];
  if (fraction > 0 && fraction < 1) {
    parts.push(
      `(min-width: ${containerPx}px) ${Math.min(Math.round(containerPx * fraction), cap)}px`,
    );
    // Viewport width from which the column is wider than the image can render.
    const capFrom = Math.ceil(cap / fraction);
    if (capFrom >= sideBySidePx && capFrom < containerPx) {
      parts.push(`(min-width: ${capFrom}px) ${cap}px`);
    }
    if (capFrom > sideBySidePx) {
      parts.push(`(min-width: ${sideBySidePx}px) ${Math.round(fraction * 100)}vw`);
    } else {
      parts.push(`(min-width: ${sideBySidePx}px) ${cap}px`);
    }
  }
  // One column: the page width, at most the container and the height cap.
  const single = Math.min(cap, containerPx);
  parts.push(`(min-width: ${single}px) ${single}px`, '100vw');
  return parts.join(', ');
}
