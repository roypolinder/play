import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { WeaponId } from '@shared/weapons';

/**
 * Detailed weapon models (Pichuliru, CC0: public/models/guns). The procedural gun is built first, so a gun is always
 * there at once; when the model has loaded it replaces the procedural body. The models point down -z with y up and the
 * bore near their origin, like ours. They are rigged, so on load every mesh is baked into a plain static mesh in its rest
 * pose (cheap to draw, safe to clone), grouped per material.
 */
const loader = new GLTFLoader();
const cache = new Map<WeaponId, Promise<THREE.Group | null>>();
const ready = new Map<WeaponId, THREE.Group>();

/** Materials that keep their colour under a camo (brass, white markings, red, wood). */
const keepsColour = (m: THREE.MeshStandardMaterial): boolean => {
  const { r, g, b } = m.color;
  return Math.max(r, g, b) - Math.min(r, g, b) > 0.05 || r > 0.5;
};

export function bake(scene: THREE.Object3D): THREE.Group {
  scene.updateMatrixWorld(true);
  const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const v = new THREE.Vector3();
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const src = o.geometry as THREE.BufferGeometry;
    const geo = (src.index ? src.toNonIndexed() : src.clone());
    for (const k of Object.keys(geo.attributes)) if (k !== 'position') geo.deleteAttribute(k);
    const p = geo.attributes.position as THREE.BufferAttribute;
    const skinned = o instanceof THREE.SkinnedMesh ? o : null;
    // toNonIndexed keeps per-vertex skin data in the same order only through the index: map back for bone transforms
    const idx = src.index;
    for (let i = 0; i < p.count; i++) {
      if (skinned) { v.fromBufferAttribute(src.attributes.position as THREE.BufferAttribute, idx ? idx.getX(i) : i); skinned.applyBoneTransform(idx ? idx.getX(i) : i, v); }
      else v.fromBufferAttribute(p, i);
      v.applyMatrix4(o.matrixWorld);
      p.setXYZ(i, v.x, v.y, v.z);
    }
    geo.computeVertexNormals(); // flat normals: fits the low-poly look
    const mat = Array.isArray(o.material) ? o.material[0] : o.material;
    const list = byMat.get(mat) ?? [];
    list.push(geo);
    byMat.set(mat, list);
  });
  const out = new THREE.Group();
  for (const [mat, geos] of byMat) {
    const merged = merge(geos);
    const m = mat instanceof THREE.MeshStandardMaterial ? mat : new THREE.MeshStandardMaterial({ color: 0x222222 });
    m.flatShading = true;
    m.roughness = Math.max(m.roughness, 0.45);
    m.metalness = Math.min(Math.max(m.metalness, 0.35), 0.6);
    const mesh = new THREE.Mesh(merged, m);
    mesh.castShadow = true;
    mesh.userData.shared = true; // owned by the cache: never dispose with a gun
    mesh.userData.keep = keepsColour(m);
    out.add(mesh);
  }
  return out;
}

function merge(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let n = 0;
  for (const g of geos) n += g.attributes.position!.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
  let o = 0;
  for (const g of geos) {
    pos.set(g.attributes.position!.array as Float32Array, o * 3);
    nor.set(g.attributes.normal!.array as Float32Array, o * 3);
    o += g.attributes.position!.count;
    g.dispose();
  }
  const m = new THREE.BufferGeometry();
  m.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  m.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  m.computeBoundingBox(); m.computeBoundingSphere();
  return m;
}

export function loadGunModel(id: WeaponId): Promise<THREE.Group | null> {
  let p = cache.get(id);
  if (!p) {
    p = typeof window === 'undefined'
      ? Promise.resolve(null)
      : loader.loadAsync(`/models/guns/${id}.glb`).then((g) => { const b = bake(g.scene); ready.set(id, b); return b; }).catch(() => null);
    cache.set(id, p);
  }
  return p;
}

export function preloadGunModels(ids: Iterable<WeaponId>): Promise<unknown> {
  return Promise.all([...new Set(ids)].map(loadGunModel));
}

/** Synchronous access once loaded (for snapshots such as the class-menu pictures). */
export function gunModelNow(id: WeaponId): THREE.Group | null { return ready.get(id) ?? null; }
