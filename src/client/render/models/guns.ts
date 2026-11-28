import * as THREE from 'three';
import type { AttachmentId } from '@shared/attachments';
import type { WeaponId } from '@shared/weapons';
import { CAMOS, type CamoId } from '@shared/weaponxp';
import { box, cyl, mats } from './materials';
import { gunModelNow, loadGunModel } from './gunModels';

export interface GunModel {
  group: THREE.Group;
  muzzle: THREE.Object3D;
  id: WeaponId;
  /** Point in gun space that should sit at the screen centre while aiming (the red dot, or the iron sight). */
  aim: THREE.Vector3;
  /** The magazine (animated during reloads), if the gun has a detachable one. */
  mag: THREE.Mesh | null;
}

const camoCache = new Map<CamoId, THREE.MeshStandardMaterial>();
/** Painted camo material (procedural texture, cached per camo). */
export function camoMaterial(id: CamoId): THREE.MeshStandardMaterial | null {
  if (id === 'none') return null;
  const hit = camoCache.get(id);
  if (hit) return hit;
  const def = CAMOS[id];
  const s = 128, c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const [base, a, b] = def.colors;
  g.fillStyle = base; g.fillRect(0, 0, s, s);
  let seed = id.length * 977;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  if (def.style === 'blotch') {
    for (const col of [a, b]) for (let i = 0; i < 14; i++) {
      g.fillStyle = col; g.beginPath();
      const x = rnd() * s, y = rnd() * s, r = 8 + rnd() * 18;
      g.ellipse(x, y, r, r * (0.5 + rnd() * 0.6), rnd() * 3, 0, 7); g.fill();
    }
  } else if (def.style === 'stripes') {
    g.fillStyle = a;
    for (let i = 0; i < 9; i++) { const y = rnd() * s; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(s * 0.3, y + 18 * (rnd() - 0.5), s * 0.6, y + 22 * (rnd() - 0.5), s, y + 10 * (rnd() - 0.5)); g.lineTo(s, y + 5); g.lineTo(0, y + 6); g.fill(); }
    g.fillStyle = b; for (let i = 0; i < 60; i++) g.fillRect(rnd() * s, rnd() * s, 2, 2);
  } else if (def.style === 'digital') {
    for (let x = 0; x < s; x += 8) for (let y = 0; y < s; y += 8) { const r = rnd(); if (r < 0.3) { g.fillStyle = r < 0.15 ? a : b; g.fillRect(x, y, 8, 8); } }
  } else if (def.style === 'metal') {
    const grad = g.createLinearGradient(0, 0, s, s);
    grad.addColorStop(0, b); grad.addColorStop(0.45, base); grad.addColorStop(0.55, a); grad.addColorStop(1, base);
    g.fillStyle = grad; g.fillRect(0, 0, s, s);
    g.strokeStyle = 'rgba(255,255,255,.25)';
    for (let i = 0; i < 12; i++) { g.beginPath(); g.moveTo(rnd() * s, 0); g.lineTo(rnd() * s, s); g.stroke(); }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  const metal = def.style === 'metal';
  const m = new THREE.MeshStandardMaterial({ map: tex, metalness: metal ? 0.9 : 0.25, roughness: metal ? 0.22 : 0.65 });
  if (metal) { m.emissive = new THREE.Color(def.colors[0]); m.emissiveIntensity = 0.12; }
  camoCache.set(id, m);
  return m;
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

interface Build { muzzleZ: number; muzzleY: number; sight: { z: number; y: number } | null; foregripZ: number | null; mag?: THREE.Mesh }
type Builder = (g: THREE.Group, a: Set<AttachmentId>) => Build;

const magMat = (a: Set<AttachmentId>) => (a.has('fastmag') ? mats.orange : mats.mid);

const rifle = (heavy: boolean): Builder => (g, a) => {
  const ext = a.has('extmag');
  g.add(box(0.07, 0.1, heavy ? 0.46 : 0.42, heavy ? mats.mid : mats.dark, 0, 0.02, -0.1));
  g.add(box(0.06, 0.07, 0.26, heavy ? mats.dark : mats.mid, 0, 0, -0.4));
  g.add(cyl(heavy ? 0.02 : 0.016, heavy ? 0.4 : 0.34, mats.dark, 0, 0.02, heavy ? -0.64 : -0.62));
  const mag = box(0.05, ext ? 0.24 : 0.16, 0.08, magMat(a), 0, ext ? -0.15 : -0.11, -0.06);
  mag.rotation.x = 0.12;
  g.add(mag);
  g.add(box(0.05, 0.11, 0.26, heavy ? mats.wood : mats.dark, 0, -0.01, 0.22));
  if (!a.has('reddot')) g.add(box(0.03, 0.04, 0.1, mats.dark, 0, 0.09, -0.2));
  return { muzzleZ: heavy ? -0.84 : -0.8, muzzleY: 0.02, sight: { z: -0.2, y: 0.09 }, foregripZ: -0.42, mag };
};

const smg = (long: boolean): Builder => (g, a) => {
  const ext = a.has('extmag');
  g.add(box(0.065, 0.1, 0.32, mats.dark, 0, 0.02, -0.08));
  g.add(box(0.055, 0.06, 0.2, mats.mid, 0, 0, -0.3));
  g.add(cyl(0.014, long ? 0.2 : 0.14, mats.dark, 0, 0.02, long ? -0.5 : -0.46));
  const mag = box(0.04, ext ? 0.3 : 0.2, 0.05, magMat(a), 0, ext ? -0.17 : -0.12, -0.05);
  g.add(mag);
  g.add(box(0.04, 0.08, long ? 0.2 : 0.1, mats.dark, 0, 0, long ? 0.17 : 0.12));
  if (!a.has('reddot')) g.add(box(0.025, 0.03, 0.08, mats.dark, 0, 0.085, -0.15));
  return { muzzleZ: long ? -0.6 : -0.54, muzzleY: 0.02, sight: { z: -0.15, y: 0.085 }, foregripZ: -0.3, mag };
};

const lmg: Builder = (g, a) => {
  const ext = a.has('extmag');
  g.add(box(0.08, 0.12, 0.5, mats.dark, 0, 0.02, -0.1));
  g.add(box(0.07, 0.08, 0.3, mats.mid, 0, 0, -0.45));
  g.add(cyl(0.02, 0.46, mats.dark, 0, 0.03, -0.7));
  const mag = box(0.12, ext ? 0.2 : 0.15, 0.14, magMat(a), 0, -0.12, -0.05);
  g.add(mag);
  g.add(box(0.06, 0.12, 0.28, mats.dark, 0, -0.01, 0.25));
  g.add(box(0.025, 0.12, 0.025, mats.dark, 0.04, -0.1, -0.78));
  g.add(box(0.025, 0.12, 0.025, mats.dark, -0.04, -0.1, -0.78));
  g.add(box(0.04, 0.05, 0.14, mats.dark, 0, 0.1, -0.2));
  return { muzzleZ: -0.96, muzzleY: 0.02, sight: { z: -0.2, y: 0.12 }, foregripZ: -0.42, mag };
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
  const mag = box(0.045, 0.12, 0.07, mats.mid, 0, -0.1, -0.02);
  g.add(mag);
  return { muzzleZ: -1.08, muzzleY: 0.02, sight: null, foregripZ: null, mag };
};

const pistol: Builder = (g, a) => {
  const ext = a.has('extmag');
  g.add(box(0.045, 0.06, 0.22, mats.dark, 0, 0.03, -0.05));
  const mag = box(0.04, ext ? 0.17 : 0.12, 0.06, magMat(a), 0, ext ? -0.07 : -0.05, 0.02);
  g.add(mag);
  g.add(box(0.025, 0.02, 0.025, mats.mid, 0, 0.07, -0.14));
  return { muzzleZ: -0.17, muzzleY: 0.04, sight: { z: -0.08, y: 0.075 }, foregripZ: null, mag };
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
export function buildGun(id: WeaponId, attachments: readonly AttachmentId[] = [], camo: CamoId = 'none'): GunModel {
  const a = new Set(attachments);
  const g = new THREE.Group();
  const b = BUILDERS[id](g, a);
  const body = [...g.children]; // the procedural body (attachments are added after this)
  // camo paints the body (dark/grey parts); wood, sights, glass and an orange fast-mag keep their look
  const paint = camoMaterial(camo);
  if (paint) g.traverse((o) => { if (o instanceof THREE.Mesh && (o.material === mats.dark || o.material === mats.mid) && o !== b.mag) o.material = paint; });
  let mz = b.muzzleZ;

  // aim point: the red dot if fitted, otherwise the iron sight on top of the gun
  let aim = new THREE.Vector3(0, b.sight ? b.sight.y + 0.02 : 0.07, b.sight ? b.sight.z : -0.3);
  if (a.has('reddot') && b.sight) aim = addRedDotSight(g, b.sight.y, b.sight.z);
  if (a.has('foregrip') && b.foregripZ !== null) g.add(box(0.03, 0.09, 0.035, mats.dark, 0, -0.065, b.foregripZ));
  if (a.has('suppressor')) { g.add(cyl(0.026, 0.2, mats.dark, 0, b.muzzleY, mz - 0.1)); mz -= 0.2; }

  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, b.muzzleY, mz);
  g.add(muzzle);
  const gun: GunModel = { group: g, muzzle, id, aim, mag: b.mag ?? null };

  // swap the procedural body for the detailed model (now if loaded, else as soon as it is)
  const fit = (model: THREE.Group) => {
    const pb = new THREE.Box3();
    for (const o of body) pb.expandByObject(o);
    const mb = new THREE.Box3().setFromObject(model);
    if (pb.isEmpty() || mb.isEmpty()) return;
    const s = (pb.max.z - b.muzzleZ) / Math.max(1e-3, mb.max.z - mb.min.z);
    const obj = new THREE.Group();
    for (const c of model.children) {
      const m = (c as THREE.Mesh).clone();
      if (paint && !m.userData.keep) m.material = paint;
      obj.add(m);
    }
    obj.scale.setScalar(s);
    obj.position.set(0, b.muzzleY, b.muzzleZ - mb.min.z * s); // bore on the muzzle line, muzzle end on the muzzle
    for (const o of body) o.visible = false;
    if (b.mag) b.mag.visible = false;
    g.add(obj);
    // iron sights: aim just over the model's own sights (a red dot keeps its own aim point)
    if (!a.has('reddot')) aim.y = b.muzzleY + mb.max.y * s + 0.004;
  };
  const now = gunModelNow(id);
  if (now) fit(now);
  else void loadGunModel(id).then((m) => { if (m) fit(m); });
  return gun;
}
