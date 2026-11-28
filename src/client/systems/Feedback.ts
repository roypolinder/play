/** Turns one-off network events into presentation: sounds, effects, HUD flashes, camera shake. */
import * as THREE from 'three';
import { STREAKS } from '@shared/streaks';
import { castMap, isIndoor, traceShot } from '@shared/sim';
import { WEAPONS } from '@shared/weapons';
import type { Arena } from '../core/Arena';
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
  fx: Effects; sound: Sound; hud: Hud; camera: CameraRig; arena: Arena;
  /** Called with ping markers from teammates (muted players are filtered out by the caller). */
  onMark: (m: { by: number; x: number; y: number; z: number; e: number }) => void;
}

export function registerFeedback(d: FeedbackDeps): void {
  const { net, roster, local, remotes, grenades, fx, sound, hud, camera, arena } = d;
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
    local.addFlinch(m.d * (m.z === 'head' ? 1.5 : m.z === 'legs' ? 0.6 : 1));
    const a = remotes.get(m.a);
    if (!a) return;
    const dx = a.x - local.move.x, dz = a.z - local.move.z;
    hud.damageDirection(Math.atan2(dx * Math.cos(local.yaw) - dz * Math.sin(local.yaw), -dx * Math.sin(local.yaw) - dz * Math.cos(local.yaw)));
  });

  net.on('shot', (m) => {
    const r = remotes.get(m.id);
    const eye = new THREE.Vector3(...m.o);
    let from = eye;
    const map = arena.map;
    // you hear shots you can't see too: distance delays and darkens them, indoors they ring
    const s = spatial(m.o[0], m.o[2], listener());
    sound.shot(m.w, { gain: Math.min(1, 1.4 * s.gain), pan: s.pan, silenced: m.sil === 1, dist: s.dist, indoor: isIndoor(map, m.o[0], m.o[1], m.o[2]) });
    if (r && !r.culled) {
      r.model.root.updateMatrixWorld(true);
      from = r.model.muzzleWorld(new THREE.Vector3());
      if (m.sil !== 1) { r.model.showFlash(); fx.flash(from, 0xffc060, 4, 0.04); fx.smoke(from, null); }
      const w = WEAPONS[m.w];
      if (w.cat !== 'Shotgun' && w.id !== 'magnum') {
        const right = new THREE.Vector3(Math.cos(r.yaw), 0, -Math.sin(r.yaw));
        fx.casing(from.clone().addScaledVector(right, 0.05), right, from.y - castMap(map, from.x, from.y, from.z, 0, -1, 0, 20));
      }
    }
    const w = WEAPONS[m.w];
    for (const e of m.e) {
      const end = new THREE.Vector3(...e);
      const dir = end.clone().sub(eye), len = dir.length();
      if (len < 0.01) continue;
      dir.divideScalar(len);
      // re-trace against the map to put bullet holes on every surface it hit or went through
      const tr = traceShot(map, eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, len + 0.05, w.pen);
      const hitPlayer = tr.t > len + 0.02;
      fx.impact(map, from, end, eye, tr.surfaces.filter((x) => x.t <= len + 0.03), hitPlayer);
    }
  });

  net.on('gren', (m) => grenades.spawn(m.id, m.o, m.v));

  net.on('boom', (m) => {
    grenades.remove(m.id);
    const pos = new THREE.Vector3(m.x, m.y, m.z);
    fx.explosion(pos);
    const s = spatial(m.x, m.z, listener());
    sound.boom(Math.min(1.5, 2.2 * s.gain + 0.2), s.pan, s.dist, isIndoor(arena.map, m.x, m.y, m.z));
    if (s.dist < 25) camera.addShake(1 - s.dist / 25);
  });

  net.on('cuav', (m) => {
    const jammed = m.team === roster.myTeam;
    hud.notice(jammed ? 'COUNTER-UAV: YOUR RADAR IS JAMMED' : 'COUNTER-UAV ONLINE', 3500);
    if (jammed) sound.hurt();
  });

  net.on('streak', (m) => {
    hud.notice(m.ready ? `${STREAKS[m.id].name.toUpperCase()} READY: PRESS X` : `${STREAKS[m.id].name.toUpperCase()}`, 3000);
    if (m.id === 'resupply') sound.resupply(); else sound.uav();
  });

  net.on('strike', (m) => {
    const mine = m.team === roster.myTeam;
    fx.marker(m.x, m.z, m.ms / 1000, mine ? 0x4aa8ff : 0xff3a2a);
    hud.notice(mine ? 'AIRSTRIKE INBOUND' : 'ENEMY AIRSTRIKE: TAKE COVER!', 3000);
    sound.airstrike(m.ms);
  });

  net.on('mark', (m) => {
    if (m.by !== roster.myId && remotes.get(m.by) === undefined && !roster.players.has(m.by)) return;
    d.onMark(m);
  });

  net.on('uav', (m) => {
    const mine = m.team === roster.myTeam;
    hud.notice(mine ? 'UAV ONLINE' : `ENEMY UAV (${TEAMS[m.team].name})`, 3500);
    if (mine) sound.uav();
  });
}
