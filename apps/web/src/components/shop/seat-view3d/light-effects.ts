import * as THREE from 'three';

/**
 * Cheap stage light effects for GLB models, opted in per material with the glTF extras
 * `{ "effect": "beam" | "glow" | "halo" }` (three puts them into `material.userData`).
 * All are unlit, additive and never write depth; colour = emissive × emissive strength,
 * opacity = the alpha of `COLOR_0`.
 *
 * - `beam`: a hollow cone. The opacity fades towards the silhouette (needs smooth normals) and
 *   close to the camera, so it reads as light in haze instead of a solid shape.
 * - `glow`: a flat patch, e.g. the spot where a beam hits the ceiling.
 * - `halo`: a billboard around a lens. All four vertices sit on the lens centre,
 *   `TEXCOORD_0` is the corner offset in metres, `TEXCOORD_1` the corner in -1..1.
 */
export type LightEffect = 'beam' | 'glow' | 'halo';

const EFFECTS: readonly string[] = ['beam', 'glow', 'halo'];

const vertexShader = /* glsl */ `
attribute vec4 color;
varying float vAlpha;
varying vec3 vNormalView;
varying vec3 vViewPos;
varying vec2 vCorner;
#ifdef HALO
attribute vec2 uv1;
#endif
void main() {
  vAlpha = color.a;
  vec4 local = vec4(position, 1.0);
  vec3 localNormal = normal;
  // Chairs and 3D objects of the 2D editor are drawn instanced.
  #ifdef USE_INSTANCING
    local = instanceMatrix * local;
    localNormal = mat3(instanceMatrix) * localNormal;
  #endif
  vec4 mv = modelViewMatrix * local;
  #ifdef HALO
    vCorner = uv1;
    // Towards the camera, so the lamp body does not cut the halo in half.
    mv.xyz *= max(0.0, 1.0 - 0.2 / max(length(mv.xyz), 0.001));
    mv.xy += uv;
    vNormalView = vec3(0.0, 0.0, 1.0);
  #else
    vCorner = vec2(0.0);
    vNormalView = normalMatrix * localNormal;
  #endif
  vViewPos = mv.xyz;
  gl_Position = projectionMatrix * mv;
}
`;

const fragmentShader = /* glsl */ `
uniform vec3 uColor;
varying float vAlpha;
varying vec3 vNormalView;
varying vec3 vViewPos;
varying vec2 vCorner;
void main() {
  float a = vAlpha;
  #ifdef BEAM
    float facing = abs(dot(normalize(vNormalView), normalize(vViewPos)));
    a *= facing * facing * smoothstep(0.2, 2.0, length(vViewPos));
  #endif
  #ifdef HALO
    float fall = max(0.0, 1.0 - length(vCorner));
    a *= fall * fall;
  #endif
  gl_FragColor = vec4(uColor, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function effectOf(material: THREE.Material): LightEffect | null {
  const effect: unknown = material.userData.effect;
  return typeof effect === 'string' && EFFECTS.includes(effect) ? (effect as LightEffect) : null;
}

function effectMaterial(src: THREE.Material, effect: LightEffect): THREE.ShaderMaterial {
  const std = src as THREE.MeshStandardMaterial;
  const color = (std.emissive ?? new THREE.Color(1, 1, 1)).clone();
  color.multiplyScalar(std.emissiveIntensity ?? 1);
  const material = new THREE.ShaderMaterial({
    name: src.name,
    uniforms: { uColor: { value: color } },
    defines: effect === 'beam' ? { BEAM: '' } : effect === 'halo' ? { HALO: '' } : {},
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  material.userData.effect = effect;
  return material;
}

/** Replaces the materials of a freshly loaded model that ask for a light effect. */
export function applyLightEffects(root: THREE.Object3D): void {
  const replaced = new Map<THREE.Material, THREE.ShaderMaterial>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    const effect = effectOf(mesh.material);
    // Without vertex alpha there is nothing to fade; keep the model's own material.
    if (!effect || !mesh.geometry.getAttribute('color')) return;
    if (effect === 'beam' && !mesh.geometry.getAttribute('normal')) {
      mesh.geometry.computeVertexNormals();
    }
    let material = replaced.get(mesh.material);
    if (!material) {
      material = effectMaterial(mesh.material, effect);
      replaced.set(mesh.material, material);
      mesh.material.dispose();
    }
    mesh.material = material;
    // The billboard is wider than its (single point) bounding volume.
    if (effect === 'halo') mesh.frustumCulled = false;
  });
}

/** Light effects are air, not surfaces: picking has to look through them. */
export function isLightEffect(o: THREE.Object3D): boolean {
  const material = (o as THREE.Mesh).material;
  // Only the replaced shader: a surface that asked for an effect but kept its material is solid.
  return material instanceof THREE.ShaderMaterial && effectOf(material) !== null;
}

/**
 * Keeps only the first `max` point / spot lights of a model (in node order) and returns how many
 * stayed: every light costs per pixel, and GPUs run out of shader uniforms. Removes rather than
 * hides them, so that `hideInOverview` cannot bring one back.
 */
export function limitModelLights(root: THREE.Object3D, max: number): number {
  const lights: THREE.Object3D[] = [];
  root.traverse((o) => {
    if (o instanceof THREE.SpotLight || o instanceof THREE.PointLight) lights.push(o);
  });
  for (const light of lights.slice(max)) light.removeFromParent();
  return Math.min(lights.length, max);
}
