import * as THREE from 'three';
import { angleLerp } from '@shared/math';
import { MAX_HP } from '@shared/constants';
import { TEAMS, type TeamId } from '@shared/teams';
import { WEAPONS, type WeaponId } from '@shared/weapons';
import type { CosmeticId } from '@shared/cosmetics';
import type { CamoId } from '@shared/weaponxp';
import { buildSoldier, restPose, type SoldierModel } from '../render/models/soldier';

interface Sample { t: number; x: number; y: number; z: number; yaw: number; pitch: number }
const MAX_EXTRAPOLATE_MS = 120;

/** Billboard above a player: name + health bar. */
class NameTag {
  readonly sprite: THREE.Sprite;
  private readonly canvas = document.createElement('canvas');
  private readonly tex: THREE.CanvasTexture;
  private last = '';

  constructor(private readonly color: string) {
    this.canvas.width = 256; this.canvas.height = 64;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, transparent: true, fog: false }));
    this.sprite.scale.set(1.5, 0.375, 1);
    this.sprite.position.y = 2.15;
  }

  /** Teammates show through walls; enemies are occluded normally. */
  setThroughWalls(on: boolean): void { this.sprite.material.depthTest = !on; }

  draw(name: string, hp: number): void {
    const key = `${name}|${hp}`;
    if (key === this.last) return;
    this.last = key;
    const g = this.canvas.getContext('2d') as CanvasRenderingContext2D;
    g.clearRect(0, 0, 256, 64);
    g.font = 'bold 28px system-ui, sans-serif'; g.textAlign = 'center';
    g.lineWidth = 5; g.strokeStyle = 'rgba(0,0,0,.8)'; g.strokeText(name, 128, 28);
    g.fillStyle = this.color; g.fillText(name, 128, 28);
    g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(48, 40, 160, 10);
    g.fillStyle = hp > 40 ? '#3ddc84' : '#ff5a4a';
    g.fillRect(49, 41, 158 * Math.min(1, Math.max(0, hp / MAX_HP)), 8);
    this.tex.needsUpdate = true;
  }

  dispose(): void { this.tex.dispose(); this.sprite.material.dispose(); }
}

/** Another player: interpolated between server snapshots (extrapolated briefly if one is late). */
export class RemotePlayer {
  readonly model: SoldierModel;
  readonly tag: NameTag;
  readonly buf: Sample[] = [];
  alive = true;
  /** Not in the latest snapshot (the server hides enemies we can't see): don't draw. */
  culled = false;
  crouched = false;
  lean = 0;
  sprinting = false;
  reloading = false;
  sliding = false;
  mantling = false;
  onGround = true;
  private crouchAmt = 0;
  private leanAmt = 0;
  private readonly pose = restPose();
  private reloadStart = 0;
  private cos: CosmeticId = 'standard';
  private camo: CamoId = 'none';
  pitch = 0;
  hp = MAX_HP;
  weapon: WeaponId = 'raider';
  hasWeapon = false;
  ghost = false;
  silenced = false;
  x = 0; y = 0; z = 0; yaw = 0;
  private speed = 0;
  private phase = 0;
  private fall = 0;
  private stepTimer = 0;

  constructor(readonly id: number, public name: string, readonly team: TeamId, shadows: boolean) {
    this.model = buildSoldier(TEAMS[team].hue, shadows, this.cos);
    this.tag = new NameTag(TEAMS[team].css);
    this.model.root.add(this.tag.sprite);
  }

  push(s: Sample): void {
    const last = this.buf[this.buf.length - 1];
    if (last && Math.hypot(last.x - s.x, last.z - s.z) > 6) this.buf.length = 0; // teleport (respawn)
    this.buf.push(s);
    if (this.buf.length > 30) this.buf.shift();
  }

  /** Cosmetic and the camo of their primary (from the scoreboard rows). */
  setAppearance(cos: CosmeticId, camo: CamoId): void {
    if (cos !== this.cos) { this.cos = cos; this.model.setCosmetic(cos); }
    if (camo !== this.camo) { this.camo = camo; this.model.setWeapon(this.weapon, this.camoFor(this.weapon)); }
  }
  private camoFor(w: WeaponId): CamoId { return WEAPONS[w].slot === 'primary' ? this.camo : 'none'; }
  setWeapon(w: WeaponId): void { this.weapon = w; this.model.setWeapon(w, this.camoFor(w)); }

  /** Repeat the last position while dead so interpolation stays smooth. */
  resetBuffer(): void { this.buf.length = 0; }

  hold(t: number): void {
    const l = this.buf[this.buf.length - 1];
    if (l) this.buf.push({ ...l, t });
  }

  update(dt: number, renderT: number, onStep: (x: number, z: number, dist: number, sprint: boolean) => void, camX: number, camZ: number): void {
    const b = this.buf;
    if (!b.length || this.culled) { this.model.root.visible = false; return; }
    this.model.root.visible = true;
    while (b.length > 2 && (b[1] as Sample).t <= renderT) b.shift();
    const a = b[0] as Sample, c = (b[1] ?? a) as Sample;
    let x: number, y: number, z: number, ry: number, rp: number;
    if (renderT > c.t && b.length >= 2) {
      // snapshot is late: extrapolate with the last known velocity, briefly
      const dtMs = Math.max(1, c.t - a.t);
      const ext = Math.min(renderT - c.t, MAX_EXTRAPOLATE_MS);
      x = c.x + ((c.x - a.x) / dtMs) * ext; y = c.y; z = c.z + ((c.z - a.z) / dtMs) * ext;
      ry = c.yaw; rp = c.pitch;
    } else {
      const k = c.t === a.t ? 1 : Math.min(1, Math.max(0, (renderT - a.t) / (c.t - a.t)));
      x = a.x + (c.x - a.x) * k; y = a.y + (c.y - a.y) * k; z = a.z + (c.z - a.z) * k;
      ry = angleLerp(a.yaw, c.yaw, k); rp = a.pitch + (c.pitch - a.pitch) * k;
    }
    const sp = Math.hypot(x - this.x, z - this.z) / Math.max(dt, 1e-3);
    this.speed += (Math.min(sp, 9) - this.speed) * Math.min(1, dt * 12);
    this.x = x; this.y = y; this.z = z; this.yaw = ry; this.pitch = rp;

    const m = this.model;
    const k = Math.min(1, dt * 12);
    this.crouchAmt += ((this.crouched && !this.sliding ? 1 : 0) - this.crouchAmt) * Math.min(1, dt * 14);
    this.leanAmt += (this.lean - this.leanAmt) * Math.min(1, dt * 14);
    const p = this.pose;
    p.crouch = this.crouchAmt;
    p.lean = this.leanAmt;
    p.sprint += ((this.sprinting ? 1 : 0) - p.sprint) * k;
    p.slide += ((this.sliding ? 1 : 0) - p.slide) * k;
    p.mantle += ((this.mantling ? 1 : 0) - p.mantle) * k;
    p.air += ((!this.onGround && !this.mantling ? 1 : 0) - p.air) * Math.min(1, dt * 6);
    p.pitch = rp;
    this.phase += this.speed * dt * (1.55 - (this.sprinting ? 0.25 : 0));
    p.phase = this.phase;
    p.speed = this.speed;
    if (this.reloading && !this.reloadStart) this.reloadStart = performance.now();
    if (!this.reloading) this.reloadStart = 0;
    p.reload = this.reloadStart ? Math.min(1, (performance.now() - this.reloadStart) / 1000 / WEAPONS[this.weapon].reload) : -1;
    const prevDead = this.fall;
    this.fall += ((this.alive ? 0 : 1) - this.fall) * Math.min(1, dt * (this.alive ? 10 : 4));
    if (prevDead < 0.01 && this.fall >= 0.01) p.fallSide = [0, 0, -1, 1][Math.floor(Math.random() * 4)] as number;
    p.dead = this.fall * this.fall * (3 - 2 * this.fall);
    m.applyPose(p);
    m.root.position.set(x, y, z);
    m.root.rotation.y = ry;

    const dist = Math.hypot(x - camX, z - camZ);
    if (this.alive && this.speed > 3 && dist < 30 && this.onGround && !this.sliding) {
      this.stepTimer -= dt;
      if (this.stepTimer <= 0) { this.stepTimer = this.sprinting ? 0.29 : 0.36; onStep(x, z, dist, this.sprinting); }
    }
  }

  dispose(scene: THREE.Scene): void { scene.remove(this.model.root); this.model.dispose(); this.tag.dispose(); }
}
