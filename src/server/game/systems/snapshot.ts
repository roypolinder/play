import type { PlayerSnap } from '@shared/protocol';
import { r2, r4 } from '@shared/math';
import type { Room } from '../Room';
import { recordHistory } from './lagcomp';
import { tickWeapon } from './combat';

/** Record history + build and send one snapshot per player. */
export function sendSnapshots(room: Room, now: number): void {
  const list: PlayerSnap[] = [];
  for (const p of room.players.values()) {
    tickWeapon(p, now);
    if (p.alive) recordHistory(p, now);
    if (!p.isBot && now - p.lastPing > 2000) { p.lastPing = now; p.pingN++; p.pingSent = now; p.send({ t: 'ping', n: p.pingN }); }
    list.push([
      p.id, r2(p.x), r2(p.y), r2(p.z), r2(p.yaw), r2(p.pitch),
      p.alive ? Math.max(1, Math.ceil(p.hp)) : 0, p.weapon.id, p.og ? 1 : 0, now < p.protectUntil ? 1 : 0,
      p.team, p.loadout.perks.includes('ghost') ? 1 : 0, p.weapon.silent ? 1 : 0,
    ]);
  }
  const shared = JSON.stringify(list);
  for (const p of room.players.values()) {
    if (p.isBot) continue;
    const me = JSON.stringify({
      x: r4(p.x), y: r4(p.y), z: r4(p.z), vx: r4(p.vx), vy: r4(p.vy), vz: r4(p.vz), og: p.og ? 1 : 0,
      a: p.mag[p.slot], rs: p.res[p.slot], g: p.grenades, rl: p.reloading ? 1 : 0, sl: p.slot,
      uav: room.jamUntil[p.team] > now ? 0 : Math.max(0, room.uavUntil[p.team] - now),
      jam: Math.max(0, room.jamUntil[p.team] - now), sk: p.streak, rd: p.ready, rtt: Math.round(p.rtt),
    });
    p.sendLossy(`{"t":"s","n":${now},"ack":${p.lastSeq},"me":${me},"p":${shared}}`);
  }
}
