import * as THREE from 'three';
import type { WeaponId } from '@shared/weapons';
import type { CosmeticId } from '@shared/cosmetics';
import type { CamoId } from '@shared/weaponxp';
import { mats, standard } from './materials';
import { buildGun, type GunModel } from './guns';

/** Everything that drives the soldier's animation, computed by RemotePlayer (or the replay) every frame. */
export interface SoldierPose {
  /** Horizontal speed (m/s) and walk-cycle phase (radians). */
  speed: number; phase: number;
  /** 0..1 blends. */
  crouch: number; sprint: number; slide: number; mantle: number; air: number;
  /** -1..1 lean, aim pitch (radians), reload progress (-1 = not reloading). */
  lean: number; pitch: number; reload: number;
  /** 0..1 death fall, and which way they fall (-1 left .. 1 right; 0 = backwards). */
  dead: number; fallSide: number;
}
export const restPose = (): SoldierPose => ({ speed: 0, phase: 0, crouch: 0, sprint: 0, slide: 0, mantle: 0, air: 0, lean: 0, pitch: 0, reload: -1, dead: 0, fallSide: 0 });

export interface SoldierModel {
  root: THREE.Group;
  setWeapon(id: WeaponId, camo?: CamoId): void;
  setCosmetic(id: CosmeticId): void;
  applyPose(p: SoldierPose): void;
  muzzleWorld(out: THREE.Vector3): THREE.Vector3;
  showFlash(): void;
  setShadows(on: boolean): void;
  /** Free GPU geometry of this soldier's guns (body geometry and team materials are shared). */
  dispose(): void;
}

// ---------------------------------------------------------------- shared geometry and materials
const capsules = new Map<string, THREE.CapsuleGeometry>();
/** Capsule of total length `len` (caps included), centred on the origin, along y. Cached. */
function capsule(r: number, len: number): THREE.CapsuleGeometry {
  const key = `${r}|${len}`;
  let g = capsules.get(key);
  if (!g) { g = new THREE.CapsuleGeometry(r, Math.max(0.01, len - 2 * r), 4, 10); capsules.set(key, g); }
  return g;
}
const geo = {  sphere: new THREE.SphereGeometry(1, 16, 12),
  dome: new THREE.SphereGeometry(1, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2),
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 16),
  torso: (() => { const g = new THREE.CapsuleGeometry(0.17, 0.36, 6, 14); g.scale(1.18, 1, 0.78); return g; })(),
};

interface TeamMats { uniform: THREE.MeshStandardMaterial; pants: THREE.MeshStandardMaterial; vest: THREE.MeshStandardMaterial; accent: THREE.MeshStandardMaterial; gear: THREE.MeshStandardMaterial; boots: THREE.MeshStandardMaterial; glove: THREE.MeshStandardMaterial }
const teamCache = new Map<number, TeamMats>();
function teamMats(hue: number): TeamMats {
  let m = teamCache.get(hue);
  if (m) return m;
  const c = (h: number, s: number, l: number) => new THREE.Color().setHSL(h, s, l).getHex();
  m = {
    uniform: standard(c(hue, 0.22, 0.34), { metalness: 0, roughness: 0.9 }),
    pants: standard(c(hue, 0.16, 0.24), { metalness: 0, roughness: 0.9 }),
    vest: standard(c(hue, 0.3, 0.17), { metalness: 0.05, roughness: 0.75 }),
    accent: standard(c(hue, 0.85, 0.5), { metalness: 0.1, roughness: 0.5, emissive: c(hue, 0.9, 0.3), emissiveIntensity: 0.35 }),
    gear: standard(0x2c2f26, { metalness: 0.05, roughness: 0.85 }),
    boots: standard(0x1d1a17, { metalness: 0.05, roughness: 0.7 }),
    glove: standard(0x222222, { metalness: 0, roughness: 0.8 }),
  };
  teamCache.set(hue, m);
  return m;
}
const extra = {
  gold: standard(0xd4a72c, { metalness: 0.9, roughness: 0.25, emissive: 0x4a3505, emissiveIntensity: 0.4 }),
  knit: standard(0x3a3a40, { metalness: 0, roughness: 1 }),
  black: standard(0x15171a, { metalness: 0.1, roughness: 0.8 }),
  lens: standard(0x101820, { metalness: 0.9, roughness: 0.1, emissive: 0x204060, emissiveIntensity: 0.5 }),
  paint: standard(0x2a3320, { metalness: 0, roughness: 1 }),
  visor: new THREE.MeshStandardMaterial({ color: 0x223040, metalness: 0.8, roughness: 0.15, transparent: true, opacity: 0.75 }),
};

function mesh(g: THREE.BufferGeometry, m: THREE.Material, sx: number, sy: number, sz: number, x = 0, y = 0, z = 0): THREE.Mesh {
  const o = new THREE.Mesh(g, m);
  o.scale.set(sx, sy, sz);
  o.position.set(x, y, z);
  o.castShadow = true;
  return o;
}

/** A capsule limb hanging down from its parent's origin (length `len`, radius `r`). */
function limb(m: THREE.Material, r: number, len: number): THREE.Mesh {
  const o = new THREE.Mesh(capsule(r, len), m);
  o.position.y = -len / 2;
  o.userData.len = len;
  o.castShadow = true;
  return o;
}

const UP = new THREE.Vector3(0, 1, 0);
const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3(), tmpD = new THREE.Vector3();
/** Place a capsule so it spans from a to b (both in the same parent space). */
function span(o: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3): void {
  tmpD.subVectors(b, a);
  const len = tmpD.length();
  o.position.addVectors(a, b).multiplyScalar(0.5);
  o.quaternion.setFromUnitVectors(UP, tmpD.normalize());
  o.scale.set(1, len / (o.userData.len as number), 1);
}

/** Two-bone IK: elbow position for shoulder S reaching hand H, bending towards `pole`. */
function elbow(S: THREE.Vector3, H: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  tmpA.subVectors(H, S);
  const d = Math.min(Math.max(tmpA.length(), 0.05), l1 + l2 - 0.001);
  tmpA.normalize();
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  tmpB.copy(pole).addScaledVector(tmpA, -pole.dot(tmpA)).normalize();
  return out.copy(S).addScaledVector(tmpA, a).addScaledVector(tmpB, h);
}

// ---------------------------------------------------------------- headgear
function buildHeadgear(id: CosmeticId, t: TeamMats): THREE.Group {
  const g = new THREE.Group();
  const helmet = (m: THREE.Material, s = 1) => {
    g.add(mesh(geo.dome, m, 0.15 * s, 0.13 * s, 0.16 * s, 0, 0.04, 0));
    g.add(mesh(geo.cyl, m, 0.152 * s, 0.03, 0.162 * s, 0, 0.035, 0));
  };
  switch (id) {
    case 'cap':
      g.add(mesh(geo.dome, t.uniform, 0.135, 0.1, 0.14, 0, 0.05, 0));
      g.add(mesh(geo.box, t.uniform, 0.13, 0.012, 0.1, 0, 0.055, 0.15)); // brim worn backwards
      g.add(mesh(geo.box, extra.black, 0.29, 0.02, 0.025, 0, 0.1, 0)); // headset band
      for (const s of [-1, 1]) g.add(mesh(geo.cyl, extra.black, 0.04, 0.03, 0.04, s * 0.14, 0.0, 0).rotateZ(Math.PI / 2));
      break;
    case 'beanie':
      g.add(mesh(geo.dome, extra.knit, 0.14, 0.15, 0.145, 0, 0.03, 0));
      g.add(mesh(geo.cyl, t.accent, 0.143, 0.03, 0.148, 0, 0.04, 0));
      break;
    case 'balaclava':
      g.add(mesh(geo.sphere, extra.black, 0.135, 0.15, 0.14, 0, -0.01, 0));
      g.add(mesh(geo.box, mats.skin, 0.17, 0.035, 0.05, 0, 0.015, -0.115)); // eye slit
      g.add(mesh(geo.box, extra.lens, 0.16, 0.022, 0.02, 0, 0.015, -0.14));
      break;
    case 'boonie':
      g.add(mesh(geo.dome, t.uniform, 0.14, 0.11, 0.145, 0, 0.05, 0));
      g.add(mesh(geo.cyl, t.uniform, 0.25, 0.012, 0.25, 0, 0.05, 0));
      for (const y of [-0.01, 0.03]) g.add(mesh(geo.box, extra.paint, 0.2, 0.018, 0.02, 0, y, -0.12)); // face paint
      break;
    case 'heavy':
      helmet(extra.black, 1.12);
      g.add(mesh(geo.dome, extra.visor, 0.16, 0.12, 0.08, 0, -0.03, -0.09).rotateX(Math.PI / 2));
      g.add(mesh(geo.box, extra.black, 0.24, 0.07, 0.04, 0, -0.07, 0.12)); // neck guard
      g.add(mesh(geo.box, t.accent, 0.03, 0.02, 0.2, 0, 0.18, 0));
      break;
    case 'elite':
      helmet(extra.black, 1.04);
      g.add(mesh(geo.cyl, extra.gold, 0.158, 0.012, 0.168, 0, 0.05, 0));
      g.add(mesh(geo.box, extra.gold, 0.02, 0.05, 0.22, 0, 0.17, 0)); // crest
      g.add(mesh(geo.box, extra.lens, 0.2, 0.04, 0.03, 0, 0.0, -0.135));
      break;
    default: // standard combat helmet with goggles and a team stripe
      helmet(t.gear);
      g.add(mesh(geo.box, t.accent, 0.022, 0.012, 0.25, 0, 0.17, 0));
      g.add(mesh(geo.box, extra.black, 0.2, 0.035, 0.03, 0, 0.09, -0.15));
      for (const s of [-1, 1]) g.add(mesh(geo.cyl, extra.lens, 0.032, 0.02, 0.032, s * 0.045, 0.09, -0.165).rotateX(Math.PI / 2));
  }
  return g;
}

// ---------------------------------------------------------------- the soldier
/** Third-person soldier. Faces -z. Feet at y=0, ~1.8 m tall. Guns are built lazily per weapon id. */
export function buildSoldier(hue: number, shadows: boolean, cosmetic: CosmeticId = 'standard'): SoldierModel {
  const t = teamMats(hue);
  const root = new THREE.Group();
  root.rotation.order = 'YXZ';
  const body = new THREE.Group(); // tipped over when dying
  root.add(body);
  const hips = new THREE.Group();
  hips.position.y = 0.94;
  body.add(hips);
  hips.add(mesh(geo.sphere, t.pants, 0.17, 0.11, 0.12, 0, 0.0, 0));
  hips.add(mesh(geo.box, t.gear, 0.34, 0.06, 0.24, 0, 0.06, 0)); // belt
  hips.add(mesh(geo.box, t.gear, 0.08, 0.1, 0.06, 0.15, -0.02, 0.06)); // holster

  // legs: hip joint -> thigh -> knee joint -> shin -> boot
  const legs: { hip: THREE.Group; knee: THREE.Group }[] = [];
  for (const s of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(s * 0.1, -0.03, 0);
    hip.add(limb(t.pants, 0.075, 0.46));
    hip.add(mesh(geo.box, t.gear, 0.07, 0.11, 0.06, s * 0.07, -0.2, -0.02)); // thigh pocket
    const knee = new THREE.Group();
    knee.position.y = -0.45;
    knee.add(mesh(geo.sphere, t.gear, 0.07, 0.06, 0.06, 0, 0, -0.03)); // knee pad
    knee.add(limb(t.pants, 0.065, 0.44));
    const boot = mesh(geo.box, t.boots, 0.11, 0.09, 0.24, 0, -0.43, -0.04);
    knee.add(boot);
    hip.add(knee);
    hips.add(hip);
    legs.push({ hip, knee });
  }

  // torso: spine pivot (lean, sprint) -> chest
  const spine = new THREE.Group();
  spine.position.y = 0.06;
  hips.add(spine);
  const chest = new THREE.Group();
  spine.add(chest);
  chest.add(mesh(geo.torso, t.uniform, 1, 1, 1, 0, 0.27, 0));
  chest.add(mesh(geo.box, t.vest, 0.4, 0.34, 0.27, 0, 0.3, 0)); // plate carrier
  for (const x of [-0.11, 0, 0.11]) chest.add(mesh(geo.box, t.gear, 0.085, 0.1, 0.06, x, 0.2, -0.155)); // mag pouches
  chest.add(mesh(geo.box, t.gear, 0.12, 0.07, 0.05, -0.1, 0.38, -0.15)); // radio pouch
  chest.add(mesh(geo.box, t.gear, 0.34, 0.36, 0.16, 0, 0.3, 0.2)); // backpack
  chest.add(mesh(geo.box, t.vest, 0.3, 0.08, 0.14, 0, 0.5, 0.2));
  chest.add(mesh(geo.cyl, t.gear, 0.05, 0.3, 0.05, 0, 0.13, 0.28).rotateZ(Math.PI / 2)); // bedroll
  for (const s of [-1, 1]) chest.add(mesh(geo.box, t.accent, 0.03, 0.06, 0.12, s * 0.245, 0.42, 0)); // shoulder flashes (team colour)

  const neck = new THREE.Group();
  neck.position.y = 0.53;
  chest.add(neck);
  neck.add(mesh(geo.cyl, mats.skin, 0.055, 0.08, 0.055, 0, 0.02, 0));
  const head = new THREE.Group();
  head.position.y = 0.14;
  neck.add(head);
  head.add(mesh(geo.sphere, mats.skin, 0.11, 0.13, 0.12, 0, 0, 0));
  head.add(mesh(geo.box, mats.skin, 0.04, 0.04, 0.04, 0, -0.01, -0.12)); // nose
  let gear = buildHeadgear(cosmetic, t);
  head.add(gear);

  // aim group (pitch) at shoulder height: gun and arms (IK to the grips) move with the aim
  const aim = new THREE.Group();
  aim.position.y = 0.43;
  aim.rotation.order = 'YXZ';
  chest.add(aim);
  const gunMount = new THREE.Group();
  gunMount.position.set(0.1, -0.1, -0.22);
  aim.add(gunMount);
  const arm = () => ({ upper: limb(t.uniform, 0.055, 0.3), fore: limb(t.uniform, 0.048, 0.3), hand: mesh(geo.sphere, t.glove, 0.045, 0.045, 0.055) });
  const armR = arm(), armL = arm();
  for (const a of [armR, armL]) aim.add(a.upper, a.fore, a.hand);
  aim.add(mesh(geo.sphere, t.uniform, 0.07, 0.07, 0.07, 0.2, 0, 0), mesh(geo.sphere, t.uniform, 0.07, 0.07, 0.07, -0.2, 0, 0)); // shoulders

  const flash = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.3), mats.flash);
  flash.visible = false;
  aim.add(flash);

  const guns = new Map<string, GunModel>();
  let cur: GunModel | null = null;
  let castShadow = shadows;
  const SR = new THREE.Vector3(0.2, 0, 0), SL = new THREE.Vector3(-0.2, 0, 0);
  const hR = new THREE.Vector3(), hL = new THREE.Vector3(), e = new THREE.Vector3();
  const poleR = new THREE.Vector3(0.6, -1, 0.3), poleL = new THREE.Vector3(-0.8, -1, 0.2);

  const setShadows = (on: boolean) => { castShadow = on; root.traverse((o) => { if (o instanceof THREE.Mesh && o !== flash) o.castShadow = on; }); };
  setShadows(shadows);

  const model: SoldierModel = {
    root,
    setWeapon(id, camo = 'none') {
      const key = `${id}|${camo}`;
      if (cur && guns.get(key) === cur) return;
      if (cur) cur.group.visible = false;
      let gun = guns.get(key);
      if (!gun) {
        gun = buildGun(id, [], camo);
        gun.group.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = castShadow; });
        gunMount.add(gun.group);
        guns.set(key, gun);
      }
      gun.group.visible = true;
      cur = gun;
    },
    setCosmetic(id) {
      head.remove(gear);
      gear = buildHeadgear(id, t);
      gear.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = castShadow; });
      head.add(gear);
    },
    applyPose(p) {
      const run = Math.min(1, p.speed / 6.5);
      const sw = Math.sin(p.phase);
      const crouch = Math.max(p.crouch, p.slide);
      // hips height: crouch, slide, death
      hips.position.y = 0.94 - p.crouch * 0.36 - p.slide * 0.42 + Math.abs(Math.cos(p.phase)) * 0.03 * run * (1 - crouch) - p.dead * 0.6;
      hips.position.z = p.slide * 0.1;
      // legs
      const stride = (0.55 + p.sprint * 0.35) * run * (1 - p.slide) * (1 - p.dead);
      legs.forEach(({ hip, knee }, i) => {
        const s = i === 0 ? sw : -sw;
        let thigh = s * stride, bend = Math.max(0, -Math.cos(p.phase + (i ? Math.PI : 0))) * 0.9 * run + 0.05;
        thigh += -p.crouch * (i === 0 ? 1.2 : 0.45);
        bend += p.crouch * (i === 0 ? 1.7 : 1.45);
        if (p.slide > 0) { thigh = thigh * (1 - p.slide) - p.slide * (i === 0 ? 1.4 : 0.6); bend = bend * (1 - p.slide) + p.slide * (i === 0 ? 0.25 : 1.5); }
        thigh -= p.air * (i === 0 ? 0.5 : 0.1); bend += p.air * 0.6;
        thigh -= p.mantle * 0.9; bend += p.mantle * 1.2;
        thigh = thigh * (1 - p.dead) + p.dead * (i === 0 ? -0.5 : 0.2);
        bend = bend * (1 - p.dead) + p.dead * (i === 0 ? 0.9 : 0.3);
        hip.rotation.x = thigh;
        hip.rotation.z = i === 0 ? -0.04 : 0.04;
        knee.rotation.x = bend;
      });
      // torso: lean forward when sprinting, back when sliding, sideways when leaning
      spine.rotation.x = -p.sprint * 0.28 * run - p.crouch * 0.15 + p.slide * 0.45 - p.mantle * 0.5;
      spine.rotation.z = -p.lean * 0.3;
      chest.rotation.y = Math.sin(p.phase) * 0.12 * run * (1 - p.crouch);
      head.rotation.x = -spine.rotation.x * 0.6 + p.pitch * 0.35 * (1 - p.sprint);
      // aim: follows the pitch; lowered across the chest while sprinting, limp when dead
      aim.rotation.x = p.pitch * (1 - p.sprint) * (1 - p.dead) - p.sprint * 0.55 - p.dead * 1.0 - spine.rotation.x;
      aim.rotation.y = p.sprint * 0.6;
      aim.rotation.z = p.reload >= 0 ? Math.sin(Math.min(1, p.reload) * Math.PI) * 0.45 : 0;
      gunMount.position.y = -0.1 - (p.reload >= 0 ? Math.sin(p.reload * Math.PI) * 0.06 : 0);
      // arms: right hand on the grip, left hand on the foregrip (or fetching a magazine while reloading)
      const pistol = cur?.id === 'p45' || cur?.id === 'magnum';
      hR.set(gunMount.position.x, gunMount.position.y - 0.05, gunMount.position.z + 0.04);
      if (pistol) hL.set(hR.x - 0.05, hR.y - 0.02, hR.z - 0.02);
      else hL.set(gunMount.position.x, gunMount.position.y - 0.06, gunMount.position.z - (cur?.id === 'bulldog' ? 0.4 : 0.34));
      if (p.reload >= 0 && !pistol) {
        const k = Math.sin(Math.min(1, p.reload * 1.6) * Math.PI);
        hL.set(hL.x - 0.08 * k, hL.y - 0.25 * k, hL.z + 0.2 * k);
      }
      if (p.dead > 0.3) { hR.set(0.25, -0.55, 0); hL.set(-0.25, -0.55, 0); }
      for (const [a, S, H, pole] of [[armR, SR, hR, poleR], [armL, SL, hL, poleL]] as const) {
        elbow(S, H, 0.3, 0.3, pole, e);
        span(a.upper, S, e);
        span(a.fore, e, H);
        a.hand.position.copy(H);
      }
      gunMount.visible = p.dead < 0.6;
      // death: topple over (backwards, or to a side)
      body.rotation.x = p.dead * (p.fallSide === 0 ? 1.45 : 0.3);
      body.rotation.z = p.dead * p.fallSide * 1.35;
      body.position.y = 0;
    },
    muzzleWorld(out) { return cur ? cur.muzzle.getWorldPosition(out) : root.getWorldPosition(out).setY(1.4); },
    showFlash() {
      if (!cur) return;
      const m = cur.muzzle.getWorldPosition(new THREE.Vector3());
      aim.worldToLocal(m);
      flash.position.copy(m);
      flash.rotation.z = Math.random() * 6;
      flash.visible = true;
      setTimeout(() => { flash.visible = false; }, 50);
    },
    setShadows,
    dispose() {
      for (const g of guns.values()) g.group.traverse((o) => { if (o instanceof THREE.Mesh && !o.userData.shared) o.geometry.dispose(); });
      flash.geometry.dispose();
    },
  };
  model.applyPose(restPose());
  return model;
}
