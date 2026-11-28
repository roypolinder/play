import * as THREE from 'three';
import { angleLerp } from '@shared/math';
import { MAX_HP } from '@shared/constants';
import { TEAMS, type TeamId } from '@shared/teams';
import type { WeaponId } from '@shared/weapons';
import { buildSoldier, type SoldierModel } from '../render/models/soldier';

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
  private crouchAmt = 0;
  private leanAmt = 0;
  pitch = 0;
  hp = MAX_HP;
  weapon: WeaponId = 'raider';
  ghost = false;
  silenced = false;
  x = 0; y = 0; z = 0; yaw = 0;
  private speed = 0;
  private phase = 0;
  private fall = 0;
  private stepTimer = 0;

  constructor(readonly id: number, public name: string, readonly team: TeamId, shadows: boolean) {
    this.model = buildSoldier(TEAMS[team].hue, shadows);
    this.tag = new NameTag(TEAMS[team].css);
    this.model.root.add(this.tag.sprite);
  }

  push(s: Sample): void {
    const last = this.buf[this.buf.length - 1];
    if (last && Math.hypot(last.x - s.x, last.z - s.z) > 6) this.buf.length = 0; // teleport (respawn)
    this.buf.push(s);
    if (this.buf.length > 30) this.buf.shift();
  }

  /** Repeat the last position while dead so interpolation stays smooth. */
  resetBuffer(): void { this.buf.length = 0; }

  hold(t: number): void {
    const l = this.buf[this.buf.length - 1];
    if (l) this.buf.push({ ...l, t });
  }

  update(dt: number, renderT: number, onStep: (x: number, z: number, dist: number) => void, camX: number, camZ: number): void {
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
    // stance pose: lower the body when crouched, tilt sideways when leaning
    this.crouchAmt += ((this.crouched ? 1 : 0) - this.crouchAmt) * Math.min(1, dt * 14);
    this.leanAmt += (this.lean - this.leanAmt) * Math.min(1, dt * 14);
    m.root.scale.y = 1 - 0.36 * this.crouchAmt;
    m.root.position.set(x, y, z);
    m.root.rotation.y = ry;
    m.upper.rotation.x = rp * 0.8;
    this.phase += this.speed * dt * 1.7;
    const sw = Math.sin(this.phase) * 0.9 * Math.min(1, this.speed / 5);
    m.legL.rotation.x = sw; m.legR.rotation.x = -sw;
    this.fall += ((this.alive ? 0 : 1) - this.fall) * Math.min(1, dt * 8);
    m.upper.rotation.z = -this.leanAmt * 0.3;
    m.root.rotation.x = this.fall * (Math.PI / 2);
    m.root.position.y += this.fall * 0.15;

    const dist = Math.hypot(x - camX, z - camZ);
    if (this.alive && this.speed > 3 && dist < 25) {
      this.stepTimer -= dt;
      if (this.stepTimer <= 0) { this.stepTimer = 0.36; onStep(x, z, dist); }
    }
  }

  dispose(scene: THREE.Scene): void { scene.remove(this.model.root); this.model.dispose(); this.tag.dispose(); }
}
