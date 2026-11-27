import * as THREE from 'three';
import type { WeaponId } from '@shared/weapons';
import { box, mats, standard } from './materials';
import { buildGun, type GunModel } from './guns';

export interface SoldierModel {
  root: THREE.Group;
  upper: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  setWeapon(id: WeaponId): void;
  muzzleWorld(out: THREE.Vector3): THREE.Vector3;
  showFlash(): void;
  setShadows(on: boolean): void;
  /** Free GPU geometry (materials are shared, except this soldier's own vest). */
  dispose(): void;
}

/** Third-person soldier. Faces -z. Feet at y=0, ~1.8m tall. Guns are built lazily per weapon id. */
export function buildSoldier(hue: number, shadows: boolean): SoldierModel {
  const root = new THREE.Group();
  root.rotation.order = 'YXZ';
  const vest = standard(new THREE.Color().setHSL(hue, 0.65, 0.4).getHex(), { metalness: 0.1 });

  const legL = new THREE.Group(), legR = new THREE.Group();
  legL.position.set(-0.15, 0.78, 0); legR.position.set(0.15, 0.78, 0);
  for (const leg of [legL, legR]) {
    leg.add(box(0.2, 0.78, 0.24, mats.pants, 0, -0.39, 0));
    leg.add(box(0.22, 0.12, 0.3, mats.dark, 0, -0.72, -0.03));
  }
  root.add(legL, legR);

  const upper = new THREE.Group(); // pitch pivot at shoulder height
  upper.position.set(0, 1.3, 0);
  upper.rotation.order = 'YXZ';
  upper.add(box(0.56, 0.6, 0.3, vest, 0, -0.22, 0));
  upper.add(box(0.58, 0.18, 0.32, mats.mid, 0, -0.42, 0));
  upper.add(box(0.26, 0.28, 0.26, mats.skin, 0, 0.26, 0));
  upper.add(box(0.31, 0.15, 0.31, mats.helmet, 0, 0.36, 0));
  upper.add(box(0.2, 0.06, 0.02, mats.visor, 0, 0.28, -0.135));
  const armL = box(0.1, 0.1, 0.5, mats.sleeve, -0.05, -0.16, -0.42);
  armL.rotation.y = -0.35;
  upper.add(box(0.1, 0.1, 0.46, mats.sleeve, 0.2, -0.14, -0.26), armL);

  const flash = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.3), mats.flash);
  flash.visible = false;
  upper.add(flash);
  root.add(upper);

  const guns = new Map<WeaponId, GunModel>();
  let cur: WeaponId | null = null;
  let castShadow = shadows;
  const gunOf = () => (cur ? guns.get(cur) : undefined);

  return {
    root, upper, legL, legR,
    setWeapon(id) {
      if (id === cur) return;
      const prev = gunOf();
      if (prev) prev.group.visible = false;
      cur = id;
      let gun = guns.get(id);
      if (!gun) {
        gun = buildGun(id);
        gun.group.position.set(0.12, -0.12, -0.16);
        gun.group.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = castShadow; });
        upper.add(gun.group);
        guns.set(id, gun);
      }
      gun.group.visible = true;
    },
    muzzleWorld(out) { const g = gunOf(); return g ? g.muzzle.getWorldPosition(out) : out.set(0, 0, 0); },
    showFlash() {
      const g = gunOf();
      if (!g) return;
      const m = g.muzzle.getWorldPosition(new THREE.Vector3());
      upper.worldToLocal(m);
      flash.position.copy(m);
      flash.rotation.z = Math.random() * 6;
      flash.visible = true;
      setTimeout(() => { flash.visible = false; }, 50);
    },
    setShadows(on) { castShadow = on; root.traverse((o) => { if (o instanceof THREE.Mesh && o !== flash) o.castShadow = on; }); },
    dispose() {
      root.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
      vest.dispose();
    },
  };
}
