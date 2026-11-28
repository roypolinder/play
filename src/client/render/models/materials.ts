import * as THREE from 'three';

const M = (color: number, o: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.3, ...o });

/** Shared materials for all character and weapon models. */
export const mats = {
  dark: M(0x23262b), mid: M(0x3a3f46), orange: M(0xd9780f),
  wood: M(0x6b4a2b, { metalness: 0.05, roughness: 0.8 }),
  glass: M(0x66ccff, { emissive: 0x2288cc, emissiveIntensity: 0.6, metalness: 0.8, roughness: 0.1 }),
  skin: M(0xd9a77e, { metalness: 0, roughness: 0.8 }),
  pants: M(0x2f3640, { metalness: 0.05 }),
  helmet: M(0x2a2f2a),
  sleeve: M(0x3b4a3a, { metalness: 0.05 }),
  visor: new THREE.MeshBasicMaterial({ color: 0x40e0ff }),
  redDot: new THREE.MeshBasicMaterial({ color: 0xff2a2a }),
  sightGlass: new THREE.MeshBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.08, depthWrite: false, side: THREE.DoubleSide }),
  flash: new THREE.MeshBasicMaterial({ color: 0xffd36a, transparent: true, opacity: 0.95 }),
};
export const standard = M;

export function box(w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

/** Cylinder along the z axis. */
export function cyl(r: number, len: number, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const g = new THREE.CylinderGeometry(r, r, len, 10);
  g.rotateX(Math.PI / 2);
  const m = new THREE.Mesh(g, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}
