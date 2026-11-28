import type { Vec3 } from '@shared/protocol';
import { HIT, LEAN, STANCE } from '@shared/constants';
import { castMap, eyePos, lookDir, rayAABB } from '@shared/sim';
import { clamp, r2 } from '@shared/math';
import { speedMult } from '@shared/loadout';
import type { Player } from '../Player';
import type { Room } from '../Room';
import { positionAt } from './lagcomp';
import { killPlayer } from './match';

const MAX_RANGE = 300;
const MAX_REWIND_MS = 250;

export function tickWeapon(p: Player, now: number): void {
  if (p.reloading && now >= p.reloadEnd) {
    const w = p.weapon;
    const n = Math.min(w.mag - p.mag[p.slot], p.res[p.slot]);
    p.mag[p.slot] += n;
    p.res[p.slot] -= n;
    p.reloading = false;
  }
}

export function startReload(p: Player, now: number): void {
  const w = p.weapon;
  if (p.reloading || p.mag[p.slot] >= w.mag || p.res[p.slot] <= 0) return;
  p.reloading = true;
  p.reloadEnd = now + w.reload * 1000;
}

export function switchSlot(p: Player, slot: 0 | 1, now: number): void {
  if (!p.alive || slot === p.slot) return;
  tickWeapon(p, now);
  p.slot = slot;
  p.reloading = false;
  p.nextFire = Math.max(p.nextFire, now + p.weapon.swap * 1000);
  p.spd = speedMult(p.weapon, p.loadout.perks);
}

interface ShootInput { yaw: number; pitch: number; ads: 0 | 1; d: number }

/** Authoritative hitscan with lag compensation. */
export function shoot(room: Room, p: Player, msg: ShootInput, now: number): void {
  if (!p.alive || room.state !== 'play') return;
  room.ac?.onFireAttempt(p, now);
  tickWeapon(p, now);
  const w = p.weapon;
  if (now < p.nextFire || p.reloading) return;
  if (p.mag[p.slot] <= 0) { startReload(p, now); return; }

  const yaw = msg.yaw;
  const pitch = clamp(msg.pitch, -1.55, 1.55);
  const delay = clamp(msg.d, 40, MAX_REWIND_MS); // client's interpolation delay
  p.mag[p.slot]--;
  p.nextFire = now + w.rate * 1000 - 5;
  if (p.mag[p.slot] <= 0) startReload(p, now);

  // spread = base (ads/hip) + bloom from sustained fire + movement
  p.bloom = Math.max(0, p.bloom - ((now - p.lastShot) / 1000) * w.bloomDecay);
  p.lastShot = now;
  const speed = Math.hypot(p.vx, p.vz);
  const ads = msg.ads === 1;
  const spread = (ads ? w.adsSpread : w.hipSpread) + p.bloom + Math.min(speed, 6) * (ads ? 0.0004 : 0.001) + (p.og ? 0 : 0.01);
  p.bloom = Math.min(w.maxBloom, p.bloom + w.bloom);

  const [ox, oy, oz] = eyePos(p, p.yaw, room.map);
  const rewindTo = now - Math.min(MAX_REWIND_MS, p.rtt / 2) - delay;
  const targets: { q: Player; pos: { x: number; y: number; z: number; cr: boolean; ln: number } }[] = [];
  for (const q of room.players.values()) {
    if (q === p || !q.alive || q.team === p.team || now < q.protectUntil) continue;
    targets.push({ q, pos: positionAt(q, rewindTo) });
  }

  const ends: Vec3[] = [];
  let hitDist = 0;
  const dmgBy = new Map<Player, { d: number; head: boolean }>();
  for (let i = 0; i < w.pellets; i++) {
    const ang = Math.random() * Math.PI * 2;
    const rad = spread * Math.sqrt(Math.random());
    const [dx, dy, dz] = lookDir(yaw + Math.cos(ang) * rad, pitch + Math.sin(ang) * rad);
    let best = castMap(room.map, ox, oy, oz, dx, dy, dz, MAX_RANGE);
    let hit: Player | null = null;
    let head = false;
    for (const { q, pos } of targets) {
      // the hitbox follows the stance: lower when crouched, shifted sideways when leaning
      const st = pos.cr ? STANCE.crouch : STANCE.stand;
      const bx = pos.x + Math.cos(q.yaw) * pos.ln * LEAN.body, bz = pos.z - Math.sin(q.yaw) * pos.ln * LEAN.body;
      const tb = rayAABB(ox, oy, oz, dx, dy, dz, bx - HIT.bodyHW, pos.y, bz - HIT.bodyHW, bx + HIT.bodyHW, pos.y + st.body, bz + HIT.bodyHW);
      const th = rayAABB(ox, oy, oz, dx, dy, dz, bx - HIT.headHW, pos.y + st.body, bz - HIT.headHW, bx + HIT.headHW, pos.y + st.head, bz + HIT.headHW);
      let tq = -1, isHead = false;
      if (tb >= 0 && (th < 0 || tb <= th)) tq = tb;
      else if (th >= 0) { tq = th; isHead = true; }
      if (tq >= 0 && tq < best) { best = tq; hit = q; head = isHead; }
    }
    ends.push([r2(ox + dx * best), r2(oy + dy * best), r2(oz + dz * best)]);
    if (hit) {
      const [full, min, minMult] = w.falloff;
      let d = w.dmg * (head ? w.head : 1);
      if (best > full) d *= Math.max(minMult, 1 - ((best - full) / (min - full)) * (1 - minMult));
      if (!hitDist) hitDist = best;
      const e = dmgBy.get(hit) ?? { d: 0, head: false };
      e.d += d; e.head = e.head || head;
      dmgBy.set(hit, e);
    }
  }
  room.ac?.onShot(room, p, { yaw, pitch }, { hit: dmgBy.size > 0, head: [...dmgBy.values()].some((e) => e.head), dist: hitDist }, now);
  room.broadcast({ t: 'shot', id: p.id, w: w.id, sil: w.silent ? 1 : 0, o: [r2(ox), r2(oy), r2(oz)], e: ends }, p);

  for (const [q, { d, head }] of dmgBy) {
    q.hp -= d;
    const killed = q.hp <= 0;
    p.send({ t: 'hit', d: Math.round(d), h: head ? 1 : 0, k: killed ? 1 : 0 });
    q.lastHurt = now;
    q.send({ t: 'dmg', a: p.id, hp: Math.max(0, Math.ceil(q.hp)), d: Math.round(d) });
    if (killed) killPlayer(room, p, q, head, w.id);
  }
}
