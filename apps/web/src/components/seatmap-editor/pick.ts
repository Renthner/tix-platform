/**
 * Pure helpers of the editor's visibility / lock filter and the hit-candidate ordering. No React
 * and no imports so they run in the plain node test runner.
 */

export interface ViewFilter {
  /** Draw (and hit-test) 3D objects. */
  show3d: boolean;
  /** 3D objects are drawn but cannot be selected. */
  lock3d: boolean;
  /** Only 3D objects are drawn and selectable (everything else is dimmed away). */
  only3d: boolean;
  /** Draw elements that are hidden on the shop's 2D chart. */
  showHiddenInShop: boolean;
  /** Per-element eye switch (this editing session only). */
  hidden: ReadonlySet<string>;
  /** Per-element lock (this editing session only). */
  locked: ReadonlySet<string>;
}

export const DEFAULT_VIEW_FILTER: ViewFilter = {
  show3d: true,
  lock3d: false,
  only3d: false,
  showHiddenInShop: true,
  hidden: new Set(),
  locked: new Set(),
};

interface FilterElement {
  id: string;
  type: string;
  style: { hiddenInShop2d?: boolean | undefined };
}

export function elementVisible(el: FilterElement, f: ViewFilter): boolean {
  if (f.hidden.has(el.id)) return false;
  if (f.only3d) return el.type === 'PROP_3D';
  if (el.type === 'PROP_3D' && !f.show3d) return false;
  if (el.style.hiddenInShop2d && !f.showHiddenInShop) return false;
  return true;
}

/** Visible, not locked and (for 3D objects) not behind the 3D lock. */
export function elementPickable(el: FilterElement, f: ViewFilter): boolean {
  if (!elementVisible(el, f) || f.locked.has(el.id)) return false;
  return !(el.type === 'PROP_3D' && f.lock3d);
}

/** Seats, rows, sections and entrances cannot be picked while only 3D objects are shown. */
export function structurePickable(f: ViewFilter): boolean {
  return !f.only3d;
}

interface Candidate {
  type: string;
  zIndex: number;
  /** Bounding-box area; smaller elements win over larger ones beneath them. */
  area: number;
}

/**
 * Hit order of overlapping elements: regular 2D elements before 3D objects, then the smaller
 * area, then the higher z index.
 */
export function compareHitCandidates(a: Candidate, b: Candidate): number {
  const p3d = Number(a.type === 'PROP_3D') - Number(b.type === 'PROP_3D');
  if (p3d !== 0) return p3d;
  if (a.area !== b.area) return a.area - b.area;
  return b.zIndex - a.zIndex;
}

/**
 * The candidate after `current` (wrapping); the first one when `current` is not in the list.
 * Null for an empty list.
 */
export function cycleCandidate<T>(list: readonly T[], current: T | null, step = 1): T | null {
  if (list.length === 0) return null;
  const i = current === null ? -1 : list.indexOf(current);
  if (i < 0) return step >= 0 ? list[0]! : list[list.length - 1]!;
  return list[(i + step + list.length * Math.abs(step)) % list.length]!;
}

/**
 * Tab / Shift+Tab through the elements: the next / previous id, or `null` at either end so the
 * browser's normal focus order takes over (no keyboard trap).
 */
export function tabTarget(ids: readonly string[], current: string | null, dir: 1 | -1) {
  if (ids.length === 0) return null;
  const i = current === null ? -1 : ids.indexOf(current);
  if (i < 0) return dir === 1 ? ids[0]! : ids[ids.length - 1]!;
  const next = i + dir;
  return next < 0 || next >= ids.length ? null : ids[next]!;
}
