import * as THREE from 'three';
import type { AttachmentId } from '@shared/attachments';
import type { WeaponId } from '@shared/weapons';
import type { CamoId } from '@shared/weaponxp';
import { buildGun, type GunModel } from './models/guns';
import { box, mats } from './models/materials';

const smooth = (a: number, b: number, t: number): number => { const k = Math.min(1, Math.max(0, (t - a) / (b - a))); return k * k * (3 - 2 * k); };

/** First-person weapon + hands, rendered in its own pass. Owns all weapon animation state. */
export class Viewmodel {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(62, 1, 0.01, 10);
  private readonly root = new THREE.Group();
  private readonly handL = new THREE.Group();
  private readonly sleeveL: THREE.Mesh;
  private readonly flashMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.35, 0.35), mats.flash);
  private guns: GunModel[] = [];
  private slot = 0;
  private magRest = new THREE.Vector3();

  // animation state
  private recoil = 0;
  private bob = 0;
  private bobAmt = 0;
  private switchT = 1;
  private reloadT = -1;
  private reloadDur = 2;
  private reloadEmpty = false;
  private flashT = 0;
  private zoom = 0;
  private sprint = 0;
  private slide = 0;
  private wantSprint = 0;
  private wantSlide = false;
  /** Weapon sway: lags behind mouse movement. */
  private sway = { x: 0, y: 0, vx: 0, vy: 0 };

  constructor() {
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x666666, 1.6));
    const l = new THREE.DirectionalLight(0xffffff, 2.2);
    l.position.set(1, 2, 1);
    this.scene.add(l, this.camera);
    this.root.scale.setScalar(0.5);
    const handR = box(0.07, 0.09, 0.16, mats.skin, 0, -0.1, 0);
    const sleeveR = box(0.09, 0.1, 0.3, mats.sleeve, 0.01, -0.12, 0.2);
    this.handL.add(box(0.07, 0.07, 0.1, mats.skin, 0, 0, 0));
    this.sleeveL = box(0.085, 0.09, 0.32, mats.sleeve, 0, -0.01, 0.2);
    this.handL.add(this.sleeveL);
    for (const m of [handR, sleeveR]) m.castShadow = false;
    this.flashMesh.visible = false;
    this.root.add(handR, sleeveR, this.handL, this.flashMesh);
    this.camera.add(this.root);
  }

  setAspect(a: number): void { this.camera.aspect = a; this.camera.updateProjectionMatrix(); }

  setLoadout(primary: WeaponId, atts: readonly AttachmentId[], secondary: WeaponId, camo: CamoId = 'none'): void {
    for (const g of this.guns) {
      this.root.remove(g.group);
      g.group.traverse((o) => { if (o instanceof THREE.Mesh && !o.userData.shared) o.geometry.dispose(); });
    }
    this.guns = [buildGun(primary, atts, camo), buildGun(secondary, [])];
    (this.guns[0] as GunModel).group.userData.silenced = atts.includes('suppressor');
    for (const g of this.guns) {
      g.group.traverse((o) => { if (o instanceof THREE.Mesh) { o.castShadow = false; o.frustumCulled = false; } });
      this.root.add(g.group);
    }
    this.setSlot(0, false);
  }

  private get pistol(): boolean { const id = this.guns[this.slot]?.id; return id === 'p45' || id === 'magnum'; }

  /** Where the left hand rests on the gun. */
  private gripPos(): THREE.Vector3 { return this.pistol ? new THREE.Vector3(0.02, -0.06, -0.03) : new THREE.Vector3(0, -0.06, -0.42); }

  setSlot(i: number, animate = true): void {
    this.slot = i;
    this.guns.forEach((g, k) => { g.group.visible = k === i; });
    const gun = this.guns[i];
    if (gun?.mag) { this.magRest.copy(gun.mag.position); gun.mag.visible = true; }
    this.handL.position.copy(this.gripPos());
    if (animate) this.switchT = 0;
  }

  // --- animation inputs (called by the weapon system / game) ---
  kick(amount: number): void { this.recoil = Math.min(1.5, this.recoil + amount); this.flashT = 0.05; }
  startReload(seconds: number, empty = false): void { this.reloadT = 0; this.reloadDur = seconds; this.reloadEmpty = empty; }
  cancelReload(): void {
    this.reloadT = -1;
    const gun = this.guns[this.slot];
    if (gun?.mag) { gun.mag.position.copy(this.magRest); gun.mag.visible = true; }
  }
  setMotion(speedFraction: number, onGround: boolean, dt: number, speed: number): void {
    this.bobAmt += ((onGround ? Math.min(1.4, speedFraction) : 0) - this.bobAmt) * Math.min(1, dt * 10);
    this.bob += dt * speed * 1.9;
  }
  setZoom(z: number): void { this.zoom = z; }
  /** Gun lowered and turned while sprinting; tilted while sliding. */
  setSprint(amount: number, sliding: boolean): void { this.wantSprint = amount; this.wantSlide = sliding; }
  /** Mouse movement this frame (pixels): the gun lags behind it a little. */
  look(dx: number, dy: number): void {
    this.sway.vx += Math.max(-60, Math.min(60, dx)) * 0.00045;
    this.sway.vy += Math.max(-60, Math.min(60, dy)) * 0.00045;
  }

  private animateReload(gun: GunModel | undefined, pose: { px: number; py: number; pz: number; rx: number; ry: number; rz: number }): void {
    const grip = this.gripPos();
    const hand = this.handL.position.copy(grip);
    if (this.reloadT < 0 || !gun) return;
    const t = this.reloadT;
    // tilt the gun towards you for the whole reload
    const tilt = smooth(0, 0.12, t) * (1 - smooth(0.85, 1, t));
    pose.rz += tilt * 0.45; pose.rx -= tilt * 0.25; pose.py -= tilt * 0.05; pose.px -= tilt * 0.03;
    if (gun.mag) {
      const m = gun.mag, rest = this.magRest;
      const out = smooth(0.12, 0.3, t), back = smooth(0.52, 0.72, t);
      // old mag drops out, the hand fetches a new one from the vest and slams it in
      m.position.set(rest.x, rest.y - out * 0.35 + back * 0.35 - (t > 0.3 && t < 0.5 ? 0.6 : 0), rest.z + out * 0.04 - back * 0.04);
      m.visible = !(t > 0.3 && t < 0.45);
      const down = smooth(0.3, 0.42, t) * (1 - smooth(0.45, 0.58, t));
      hand.set(
        grip.x + (rest.x - grip.x) * smooth(0.05, 0.2, t) * (1 - smooth(0.72, 0.85, t)),
        grip.y + (rest.y - 0.08 - grip.y) * smooth(0.05, 0.2, t) * (1 - smooth(0.72, 0.85, t)) - down * 0.5 - out * 0.12 * (1 - back),
        grip.z + (rest.z - grip.z) * smooth(0.05, 0.2, t) * (1 - smooth(0.72, 0.85, t)) + down * 0.15,
      );
      if (this.reloadEmpty) { // charge the bolt
        const c = smooth(0.78, 0.84, t) * (1 - smooth(0.86, 0.92, t));
        pose.pz += c * 0.03; pose.rz -= c * 0.1;
        if (t > 0.75 && t < 0.92) hand.set(0.06, 0.06, 0.05 + c * 0.08);
      }
    } else {
      // tube-fed / revolver: the hand feeds rounds one by one
      const k = smooth(0.1, 0.2, t) * (1 - smooth(0.85, 0.95, t));
      const pump = Math.abs(Math.sin(t * Math.PI * 7)) * k;
      hand.set(grip.x - 0.02, grip.y - 0.05 - pump * 0.1, grip.z + 0.15 * k);
    }
  }

  update(dt: number): void {
    this.recoil = Math.max(0, this.recoil - dt * 7);
    this.switchT = Math.min(1, this.switchT + dt * 4);
    if (this.reloadT >= 0) { this.reloadT += dt / this.reloadDur; if (this.reloadT >= 1) this.cancelReload(); }
    this.sprint += (this.wantSprint - this.sprint) * Math.min(1, dt * 10);
    this.slide += ((this.wantSlide ? 1 : 0) - this.slide) * Math.min(1, dt * 8);
    // sway spring
    const sw = this.sway;
    sw.vx += -sw.x * 90 * dt; sw.vy += -sw.y * 90 * dt;
    sw.vx *= Math.exp(-dt * 14); sw.vy *= Math.exp(-dt * 14);
    sw.x += sw.vx * dt * 12; sw.y += sw.vy * dt * 12;

    const ease = this.zoom * this.zoom * (3 - 2 * this.zoom); // smoothstep: eases in and out of the sight picture
    const bobScale = (1 - ease) * (1 + this.sprint * 0.8);
    const bobX = Math.sin(this.bob) * 0.012 * this.bobAmt * bobScale;
    const bobY = Math.abs(Math.cos(this.bob)) * 0.014 * this.bobAmt * bobScale;
    const swc = 1 - Math.pow(this.switchT, 0.6);
    const swayK = 1 - ease * 0.7;
    const pose = {
      px: 0.17 + bobX - sw.x * 0.06 * swayK, py: -0.2 + bobY - swc * 0.3 + sw.y * 0.05 * swayK, pz: -0.34 + this.recoil * 0.05,
      rx: this.recoil * 0.05 + sw.y * 0.6 * swayK, ry: sw.x * 0.8 * swayK, rz: sw.x * 0.5 * swayK,
    };
    // sprint: gun swung down and across the chest; slide: tilted
    pose.rx -= this.sprint * 0.45; pose.ry += this.sprint * 0.75; pose.rz += this.sprint * 0.25;
    pose.px -= this.sprint * 0.04; pose.py -= this.sprint * 0.07;
    pose.rz -= this.slide * 0.35; pose.py -= this.slide * 0.03;
    const gun = this.guns[this.slot];
    this.animateReload(gun, pose);
    // aim-down-sights: slide the viewmodel so the gun's own sight (red dot / iron sight) ends up exactly at screen centre
    const SCALE = this.root.scale.x, EYE_RELIEF = 0.3;
    const ax = gun ? -gun.aim.x * SCALE : 0, ay = gun ? -gun.aim.y * SCALE : -0.115, az = gun ? -EYE_RELIEF - gun.aim.z * SCALE : -0.34;
    pose.px += (ax - pose.px) * ease;
    pose.py += (ay - pose.py) * ease;
    pose.pz += (az - pose.pz) * ease;
    this.root.position.set(pose.px, pose.py, pose.pz);
    this.root.rotation.set(pose.rx, pose.ry, pose.rz);

    if (this.flashT > 0 && gun && !gun.group.userData.silenced) {
      this.flashT -= dt;
      this.flashMesh.position.set(gun.muzzle.position.x, gun.muzzle.position.y, gun.muzzle.position.z - 0.05);
      this.flashMesh.rotation.z = Math.random() * 6;
      this.flashMesh.visible = this.flashT > 0;
    } else this.flashMesh.visible = false;
  }

  muzzleLocal(): THREE.Vector3 | null { return this.guns[this.slot]?.muzzle.position ?? null; }
}
