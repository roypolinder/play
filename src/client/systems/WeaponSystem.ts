import * as THREE from 'three';
import { PLAYER } from '@shared/constants';
import { castMap, lookDir } from '@shared/sim';
import type { MeState } from '@shared/protocol';
import type { Sound } from '../audio/Sound';
import type { Connection } from '../net/Connection';
import type { ClockSync } from '../net/ClockSync';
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

  constructor(
    private readonly local: LocalPlayer,
    private readonly net: Connection,
    private readonly input: Input,
    private readonly view: Viewmodel,
    private readonly fx: Effects,
    private readonly sound: Sound,
    private readonly clock: ClockSync,
  ) {}

  get reloading(): boolean { return performance.now() < this.reloadingUntil; }

  /** Called when a (re)spawn gives us fresh equipment. */
  onRespawn(): void {
    this.reloadingUntil = 0;
    this.nextFire = 0;
    this.view.cancelReload();
    this.view.setLoadout(this.local.loadout.primary, this.local.loadout.att, this.local.loadout.secondary);
    this.view.setSlot(0, true);
    this.sound.spawn();
  }

  update(dt: number, canAct: boolean): void {
    const wantZoom = this.local.alive && this.input.adsHeld && this.input.active ? 1 : 0;
    this.zoom += (wantZoom - this.zoom) * Math.min(1, dt * 14);
    this.view.setZoom(this.zoom);
    this.local.recoverKick(dt);
    const edge = this.input.consumeFireEdge();
    if (canAct && this.local.alive && this.input.fireHeld && (this.local.weapon.auto || edge)) this.fire();
  }

  switchSlot(slot: 0 | 1): void {
    if (!this.local.alive || slot === this.local.slot) return;
    this.local.setSlot(slot);
    this.reloadingUntil = 0;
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
    this.view.startReload(w.reload);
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
    if (now < this.nextFire || this.reloading) return;
    if (l.mag[l.slot] <= 0) {
      this.sound.empty();
      this.nextFire = now + 250;
      if (l.res[l.slot] > 0) this.reload();
      return;
    }
    l.mag[l.slot]--;
    this.ammoSyncAt = now;
    this.nextFire = now + w.rate * 1000;
    const ads = this.zoom > 0.6;
    this.net.send({ t: 'f', yaw: l.yaw, pitch: l.pitch, ads: ads ? 1 : 0, d: Math.round(this.clock.delay) });
    this.sound.shot(w.id, 0.9, 0, w.silent);

    // recoil: kick the camera up (recovers automatically), jitter slightly sideways
    const k = w.kick * (ads ? 0.55 : 1);
    l.pitch += k; l.kickDebt += k;
    l.yaw += (Math.random() - 0.5) * k * 0.6;
    this.view.kick(w.kick * 90);

    // local tracers + impacts against the map (players are resolved by the server)
    const eye = new THREE.Vector3(l.move.x, l.move.y + PLAYER.eye, l.move.z);
    const dir = lookDir(l.yaw, l.pitch);
    const spreadHint = ads ? w.adsSpread : w.hipSpread;
    const from = eye.clone().add(new THREE.Vector3(dir[0] * 0.6, dir[1] * 0.6 - 0.12, dir[2] * 0.6))
      .add(new THREE.Vector3(Math.cos(l.yaw), 0, -Math.sin(l.yaw)).multiplyScalar(0.18));
    for (let i = 0; i < w.pellets; i++) {
      const a = Math.random() * Math.PI * 2, r = spreadHint * Math.sqrt(Math.random());
      const d = lookDir(l.yaw + Math.cos(a) * r, l.pitch + Math.sin(a) * r);
      const dist = castMap(eye.x, eye.y, eye.z, d[0], d[1], d[2], 120);
      const end = new THREE.Vector3(eye.x + d[0] * dist, eye.y + d[1] * dist, eye.z + d[2] * dist);
      if (dist < 120) this.fx.burst(end, 0xddddcc, 4, 2.5);
      this.fx.tracer(from, end);
    }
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
