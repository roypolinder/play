import * as THREE from 'three';

const M = (color, opts = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.3, ...opts });
const mats = {
  dark: M(0x23262b), mid: M(0x3a3f46), wood: M(0x6b4a2b, { metalness: 0.05, roughness: 0.8 }),
  glass: M(0x66ccff, { emissive: 0x2288cc, emissiveIntensity: 0.6, metalness: 0.8, roughness: 0.1 }),
  skin: M(0xd9a77e, { metalness: 0, roughness: 0.8 }), pants: M(0x2f3640, { metalness: 0.05 }),
  helmet: M(0x2a2f2a), visor: new THREE.MeshBasicMaterial({ color: 0x40e0ff }),
  sleeve: M(0x3b4a3a, { metalness: 0.05 }), flash: new THREE.MeshBasicMaterial({ color: 0xffd36a, transparent: true, opacity: 0.95 }),
};

function box(w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}
function cyl(r, len, mat, x = 0, y = 0, z = 0) {
  const g = new THREE.CylinderGeometry(r, r, len, 10);
  g.rotateX(Math.PI / 2);
  const m = new THREE.Mesh(g, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

// Guns point down -z, origin near the grip. Returns { group, muzzle }.
export function buildGun(kind) {
  const g = new THREE.Group();
  const muzzle = new THREE.Object3D();
  if (kind === 0) { // rifle
    g.add(box(0.07, 0.1, 0.42, mats.dark, 0, 0.02, -0.1));
    g.add(box(0.06, 0.07, 0.26, mats.mid, 0, 0.0, -0.4));
    g.add(cyl(0.016, 0.34, mats.dark, 0, 0.02, -0.62));
    g.add(box(0.05, 0.16, 0.08, mats.mid, 0, -0.11, -0.06));
    g.add(box(0.05, 0.11, 0.26, mats.dark, 0, -0.01, 0.22));
    g.add(box(0.03, 0.04, 0.1, mats.dark, 0, 0.09, -0.2));
    muzzle.position.set(0, 0.02, -0.8);
  } else if (kind === 1) { // shotgun
    g.add(box(0.07, 0.1, 0.34, mats.dark, 0, 0.0, -0.05));
    g.add(cyl(0.024, 0.62, mats.dark, 0, 0.03, -0.5));
    g.add(cyl(0.02, 0.5, mats.mid, 0, -0.02, -0.45));
    g.add(box(0.075, 0.07, 0.2, mats.wood, 0, -0.03, -0.42));
    g.add(box(0.055, 0.12, 0.3, mats.wood, 0, -0.02, 0.22));
    muzzle.position.set(0, 0.03, -0.83);
  } else { // sniper
    g.add(box(0.06, 0.1, 0.4, mats.dark, 0, 0.0, -0.05));
    g.add(cyl(0.014, 0.8, mats.dark, 0, 0.02, -0.65));
    g.add(cyl(0.032, 0.3, mats.mid, 0, 0.1, -0.12));
    g.add(cyl(0.036, 0.04, mats.glass, 0, 0.1, -0.28));
    g.add(box(0.05, 0.1, 0.34, mats.wood, 0, -0.02, 0.28));
    g.add(box(0.045, 0.12, 0.07, mats.mid, 0, -0.1, -0.02));
    muzzle.position.set(0, 0.02, -1.08);
  }
  g.add(muzzle);
  return { group: g, muzzle };
}

// Third-person soldier. Faces -z. Feet at y=0, ~1.8m tall.
export function buildPlayer(hue) {
  const root = new THREE.Group();
  root.rotation.order = 'YXZ';
  const vest = M(new THREE.Color().setHSL(hue, 0.6, 0.42), { metalness: 0.1 });

  const legL = new THREE.Group(), legR = new THREE.Group();
  legL.position.set(-0.15, 0.78, 0); legR.position.set(0.15, 0.78, 0);
  legL.add(box(0.2, 0.78, 0.24, mats.pants, 0, -0.39, 0));
  legR.add(box(0.2, 0.78, 0.24, mats.pants, 0, -0.39, 0));
  legL.add(box(0.22, 0.12, 0.3, mats.dark, 0, -0.72, -0.03));
  legR.add(box(0.22, 0.12, 0.3, mats.dark, 0, -0.72, -0.03));
  root.add(legL, legR);

  const upper = new THREE.Group(); // pitch pivot at shoulder height
  upper.position.set(0, 1.3, 0);
  upper.rotation.order = 'YXZ';
  upper.add(box(0.56, 0.6, 0.3, vest, 0, -0.22, 0));
  upper.add(box(0.58, 0.18, 0.32, mats.mid, 0, -0.42, 0));
  const head = box(0.26, 0.28, 0.26, mats.skin, 0, 0.26, 0);
  upper.add(head);
  upper.add(box(0.31, 0.15, 0.31, mats.helmet, 0, 0.36, 0));
  upper.add(box(0.2, 0.06, 0.02, mats.visor, 0, 0.28, -0.135));
  const armR = box(0.1, 0.1, 0.46, mats.sleeve, 0.2, -0.14, -0.26);
  const armL = box(0.1, 0.1, 0.5, mats.sleeve, -0.05, -0.16, -0.42);
  armL.rotation.y = -0.35;
  upper.add(armR, armL);

  const guns = [0, 1, 2].map((k) => {
    const gun = buildGun(k);
    gun.group.position.set(0.12, -0.12, -0.16);
    gun.group.visible = k === 0;
    upper.add(gun.group);
    return gun;
  });
  const flash = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.3), mats.flash);
  flash.visible = false;
  upper.add(flash);
  root.add(upper);

  let cur = 0;
  return {
    root, upper, legL, legR, guns, flash,
    setWeapon(i) { if (i === cur) return; guns[cur].group.visible = false; cur = i; guns[i].group.visible = true; },
    muzzleWorld(out) { return guns[cur].muzzle.getWorldPosition(out); },
    showFlash() {
      const m = guns[cur].muzzle.getWorldPosition(new THREE.Vector3());
      upper.worldToLocal(m);
      flash.position.copy(m);
      flash.rotation.z = Math.random() * 6;
      flash.visible = true;
      setTimeout(() => { flash.visible = false; }, 50);
    },
    setShadows(on) { root.traverse((o) => { if (o.isMesh && o !== flash) o.castShadow = on; }); },
  };
}

// First-person viewmodel (rendered in its own pass so it never clips into walls).
export function buildViewmodel() {
  const root = new THREE.Group();
  const guns = [0, 1, 2].map((k) => {
    const gun = buildGun(k);
    gun.group.traverse((o) => { if (o.isMesh) o.castShadow = false; });
    gun.group.visible = k === 0;
    root.add(gun.group);
    return gun;
  });
  const handR = box(0.07, 0.09, 0.16, mats.skin, 0.0, -0.1, 0.0);
  const handL = box(0.07, 0.07, 0.1, mats.skin, 0.0, -0.06, -0.42);
  handR.castShadow = handL.castShadow = false;
  root.add(handR, handL);
  const flash = new THREE.Mesh(new THREE.PlaneGeometry(0.35, 0.35), mats.flash);
  flash.visible = false;
  root.add(flash);
  return {
    root, guns, flash, handL, handR,
    setWeapon(i) { guns.forEach((g, k) => { g.group.visible = k === i; }); },
    muzzleLocal(i) { return guns[i].muzzle.position; },
  };
}
