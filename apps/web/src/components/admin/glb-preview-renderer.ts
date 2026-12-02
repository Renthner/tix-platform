import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createGlbLoader } from '@/components/shop/seat-view3d/glb-loader';
import { VIEW3D_RENDER } from '@/components/shop/seat-view3d/render-constants';
import { PREVIEW_FOV_DEG, PREVIEW_SIZE, previewCamera, stepYaw } from '@/lib/glb-preview';

/**
 * Still previews of 3D models for the media library: ONE offscreen WebGL renderer for the whole
 * page (browsers cap the number of WebGL contexts) and a queue that renders one model at a time.
 * Every render loads the model, draws a single frame, copies it to a PNG blob and disposes the
 * model, so nothing but the (tiny) environment texture stays on the GPU. The renderer itself is
 * released shortly after the last preview went away.
 */

interface Shared {
  renderer: THREE.WebGLRenderer;
  env: THREE.Texture;
  loader: ReturnType<typeof createGlbLoader>;
}

let shared: Shared | null = null;
let users = 0;
let releaseTimer: ReturnType<typeof setTimeout> | undefined;
let queue: Promise<unknown> = Promise.resolve();
/** Rejects the render in progress (WebGL context lost). */
let abortRunning: ((error: Error) => void) | null = null;

function acquireShared(): Shared {
  if (shared) return shared;
  const canvas = document.createElement('canvas');
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
  });
  // A lost context (GPU reset, too many contexts) makes this renderer useless: drop it so that
  // the next preview creates a new one, and fail the render that was running on it.
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    if (shared?.renderer === renderer) shared = null;
    abortRunning?.(new Error('WebGL context lost'));
  });
  renderer.setPixelRatio(1);
  renderer.setSize(PREVIEW_SIZE.width, PREVIEW_SIZE.height, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = VIEW3D_RENDER.exposure;
  renderer.setClearColor(0x000000, 0);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const env = pmrem.fromScene(room, 0.04).texture;
  disposeTree(room);
  pmrem.dispose();
  shared = { renderer, env, loader: createGlbLoader() };
  return shared;
}

function disposeTree(root: THREE.Object3D) {
  const textures = new Set<THREE.Texture>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      for (const value of Object.values(m)) {
        if ((value as THREE.Texture | null)?.isTexture) textures.add(value as THREE.Texture);
      }
      m.dispose();
    }
  });
  for (const t of textures) t.dispose();
}

/** Call when a preview mounts / unmounts; the shared renderer lives while any is held. */
export function holdPreviewRenderer(): () => void {
  users += 1;
  clearTimeout(releaseTimer);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    users -= 1;
    if (users > 0) return;
    releaseTimer = setTimeout(() => {
      if (users > 0 || !shared) return;
      shared.env.dispose();
      shared.renderer.dispose();
      shared.renderer.forceContextLoss();
      shared = null;
    }, 2000);
  };
}

async function renderOnce(assetId: string, step: number, signal: AbortSignal): Promise<Blob> {
  const lost = new Promise<never>((_, reject) => {
    abortRunning = reject;
  });
  lost.catch(() => undefined);
  try {
    return await Promise.race([renderBody(assetId, step, signal), lost]);
  } finally {
    abortRunning = null;
  }
}

async function renderBody(assetId: string, step: number, signal: AbortSignal): Promise<Blob> {
  const { renderer, env, loader } = acquireShared();
  const res = await fetch(`/api/media/${assetId}`, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const gltf = await loader.parseAsync(await res.arrayBuffer(), '');
  const model = gltf.scene;
  try {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    const scene = new THREE.Scene();
    scene.environment = env;
    scene.environmentIntensity = VIEW3D_RENDER.environmentIntensity;
    const sun = new THREE.DirectionalLight(0xfff1dd, VIEW3D_RENDER.sunIntensity);
    sun.position.set(30, 60, 20);
    const fill = new THREE.DirectionalLight(0xdbe6ff, VIEW3D_RENDER.fillIntensity);
    fill.position.set(-30, 25, -40);
    scene.add(
      new THREE.HemisphereLight(
        VIEW3D_RENDER.hemiSky,
        VIEW3D_RENDER.hemiGround,
        VIEW3D_RENDER.hemiIntensity,
      ),
      sun,
      fill,
    );
    // Rotating the holder (not the camera) keeps the lighting fixed, like a turntable.
    const holder = new THREE.Group();
    holder.rotation.y = stepYaw(step);
    holder.add(model);
    scene.add(holder);
    holder.updateMatrixWorld(true);
    const sphere = new THREE.Box3().setFromObject(holder).getBoundingSphere(new THREE.Sphere());
    const aspect = PREVIEW_SIZE.width / PREVIEW_SIZE.height;
    const pos = previewCamera(sphere.center, sphere.radius, aspect);
    const camera = new THREE.PerspectiveCamera(
      PREVIEW_FOV_DEG,
      aspect,
      Math.max(sphere.radius / 100, 0.001),
      sphere.radius * 20,
    );
    camera.position.set(pos.x, pos.y, pos.z);
    camera.lookAt(sphere.center);
    renderer.render(scene, camera);
    return await new Promise<Blob>((resolve, reject) =>
      renderer.domElement.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('toBlob'))),
        'image/png',
      ),
    );
  } finally {
    disposeTree(model);
  }
}

/** Renders one still (queued behind the others); resolves to a PNG blob. */
export function renderModelPreview(
  assetId: string,
  step: number,
  signal: AbortSignal,
): Promise<Blob> {
  const job = queue.then(() => {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    return renderOnce(assetId, step, signal);
  });
  queue = job.catch(() => undefined);
  return job;
}
