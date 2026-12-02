/**
 * Size of a 3D model (binary glTF of the media library) in metres, measured from the bounding
 * box of its scene – used to fit the footprint of a 3D object on the plan. three.js is loaded on
 * demand (only when an admin asks for it).
 */
const cache = new Map<string, Promise<{ x: number; y: number; z: number }>>();

export function glbBounds(assetId: string): Promise<{ x: number; y: number; z: number }> {
  let pending = cache.get(assetId);
  if (!pending) {
    pending = (async () => {
      const [THREE, { createGlbLoader }] = await Promise.all([
        import('three'),
        import('../shop/seat-view3d/glb-loader'),
      ]);
      const res = await fetch(`/api/media/${assetId}`);
      if (!res.ok) throw new Error(String(res.status));
      const gltf = await createGlbLoader().parseAsync(await res.arrayBuffer(), '');
      const size = new THREE.Box3().setFromObject(gltf.scene).getSize(new THREE.Vector3());
      return { x: size.x, y: size.y, z: size.z };
    })();
    cache.set(assetId, pending);
    pending.catch(() => cache.delete(assetId));
  }
  return pending;
}
