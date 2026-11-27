import { GRENADE } from '@shared/equipment';
import { PLAYER } from '@shared/constants';
import { castMap, lookDir, stepGrenade } from '@shared/sim';
import { clamp, r2 } from '@shared/math';
import type { Player } from '../Player';
import type { Room, ServerGrenade } from '../Room';
import { killPlayer } from './match';

export function throwGrenade(room: Room, p: Player, yaw: number, pitch: number, now: number): void {
  if (!p.alive || room.state !== 'play' || p.grenades <= 0 || now < p.nextGren) return;
  p.grenades--;
  p.nextGren = now + 1000;
  const [dx, dy, dz] = lookDir(yaw, clamp(pitch, -1.4, 1.4) + 0.12);
  const g: ServerGrenade = {
    id: room.nextGrenadeId++, owner: p.id, team: p.team, born: now,
    x: p.x + dx * 0.5, y: p.y + PLAYER.eye + dy * 0.5 - 0.1, z: p.z + dz * 0.5,
    vx: dx * GRENADE.speed + p.vx * 0.5, vy: dy * GRENADE.speed + 2, vz: dz * GRENADE.speed + p.vz * 0.5,
  };
  room.grenades.push(g);
  room.broadcast({ t: 'gren', id: g.id, by: p.id, o: [r2(g.x), r2(g.y), r2(g.z)], v: [r2(g.vx), r2(g.vy), r2(g.vz)] });
}

function explode(room: Room, g: ServerGrenade, now: number): void {
  room.broadcast({ t: 'boom', id: g.id, x: r2(g.x), y: r2(g.y), z: r2(g.z) });
  const owner = room.players.get(g.owner) ?? null;
  for (const q of [...room.players.values()]) {
    if (!q.alive || now < q.protectUntil) continue;
    if (q.team === g.team && q.id !== g.owner) continue; // no friendly fire (self damage allowed)
    const cx = q.x, cy = q.y + 1, cz = q.z;
    const dist = Math.hypot(cx - g.x, cy - g.y, cz - g.z);
    if (dist > GRENADE.radius) continue;
    if (dist > 0.6) {
      const dx = (cx - g.x) / dist, dy = (cy - g.y) / dist, dz = (cz - g.z) / dist;
      if (castMap(room.map, g.x, g.y, g.z, dx, dy, dz, dist) < dist - 0.6) continue; // blocked by cover
    }
    let d = GRENADE.maxDmg * (1 - dist / GRENADE.radius);
    if (q.loadout.perks.includes('flak')) d *= 0.4;
    d = Math.max(1, Math.round(d));
    q.hp -= d;
    q.send({ t: 'dmg', a: g.owner, hp: Math.max(0, Math.ceil(q.hp)), d });
    if (owner && q.id !== owner.id) owner.send({ t: 'hit', d, h: 0, k: q.hp <= 0 ? 1 : 0 });
    if (q.hp <= 0) killPlayer(room, q.id === g.owner ? null : owner, q, false, 'frag');
  }
}

/** Advance all grenades in a room and detonate expired ones. */
export function simulateGrenades(room: Room, now: number): void {
  let dt = Math.min(0.1, (now - room.lastSim) / 1000);
  room.lastSim = now;
  if (!room.grenades.length) return;
  while (dt > 0) {
    const h = Math.min(dt, 1 / 60);
    for (const g of room.grenades) stepGrenade(g, h, room.map);
    dt -= h;
  }
  room.grenades = room.grenades.filter((g) => {
    if (now - g.born >= GRENADE.fuse) { explode(room, g, now); return false; }
    return true;
  });
}
