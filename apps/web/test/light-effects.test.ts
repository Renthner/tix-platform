import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';

import {
  applyLightEffects,
  isLightEffect,
  limitModelLights,
} from '../src/components/shop/seat-view3d/light-effects.ts';

function mesh(effect: string | undefined, vertexAlpha = true) {
  const geometry = new THREE.PlaneGeometry(1, 1);
  geometry.deleteAttribute('normal');
  if (vertexAlpha) {
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(16).fill(1), 4));
  }
  const material = new THREE.MeshStandardMaterial({ emissive: 0xff0000, emissiveIntensity: 2 });
  if (effect) material.userData.effect = effect;
  return new THREE.Mesh(geometry, material);
}

test('opted-in materials become an additive shader that picking ignores', () => {
  const root = new THREE.Group();
  const beam = mesh('beam');
  const halo = mesh('halo');
  const plain = mesh(undefined);
  const unknown = mesh('laser');
  const withoutAlpha = mesh('beam', false);
  root.add(beam, halo, plain, unknown, withoutAlpha);

  applyLightEffects(root);

  const material = beam.material as unknown as THREE.ShaderMaterial;
  assert.equal(material.blending, THREE.AdditiveBlending);
  assert.equal(material.depthWrite, false);
  assert.equal((material.uniforms.uColor!.value as THREE.Color).r, 2);
  assert.ok(beam.geometry.getAttribute('normal'));
  assert.equal(halo.frustumCulled, false);
  assert.equal(isLightEffect(beam), true);
  for (const untouched of [plain, unknown]) {
    assert.ok(untouched.material instanceof THREE.MeshStandardMaterial);
    assert.equal(isLightEffect(untouched), false);
  }
  assert.ok(withoutAlpha.material instanceof THREE.MeshStandardMaterial);
  // It is drawn as a solid surface, so picking must not look through it.
  assert.equal(isLightEffect(withoutAlpha), false);
});

test('only the first lights of a model are kept', () => {
  const root = new THREE.Group();
  const nested = new THREE.Group();
  nested.add(new THREE.SpotLight(), new THREE.PointLight());
  root.add(new THREE.SpotLight(), nested, new THREE.SpotLight());

  assert.equal(limitModelLights(root, 2), 2);

  let count = 0;
  root.traverse((o) => {
    if (o instanceof THREE.SpotLight || o instanceof THREE.PointLight) count += 1;
  });
  assert.equal(count, 2);
  assert.equal(nested.children.length, 1);
});
