import * as THREE from 'three';
import type { AttachmentId } from '@shared/attachments';
import type { WeaponId } from '@shared/weapons';
import { buildGun, type GunModel } from './models/guns';
import { box, mats } from './models/materials';

/** First-person weapon + hands, rendered in its own pass. Owns all weapon animation state. */
export class Viewmodel {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(62, 1, 0.01, 10);
  private readonly root = new THREE.Group();
  private readonly handL = box(0.07, 0.07, 0.1, mats.skin, 0, -0.06, -0.42);
  private readonly flashMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.35, 0.35), mats.flash);
  private guns: GunModel[] = [];
  private slot = 0;

  // animation state
  private recoil = 0;
  private bob = 0;
  private bobAmt = 0;
  private switchT = 1;
  private reloadT = -1;
  private reloadDur = 2;
  private flashT = 0;
  private zoom = 0;

  constructor() {
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x666666, 1.6));
    const l = new THREE.DirectionalLight(0xffffff, 2.2);
    l.position.set(1, 2, 1);
    this.scene.add(l, this.camera);
    this.root.scale.setScalar(0.5);
    const handR = box(0.07, 0.09, 0.16, mats.skin, 0, -0.1, 0);
    handR.castShadow = this.handL.castShadow = false;
    this.flashMesh.visible = false;
    this.root.add(handR, this.handL, this.flashMesh);
    this.camera.add(this.root);
  }

  setAspect(a: number): void { this.camera.aspect = a; this.camera.updateProjectionMatrix(); }

  setLoadout(primary: WeaponId, atts: readonly AttachmentId[], secondary: WeaponId): void {
    for (const g of this.guns) {
      this.root.remove(g.group);
      g.group.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
    }
    this.guns = [buildGun(primary, atts), buildGun(secondary, [])];
    (this.guns[0] as GunModel).group.userData.silenced = atts.includes('suppressor');
    for (const g of this.guns) {
      g.group.traverse((o) => { if (o instanceof THREE.Mesh) { o.castShadow = false; o.frustumCulled = false; } });
      this.root.add(g.group);
    }
    this.setSlot(0, false);
  }

  setSlot(i: number, animate = true): void {
    this.slot = i;
    this.guns.forEach((g, k) => { g.group.visible = k === i; });
    const gun = this.guns[i];
    const pistol = gun?.id === 'p45' || gun?.id === 'magnum';
    this.handL.position.set(pistol ? 0.02 : 0, -0.06, pistol ? -0.03 : -0.42);
    if (animate) this.switchT = 0;
  }

  // --- animation inputs (called by the weapon system) ---
  kick(amount: number): void { this.recoil = Math.min(1.5, this.recoil + amount); this.flashT = 0.05; }
  startReload(seconds: number): void { this.reloadT = 0; this.reloadDur = seconds; }
  cancelReload(): void { this.reloadT = -1; }
  setMotion(speedFraction: number, onGround: boolean, dt: number, speed: number): void {
    this.bobAmt += ((onGround ? Math.min(1, speedFraction) : 0) - this.bobAmt) * Math.min(1, dt * 10);
    this.bob += dt * speed * 1.9;
  }
  setZoom(z: number): void { this.zoom = z; }

  update(dt: number): void {
    this.recoil = Math.max(0, this.recoil - dt * 7);
    this.switchT = Math.min(1, this.switchT + dt * 4);
    if (this.reloadT >= 0) { this.reloadT += dt / this.reloadDur; if (this.reloadT >= 1) this.reloadT = -1; }

    const ease = this.zoom * this.zoom * (3 - 2 * this.zoom); // smoothstep: eases in and out of the sight picture
    const bobScale = 1 - ease;
    const bobX = Math.sin(this.bob) * 0.012 * this.bobAmt * bobScale;
    const bobY = Math.abs(Math.cos(this.bob)) * 0.014 * this.bobAmt * bobScale;
    const sw = 1 - Math.pow(this.switchT, 0.6);
    let rx = this.recoil * 0.05, rz = 0;
    let px = 0.17 + bobX, py = -0.2 + bobY - sw * 0.3, pz = -0.34 + this.recoil * 0.05;
    if (this.reloadT >= 0) { const k = Math.sin(this.reloadT * Math.PI); py -= k * 0.22; rx -= k * 0.7; rz += k * 0.35; }
    // aim-down-sights: slide the viewmodel so the gun's own sight (red dot / iron sight) ends up exactly at screen centre
    const gun = this.guns[this.slot];
    const SCALE = this.root.scale.x, EYE_RELIEF = 0.3;
    const ax = gun ? -gun.aim.x * SCALE : 0, ay = gun ? -gun.aim.y * SCALE : -0.115, az = gun ? -EYE_RELIEF - gun.aim.z * SCALE : -0.34;
    px += (ax - px) * ease;
    py += (ay - py) * ease;
    pz += (az - pz) * ease;
    this.root.position.set(px, py, pz);
    this.root.rotation.set(rx, 0, rz);

    if (this.flashT > 0 && gun && !gun.group.userData.silenced) {
      this.flashT -= dt;
      this.flashMesh.position.set(gun.muzzle.position.x, gun.muzzle.position.y, gun.muzzle.position.z - 0.05);
      this.flashMesh.rotation.z = Math.random() * 6;
      this.flashMesh.visible = this.flashT > 0;
    } else this.flashMesh.visible = false;
  }

  muzzleLocal(): THREE.Vector3 | null { return this.guns[this.slot]?.muzzle.position ?? null; }
}
