import type { PlayerSnap } from '@shared/protocol';
import { r2, r4 } from '@shared/math';
import type { Room } from '../Room';
import { recordHistory } from './lagcomp';
import { tickWeapon } from './combat';
import { STANCE } from '@shared/constants';
import { castMap, eyePos } from '@shared/sim';
import type { Player } from '../Player';

const GRACE_MS = 500; // keep sending a player briefly after he leaves sight so the client's interpolation can finish

/** Can `a` see any part of `b`? (map geometry only) */
function lineOfSight(room: Room, a: Player, b: Player): boolean {
  const [ox, oy, oz] = eyePos(a, a.yaw, room.map);
  const top = b.cr ? STANCE.crouch.head - 0.1 : 1.65;
  for (const h of [top, top * 0.6, 0.25]) {
    const dx = b.x - ox, dy = b.y + h - oy, dz = b.z - oz;
    const d = Math.hypot(dx, dy, dz);
    if (d < 0.5 || castMap(room.map, ox, oy, oz, dx / d, dy / d, dz / d, d) >= d - 0.3) return true;
  }
  return false;
}

/** Server-side visibility: teammates always; enemies only when seen, recently seen, or revealed by a UAV (unless Ghost). */
function canReceive(room: Room, viewer: Player, p: Player, now: number): boolean {
  if (p === viewer || p.team === viewer.team) return true;
  if (!viewer.alive && p.id === viewer.killedBy) return true; // kill cam
  const uav = room.uavUntil[viewer.team] > now && room.jamUntil[viewer.team] <= now && !p.loadout.perks.includes('ghost');
  if (uav) return true;
  if (lineOfSight(room, viewer, p)) { viewer.seen.set(p.id, now); return true; }
  return now - (viewer.seen.get(p.id) ?? -1e9) < GRACE_MS;
}

/** Record history + build and send one snapshot per player. */
export function sendSnapshots(room: Room, now: number): void {
  const list: PlayerSnap[] = [];
  const owners: Player[] = [];
  for (const p of room.players.values()) {
    tickWeapon(p, now);
    if (p.alive) recordHistory(p, now);
    if (!p.isBot && now - p.lastPing > 2000) { p.lastPing = now; p.pingN++; p.pingSent = now; p.send({ t: 'ping', n: p.pingN }); }
    list.push([
      p.id, r2(p.x), r2(p.y), r2(p.z), r2(p.yaw), r2(p.pitch),
      p.alive ? Math.max(1, Math.ceil(p.hp)) : 0, p.weapon.id, p.og ? 1 : 0, now < p.protectUntil ? 1 : 0,
      p.team, p.loadout.perks.includes('ghost') ? 1 : 0, p.weapon.silent ? 1 : 0, p.cr ? 1 : 0, p.ln as -1 | 0 | 1,
      p.spr ? 1 : 0, p.reloading ? 1 : 0, p.sld > 0 ? 1 : 0, p.mt > 0 ? 1 : 0,
    ]);
    owners.push(p);
  }
  for (const p of room.players.values()) {
    if (p.isBot) continue;
    const visible = list.filter((_, i) => canReceive(room, p, owners[i] as Player, now));
    for (const id of p.seen.keys()) if (!room.players.has(id)) p.seen.delete(id);
    const me = JSON.stringify({
      x: r4(p.x), y: r4(p.y), z: r4(p.z), vx: r4(p.vx), vy: r4(p.vy), vz: r4(p.vz), og: p.og ? 1 : 0,
      crh: p.cr ? 1 : 0, ln: p.ln as -1 | 0 | 1,
      st: r4(p.st), spr: p.spr ? 1 : 0, sld: r4(p.sld), pc: p.pc ? 1 : 0, mt: r4(p.mt), my: r4(p.my), mv: r4(p.mv), mx: r4(p.mx), mz: r4(p.mz), hp: p.alive ? Math.max(1, Math.ceil(p.hp)) : 0, a: p.mag[p.slot], rs: p.res[p.slot], g: p.grenades, rl: p.reloading ? 1 : 0, sl: p.slot,
      uav: room.jamUntil[p.team] > now ? 0 : Math.max(0, room.uavUntil[p.team] - now),
      jam: Math.max(0, room.jamUntil[p.team] - now), sk: p.streak, rd: p.ready, rtt: Math.round(p.rtt),
    });
    p.sendLossy(`{"t":"s","n":${now},"ack":${p.lastSeq},"me":${me},"p":${JSON.stringify(visible)}}`);
  }
}
