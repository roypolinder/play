import * as THREE from 'three';
import type { AttachmentId } from '@shared/attachments';
import type { WeaponId } from '@shared/weapons';
import { box, cyl, mats } from './materials';

export interface GunModel {
  group: THREE.Group;
  muzzle: THREE.Object3D;
  id: WeaponId;
  /** Point in gun space that should sit at the screen centre while aiming (the red dot, or the iron sight). */
  aim: THREE.Vector3;
}

let glowTex: THREE.CanvasTexture | null = null;
function glowTexture(): THREE.CanvasTexture {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,70,70,1)'); grad.addColorStop(0.25, 'rgba(255,40,40,.85)');
  grad.addColorStop(0.6, 'rgba(255,30,30,.25)'); grad.addColorStop(1, 'rgba(255,30,30,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

/** A red dot sight you actually look through: hollow frame, faint glass and a glowing dot at the window centre. */
function addRedDotSight(g: THREE.Group, y: number, z: number): THREE.Vector3 {
  const cy = y + 0.03;
  g.add(box(0.04, 0.014, 0.075, mats.dark, 0, y + 0.005, z));            // base on the rail
  g.add(box(0.005, 0.05, 0.06, mats.dark, -0.0195, cy, z));             // left post
  g.add(box(0.005, 0.05, 0.06, mats.dark, 0.0195, cy, z));              // right post
  g.add(box(0.045, 0.006, 0.06, mats.dark, 0, y + 0.058, z));           // top bar
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.034, 0.04), mats.sightGlass);
  glass.position.set(0, cy, z + 0.01);
  g.add(glass);
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.0035, 8, 6), mats.redDot);
  dot.position.set(0, cy, z + 0.004);
  g.add(dot);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }));
  halo.scale.setScalar(0.03);
  halo.position.set(0, cy, z + 0.006);
  g.add(halo);
  return new THREE.Vector3(0, cy, z + 0.004);
}

interface Build { muzzleZ: number; muzzleY: number; sight: { z: number; y: number } | null; foregripZ: number | null }
type Builder = (g: THREE.Group, a: Set<AttachmentId>) => Build;

const magMat = (a: Set<AttachmentId>) => (a.has('fastmag') ? mats.orange : mats.mid);

const rifle = (heavy: boolean): Builder => (g, a) => {
  const ext = a.has('extmag');
  g.add(box(0.07, 0.1, heavy ? 0.46 : 0.42, heavy ? mats.mid : mats.dark, 0, 0.02, -0.1));
  g.add(box(0.06, 0.07, 0.26, heavy ? mats.dark : mats.mid, 0, 0, -0.4));
  g.add(cyl(heavy ? 0.02 : 0.016, heavy ? 0.4 : 0.34, mats.dark, 0, 0.02, heavy ? -0.64 : -0.62));
  g.add(box(0.05, ext ? 0.24 : 0.16, 0.08, magMat(a), 0, ext ? -0.15 : -0.11, -0.06));
  g.add(box(0.05, 0.11, 0.26, heavy ? mats.wood : mats.dark, 0, -0.01, 0.22));
  if (!a.has('reddot')) g.add(box(0.03, 0.04, 0.1, mats.dark, 0, 0.09, -0.2));
  return { muzzleZ: heavy ? -0.84 : -0.8, muzzleY: 0.02, sight: { z: -0.2, y: 0.09 }, foregripZ: -0.42 };
};

const smg = (long: boolean): Builder => (g, a) => {
  const ext = a.has('extmag');
  g.add(box(0.065, 0.1, 0.32, mats.dark, 0, 0.02, -0.08));
  g.add(box(0.055, 0.06, 0.2, mats.mid, 0, 0, -0.3));
  g.add(cyl(0.014, long ? 0.2 : 0.14, mats.dark, 0, 0.02, long ? -0.5 : -0.46));
  g.add(box(0.04, ext ? 0.3 : 0.2, 0.05, magMat(a), 0, ext ? -0.17 : -0.12, -0.05));
  g.add(box(0.04, 0.08, long ? 0.2 : 0.1, mats.dark, 0, 0, long ? 0.17 : 0.12));
  if (!a.has('reddot')) g.add(box(0.025, 0.03, 0.08, mats.dark, 0, 0.085, -0.15));
  return { muzzleZ: long ? -0.6 : -0.54, muzzleY: 0.02, sight: { z: -0.15, y: 0.085 }, foregripZ: -0.3 };
};

const lmg: Builder = (g, a) => {
  const ext = a.has('extmag');
  g.add(box(0.08, 0.12, 0.5, mats.dark, 0, 0.02, -0.1));
  g.add(box(0.07, 0.08, 0.3, mats.mid, 0, 0, -0.45));
  g.add(cyl(0.02, 0.46, mats.dark, 0, 0.03, -0.7));
  g.add(box(0.12, ext ? 0.2 : 0.15, 0.14, magMat(a), 0, -0.12, -0.05));
  g.add(box(0.06, 0.12, 0.28, mats.dark, 0, -0.01, 0.25));
  g.add(box(0.025, 0.12, 0.025, mats.dark, 0.04, -0.1, -0.78));
  g.add(box(0.025, 0.12, 0.025, mats.dark, -0.04, -0.1, -0.78));
  g.add(box(0.04, 0.05, 0.14, mats.dark, 0, 0.1, -0.2));
  return { muzzleZ: -0.96, muzzleY: 0.02, sight: { z: -0.2, y: 0.12 }, foregripZ: -0.42 };
};

const shotgun: Builder = (g) => {
  g.add(box(0.07, 0.1, 0.34, mats.dark, 0, 0, -0.05));
  g.add(cyl(0.024, 0.62, mats.dark, 0, 0.03, -0.5));
  g.add(cyl(0.02, 0.5, mats.mid, 0, -0.02, -0.45));
  g.add(box(0.075, 0.07, 0.2, mats.wood, 0, -0.03, -0.42));
  g.add(box(0.055, 0.12, 0.3, mats.wood, 0, -0.02, 0.22));
  return { muzzleZ: -0.83, muzzleY: 0.03, sight: null, foregripZ: null };
};

const sniper: Builder = (g) => {
  g.add(box(0.06, 0.1, 0.4, mats.dark, 0, 0, -0.05));
  g.add(cyl(0.014, 0.8, mats.dark, 0, 0.02, -0.65));
  g.add(cyl(0.032, 0.3, mats.mid, 0, 0.1, -0.12));
  g.add(cyl(0.036, 0.04, mats.glass, 0, 0.1, -0.28));
  g.add(box(0.05, 0.1, 0.34, mats.wood, 0, -0.02, 0.28));
  g.add(box(0.045, 0.12, 0.07, mats.mid, 0, -0.1, -0.02));
  return { muzzleZ: -1.08, muzzleY: 0.02, sight: null, foregripZ: null };
};

const pistol: Builder = (g, a) => {
  const ext = a.has('extmag');
  g.add(box(0.045, 0.06, 0.22, mats.dark, 0, 0.03, -0.05));
  g.add(box(0.04, ext ? 0.17 : 0.12, 0.06, magMat(a), 0, ext ? -0.07 : -0.05, 0.02));
  g.add(box(0.025, 0.02, 0.025, mats.mid, 0, 0.07, -0.14));
  return { muzzleZ: -0.17, muzzleY: 0.04, sight: { z: -0.08, y: 0.075 }, foregripZ: null };
};

const revolver: Builder = (g) => {
  g.add(box(0.045, 0.07, 0.16, mats.dark, 0, 0.03, -0.03));
  g.add(cyl(0.025, 0.07, mats.mid, 0, 0.03, -0.12));
  g.add(cyl(0.013, 0.2, mats.dark, 0, 0.04, -0.2));
  g.add(box(0.035, 0.09, 0.05, mats.wood, 0, -0.04, 0.04));
  return { muzzleZ: -0.31, muzzleY: 0.04, sight: { z: -0.1, y: 0.08 }, foregripZ: null };
};

/** Add one entry here when you add a weapon to shared/weapons.ts. */
const BUILDERS: Record<WeaponId, Builder> = {
  raider: rifle(false), warhawk: rifle(true), hornet: smg(false), stinger: smg(true),
  bulldog: lmg, hammer: shotgun, longbow: sniper, p45: pistol, magnum: revolver,
};

/** Guns point down -z, origin near the grip. */
export function buildGun(id: WeaponId, attachments: readonly AttachmentId[] = []): GunModel {
  const a = new Set(attachments);
  const g = new THREE.Group();
  const b = BUILDERS[id](g, a);
  let mz = b.muzzleZ;

  // aim point: the red dot if fitted, otherwise the iron sight on top of the gun
  let aim = new THREE.Vector3(0, b.sight ? b.sight.y + 0.02 : 0.07, b.sight ? b.sight.z : -0.3);
  if (a.has('reddot') && b.sight) aim = addRedDotSight(g, b.sight.y, b.sight.z);
  if (a.has('foregrip') && b.foregripZ !== null) g.add(box(0.03, 0.09, 0.035, mats.dark, 0, -0.065, b.foregripZ));
  if (a.has('suppressor')) { g.add(cyl(0.026, 0.2, mats.dark, 0, b.muzzleY, mz - 0.1)); mz -= 0.2; }

  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, b.muzzleY, mz);
  g.add(muzzle);
  return { group: g, muzzle, id, aim };
}
