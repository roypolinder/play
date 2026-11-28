import * as THREE from 'three';
import type { RecPlayer, ReplayClip } from '@shared/protocol';
import { STANCE } from '@shared/constants';
import { angleLerp } from '@shared/math';
import { castMap, isIndoor, lookDir } from '@shared/sim';
import { TEAMS } from '@shared/teams';
import type { MapDef } from '@shared/maps';
import { buildSoldier, restPose, type SoldierModel, type SoldierPose } from './models/soldier';
import type { Effects } from './Effects';
import type { Sound } from '../audio/Sound';
import { spatial } from '../audio/spatial';

interface Actor { model: SoldierModel; pose: SoldierPose; phase: number; x: number; z: number; deadT: number; team: number }

/**
 * Plays a server-recorded clip (kill cam / play of the game): soldiers, tracers, deaths and explosions, seen over the
 * shoulder of the clip's subject. While it plays the game hides the live players.
 */
export class ReplayPlayer {
  active = false;
  label = '';
  private clip: ReplayClip | null = null;
  private t = 0;
  private speed = 1;
  private actors = new Map<number, Actor>();
  private shotI = 0; private killI = 0; private boomI = 0;
  private onEnd: (() => void) | null = null;
  private readonly group = new THREE.Group();
  private readonly camPos = new THREE.Vector3();
  private camInit = false;

  constructor(scene: THREE.Scene, private readonly fx: Effects, private readonly sound: Sound, private readonly map: () => MapDef) {
    scene.add(this.group);
  }

  start(clip: ReplayClip, label: string, opts: { speed?: number; from?: number; onEnd?: () => void } = {}): void {
    this.stop();
    this.clip = clip;
    this.label = label;
    this.t = opts.from ?? 0;
    this.speed = opts.speed ?? 1;
    this.onEnd = opts.onEnd ?? null;
    this.shotI = clip.shots.findIndex((x) => x[0] >= this.t); if (this.shotI < 0) this.shotI = clip.shots.length;
    this.killI = clip.kills.findIndex((x) => x[0] >= this.t); if (this.killI < 0) this.killI = clip.kills.length;
    this.boomI = clip.booms.findIndex((x) => x[0] >= this.t); if (this.boomI < 0) this.boomI = clip.booms.length;
    this.camInit = false;
    for (const [id, , team, cos, camo] of clip.cast) {
      const model = buildSoldier(TEAMS[team].hue, true, cos);
      model.setWeapon('raider', camo);
      this.group.add(model.root);
      this.actors.set(id, { model, pose: restPose(), phase: 0, x: 0, z: 0, deadT: 0, team });
      model.root.userData.camo = camo;
    }
    this.active = true;
  }

  stop(): void {
    for (const a of this.actors.values()) { this.group.remove(a.model.root); a.model.dispose(); }
    this.actors.clear();
    this.active = false;
    this.clip = null;
    const cb = this.onEnd;
    this.onEnd = null;
    cb?.();
  }

  /** Interpolated state of every recorded player at time `t`. */
  private sample(t: number): Map<number, RecPlayer> {
    const out = new Map<number, RecPlayer>();
    const f = this.clip!.frames;
    let i = 0;
    while (i < f.length - 2 && (f[i + 1] as [number, RecPlayer[]])[0] <= t) i++;
    const [ta, pa] = f[i] as [number, RecPlayer[]];
    const [tb, pb] = (f[i + 1] ?? f[i]) as [number, RecPlayer[]];
    const k = tb > ta ? Math.min(1, Math.max(0, (t - ta) / (tb - ta))) : 0;
    const bmap = new Map(pb.map((p) => [p[0], p]));
    for (const a of pa) {
      const b = bmap.get(a[0]) ?? a;
      out.set(a[0], [a[0], a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3] + (b[3] - a[3]) * k, angleLerp(a[4], b[4], k), a[5] + (b[5] - a[5]) * k, b[6], b[7], b[8], b[9], b[10], b[11]]);
    }
    return out;
  }

  /** Advance the clip and place the camera. Returns false once it has finished. */
  update(dt: number, camera: THREE.PerspectiveCamera, listener: { x: number; z: number; yaw: number }): boolean {
    if (!this.active || !this.clip) return false;
    const clip = this.clip;
    this.t += dt * 1000 * this.speed;
    if (this.t >= clip.len) { this.stop(); return false; }
    const now = this.sample(this.t);
    for (const [id, a] of this.actors) {
      const s = now.get(id);
      if (!s) { a.model.root.visible = false; continue; }
      const [, x, y, z, yaw, pitch, alive, cr, ln, w, spr, rl] = s;
      a.model.root.visible = true;
      a.model.setWeapon(w, a.model.root.userData.camo);
      const sp = Math.hypot(x - a.x, z - a.z) / Math.max(dt * this.speed, 1e-3);
      a.x = x; a.z = z;
      const p = a.pose, k = Math.min(1, dt * 12);
      p.speed += (Math.min(sp, 9) - p.speed) * k;
      a.phase += p.speed * dt * this.speed * 1.5;
      p.phase = a.phase;
      p.crouch += ((cr ? 1 : 0) - p.crouch) * k;
      p.sprint += ((spr ? 1 : 0) - p.sprint) * k;
      p.lean += (ln - p.lean) * k;
      p.pitch = pitch;
      p.reload = rl ? (p.reload < 0 ? 0 : Math.min(1, p.reload + dt * 0.5)) : -1;
      a.deadT = alive ? 0 : Math.min(1, a.deadT + dt * this.speed * 3);
      p.dead = a.deadT * a.deadT * (3 - 2 * a.deadT);
      a.model.applyPose(p);
      a.model.root.position.set(x, y, z);
      a.model.root.rotation.y = yaw;
    }
    const map = this.map();
    // events
    while (this.shotI < clip.shots.length && (clip.shots[this.shotI] as ReplayClip['shots'][number])[0] <= this.t) {
      const [, id, o, ends] = clip.shots[this.shotI++] as ReplayClip['shots'][number];
      const a = this.actors.get(id);
      a?.model.root.updateMatrixWorld(true);
      const from = a ? a.model.muzzleWorld(new THREE.Vector3()) : new THREE.Vector3(...o);
      a?.model.showFlash();
      const eye = new THREE.Vector3(...o);
      for (const e of ends) this.fx.impact(map, from, new THREE.Vector3(...e), eye);
      const s = now.get(id);
      if (s) { const sp = spatial(s[1], s[3], listener); this.sound.shot(s[9], { gain: Math.min(1, 1.4 * sp.gain), pan: sp.pan, dist: sp.dist, indoor: isIndoor(map, s[1], s[2] + 1.6, s[3]) }); }
    }
    while (this.killI < clip.kills.length && (clip.kills[this.killI] as ReplayClip['kills'][number])[0] <= this.t) {
      const [, k] = clip.kills[this.killI++] as ReplayClip['kills'][number];
      if (k === clip.subject) this.sound.kill();
    }
    while (this.boomI < clip.booms.length && (clip.booms[this.boomI] as ReplayClip['booms'][number])[0] <= this.t) {
      const [, x, y, z] = clip.booms[this.boomI++] as ReplayClip['booms'][number];
      this.fx.explosion(new THREE.Vector3(x, y, z));
      const sp = spatial(x, z, listener);
      this.sound.boom(Math.min(1.5, 2.2 * sp.gain + 0.2), sp.pan, sp.dist);
    }

    // camera: over the subject's right shoulder, looking where they aim (pulled in if a wall is behind)
    const s = now.get(clip.subject);
    if (s) {
      const [, x, y, z, yaw, pitch, , cr] = s;
      const eyeY = y + (cr ? STANCE.crouch.eye : STANCE.stand.eye);
      const [dx, dy, dz] = lookDir(yaw, pitch);
      const rx = Math.cos(yaw), rz = -Math.sin(yaw);
      const back = new THREE.Vector3(-dx * 1.7 + rx * 0.55, -dy * 1.7 + 0.25, -dz * 1.7 + rz * 0.55);
      const len = back.length();
      back.divideScalar(len);
      const room = castMap(map, x, eyeY, z, back.x, back.y, back.z, len + 0.2) - 0.2;
      const want = new THREE.Vector3(x, eyeY, z).addScaledVector(back, Math.max(0.3, Math.min(len, room)));
      if (!this.camInit) { this.camPos.copy(want); this.camInit = true; } else this.camPos.lerp(want, Math.min(1, dt * 12));
      camera.position.copy(this.camPos);
      camera.lookAt(x + dx * 25, eyeY + dy * 25, z + dz * 25);
    }
    return true;
  }

  get progress(): number { return this.clip ? this.t / this.clip.len : 0; }
}
