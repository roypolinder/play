import * as THREE from 'three';
import { SPRINT_OUT_S } from '@shared/constants';
import { castMap, eyePos, isIndoor, lookDir, traceShot } from '@shared/sim';
import { inaccuracy, pelletPattern, recoilOffset, recoilScale, recoverRecoil } from '@shared/recoil';
import type { MeState } from '@shared/protocol';
import type { Sound } from '../audio/Sound';
import type { Connection } from '../net/Connection';
import type { ClockSync } from '../net/ClockSync';
import type { Arena } from '../core/Arena';
import type { LocalPlayer } from '../entities/LocalPlayer';
import type { Input } from '../input/Input';
import type { Effects } from '../render/Effects';
import type { Viewmodel } from '../render/Viewmodel';

/** Firing, reloading, weapon switching, grenades, ADS and recoil for the local player. */
export class WeaponSystem {
  /** 0..1 aim-down-sights blend. */
  zoom = 0;
  reloadingUntil = 0;
  private nextFire = 0;
  private nextThrow = 0;
  private ammoSyncAt = 0;
  private lastSlotChange = 0;
  /** Recoil: position in the spray pattern (same bookkeeping as the server) and the smoothed camera offset. */
  private rn = 0;
  private lastShot = 0;
  private readonly view_ = { yaw: 0, pitch: 0 };
  /** Visual kick per shot on top of the pattern (camera only, gone within ~0.1 s). */
  private readonly punch = { yaw: 0, pitch: 0 };
  private readonly shown = { yaw: 0, pitch: 0 };
  /** When the last sprint (or mantle) ended: the gun needs SPRINT_OUT_S to come back up. */
  private sprintEndAt = 0;
  private wasLowered = false;

  constructor(
    private readonly local: LocalPlayer,
    private readonly net: Connection,
    private readonly input: Input,
    private readonly view: Viewmodel,
    private readonly fx: Effects,
    private readonly sound: Sound,
    private readonly clock: ClockSync,
    private readonly arena: Arena,
  ) {}

  get reloading(): boolean { return performance.now() < this.reloadingUntil; }
  /** Gun lowered (sprinting / climbing) or still coming back up. */
  get lowered(): boolean { return this.local.sprinting || this.local.mantling || performance.now() - this.sprintEndAt < SPRINT_OUT_S * 1000; }

  /** Camera offset that shows where the next bullet goes: [yaw, pitch]. */
  get recoilView(): { yaw: number; pitch: number } {
    this.shown.yaw = this.view_.yaw + this.punch.yaw; this.shown.pitch = this.view_.pitch + this.punch.pitch;
    return this.shown;
  }

  /** Called when a (re)spawn gives us fresh equipment. */
  onRespawn(): void {
    this.reloadingUntil = 0;
    this.nextFire = 0;
    this.rn = 0;
    this.view_.yaw = this.view_.pitch = 0;
    this.view.cancelReload();
    this.view.setLoadout(this.local.loadout.primary, this.local.loadout.att, this.local.loadout.secondary, this.local.loadout.camo);
    this.view.setSlot(0, true);
    this.sound.spawn();
  }

  /** Current spray position, recovered to `now`. */
  private recoilNow(now: number): number { return recoverRecoil(this.local.weapon, this.rn, (now - this.lastShot) / 1000); }

  update(dt: number, canAct: boolean): void {
    const l = this.local, now = performance.now();
    const isLowered = l.sprinting || l.mantling;
    if (this.wasLowered && !isLowered) this.sprintEndAt = now;
    this.wasLowered = isLowered;
    const wantZoom = l.alive && this.input.adsHeld && this.input.active && !this.lowered ? 1 : 0;
    this.zoom += (wantZoom - this.zoom) * Math.min(1, dt * 14);
    this.view.setZoom(this.zoom);
    this.view.setSprint(isLowered ? 1 : 0, l.sliding);
    l.recoverFlinch(dt);
    // the camera follows the recoil pattern exactly (smoothed a little so a single shot does not snap)
    const [ty, tp] = recoilOffset(l.weapon, this.recoilNow(now), recoilScale(this.zoom > 0.6, l.move.cr));
    const k = 1 - Math.exp(-dt * 40);
    this.view_.yaw += (ty - this.view_.yaw) * k;
    this.view_.pitch += (tp - this.view_.pitch) * k;
    const pk = Math.exp(-dt * 22);
    this.punch.yaw *= pk; this.punch.pitch *= pk;
    const edge = this.input.consumeFireEdge();
    // `edge` latches a quick tap/click that was released before this frame, so short taps (touch!) never get lost.
    if (canAct && l.alive && (edge || (this.input.fireHeld && l.weapon.auto))) this.fire();
  }

  switchSlot(slot: 0 | 1): void {
    if (!this.local.alive || slot === this.local.slot) return;
    this.local.setSlot(slot);
    this.reloadingUntil = 0;
    this.rn = 0;
    this.view.cancelReload();
    this.view.setSlot(slot, true);
    this.lastSlotChange = performance.now();
    this.nextFire = Math.max(this.nextFire, performance.now() + this.local.weapon.swap * 1000);
    this.net.send({ t: 'w', i: slot });
    this.sound.switchWeapon();
  }

  cycle(dir: 1 | -1): void { this.switchSlot(((this.local.slot + dir + 2) % 2) as 0 | 1); }

  reload(): void {
    const l = this.local, w = l.weapon;
    if (!l.alive || this.reloading || l.mag[l.slot] >= w.mag || l.res[l.slot] <= 0) return;
    this.startReloadLocal();
    this.net.send({ t: 'r' });
  }

  private startReloadLocal(): void {
    const l = this.local, w = l.weapon, slot = l.slot;
    this.reloadingUntil = performance.now() + w.reload * 1000;
    this.view.startReload(w.reload, l.mag[slot] === 0);
    this.sound.reload(w.reload);
    setTimeout(() => {
      if (l.slot !== slot || performance.now() < this.reloadingUntil - 20) return;
      const n = Math.min(w.mag - l.mag[slot], l.res[slot]);
      l.mag[slot] += n; l.res[slot] -= n;
      this.ammoSyncAt = 0;
    }, w.reload * 1000 + 30);
  }

  throwGrenade(): void {
    const l = this.local, now = performance.now();
    if (!l.alive || l.grenades <= 0 || now < this.nextThrow) return;
    l.grenades--;
    this.nextThrow = now + 1000;
    this.net.send({ t: 'g', yaw: l.yaw, pitch: l.pitch });
    this.sound.throwGrenade();
  }

  fire(): void {
    const l = this.local, w = l.weapon, now = performance.now();
    if (now < this.nextFire || this.reloading || this.lowered) return;
    if (l.mag[l.slot] <= 0) {
      this.sound.empty();
      this.nextFire = now + 250;
      if (l.res[l.slot] > 0) this.reload();
      return;
    }
    l.mag[l.slot]--;
    this.ammoSyncAt = now;
    this.nextFire = now + w.rate * 1000;
    // The view at the moment of the shot. The server adds the same recoil offset, at the same point of the pattern.
    const yaw = l.yaw, pitch = l.pitch;
    const ads = this.zoom > 0.6;
    this.net.send({ t: 'f', yaw, pitch, ads: ads ? 1 : 0, d: Math.round(this.clock.delay) });
    this.rn = this.recoilNow(now);
    const [ry, rp] = recoilOffset(w, this.rn, recoilScale(ads, l.move.cr));
    this.rn += 1;
    this.lastShot = now;

    const map = this.arena.map;
    const [ex, ey, ez] = eyePos(l.move, l.yaw, map);
    const eye = new THREE.Vector3(ex, ey, ez);
    const fwd = new THREE.Vector3(...lookDir(yaw, pitch));
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    this.sound.shot(w.id, { gain: 0.9, silenced: w.silent, indoor: isIndoor(map, ex, ey, ez) });

    // local tracers + impacts against the map (players are resolved by the server)
    const from = eye.clone().addScaledVector(fwd, 0.6).add(new THREE.Vector3(0, -0.12, 0)).addScaledVector(right, ads ? 0.04 : 0.18);
    if (ads) from.y += 0.1; // while aiming the gun sits at the crosshair: start the tracer near the sight line
    const cone = inaccuracy(w, { ads, speed: l.speed, onGround: l.move.og, sliding: l.sliding, crouched: l.move.cr });
    const pattern = w.pellets > 1 ? pelletPattern(w.pellets) : null;
    for (let i = 0; i < w.pellets; i++) {
      let dyaw = 0, dpitch = 0;
      if (pattern) { const [a, b] = pattern[i] as [number, number]; const rad = ads ? w.adsSpread : w.hipSpread; dyaw = a * rad; dpitch = b * rad; }
      const extra = pattern ? cone - (ads ? 0 : w.hipSpread) : cone;
      if (extra > 0) { const a = Math.random() * Math.PI * 2, r = extra * Math.sqrt(Math.random()); dyaw += Math.cos(a) * r; dpitch += Math.sin(a) * r; }
      const d = lookDir(yaw + ry + dyaw, pitch + rp + dpitch);
      const tr = traceShot(map, ex, ey, ez, d[0], d[1], d[2], 150, w.pen);
      const end = new THREE.Vector3(ex + d[0] * tr.t, ey + d[1] * tr.t, ez + d[2] * tr.t);
      this.fx.impact(map, from, end, eye, tr.t < 150 ? tr.surfaces : []);
    }
    if (!w.silent) this.fx.smoke(from.clone().addScaledVector(fwd, 0.15), fwd);
    if (w.cat !== 'Shotgun' && w.id !== 'magnum') {
      const port = eye.clone().addScaledVector(fwd, 0.35).addScaledVector(right, 0.2).add(new THREE.Vector3(0, -0.14, 0));
      const floor = port.y - castMap(map, port.x, port.y, port.z, 0, -1, 0, 20);
      this.fx.casing(port, right.clone().add(fwd.clone().multiplyScalar(-0.3)), floor);
    }
    this.view.kick(w.kick * 60);
    this.punch.pitch += w.kick * (ads ? 1.2 : 1.8);
    this.punch.yaw += (Math.random() - 0.5) * w.kick * 1.2;
    if (l.mag[l.slot] <= 0 && l.res[l.slot] > 0) this.startReloadLocal();
  }

  /** Reconcile ammo with the server, but don't fight our own just-fired prediction. */
  onServerState(me: MeState): void {
    const l = this.local, now = performance.now();
    if (now - this.ammoSyncAt > 250) l.mag[l.slot] = me.a;
    l.res[l.slot] = me.rs;
    l.grenades = me.g;
    if (me.sl !== l.slot && now - this.lastSlotChange > 500) { l.setSlot(me.sl); this.view.setSlot(me.sl, false); }
  }
}
