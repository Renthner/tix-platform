import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/**
 * GLTFLoader for the models of the media library (binary glTF, no Draco / KTX2 / meshopt).
 * Textures embedded in the GLB are decoded through <img> (`img-src blob:`), not through
 * ImageBitmapLoader, which would fetch() the blob: URL and is blocked by `connect-src 'self'`.
 * Shared by the 3D viewer, the admin size measurement and the media library previews.
 */
export function createGlbLoader(): GLTFLoader {
  const loader = new GLTFLoader();
  loader.register((parser) => {
    (parser as unknown as { textureLoader: THREE.Loader }).textureLoader = new THREE.TextureLoader(
      parser.options.manager,
    );
    return { name: 'TIX_IMG_TEXTURES' };
  });
  return loader;
}
