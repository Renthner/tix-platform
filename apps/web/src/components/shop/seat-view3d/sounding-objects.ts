import { jellyDeform, jellyHop, jellyIsRest, jellySquash, type Bounds3 } from '@tix/shared';
import * as THREE from 'three';
import { isLightEffect } from './light-effects';
import { SoundPlayer, type SoundHandle } from './sound-player';

/** Above this many vertices only the holder is squashed & stretched (no per-vertex work). */
const MAX_MORPH_VERTICES = 60_000;
/** A surface has to be this far (metres) in front of an object to hide it. */
const OCCLUSION_MARGIN = 0.03;
/**
 * Near misses: rays around the pointer within the tolerance, inner first. A spiral instead of a few
 * circles leaves no gaps that thin parts (stands, cables) could slip through.
 */
const NEAR_RAYS_PER_PIXEL = 3.5;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
/** After this many hidden near-miss hits the search stops (each check raycasts the hall). */
const MAX_HIDDEN_RAYS = 3;

export interface SoundingPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material | THREE.Material[];
  /** Transform of the mesh inside its model. */
  local: THREE.Matrix4;
}

export interface SoundingSpec {
  placement: THREE.Matrix4;
  parts: SoundingPart[];
  soundIds: readonly string[];
  /** 0..2 movement strength, 0 = sound only. */
  wobble: number;
}

interface Sounding {
  key: string;
  holder: THREE.Group;
  /** Baked geometries of this object only; shared ones of the asset are never listed. */
  owned: THREE.BufferGeometry[];
  /** Meshes that wobble, with their undeformed positions; empty for very detailed models. */
  morph: { geometry: THREE.BufferGeometry; original: Float32Array }[];
  bounds: Bounds3;
  basePosition: THREE.Vector3;
  baseScale: number;
  /** World bounding sphere and a point near the top, for picking. */
  sphere: THREE.Sphere;
  top: THREE.Vector3;
  soundIds: readonly string[];
  wobble: number;
}

interface Animation {
  start: number;
  sound: SoundHandle | null;
  loudness: number;
  moved: boolean;
}

/** Something one can see (and therefore click / be hidden by). */
function isSolidHit(hit: THREE.Intersection): boolean {
  for (let o: THREE.Object3D | null = hit.object; o; o = o.parent) if (!o.visible) return false;
  if (isLightEffect(hit.object)) return false;
  const material = (hit.object as THREE.Mesh).material;
  const m = Array.isArray(material) ? material[hit.face?.materialIndex ?? 0] : material;
  return !!m && isSeen(m);
}

/**
 * Invisible helper geometry: glTF BLEND with alpha 0 arrives as transparent + opacity 0, MASK as
 * an alphaTest above the opacity.
 */
function isSeen(m: THREE.Material): boolean {
  if (!m.visible || !m.colorWrite) return false;
  if (m.transparent && m.opacity < 0.05) return false;
  return !(m.alphaTest > 0 && m.opacity < m.alphaTest);
}

/** Copy of a mesh geometry with the mesh's transform baked in, as plain float attributes. */
function bakeGeometry(part: SoundingPart): THREE.BufferGeometry {
  const geometry = part.geometry.clone();
  geometry.morphAttributes = {};
  // Quantised / interleaved attributes cannot hold the transformed values.
  for (const name of ['position', 'normal', 'tangent']) {
    const a = geometry.getAttribute(name);
    if (!a) continue;
    const size = a.itemSize;
    const data = new Float32Array(a.count * size);
    for (let i = 0; i < a.count; i++) {
      for (let c = 0; c < size; c++) data[i * size + c] = a.getComponent(i, c);
    }
    geometry.setAttribute(name, new THREE.BufferAttribute(data, size));
  }
  geometry.applyMatrix4(part.local);
  if (part.local.determinant() < 0) {
    // Mirrored: the baked triangles are wound the wrong way round.
    const count = geometry.index?.count ?? geometry.getAttribute('position').count;
    const index: number[] = [];
    for (let i = 0; i < count; i++) index.push(geometry.index ? geometry.index.getX(i) : i);
    for (let i = 0; i + 2 < index.length; i += 3) {
      [index[i + 1], index[i + 2]] = [index[i + 2]!, index[i + 1]!];
    }
    geometry.setIndex(index);
    const tangent = geometry.getAttribute('tangent');
    if (tangent) for (let i = 0; i < tangent.count; i++) tangent.setW(i, -tangent.getW(i));
  }
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * The PROP_3D objects with sounds: own (not instanced) meshes so their bodies can be deformed,
 * hit testing, the jelly animation and the sound playback.
 */
export class SoundingObjects {
  private items: Sounding[] = [];
  private animations = new Map<Sounding, Animation>();
  private frame = 0;
  private player = new SoundPlayer();
  private raycaster = new THREE.Raycaster();

  constructor(
    private readonly group: THREE.Group,
    private readonly camera: THREE.PerspectiveCamera,
    /** Everything that can hide an object (the objects' own group included). */
    private readonly blockers: () => THREE.Object3D[],
    private readonly invalidate: () => void,
  ) {}

  add(spec: SoundingSpec) {
    const holder = new THREE.Group();
    spec.placement.decompose(holder.position, holder.quaternion, holder.scale);
    const owned: THREE.BufferGeometry[] = [];
    const morph: Sounding['morph'] = [];
    const box = new THREE.Box3();
    const partBox = new THREE.Box3();
    // Light beams and invisible helpers neither define the body's size nor wobble.
    const isBody = (part: SoundingPart) => {
      const materials = Array.isArray(part.material) ? part.material : [part.material];
      return !isLightEffect(new THREE.Mesh(part.geometry, part.material)) && materials.some(isSeen);
    };
    const vertices = spec.parts
      .filter(isBody)
      .reduce((n, part) => n + part.geometry.getAttribute('position').count, 0);
    const detailed = vertices > MAX_MORPH_VERTICES;
    for (const part of spec.parts) {
      // Very detailed models are only squashed as a whole: no copy, the asset's geometry.
      const geometry = detailed ? part.geometry : bakeGeometry(part);
      const mesh = new THREE.Mesh(geometry, part.material);
      if (detailed) {
        mesh.matrixAutoUpdate = false;
        mesh.matrix.copy(part.local);
        if (!geometry.boundingBox) geometry.computeBoundingBox();
      } else owned.push(geometry);
      // The deformed shape may leave the bounding volume.
      mesh.frustumCulled = false;
      holder.add(mesh);
      if (!isBody(part)) continue;
      partBox.copy(geometry.boundingBox!);
      if (detailed) partBox.applyMatrix4(part.local);
      box.union(partBox);
      if (detailed) continue;
      const position = geometry.getAttribute('position') as THREE.BufferAttribute;
      morph.push({ geometry, original: (position.array as Float32Array).slice() });
    }
    this.group.add(holder);
    if (box.isEmpty()) box.set(new THREE.Vector3(), new THREE.Vector3());
    holder.updateMatrixWorld(true);
    const sphere = box.getBoundingSphere(new THREE.Sphere()).applyMatrix4(holder.matrixWorld);
    const top = box.getCenter(new THREE.Vector3());
    top.y = box.min.y + (box.max.y - box.min.y) * 0.85;
    top.applyMatrix4(holder.matrixWorld);
    this.items.push({
      key: String(this.items.length),
      holder,
      owned,
      morph,
      bounds: { min: box.min.clone(), max: box.max.clone() },
      basePosition: holder.position.clone(),
      baseScale: holder.scale.x,
      sphere,
      top,
      soundIds: spec.soundIds,
      wobble: spec.wobble,
    });
  }

  /** Removes all objects (scene rebuild); decoded sounds stay cached. */
  clear() {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.animations.clear();
    this.player.stopAll();
    for (const item of this.items) {
      this.group.remove(item.holder);
      // Materials (and unbaked geometries) belong to the cached asset.
      for (const geometry of item.owned) geometry.dispose();
    }
    this.items = [];
  }

  dispose() {
    this.clear();
    this.player.dispose();
  }

  // ── Picking ──────────────────────────────────────────────────────────────

  /** Loads the sounds of the objects at or near a canvas position, ahead of a click. */
  preloadNear(x: number, y: number, width: number, height: number, tolerance: number) {
    if (!this.items.length || width < 1 || height < 1) return;
    for (const c of this.onScreen(width, height)) {
      if (Math.hypot(c.x - x, c.y - y) <= Math.max(c.radius, tolerance)) this.preload(c.item);
    }
  }

  preload(item: Sounding) {
    this.player.prefetch(item.soundIds);
  }

  /**
   * Object at a canvas position (CSS pixels): its mesh is hit exactly or within `tolerance`
   * pixels, and it is not hidden behind something else.
   */
  pick(x: number, y: number, width: number, height: number, tolerance: number): Sounding | null {
    if (!this.items.length || width < 1 || height < 1) return null;
    // The projected bounding circle only pre-selects (with some slack for perspective).
    const near = this.onScreen(width, height)
      .map((c) => ({ ...c, off: Math.hypot(c.x - x, c.y - y) }))
      .filter((c) => c.off <= c.radius * 1.2 + tolerance);
    if (!near.length) return null;

    const exact = this.hitAt(near, x, y, width, height);
    if (exact) {
      return this.blocked(exact.item, exact.distance - OCCLUSION_MARGIN) ? null : exact.item;
    }

    // Objects no bigger than the tolerance: rays could slip past them, closeness is enough.
    const tiny = near
      .filter((c) => c.radius <= tolerance && c.off <= tolerance)
      .sort((a, b) => a.off - b.off)
      .find((c) => this.visible(c.item));
    if (tiny) return tiny.item;

    let hidden = 0;
    const rays = Math.round(tolerance * NEAR_RAYS_PER_PIXEL);
    for (let i = 0; i < rays; i++) {
      const radius = tolerance * Math.sqrt((i + 1) / rays);
      const angle = i * GOLDEN_ANGLE;
      const hit = this.hitAt(
        near,
        x + Math.cos(angle) * radius,
        y + Math.sin(angle) * radius,
        width,
        height,
      );
      if (!hit) continue;
      if (!this.blocked(hit.item, hit.distance - OCCLUSION_MARGIN)) return hit.item;
      if (++hidden >= MAX_HIDDEN_RAYS) return null;
    }
    return null;
  }

  /** Nearest of the candidates whose mesh lies on the ray through a canvas position. */
  private hitAt(
    candidates: readonly { item: Sounding }[],
    x: number,
    y: number,
    width: number,
    height: number,
  ): { item: Sounding; distance: number } | null {
    const ndc = new THREE.Vector2((x / width) * 2 - 1, -(y / height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    this.raycaster.far = Infinity;
    let best: { item: Sounding; distance: number } | null = null;
    for (const { item } of candidates) {
      const hit = this.firstSolid(item.holder);
      if (hit && (!best || hit.distance < best.distance)) best = { item, distance: hit.distance };
    }
    return best;
  }

  /** The visible object nearest to the screen centre (keyboard trigger). */
  pickCentre(width: number, height: number): Sounding | null {
    if (!this.items.length || width < 1 || height < 1) return null;
    return (
      this.onScreen(width, height)
        .filter((c) => c.x >= 0 && c.x <= width && c.y >= 0 && c.y <= height)
        .sort(
          (a, b) =>
            Math.hypot(a.x - width / 2, a.y - height / 2) -
            Math.hypot(b.x - width / 2, b.y - height / 2),
        )
        .find((c) => this.visible(c.item))?.item ?? null
    );
  }

  /** Bounding spheres of the objects in front of the camera, projected to canvas pixels. */
  private onScreen(width: number, height: number) {
    this.camera.updateMatrixWorld(true);
    const pixels = height / 2 / Math.tan((this.camera.fov * Math.PI) / 360);
    const v = new THREE.Vector3();
    const out: { item: Sounding; x: number; y: number; radius: number }[] = [];
    for (const item of this.items) {
      v.copy(item.sphere.center).applyMatrix4(this.camera.matrixWorldInverse);
      const depth = -v.z;
      if (depth <= this.camera.near) continue;
      v.applyMatrix4(this.camera.projectionMatrix);
      out.push({
        item,
        x: ((v.x + 1) / 2) * width,
        y: ((1 - v.y) / 2) * height,
        radius: (item.sphere.radius / depth) * pixels,
      });
    }
    return out;
  }

  private firstSolid(root: THREE.Object3D): THREE.Intersection | undefined {
    root.updateMatrixWorld(true);
    return this.raycaster.intersectObject(root, true).find(isSolidHit);
  }

  /** Whether something other than the object itself lies on the current ray before `far`. */
  private blocked(item: Sounding, far: number): boolean {
    if (far <= 0) return false;
    this.raycaster.far = far;
    const hit = this.raycaster.intersectObjects(this.blockers(), true).some((h) => {
      for (let o: THREE.Object3D | null = h.object; o; o = o.parent) {
        if (o === item.holder) return false;
      }
      return isSolidHit(h);
    });
    this.raycaster.far = Infinity;
    return hit;
  }

  /** Line of sight to the middle or the upper part of an object. */
  private visible(item: Sounding): boolean {
    const origin = this.camera.getWorldPosition(new THREE.Vector3());
    return [item.sphere.center, item.top].some((target) => {
      const direction = target.clone().sub(origin);
      const distance = direction.length();
      this.raycaster.set(origin, direction.normalize());
      this.raycaster.far = Infinity;
      const own = this.firstSolid(item.holder);
      const front = own ? own.distance : distance - item.sphere.radius * 0.5;
      return !this.blocked(item, front - OCCLUSION_MARGIN);
    });
  }

  // ── Sound + jelly ────────────────────────────────────────────────────────

  /** Must be called synchronously inside a user gesture (audio). */
  trigger(item: Sounding) {
    const sound = this.player.play(item.key, item.soundIds);
    if (item.wobble <= 0 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    this.animations.set(item, {
      start: performance.now(),
      sound,
      loudness: 0,
      moved: this.animations.get(item)?.moved ?? false,
    });
    if (!this.frame) this.frame = requestAnimationFrame(this.step);
  }

  private step = () => {
    this.frame = 0;
    const now = performance.now();
    let redraw = false;
    for (const [item, a] of this.animations) {
      const t = (now - a.start) / 1000;
      // Quick rise, slower fall: the body pumps without flickering.
      const level = a.sound?.loudness() ?? 0;
      a.loudness += (level - a.loudness) * (level > a.loudness ? 0.6 : 0.2);
      const rest = jellyIsRest(t, item.wobble, a.loudness);
      if (!rest || a.moved) {
        this.shape(item, t, a.loudness);
        a.moved = !rest;
        redraw = true;
      }
      if (rest && t > 0.1 && !a.sound?.playing()) this.animations.delete(item);
    }
    if (redraw) this.invalidate();
    if (this.animations.size) this.frame = requestAnimationFrame(this.step);
  };

  /** Applies the shape of one moment; at rest the original positions come back exactly. */
  private shape(item: Sounding, t: number, loudness: number) {
    if (item.morph.length) {
      for (const { geometry, original } of item.morph) {
        const position = geometry.getAttribute('position') as THREE.BufferAttribute;
        jellyDeform(original, position.array, item.bounds, t, item.wobble, loudness);
        position.needsUpdate = true;
        // Recomputed on demand, so that raycasts follow the current shape.
        geometry.boundingBox = null;
        geometry.boundingSphere = null;
      }
      return;
    }
    const { sy, sxz } = jellySquash(t, item.wobble);
    const height = item.bounds.max.y - item.bounds.min.y;
    const s = item.baseScale;
    item.holder.scale.set(s * sxz, s * sy, s * sxz);
    // Keeps the lowest point on the floor (the model's origin may lie elsewhere).
    item.holder.position.copy(item.basePosition);
    item.holder.position.y +=
      s * (item.bounds.min.y * (1 - sy) + jellyHop(t, item.wobble) * height);
  }
}
