import {
  clampFov,
  defaultFovForDistance,
  poseDistance,
  clampLook,
  clampOrbitDistance,
  clampOrbitElevation,
  clampOrbitTarget,
  directionFromAngles,
  easeTowards,
  firstPersonPose,
  lookAngles,
  moveTargetOnGround,
  panTargetByDrag,
  prop3dPlacement,
  seatPose,
  stairsBlocks3d,
  zoomTargetShift,
  type Bounds3,
  type Prop3dElementInput,
  type SeatLook3d,
  type SeatView3d,
  type StairsElementInput,
  type Vec3,
} from '@tix/shared';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createGlbLoader } from './glb-loader';
import { applyLightEffects, isLightEffect, limitModelLights } from './light-effects';
import { VIEW3D_RENDER } from './render-constants';
import { SoundingObjects, type SoundingPart } from './sounding-objects';

/** Seat data the viewer needs (a subset of `PublicSeat`, also fed from the admin editor document). */
export interface ViewerSeat {
  i: string;
  s: string;
  x: number;
  y: number;
  o: number;
  c: string | null;
  f: number;
}

export type ViewerErrorKind = 'webgl' | 'load' | 'context';
export type ViewerMode = 'seat' | 'overview';

export interface EngineCallbacks {
  /** 0..1, or null while the total size is unknown. */
  onProgress: (fraction: number | null) => void;
  onReady: () => void;
  onError: (kind: ViewerErrorKind) => void;
}

export interface SceneInput {
  cfg: SeatView3d;
  seats: readonly ViewerSeat[];
  /** Plan centre of the stage element (default view target), if the plan has one. */
  stagePlan: { x: number; y: number } | null;
  /** STAIRS plan elements, built as real steps (see `stairsBlocks3d`). */
  stairs?: readonly StairsElementInput[];
  /** PROP_3D plan elements with a model (see `prop3dPlacement`); one load per asset, instanced. */
  objects?: readonly Prop3dElementInput[];
}

interface ChairPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material | THREE.Material[];
  local: THREE.Matrix4;
}

/**
 * Transform of a mesh relative to its model's root. A cached model can sit in the hall holder
 * (the hall asset used as an object / chair too), whose placement is already part of
 * `matrixWorld`; the instance placements must not apply it a second time.
 */
function matrixInModel(model: THREE.Object3D, mesh: THREE.Object3D): THREE.Matrix4 {
  return new THREE.Matrix4().copy(model.matrixWorld).invert().multiply(mesh.matrixWorld);
}

const DEG = Math.PI / 180;
const MAX_DPR = 2;

export { VIEW3D_RENDER };

interface ChairBox {
  cx: number;
  cz: number;
  w: number;
  d: number;
  /** Top of the chair and the depth position of its highest part (backrest), chair units. */
  topY: number;
  topZ: number;
}

type ChairVariant = 'normal' | 'grey' | 'glow';

/** A mesh of the hall shell with its cached world bounds (see `applyHallCulling`). */
interface HallMesh {
  mesh: THREE.Mesh;
  box: THREE.Box3;
  /** Entirely in the top 30 % of the hall: ceiling, light fittings. */
  ceiling: boolean;
  /** Thin and wide: a wall / ceiling panel that can block the view into the hall. */
  panel: boolean;
}

/**
 * three.js scene of the 3D seat view, independent of React. Renders on demand (no loop while
 * idle). Only binary glTF without Draco / KTX2 / meshopt is supported, so no wasm and no workers
 * are involved (nonce CSP friendly). Everything created here is released in `dispose()`.
 */
export class SeatViewEngine {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(65, 1, VIEW3D_RENDER.cameraNear, 1000);
  private resizeObserver: ResizeObserver;
  private abort = new AbortController();
  private disposed = false;
  private built = false;
  private frame = 0;
  private applySeq = 0;

  private loader: GLTFLoader;
  private assets = new Map<string, Promise<THREE.Group>>();
  private progress = new Map<string, { loaded: number; total: number }>();

  private hallHolder = new THREE.Group();
  private hallAssetId: string | null = null;
  private chairs = new THREE.Group();
  private propsGroup = new THREE.Group();
  private stairsGroup = new THREE.Group();
  private objectsGroup = new THREE.Group();
  private sounding: SoundingObjects;
  private hoverTimer: ReturnType<typeof setTimeout> | undefined;
  private hallMeshes: HallMesh[] = [];
  private hallSides = new WeakMap<THREE.Material, THREE.Side>();
  private focusDistGoal: number | null = null;
  private grid: THREE.GridHelper | null = null;
  private ground: THREE.Mesh | null = null;
  private marker: THREE.Mesh;
  private own: { dispose(): void }[] = [];
  private chairMeshes: THREE.InstancedMesh[] = [];
  private markerMesh: THREE.InstancedMesh | null = null;
  private ringMesh: THREE.InstancedMesh | null = null;
  private shadowMesh: THREE.InstancedMesh | null = null;
  private chairBox: ChairBox = { cx: 0, cz: 0, w: 0.5, d: 0.5, topY: 0.9, topZ: 0 };
  private envTexture: THREE.Texture | null = null;
  /** Built-in lights with their intensity at `baseLight` 1 (lights of models are not listed). */
  private baseLights: { light: THREE.Light; intensity: number }[] = [];
  private maxAniso = 1;
  /** Phones / tablets and GPUs with few shader uniforms: fewer lights from models. */
  private weakGpu = false;
  private hallLights = 0;
  private glowMaterials: THREE.Material[] = [];
  private looks: SeatLook3d[] = [];
  private seatMatrices: THREE.Matrix4[] = [];
  private seatIndex = new Map<string, number>();

  private input: SceneInput | null = null;
  private colorOf: ((seat: ViewerSeat) => SeatLook3d) | null = null;
  private mode: ViewerMode = 'seat';
  private focusId: string | null = null;
  private showGrid = false;
  private bounds = new THREE.Box3();

  // first person
  private yawOff = 0;
  private pitchOff = 0;
  private fov = 65;
  private fovKey = '';
  // orbit
  private az = 0;
  private el = 0.9;
  private dist = 20;
  private center = new THREE.Vector3();
  private focusGoal: THREE.Vector3 | null = null;
  private focusFrame = 0;

  private pointers = new Map<number, { x: number; y: number }>();
  private pinchStart: { dist: number; fov: number; orbit: number } | null = null;
  private cleanups: (() => void)[] = [];

  constructor(
    private host: HTMLElement,
    private cb: EngineCallbacks,
  ) {
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    } catch {
      throw new Error('webgl');
    }
    this.renderer = renderer;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_DPR));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = VIEW3D_RENDER.exposure;
    renderer.shadowMap.enabled = false;
    this.maxAniso = renderer.capabilities.getMaxAnisotropy();
    this.weakGpu =
      renderer.capabilities.maxFragmentUniforms < 512 ||
      window.matchMedia('(pointer: coarse)').matches;
    const canvas = renderer.domElement;
    canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;outline:none';
    canvas.tabIndex = 0;
    host.appendChild(canvas);

    this.scene.background = new THREE.Color('#0e1116');
    this.scene.fog = null;
    // Neutral room as environment map: the closed hall gets soft ambient light from all sides.
    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    this.envTexture = pmrem.fromScene(room, 0.04).texture;
    room.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      }
    });
    pmrem.dispose();
    this.scene.environment = this.envTexture;
    const hemi = new THREE.HemisphereLight(
      VIEW3D_RENDER.hemiSky,
      VIEW3D_RENDER.hemiGround,
      VIEW3D_RENDER.hemiIntensity,
    );
    const sun = new THREE.DirectionalLight(0xfff1dd, VIEW3D_RENDER.sunIntensity);
    sun.position.set(30, 60, 20);
    const fill = new THREE.DirectionalLight(0xdbe6ff, VIEW3D_RENDER.fillIntensity);
    fill.position.set(-30, 25, -40);
    this.baseLights = [hemi, sun, fill].map((light) => ({ light, intensity: light.intensity }));
    this.applyBaseLight(1);
    this.scene.add(
      hemi,
      sun,
      fill,
      this.hallHolder,
      this.chairs,
      this.propsGroup,
      this.stairsGroup,
      this.objectsGroup,
    );

    this.marker = new THREE.Mesh(
      new THREE.ConeGeometry(0.28, 0.7, 16),
      new THREE.MeshBasicMaterial({ color: 0xfacc15 }),
    );
    this.marker.rotation.x = Math.PI;
    this.marker.visible = false;
    this.scene.add(this.marker);

    this.sounding = new SoundingObjects(
      this.objectsGroup,
      this.camera,
      () => [
        this.hallHolder,
        this.propsGroup,
        this.stairsGroup,
        this.objectsGroup,
        // Not the selection ring and contact shadow: flat decals on the floor.
        ...this.chairMeshes,
        ...(this.markerMesh ? [this.markerMesh] : []),
      ],
      () => this.invalidate(),
    );

    // Embedded textures go through <img> (CSP img-src blob:), see createGlbLoader.
    this.loader = createGlbLoader();

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    this.bindInput(canvas);
    const onLost = (e: Event) => {
      e.preventDefault();
      if (!this.disposed) this.cb.onError('context');
    };
    canvas.addEventListener('webglcontextlost', onLost);
    this.cleanups.push(() => canvas.removeEventListener('webglcontextlost', onLost));
    this.resize();
  }

  get canvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  /**
   * Scales the built-in lights only. The tone mapping exposure stays untouched: it would also
   * darken emissive materials and the lights that models bring along.
   */
  private applyBaseLight(factor: number) {
    this.scene.environmentIntensity = VIEW3D_RENDER.environmentIntensity * factor;
    for (const { light, intensity } of this.baseLights) light.intensity = intensity * factor;
  }

  // ── Loading ────────────────────────────────────────────────────────────────

  private reportProgress() {
    let loaded = 0;
    let total = 0;
    let unknown = false;
    for (const p of this.progress.values()) {
      loaded += p.loaded;
      if (p.total > 0) total += p.total;
      else unknown = true;
    }
    this.cb.onProgress(unknown || total === 0 ? null : Math.min(1, loaded / total));
  }

  private async fetchGlb(id: string): Promise<ArrayBuffer> {
    const res = await fetch(`/api/media/${id}`, { signal: this.abort.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const total = Number(res.headers.get('content-length')) || 0;
    const entry = { loaded: 0, total };
    this.progress.set(id, entry);
    if (!res.body) {
      const buf = await res.arrayBuffer();
      entry.loaded = entry.total = buf.byteLength;
      this.reportProgress();
      return buf;
    }
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      entry.loaded += value.byteLength;
      this.reportProgress();
    }
    const out = new Uint8Array(entry.loaded);
    let offset = 0;
    for (const c of chunks) {
      out.set(c, offset);
      offset += c.byteLength;
    }
    entry.total = entry.loaded;
    this.reportProgress();
    return out.buffer;
  }

  private asset(id: string): Promise<THREE.Group> {
    let p = this.assets.get(id);
    if (!p) {
      p = this.fetchGlb(id).then(async (buf) => {
        const gltf = await this.loader.parseAsync(buf, '');
        if (this.disposed) disposeObject(gltf.scene);
        else {
          this.enhanceTextures(gltf.scene);
          applyLightEffects(gltf.scene);
        }
        return gltf.scene;
      });
      // A failed asset may be retried by the next config.
      p.catch(() => this.assets.delete(id));
      this.assets.set(id, p);
    }
    return p;
  }

  /** Mipmaps + maximum anisotropic filtering on every texture of a loaded model. */
  private enhanceTextures(root: THREE.Object3D) {
    const seen = new Set<THREE.Texture>();
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of materials) {
        if (!m) continue;
        for (const value of Object.values(m)) {
          const tex = value as THREE.Texture;
          if (!tex || !tex.isTexture || seen.has(tex)) continue;
          seen.add(tex);
          tex.anisotropy = this.maxAniso;
          tex.generateMipmaps = true;
          tex.minFilter = THREE.LinearMipmapLinearFilter;
          tex.magFilter = THREE.LinearFilter;
          tex.needsUpdate = true;
        }
      }
    });
  }

  // ── Scene building ────────────────────────────────────────────────────────

  /** Applies a (new) scene config. Cheap when only transforms / props changed (assets are cached). */
  async apply(input: SceneInput, opts: { showGrid?: boolean } = {}): Promise<void> {
    if (this.disposed) return;
    const seq = ++this.applySeq;
    this.input = input;
    this.showGrid = opts.showGrid ?? false;
    const { cfg } = input;
    this.applyBaseLight(cfg.baseLight ?? 1);
    const ids = new Set<string>();
    if (cfg.modelAssetId) ids.add(cfg.modelAssetId);
    if (cfg.seatStyle.chairModelAssetId) ids.add(cfg.seatStyle.chairModelAssetId);
    for (const p of cfg.props) if (p.kind === 'model' && p.assetId) ids.add(p.assetId);
    for (const o of input.objects ?? []) {
      const id = o.style.prop3d?.modelAssetId;
      if (id) ids.add(id);
    }

    const loaded = new Map<string, THREE.Group | null>();
    let hallFailed = false;
    await Promise.all(
      [...ids].map(async (id) => {
        try {
          loaded.set(id, await this.asset(id));
        } catch {
          if (this.disposed) return;
          loaded.set(id, null);
          // Without the hall there is nothing to show; a broken chair / prop falls back.
          if (id === cfg.modelAssetId) hallFailed = true;
        }
      }),
    );
    if (this.disposed || seq !== this.applySeq) return;
    if (hallFailed) {
      this.cb.onError('load');
      return;
    }

    this.buildHall(cfg, cfg.modelAssetId ? (loaded.get(cfg.modelAssetId) ?? null) : null);
    this.buildChairs(
      input,
      cfg.seatStyle.chairModelAssetId
        ? (loaded.get(cfg.seatStyle.chairModelAssetId) ?? null)
        : null,
    );
    this.buildProps(cfg, loaded);
    this.buildStairs(input);
    this.buildObjects(input, loaded);
    this.computeBounds();
    this.updateGround();
    const fovKey = JSON.stringify(cfg.fov);
    // A changed default-fov rule (admin live preview) restarts the view with the new default.
    if (this.built && fovKey === this.fovKey) this.placeCamera();
    else this.resetCamera(true);
    this.fovKey = fovKey;
    this.built = true;
    this.cb.onReady();
    this.invalidate();
  }

  private buildHall(cfg: SeatView3d, hall: THREE.Group | null) {
    if (this.hallAssetId !== cfg.modelAssetId) {
      this.hallHolder.clear();
      this.hallAssetId = cfg.modelAssetId;
      if (hall) this.hallHolder.add(hall);
    }
    const m = cfg.modelTransform;
    this.hallHolder.position.set(m.x, m.y, m.z);
    this.hallHolder.rotation.set(0, m.rotY * DEG, 0);
    this.hallHolder.scale.setScalar(cfg.unitScale);
    this.hallHolder.updateMatrixWorld(true);
    this.hallLights = hall ? limitModelLights(hall, this.lightBudget()) : 0;
    this.updateHallVisibility();
  }

  private lightBudget(): number {
    return this.weakGpu ? VIEW3D_RENDER.maxModelLightsWeak : VIEW3D_RENDER.maxModelLights;
  }

  /**
   * glTF opt-in: a node with extras `hideInOverview: true` (in `userData`) is not drawn in the
   * overview, including its children and their lights. Always writes `visible` both ways: a cached
   * model (and a clone of it) may still carry the state of the other mode.
   */
  private applyOverviewHidden(root: THREE.Object3D) {
    root.traverse((o) => {
      if (o.userData.hideInOverview === true) o.visible = this.mode !== 'overview';
    });
  }

  /**
   * The overview looks into the hall from outside, so the closed shell must not hide the interior:
   * - meshes entirely in the top 30 % of the model (ceiling, light fittings) are hidden,
   * - double-sided materials are drawn front-face only, so walls seen from behind vanish,
   * - thin panel meshes (walls) between the camera and the target are hidden (`applyHallCulling`).
   * The seat view keeps the model untouched.
   */
  private updateHallVisibility() {
    const hall = this.hallHolder;
    this.applyOverviewHidden(hall);
    this.hallMeshes = [];
    if (!hall.children.length) return;
    hall.updateMatrixWorld(true);
    const whole = new THREE.Box3().setFromObject(hall);
    if (whole.isEmpty()) return;
    const cut = whole.min.y + (whole.max.y - whole.min.y) * 0.7;
    const size = new THREE.Vector3();
    hall.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const box = new THREE.Box3().setFromObject(mesh);
      box.getSize(size);
      const thin = Math.min(size.x, size.y, size.z);
      const wide = Math.max(size.x, size.y, size.z);
      this.hallMeshes.push({ mesh, box, ceiling: box.min.y > cut, panel: thin < 0.5 && wide > 2 });
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of materials) {
        // Light effects stay double-sided: seen from one side only they would fall apart.
        if (!m || isLightEffect(mesh)) continue;
        if (!this.hallSides.has(m)) this.hallSides.set(m, m.side);
        const original = this.hallSides.get(m)!;
        const side =
          this.mode === 'overview' && original === THREE.DoubleSide ? THREE.FrontSide : original;
        if (m.side !== side) {
          m.side = side;
          m.needsUpdate = true;
        }
      }
    });
    this.applyHallCulling();
  }

  /** Overview: hides the ceiling and the wall panels between the camera and the orbit target. */
  private applyHallCulling() {
    const overview = this.mode === 'overview';
    const from = this.camera.position;
    const to = this.center;
    const ray = new THREE.Ray(from.clone(), to.clone().sub(from));
    const length = ray.direction.length();
    ray.direction.normalize();
    const hit = new THREE.Vector3();
    let changed = false;
    for (const h of this.hallMeshes) {
      let visible = true;
      if (overview) {
        visible = !h.ceiling && h.mesh.userData.hideInOverview !== true;
        if (
          visible &&
          h.panel &&
          h.box.max.y > to.y + 0.5 &&
          !h.box.containsPoint(from) &&
          ray.intersectBox(h.box, hit) &&
          hit.distanceTo(from) < length
        ) {
          visible = false;
        }
      }
      if (h.mesh.visible !== visible) {
        h.mesh.visible = visible;
        changed = true;
      }
    }
    if (changed) this.invalidate();
  }

  private chairParts(model: THREE.Group | null): ChairPart[] {
    if (!model) return this.proceduralChair();
    model.updateMatrixWorld(true);
    const parts: ChairPart[] = [];
    model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && !(mesh as unknown as THREE.SkinnedMesh).isSkinnedMesh) {
        parts.push({
          geometry: mesh.geometry,
          material: mesh.material,
          local: matrixInModel(model, mesh),
        });
      }
    });
    return parts.length ? parts : this.proceduralChair();
  }

  /** Built-in chair (fallback only): seat, backrest and post, front towards +Z. */
  private proceduralChair(): ChairPart[] {
    const material = new THREE.MeshStandardMaterial({ color: 0xc8a37a, roughness: 0.65 });
    this.own.push(material);
    const part = (w: number, h: number, d: number, x: number, y: number, z: number): ChairPart => {
      const geometry = new THREE.BoxGeometry(w, h, d);
      this.own.push(geometry);
      return { geometry, material, local: new THREE.Matrix4().makeTranslation(x, y, z) };
    };
    return [
      part(0.46, 0.07, 0.46, 0, 0.45, 0),
      part(0.46, 0.5, 0.07, 0, 0.75, -0.2),
      part(0.08, 0.42, 0.08, 0, 0.21, 0),
    ];
  }

  private clearChairs() {
    for (const mesh of [...this.chairMeshes, this.markerMesh, this.ringMesh, this.shadowMesh]) {
      if (!mesh) continue;
      this.chairs.remove(mesh);
      mesh.dispose();
    }
    this.chairMeshes = [];
    this.markerMesh = this.ringMesh = this.shadowMesh = null;
    this.glowMaterials = [];
    for (const o of this.own) {
      o.dispose();
    }
    this.own = [];
  }

  /** Footprint and top of the chair model (chair units), for the marker and the contact shadow. */
  private measureChair(parts: ChairPart[]): ChairBox {
    const box = new THREE.Box3();
    const tmp = new THREE.Box3();
    for (const p of parts) {
      p.geometry.computeBoundingBox();
      if (!p.geometry.boundingBox) continue;
      box.union(tmp.copy(p.geometry.boundingBox).applyMatrix4(p.local));
    }
    if (box.isEmpty()) return this.chairBox;
    const size = box.getSize(new THREE.Vector3());
    const centre = box.getCenter(new THREE.Vector3());
    // Depth position of the highest vertices = the backrest top.
    const limit = box.max.y - size.y * 0.06;
    const v = new THREE.Vector3();
    let sumZ = 0;
    let n = 0;
    for (const p of parts) {
      const pos = p.geometry.getAttribute('position');
      if (!pos) continue;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(p.local);
        if (v.y >= limit) {
          sumZ += v.z;
          n++;
        }
      }
    }
    return {
      cx: centre.x,
      cz: centre.z,
      w: Math.max(size.x, 1e-3),
      d: Math.max(size.z, 1e-3),
      topY: box.max.y,
      topZ: n ? sumZ / n : centre.z,
    };
  }

  /** Material variant of a chair material: greyed-out (sold / blocked) or glowing (own selection). */
  private variantMaterial(
    src: THREE.Material | THREE.Material[],
    variant: ChairVariant,
  ): THREE.Material | THREE.Material[] {
    if (variant === 'normal') return src;
    const make = (m: THREE.Material): THREE.Material => {
      const c = m.clone();
      this.own.push(c);
      if (variant === 'grey') {
        c.onBeforeCompile = (shader) => {
          shader.fragmentShader = shader.fragmentShader.replace(
            '#include <map_fragment>',
            `#include <map_fragment>
            float tixLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
            diffuseColor.rgb = mix(vec3(tixLum), diffuseColor.rgb, 0.06) * 0.72 + vec3(0.04);`,
          );
        };
        c.customProgramCacheKey = () => 'tix-seat-grey';
      } else {
        this.glowMaterials.push(c);
      }
      return c;
    };
    return Array.isArray(src) ? src.map(make) : make(src);
  }

  private buildChairs(input: SceneInput, model: THREE.Group | null) {
    this.clearChairs();
    const { cfg, seats } = input;
    const style = cfg.seatStyle;
    const parts = this.chairParts(model);
    this.chairBox = this.measureChair(parts);
    this.seatMatrices = [];
    this.seatIndex.clear();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3(style.scale, style.scale, style.scale);
    const up = new THREE.Vector3(0, 1, 0);
    seats.forEach((seat, index) => {
      const pose = seatPose(cfg, seat);
      pos.set(pose.position.x, pose.position.y + style.yOffset, pose.position.z);
      quat.setFromAxisAngle(up, pose.yaw + style.rotYOffset * DEG);
      this.seatMatrices.push(new THREE.Matrix4().compose(pos, quat, scl));
      this.seatIndex.set(seat.i, index);
    });
    const count = Math.max(1, seats.length);
    for (const part of parts) {
      for (const variant of ['normal', 'grey', 'glow'] as const) {
        const mesh = new THREE.InstancedMesh(
          part.geometry,
          this.variantMaterial(part.material, variant),
          count,
        );
        mesh.count = seats.length;
        mesh.frustumCulled = false;
        mesh.userData.local = part.local;
        mesh.userData.variant = variant;
        this.chairs.add(mesh);
        this.chairMeshes.push(mesh);
      }
    }

    // Category / state marker (dome on top of the backrest, visible from behind and above).
    const dome = new THREE.SphereGeometry(1, 14, 8);
    const domeMat = new THREE.MeshBasicMaterial({ toneMapped: false });
    // Selection ring and contact shadow lie flat on the floor.
    const ring = new THREE.RingGeometry(0.4, 0.5, 40);
    const ringMat = new THREE.MeshBasicMaterial({
      toneMapped: false,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const disc = new THREE.CircleGeometry(0.5, 28);
    const shadowMap = shadowTexture();
    const discMat = new THREE.MeshBasicMaterial({
      map: shadowMap,
      transparent: true,
      opacity: VIEW3D_RENDER.shadowOpacity,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.own.push(dome, domeMat, ring, ringMat, disc, discMat, shadowMap);
    this.markerMesh = new THREE.InstancedMesh(dome, domeMat, count);
    this.ringMesh = new THREE.InstancedMesh(ring, ringMat, count);
    this.shadowMesh = new THREE.InstancedMesh(disc, discMat, count);
    for (const m of [this.markerMesh, this.ringMesh, this.shadowMesh]) {
      m.count = seats.length;
      m.frustumCulled = false;
      this.chairs.add(m);
    }
    this.refreshSeats();
  }

  private buildProps(cfg: SeatView3d, loaded: Map<string, THREE.Group | null>) {
    for (const child of [...this.propsGroup.children]) {
      this.propsGroup.remove(child);
      child.traverse((o) => {
        const mesh = o as THREE.Mesh;
        // Only the box props own their geometry / material; model props share cached ones.
        if (mesh.isMesh && mesh.userData.ownsResources) {
          mesh.geometry.dispose();
          (mesh.material as THREE.Material).dispose();
        }
      });
    }
    let lightsLeft = this.lightBudget() - this.hallLights;
    for (const p of cfg.props) {
      const holder = new THREE.Group();
      holder.position.set(p.position.x, p.position.y, p.position.z);
      holder.rotation.y = p.rotY * DEG;
      const size = new THREE.Vector3(p.size.w, p.size.h, p.size.d).multiplyScalar(p.scale);
      const model = p.kind === 'model' && p.assetId ? loaded.get(p.assetId) : null;
      if (model) {
        const clone = model.clone(true);
        lightsLeft -= limitModelLights(clone, lightsLeft);
        // three clones a spot / directional light's target detached from the scene: re-attach it.
        clone.traverse((o) => {
          if (o instanceof THREE.SpotLight || o instanceof THREE.DirectionalLight) o.add(o.target);
        });
        const box = new THREE.Box3().setFromObject(clone);
        const dims = box.getSize(new THREE.Vector3());
        const wrap = new THREE.Group();
        // Model props follow the GLB convention "origin = floor centre": X / Z stay on the
        // model's origin and the lowest point rests on `position.y` (no vertical centring).
        clone.position.y -= box.min.y;
        wrap.add(clone);
        wrap.scale.set(
          dims.x > 1e-6 ? size.x / dims.x : 1,
          dims.y > 1e-6 ? size.y / dims.y : 1,
          dims.z > 1e-6 ? size.z / dims.z : 1,
        );
        holder.add(wrap);
      } else {
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(size.x, size.y, size.z),
          new THREE.MeshStandardMaterial({ color: p.color, roughness: 0.8 }),
        );
        mesh.userData.ownsResources = true;
        holder.add(mesh);
      }
      this.propsGroup.add(holder);
    }
    this.applyOverviewHidden(this.propsGroup);
  }

  /** All steps (and handrails) of all STAIRS elements as ONE instanced box mesh. */
  private buildStairs(input: SceneInput) {
    this.clearStairs();
    const boxes: { box: ReturnType<typeof stairsBlocks3d> }[] = [];
    for (const el of input.stairs ?? []) boxes.push({ box: stairsBlocks3d(input.cfg, el) });
    const total = boxes.reduce(
      (n, b) => n + (b.box ? b.box.steps.length + b.box.treads.length + b.box.rails.length : 0),
      0,
    );
    if (total === 0) return;
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
    const mesh = new THREE.InstancedMesh(geometry, material, total);
    const matrix = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const euler = new THREE.Euler();
    const color = new THREE.Color();
    let i = 0;
    for (const { box } of boxes) {
      if (!box) continue;
      color.set(box.color);
      const treadColor = new THREE.Color(box.treadColor ?? box.color);
      const parts = [
        ...box.steps.map((b) => ({ b, c: color })),
        ...box.treads.map((b) => ({ b, c: treadColor })),
        ...box.rails.map((b) => ({ b, c: color })),
      ];
      for (const { b, c } of parts) {
        euler.set(b.pitch, b.yaw, 0, 'YXZ');
        quat.setFromEuler(euler);
        matrix.compose(
          new THREE.Vector3(b.x, b.y, b.z),
          quat,
          new THREE.Vector3(b.width, b.height, b.depth),
        );
        mesh.setMatrixAt(i, matrix);
        mesh.setColorAt(i, c);
        i += 1;
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.frustumCulled = false;
    this.stairsGroup.add(mesh);
  }

  /**
   * PROP_3D plan elements: every mesh of a model becomes ONE instanced mesh covering all placements
   * of that asset (one load and one draw call per mesh and asset). Geometry / materials belong to
   * the cached asset and are not disposed here. Objects with sounds are built one by one instead
   * (see `SoundingObjects`), so that a click can deform exactly that one.
   */
  private buildObjects(input: SceneInput, loaded: Map<string, THREE.Group | null>) {
    this.clearObjects();
    const byAsset = new Map<string, THREE.Matrix4[]>();
    for (const el of input.objects ?? []) {
      const id = el.style.prop3d?.modelAssetId;
      if (!id || !loaded.get(id)) continue;
      const placement = prop3dPlacement(input.cfg, el);
      if (!placement) continue;
      const matrix = new THREE.Matrix4().compose(
        new THREE.Vector3(placement.position.x, placement.position.y, placement.position.z),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), placement.yaw),
        new THREE.Vector3(placement.scale, placement.scale, placement.scale),
      );
      const soundIds = el.style.prop3d?.soundAssetIds;
      if (soundIds?.length) {
        this.sounding.add({
          placement: matrix,
          parts: modelParts(loaded.get(id)!),
          soundIds,
          wobble: el.style.prop3d?.wobble ?? 1,
        });
        continue;
      }
      const list = byAsset.get(id);
      if (list) list.push(matrix);
      else byAsset.set(id, [matrix]);
    }
    const combined = new THREE.Matrix4();
    for (const [id, placements] of byAsset) {
      for (const part of modelParts(loaded.get(id)!)) {
        const instanced = new THREE.InstancedMesh(part.geometry, part.material, placements.length);
        placements.forEach((p, i) =>
          instanced.setMatrixAt(i, combined.multiplyMatrices(p, part.local)),
        );
        instanced.instanceMatrix.needsUpdate = true;
        instanced.frustumCulled = false;
        this.objectsGroup.add(instanced);
      }
    }
  }

  private clearObjects() {
    this.sounding.clear();
    for (const child of [...this.objectsGroup.children]) {
      this.objectsGroup.remove(child);
      (child as THREE.InstancedMesh).dispose();
    }
  }

  private clearStairs() {
    for (const child of [...this.stairsGroup.children]) {
      this.stairsGroup.remove(child);
      const mesh = child as THREE.InstancedMesh;
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.dispose();
    }
  }

  private computeBounds() {
    this.scene.updateMatrixWorld(true);
    const box = new THREE.Box3();
    if (this.hallHolder.children.length) box.setFromObject(this.hallHolder);
    for (const m of this.seatMatrices)
      box.expandByPoint(new THREE.Vector3().setFromMatrixPosition(m));
    if (box.isEmpty()) box.set(new THREE.Vector3(-10, 0, -10), new THREE.Vector3(10, 8, 10));
    this.bounds = box;
    const r = box.getSize(new THREE.Vector3()).length() / 2;
    this.camera.far = Math.max(VIEW3D_RENDER.cameraFarMin, r * 6);
    this.camera.updateProjectionMatrix();
  }

  /** Reference ground + grid when there is no hall model yet (admin preview). */
  private updateGround() {
    for (const o of [this.ground, this.grid]) {
      if (!o) continue;
      this.scene.remove(o);
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
    this.ground = null;
    this.grid = null;
    if (!this.showGrid && this.hallHolder.children.length) return;
    const size = Math.max(40, Math.ceil(this.bounds.getSize(new THREE.Vector3()).length() * 1.2));
    const floor = this.input?.cfg.planToWorld.default.floorY ?? 0;
    this.grid = new THREE.GridHelper(size, Math.min(200, size), 0x6b7280, 0x374151);
    this.grid.position.set(
      this.bounds.getCenter(new THREE.Vector3()).x,
      floor,
      this.bounds.getCenter(new THREE.Vector3()).z,
    );
    this.scene.add(this.grid);
  }

  // ── State ────────────────────────────────────────────────────────────────

  /** Look per seat (state / category); call again whenever seat states change. */
  setColors(fn: (seat: ViewerSeat) => SeatLook3d) {
    this.colorOf = fn;
    this.refreshSeats();
    this.invalidate();
  }

  /** The seat the view belongs to (hidden in first person so the camera is not inside the chair). */
  setFocus(seatId: string | null) {
    if (seatId === this.focusId) return;
    this.focusId = seatId;
    this.applyFocusVisibility();
    this.resetCamera(true);
    this.invalidate();
  }

  setMode(mode: ViewerMode) {
    if (this.mode === mode) return;
    this.mode = mode;
    this.updateHallVisibility();
    this.applyOverviewHidden(this.propsGroup);
    this.applyFocusVisibility();
    this.resetCamera(false);
    this.invalidate();
  }

  private applyFocusVisibility() {
    this.refreshSeats();
  }

  /**
   * Writes the instance matrices / colours of all chair variants and the marker, ring and shadow
   * meshes from the seat looks and the focused seat. Free / other-cart seats show the chair model's
   * own materials, sold seats the greyed variant, the own selection the glowing one. A seat is
   * drawn by exactly one variant (the others get a zero matrix).
   */
  private refreshSeats() {
    const input = this.input;
    if (!input || !this.markerMesh || !this.ringMesh || !this.shadowMesh) return;
    const { seats, cfg } = input;
    const hideIndex =
      this.mode === 'seat' && this.focusId ? (this.seatIndex.get(this.focusId) ?? -1) : -1;
    const looks: SeatLook3d[] = this.colorOf
      ? seats.map((s) => this.colorOf!(s))
      : seats.map(() => ({ kind: 'free', marker: null, tint: null }));
    this.looks = looks;
    const tmp = new THREE.Matrix4();
    const tmp2 = new THREE.Matrix4();
    const white = new THREE.Color(1, 1, 1);
    const grey = new THREE.Color('#9ca3af');
    const colorCache = new Map<string, THREE.Color>();
    const colorOf = (hex: string | null, fallback: THREE.Color) => {
      if (!hex) return fallback;
      let c = colorCache.get(hex);
      if (!c) colorCache.set(hex, (c = new THREE.Color(hex)));
      return c;
    };
    const variantOf = (k: SeatLook3d['kind']): ChairVariant =>
      k === 'taken' ? 'grey' : k === 'mine' ? 'glow' : 'normal';

    // Instances are packed per variant (count = seats drawn by it) so unused ones cost nothing.
    for (const mesh of this.chairMeshes) {
      const local = mesh.userData.local as THREE.Matrix4;
      const variant = mesh.userData.variant as ChairVariant;
      let n = 0;
      for (let i = 0; i < seats.length; i++) {
        if (i === hideIndex || variantOf(looks[i]!.kind) !== variant) continue;
        mesh.setMatrixAt(n, tmp.multiplyMatrices(this.seatMatrices[i]!, local));
        // A tint is the only colour multiplied onto a chair (admin option); white = untouched.
        if (variant === 'normal') mesh.setColorAt(n, colorOf(looks[i]!.tint, white));
        n++;
      }
      mesh.count = n;
      // Raycasts cache it; the instances have just moved.
      mesh.boundingSphere = null;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }

    const selection = looks.find((l) => l.kind === 'mine')?.marker ?? '#22d3ee';
    for (const m of this.glowMaterials) {
      const mat = m as THREE.MeshStandardMaterial;
      if (mat.emissive) {
        mat.emissive.set(selection);
        mat.emissiveIntensity = VIEW3D_RENDER.selectedEmissive;
      }
    }

    const box = this.chairBox;
    const style = cfg.seatStyle;
    const r = box.w * VIEW3D_RENDER.markerRadius;
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const flat = new THREE.Matrix4().makeRotationX(-Math.PI / 2);
    const shift = new THREE.Matrix4().makeTranslation(box.cx, 0, box.cz);
    const sh = VIEW3D_RENDER.shadowScale;
    const rs = Math.max(box.w, box.d) * VIEW3D_RENDER.ringScale;
    let nm = 0;
    let nr = 0;
    let ns = 0;
    for (let i = 0; i < seats.length; i++) {
      const look = looks[i]!;
      if (i === hideIndex) continue;
      const base = this.seatMatrices[i]!;
      // Marker dome on the backrest top (not for sold / blocked seats).
      if (look.kind !== 'taken' && look.marker) {
        const k = look.kind === 'mine' ? VIEW3D_RENDER.markerSelectedFactor : 1;
        tmp.multiplyMatrices(base, tmp2.makeTranslation(box.cx, box.topY + r * 0.1, box.topZ));
        tmp.multiply(tmp2.makeScale(r * k, r * k * 0.6, r * k));
        this.markerMesh.setMatrixAt(nm, tmp);
        this.markerMesh.setColorAt(nm, colorOf(look.marker, grey));
        nm++;
      }
      // Floor items share the seat's position / yaw at floor height, lying flat.
      base.decompose(pos, quat, scl);
      const floor = new THREE.Matrix4().compose(
        pos.set(pos.x, pos.y - style.yOffset + 0.012, pos.z),
        quat,
        scl,
      );
      floor.multiply(shift).multiply(flat);
      this.shadowMesh.setMatrixAt(
        ns++,
        tmp.copy(floor).multiply(tmp2.makeScale(box.w * sh, box.d * sh, 1)),
      );
      if (look.kind === 'mine') {
        this.ringMesh.setMatrixAt(nr, tmp.copy(floor).multiply(tmp2.makeScale(rs, rs, 1)));
        this.ringMesh.setColorAt(nr, colorOf(look.marker, white));
        nr++;
      }
    }
    this.markerMesh.count = nm;
    this.markerMesh.boundingSphere = null;
    this.ringMesh.count = nr;
    this.shadowMesh.count = ns;
    for (const m of [this.markerMesh, this.ringMesh, this.shadowMesh]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }

    const seat = this.focusId ? seats[this.seatIndex.get(this.focusId) ?? -1] : undefined;
    if (seat && this.mode === 'overview') {
      const pose = seatPose(cfg, seat);
      this.marker.position.set(
        pose.position.x,
        pose.position.y + cfg.seatStyle.yOffset + 1.7,
        pose.position.z,
      );
      this.marker.visible = true;
    } else this.marker.visible = false;
  }

  // ── Camera ───────────────────────────────────────────────────────────────

  private firstPerson() {
    const input = this.input!;
    const seat =
      (this.focusId ? input.seats[this.seatIndex.get(this.focusId) ?? -1] : undefined) ??
      // Not seats[0]: their order is arbitrary and would turn the overview towards any corner.
      centralSeat(input.seats);
    if (!seat) return null;
    const pose = firstPersonPose(input.cfg, seat, input.stagePlan);
    return { pose, base: lookAngles(pose.position, pose.target) };
  }

  /** `full`: also forget the user's look offsets (new seat / new scene). */
  private resetCamera(full: boolean) {
    if (!this.input) return;
    if (full) {
      this.yawOff = 0;
      this.pitchOff = 0;
      const fp = this.firstPerson();
      this.fov = fp
        ? defaultFovForDistance(this.input.cfg.fov, poseDistance(fp.pose))
        : this.input.cfg.fov.base;
    }
    this.cancelFocusAnimation();
    this.bounds.getCenter(this.center);
    const radius = this.bounds.getSize(new THREE.Vector3()).length() / 2;
    if (this.mode === 'overview') {
      const fp = this.firstPerson();
      // Start behind the audience looking towards the stage.
      this.az = fp ? fp.base.yaw : 0;
      this.el = 0.75;
      this.dist = Math.max(8, radius * 1.9);
      this.camera.fov = 55;
    } else {
      this.camera.fov = this.fov;
    }
    this.camera.updateProjectionMatrix();
    this.placeCamera();
  }

  private placeCamera() {
    if (!this.input) return;
    if (this.mode === 'overview') {
      const d = directionFromAngles(this.az, -this.el);
      this.camera.position.set(
        this.center.x - d.x * this.dist,
        this.center.y - d.y * this.dist,
        this.center.z - d.z * this.dist,
      );
      this.camera.lookAt(this.center);
      this.applyHallCulling();
      return;
    }
    const fp = this.firstPerson();
    if (!fp) return;
    const yaw = fp.base.yaw + this.yawOff * DEG;
    const pitch = fp.base.pitch + this.pitchOff * DEG;
    const d = directionFromAngles(yaw, pitch);
    const p = fp.pose.position;
    this.camera.position.set(p.x, p.y, p.z);
    this.camera.lookAt(p.x + d.x, p.y + d.y, p.z + d.z);
  }

  /** Look around / orbit by a delta in degrees. */
  private rotateBy(dYawDeg: number, dPitchDeg: number) {
    if (this.mode === 'overview') {
      this.az += dYawDeg * DEG;
      this.el = clampOrbitElevation(this.el + dPitchDeg * DEG);
    } else {
      const next = clampLook(this.yawOff + dYawDeg, this.pitchOff + dPitchDeg);
      this.yawOff = next.yaw;
      this.pitchOff = next.pitch;
    }
    this.placeCamera();
    this.invalidate();
  }

  private sceneRadius() {
    return this.bounds.getSize(new THREE.Vector3()).length() / 2;
  }

  private boundsBox(): Bounds3 {
    return { min: this.bounds.min, max: this.bounds.max };
  }

  /** Moves the orbit target (clamped to the hall) and re-places the camera. */
  private setCenter(v: Vec3) {
    const c = clampOrbitTarget(v, this.boundsBox());
    this.center.set(c.x, c.y, c.z);
    this.placeCamera();
    this.invalidate();
  }

  /** Overview only: pans by a pointer drag in pixels (the scene follows the cursor). */
  private panByPixels(dx: number, dy: number) {
    if (this.mode !== 'overview') return;
    this.cancelFocusAnimation();
    const h = this.renderer.domElement.clientHeight || 1;
    this.setCenter(
      panTargetByDrag(this.center, this.az, this.el, this.dist, this.camera.fov, h, dx, dy),
    );
  }

  /** Overview only: keyboard move on the ground (steps) and in height (metres per step). */
  private moveBy(forward: number, right: number, up: number) {
    if (this.mode !== 'overview') return;
    this.cancelFocusAnimation();
    const amount = Math.max(0.3, this.dist * 0.08);
    const t = moveTargetOnGround(this.center, this.az, forward, right, amount);
    t.y += up * amount;
    this.setCenter(t);
  }

  /** Ground point (on the plane through the target) under a client position. */
  private groundPointAt(clientX: number, clientY: number): THREE.Vector3 | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return null;
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -(((clientY - rect.top) / rect.height) * 2 - 1),
    );
    this.camera.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -this.center.y);
    return ray.ray.intersectPlane(plane, new THREE.Vector3());
  }

  /** First visible surface (hall, props, chairs, ground) under a client position, else the plane. */
  private pickPoint(clientX: number, clientY: number): THREE.Vector3 | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return null;
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -(((clientY - rect.top) / rect.height) * 2 - 1),
    );
    this.camera.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const roots: THREE.Object3D[] = [
      this.hallHolder,
      this.propsGroup,
      this.objectsGroup,
      this.chairs,
    ];
    if (this.ground) roots.push(this.ground);
    const visible = (o: THREE.Object3D | null) => {
      for (let n = o; n; n = n.parent) if (!n.visible) return false;
      return true;
    };
    const hit = ray
      .intersectObjects(roots, true)
      .find((h) => visible(h.object) && !isLightEffect(h.object));
    return hit ? hit.point.clone() : this.groundPointAt(clientX, clientY);
  }

  /** Double-click / double-tap: smoothly moves the orbit target to the point under the cursor. */
  private focusAt(clientX: number, clientY: number) {
    if (this.mode !== 'overview') return;
    const p = this.pickPoint(clientX, clientY);
    if (!p) return;
    const g = clampOrbitTarget({ x: p.x, y: p.y, z: p.z }, this.boundsBox());
    this.focusGoal = new THREE.Vector3(g.x, g.y, g.z);
    // Fly closer as well: half the distance, but never past the smallest allowed one.
    this.focusDistGoal = clampOrbitDistance(this.dist * 0.5, this.sceneRadius());
    if (this.focusFrame) return;
    let last = performance.now();
    const step = (now: number) => {
      this.focusFrame = 0;
      if (this.disposed || !this.focusGoal) return;
      const next = easeTowards(
        { x: this.center.x, y: this.center.y, z: this.center.z },
        this.focusGoal,
        Math.min(0.1, (now - last) / 1000),
      );
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      this.center.set(next.x, next.y, next.z);
      let distDone = true;
      if (this.focusDistGoal !== null) {
        const a = 1 - Math.exp(-10 * dt);
        this.dist += (this.focusDistGoal - this.dist) * a;
        if (Math.abs(this.focusDistGoal - this.dist) < 0.02) this.dist = this.focusDistGoal;
        distDone = this.dist === this.focusDistGoal;
      }
      this.placeCamera();
      this.invalidate();
      if (
        distDone &&
        next.x === this.focusGoal.x &&
        next.y === this.focusGoal.y &&
        next.z === this.focusGoal.z
      ) {
        this.focusGoal = null;
        this.focusDistGoal = null;
      } else this.focusFrame = requestAnimationFrame(step);
    };
    this.focusFrame = requestAnimationFrame(step);
  }

  private cancelFocusAnimation() {
    if (this.focusFrame) cancelAnimationFrame(this.focusFrame);
    this.focusFrame = 0;
    this.focusGoal = null;
    this.focusDistGoal = null;
  }

  /** Zoom: factor > 1 zooms in (narrower fov / closer). In the overview optionally towards a cursor. */
  zoomBy(factor: number, clientX?: number, clientY?: number) {
    if (this.mode === 'overview') {
      this.cancelFocusAnimation();
      const before =
        clientX !== undefined && clientY !== undefined
          ? this.groundPointAt(clientX, clientY)
          : null;
      this.dist = clampOrbitDistance(this.dist / factor, this.sceneRadius());
      this.placeCamera();
      const after =
        before && clientX !== undefined && clientY !== undefined
          ? this.groundPointAt(clientX, clientY)
          : null;
      if (before && after) {
        this.setCenter(zoomTargetShift(this.center, before, after));
        return;
      }
    } else {
      this.fov = clampFov(this.fov / factor);
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
    this.placeCamera();
    this.invalidate();
  }

  /** Back to the start view (Home key). */
  resetView() {
    this.cancelFocusAnimation();
    this.resetCamera(true);
    this.invalidate();
  }

  // ── Sounding objects ─────────────────────────────────────────────────────

  private soundingAt(clientX: number, clientY: number, tolerance: number) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    return this.sounding.pick(
      clientX - rect.left,
      clientY - rect.top,
      rect.width,
      rect.height,
      tolerance,
    );
  }

  private setHoverCursor(over: boolean) {
    this.renderer.domElement.style.cursor = over ? 'pointer' : '';
  }

  private cancelHover() {
    clearTimeout(this.hoverTimer);
    this.hoverTimer = undefined;
  }

  // ── Input ────────────────────────────────────────────────────────────────

  private bindInput(canvas: HTMLCanvasElement) {
    const on = <K extends keyof HTMLElementEventMap>(
      type: K,
      fn: (e: HTMLElementEventMap[K]) => void,
      options?: AddEventListenerOptions,
    ) => {
      canvas.addEventListener(type, fn as EventListener, options);
      this.cleanups.push(() => canvas.removeEventListener(type, fn as EventListener));
    };
    // Per pointer: whether its drag pans (middle / right button, Shift + left) instead of orbiting.
    const panning = new Map<number, boolean>();
    let tap: { t: number; x: number; y: number; moved: boolean } | null = null;
    let lastTap: { t: number; x: number; y: number } | null = null;
    let lastMid: { x: number; y: number } | null = null;
    let hover = { x: 0, y: 0 };
    const mid = () => {
      const [a, b] = [...this.pointers.values()];
      return { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 };
    };

    // The middle button must not start the browser's autoscroll; the context menu would block the
    // right-button pan.
    on('mousedown', (e) => {
      if (e.button === 1) e.preventDefault();
    });
    on('auxclick', (e) => {
      if (e.button === 1) e.preventDefault();
    });
    on('contextmenu', (e) => e.preventDefault());

    on('pointerleave', () => {
      this.cancelHover();
      this.setHoverCursor(false);
    });

    on('pointerdown', (e) => {
      this.cancelHover();
      this.setHoverCursor(false);
      if (e.button === 1) e.preventDefault();
      canvas.focus({ preventScroll: true });
      canvas.setPointerCapture(e.pointerId);
      if (e.button === 0) {
        const rect = canvas.getBoundingClientRect();
        this.sounding.preloadNear(
          e.clientX - rect.left,
          e.clientY - rect.top,
          rect.width,
          rect.height,
          e.pointerType === 'mouse' ? 14 : 24,
        );
      }
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      panning.set(e.pointerId, e.button === 1 || e.button === 2 || (e.button === 0 && e.shiftKey));
      this.cancelFocusAnimation();
      if (this.pointers.size === 1) {
        tap = e.button === 0 ? { t: e.timeStamp, x: e.clientX, y: e.clientY, moved: false } : null;
      } else {
        tap = null;
        lastTap = null;
      }
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        this.pinchStart = {
          dist: Math.hypot(a!.x - b!.x, a!.y - b!.y),
          fov: this.fov,
          orbit: this.dist,
        };
        lastMid = mid();
      }
    });
    on('pointermove', (e) => {
      const prev = this.pointers.get(e.pointerId);
      if (!prev) {
        if (e.pointerType !== 'mouse' || e.buttons !== 0) return;
        hover = { x: e.clientX, y: e.clientY };
        // Throttled: a raycast through a detailed hall is not free.
        this.hoverTimer ??= setTimeout(() => {
          this.hoverTimer = undefined;
          const over = this.soundingAt(hover.x, hover.y, 14);
          if (over) this.sounding.preload(over);
          this.setHoverCursor(!!over);
        }, 60);
        return;
      }
      const cur = { x: e.clientX, y: e.clientY };
      this.pointers.set(e.pointerId, cur);
      if (tap && Math.hypot(cur.x - tap.x, cur.y - tap.y) > 6) tap.moved = true;
      if (this.pointers.size >= 2 && this.pinchStart) {
        const [a, b] = [...this.pointers.values()];
        const dist = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        if (this.mode === 'overview' && lastMid) {
          // Two fingers: the midpoint drags the scene, the spread zooms.
          const m = mid();
          this.panByPixels(m.x - lastMid.x, m.y - lastMid.y);
          lastMid = m;
        }
        if (dist > 1 && this.pinchStart.dist > 1) {
          if (this.mode === 'overview') {
            this.dist = clampOrbitDistance(
              this.pinchStart.orbit * (this.pinchStart.dist / dist),
              this.sceneRadius(),
            );
          } else {
            this.fov = clampFov(this.pinchStart.fov * (this.pinchStart.dist / dist));
            this.camera.fov = this.fov;
            this.camera.updateProjectionMatrix();
          }
          this.placeCamera();
          this.invalidate();
        }
        return;
      }
      const dx = cur.x - prev.x;
      const dy = cur.y - prev.y;
      if (this.mode === 'overview' && panning.get(e.pointerId)) {
        this.panByPixels(dx, dy);
        return;
      }
      const h = canvas.clientHeight || 1;
      // Degrees per pixel: a full canvas height drags across the vertical field of view.
      const k = (this.mode === 'overview' ? 160 : this.camera.fov * 1.2) / h;
      // Dragging right turns the view to the left (grab the scene).
      this.rotateBy(this.mode === 'overview' ? -dx * k : dx * k, dy * k);
    });
    const end = (e: PointerEvent) => {
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.delete(e.pointerId);
      panning.delete(e.pointerId);
      if (this.pointers.size < 2) {
        this.pinchStart = null;
        lastMid = null;
      }
      // Two quick taps / clicks without moving: fly the target there.
      if (e.type === 'pointerup' && tap && !tap.moved && e.button === 0 && !e.shiftKey) {
        // A short click / tap on an object with sounds (inside the gesture, for the audio).
        if (e.timeStamp - tap.t <= 600) {
          const hit = this.soundingAt(tap.x, tap.y, e.pointerType === 'mouse' ? 14 : 24);
          if (hit) this.sounding.trigger(hit);
        }
        if (
          lastTap &&
          tap.t - lastTap.t < 400 &&
          Math.hypot(tap.x - lastTap.x, tap.y - lastTap.y) < 30
        ) {
          lastTap = null;
          this.focusAt(tap.x, tap.y);
        } else lastTap = { t: tap.t, x: tap.x, y: tap.y };
      }
      tap = null;
    };
    on('pointerup', end);
    on('pointercancel', end);
    // Non-passive: the wheel zooms the view instead of scrolling the page behind the dialog.
    on(
      'wheel',
      (e) => {
        e.preventDefault();
        this.zoomBy(Math.exp(-e.deltaY * 0.0012), e.clientX, e.clientY);
      },
      { passive: false },
    );
    on('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const overview = this.mode === 'overview';
      const step = 4;
      // Look intents: left / up are positive (first person: +yaw turns left, +pitch looks up).
      const look: Record<string, [number, number]> = {
        ArrowLeft: [step, 0],
        ArrowRight: [-step, 0],
        ArrowUp: [0, step],
        ArrowDown: [0, -step],
      };
      // Overview: arrows / WASD walk the target over the ground, Shift + arrows orbit.
      const walk: Record<string, [number, number, number]> = {
        ArrowUp: [1, 0, 0],
        w: [1, 0, 0],
        ArrowDown: [-1, 0, 0],
        s: [-1, 0, 0],
        ArrowRight: [0, 1, 0],
        d: [0, 1, 0],
        ArrowLeft: [0, -1, 0],
        a: [0, -1, 0],
        e: [0, 0, 1],
        PageUp: [0, 0, 1],
        q: [0, 0, -1],
        PageDown: [0, 0, -1],
      };
      if (overview && !e.shiftKey && walk[key]) {
        e.preventDefault();
        this.moveBy(...walk[key]!);
        return;
      }
      if (look[key] && (!overview || e.shiftKey)) {
        e.preventDefault();
        this.rotateBy(look[key]![0], look[key]![1]);
        return;
      }
      if (key === '+' || key === '=') {
        e.preventDefault();
        this.zoomBy(1.15);
      } else if (key === '-') {
        e.preventDefault();
        this.zoomBy(1 / 1.15);
      } else if (key === 'Home') {
        e.preventDefault();
        this.resetView();
      } else if ((key === 'Enter' || key === ' ') && !e.repeat) {
        const hit = this.sounding.pickCentre(canvas.clientWidth, canvas.clientHeight);
        if (hit) {
          e.preventDefault();
          this.sounding.trigger(hit);
        }
      }
    });
  }

  // ── Rendering ────────────────────────────────────────────────────────────

  private resize() {
    if (this.disposed) return;
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    // A dialog is 0 x 0 while it animates in.
    if (w < 2 || h < 2) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.invalidate();
  }

  invalidate() {
    if (this.disposed || this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      if (this.disposed) return;
      this.renderer.render(this.scene, this.camera);
    });
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.abort.abort();
    if (this.frame) cancelAnimationFrame(this.frame);
    this.cancelFocusAnimation();
    this.resizeObserver.disconnect();
    for (const fn of this.cleanups) fn();
    this.clearChairs();
    this.chairs.clear();
    for (const child of [...this.propsGroup.children]) {
      child.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh && mesh.userData.ownsResources) {
          mesh.geometry.dispose();
          (mesh.material as THREE.Material).dispose();
        }
      });
    }
    this.propsGroup.clear();
    this.clearStairs();
    this.clearObjects();
    this.sounding.dispose();
    this.cancelHover();
    this.hallHolder.clear();
    for (const o of [this.ground, this.grid]) {
      if (!o) continue;
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
    this.marker.geometry.dispose();
    (this.marker.material as THREE.Material).dispose();
    // Every cached asset (hall, chair, prop models): geometries, materials, textures.
    for (const p of this.assets.values()) p.then(disposeObject, () => undefined);
    this.assets.clear();
    this.envTexture?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}

/** The meshes of a model with their transform inside it (skinned meshes are not supported). */
function modelParts(model: THREE.Group): SoundingPart[] {
  model.updateMatrixWorld(true);
  const parts: SoundingPart[] = [];
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (mesh as unknown as THREE.SkinnedMesh).isSkinnedMesh) return;
    parts.push({
      geometry: mesh.geometry,
      material: mesh.material,
      local: matrixInModel(model, mesh),
    });
  });
  return parts;
}

/** The seat closest to the middle of all seats (plan coordinates). */
function centralSeat<T extends { x: number; y: number }>(seats: readonly T[]): T | undefined {
  const x = seats.reduce((sum, s) => sum + s.x, 0) / seats.length;
  const y = seats.reduce((sum, s) => sum + s.y, 0) / seats.length;
  let best: T | undefined;
  let min = Infinity;
  for (const s of seats) {
    const d = (s.x - x) ** 2 + (s.y - y) ** 2;
    if (d < min) [best, min] = [s, d];
  }
  return best;
}

/** Releases geometries, materials and their textures of a loaded glTF scene. */
function disposeObject(root: THREE.Object3D) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry?.dispose();
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of materials) {
      if (!m) continue;
      for (const value of Object.values(m)) {
        if (value && (value as THREE.Texture).isTexture) (value as THREE.Texture).dispose();
      }
      m.dispose();
    }
  });
}

/** Soft round contact shadow: black with a radial alpha falloff. */
function shadowTexture(): THREE.Texture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(0,0,0,1)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.55)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
