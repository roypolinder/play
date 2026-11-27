/** Turns one-off network events into presentation: sounds, effects, HUD flashes, camera shake. */
import * as THREE from 'three';
import { TEAMS } from '@shared/teams';
import type { Roster } from '../core/Roster';
import type { Sound } from '../audio/Sound';
import { spatial } from '../audio/spatial';
import type { LocalPlayer } from '../entities/LocalPlayer';
import type { Grenades } from '../entities/Grenades';
import type { RemotePlayers } from '../entities/RemotePlayers';
import type { Connection } from '../net/Connection';
import type { Effects } from '../render/Effects';
import type { CameraRig } from '../render/CameraRig';
import type { Hud } from '../ui/Hud';

export interface FeedbackDeps {
  net: Connection; roster: Roster; local: LocalPlayer; remotes: RemotePlayers; grenades: Grenades;
  fx: Effects; sound: Sound; hud: Hud; camera: CameraRig;
}

export function registerFeedback(d: FeedbackDeps): void {
  const { net, roster, local, remotes, grenades, fx, sound, hud, camera } = d;
  const listener = () => ({ x: local.move.x, z: local.move.z, yaw: local.yaw });

  net.on('hit', (m) => {
    hud.hitmarker(m.k ? 'kill' : m.h ? 'head' : 'hit');
    sound.hit(m.h === 1);
    if (m.k) sound.kill();
  });

  net.on('dmg', (m) => {
    local.hp = m.hp;
    sound.hurt();
    hud.damageFlash();
    camera.addShake(Math.min(1, m.d / 60));
    const a = remotes.get(m.a);
    if (!a) return;
    const dx = a.x - local.move.x, dz = a.z - local.move.z;
    hud.damageDirection(Math.atan2(dx * Math.cos(local.yaw) - dz * Math.sin(local.yaw), -dx * Math.sin(local.yaw) - dz * Math.cos(local.yaw)));
  });

  net.on('shot', (m) => {
    const r = remotes.get(m.id);
    const start = new THREE.Vector3(...m.o);
    let from = start;
    if (r) {
      r.model.root.updateMatrixWorld(true);
      from = r.model.muzzleWorld(new THREE.Vector3());
      const s = spatial(r.x, r.z, listener());
      sound.shot(m.w, Math.min(1, 1.4 * s.gain), s.pan, m.sil === 1);
      if (m.sil !== 1) { r.model.showFlash(); fx.flash(from, 0xffc060, 4, 0.04); }
    }
    for (const e of m.e) {
      const end = new THREE.Vector3(...e);
      fx.tracer(from, end);
      fx.burst(end, 0xddddcc, 3, 2);
    }
  });

  net.on('gren', (m) => grenades.spawn(m.id, m.o, m.v));

  net.on('boom', (m) => {
    grenades.remove(m.id);
    const pos = new THREE.Vector3(m.x, m.y, m.z);
    fx.explosion(pos);
    const s = spatial(m.x, m.z, listener());
    sound.boom(Math.min(1.5, 2.2 * s.gain + 0.2), s.pan);
    if (s.dist < 25) camera.addShake(1 - s.dist / 25);
  });

  net.on('uav', (m) => {
    const mine = m.team === roster.myTeam;
    hud.notice(mine ? 'UAV ONLINE' : `ENEMY UAV (${TEAMS[m.team].name})`, 3500);
    if (mine) sound.uav();
  });
}
