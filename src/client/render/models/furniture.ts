import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * Furniture models (Kenney Furniture Kit, CC0: public/models/furniture). Loaded once per model and shared; each placement
 * is scaled to exactly fill its box, so the collision box in the map data and what you see always match.
 */
const loader = new GLTFLoader();
const cache = new Map<string, Promise<THREE.Object3D | null>>();

function load(name: string): Promise<THREE.Object3D | null> {
  let p = cache.get(name);
  if (!p) {
    p = loader.loadAsync(`/models/furniture/${encodeURIComponent(name)}.glb`).then((g) => {
      g.scene.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.castShadow = true;
        o.receiveShadow = true;
        o.userData.shared = true; // owned by the cache: World must not dispose it with the arena
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) if (m instanceof THREE.MeshStandardMaterial) { m.roughness = Math.max(m.roughness, 0.6); m.metalness = Math.min(m.metalness, 0.3); }
      });
      return g.scene;
    }).catch(() => null);
    cache.set(name, p);
  }
  return p;
}

export interface Placement { x: number; y: number; z: number; w: number; d: number; h: number; face: number }

/**
 * Put a copy of `name` into `parent`, filling the box (w along x, d along z) and facing `face` quarter turns.
 * Returns once it is placed (or false if the model is unavailable).
 */
export async function placeModel(name: string, at: Placement, parent: THREE.Object3D, alive: () => boolean): Promise<boolean> {
  const src = await load(name);
  if (!src || !alive()) return false;
  const obj = src.clone(true);
  const box = new THREE.Box3().setFromObject(src);
  const size = box.getSize(new THREE.Vector3());
  const odd = at.face % 2 === 1;
  // target size in the model's own axes (a quarter turn swaps width and depth)
  const tx = odd ? at.d : at.w, tz = odd ? at.w : at.d;
  const holder = new THREE.Group();
  obj.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
  const scaled = new THREE.Group();
  scaled.add(obj);
  scaled.scale.set(tx / Math.max(size.x, 1e-3), at.h / Math.max(size.y, 1e-3), tz / Math.max(size.z, 1e-3));
  holder.add(scaled);
  holder.rotation.y = at.face * (Math.PI / 2);
  holder.position.set(at.x, at.y, at.z);
  parent.add(holder);
  return true;
}

/** Start downloading models early (e.g. while the loading screen shows). */
export function preloadModels(names: Iterable<string>): Promise<unknown> {
  return Promise.all([...new Set(names)].map(load));
}
