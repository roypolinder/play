import type { HitLogEntry, Vec3 } from '@shared/protocol';
import { HIT, LEAN, STANCE, ZONE_MULT, type HitZone } from '@shared/constants';
import { eyePos, lookDir, penMultAt, rayAABB, traceShot } from '@shared/sim';
import { clamp, r2 } from '@shared/math';
import { speedMult } from '@shared/loadout';
import { inaccuracy, pelletPattern, recoilOffset, recoilScale, recoverRecoil } from '@shared/recoil';
import type { Player } from '../Player';
import type { Room } from '../Room';
import { positionAt } from './lagcomp';
import { killPlayer } from './match';

const MAX_RANGE = 300;
const MAX_REWIND_MS = 250;
/** A shot this soon after a sprint ended is refused (the client waits SPRINT_OUT_S; this leaves slack for the network). */
const SPRINT_OUT_MS = 100;

/** Where hit-confirmation lines go when HIT_LOG is on (set by the server at start-up). */
export const hitLog: { sink: ((line: Record<string, unknown>) => void) | null } = { sink: null };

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
  p.rn = 0;
  p.nextFire = Math.max(p.nextFire, now + p.weapon.swap * 1000);
  p.spd = speedMult(p.weapon, p.loadout.perks);
}

interface ShootInput { yaw: number; pitch: number; ads: 0 | 1; d: number }
type Pose = { x: number; y: number; z: number; cr: boolean; ln: number };

/** Ray against a player's hit zones. Returns the distance and the zone, or null. */
export function hitZones(q: Player, pos: Pose, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): { t: number; zone: HitZone } | null {
  const st = pos.cr ? STANCE.crouch : STANCE.stand;
  // the hitbox follows the stance: lower when crouched, shifted sideways when leaning
  const bx = pos.x + Math.cos(q.yaw) * pos.ln * LEAN.body, bz = pos.z - Math.sin(q.yaw) * pos.ln * LEAN.body;
  const tb = rayAABB(ox, oy, oz, dx, dy, dz, bx - HIT.bodyHW, pos.y, bz - HIT.bodyHW, bx + HIT.bodyHW, pos.y + st.body, bz + HIT.bodyHW);
  const th = rayAABB(ox, oy, oz, dx, dy, dz, bx - HIT.headHW, pos.y + st.body, bz - HIT.headHW, bx + HIT.headHW, pos.y + st.head, bz + HIT.headHW);
  if (tb >= 0 && (th < 0 || tb <= th)) {
    const hy = oy + dy * tb;
    return { t: tb, zone: hy < pos.y + st.legs ? 'legs' : 'chest' };
  }
  if (th >= 0) return { t: th, zone: 'head' };
  return null;
}

/** Closest distance (m) between a ray and a target's body axis, outside its hitbox (for the hit log). */
function missDistance(pos: Pose, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): { by: number; along: number } {
  const cx = pos.x - ox, cy = pos.y + 1.1 - oy, cz = pos.z - oz;
  const along = Math.max(0, cx * dx + cy * dy + cz * dz);
  const px = cx - dx * along, py = cy - dy * along, pz = cz - dz * along;
  return { by: Math.max(0, Math.hypot(px, pz) - HIT.bodyHW + Math.max(0, Math.abs(py) - 0.9)), along };
}

/** Authoritative hitscan with lag compensation, fixed recoil patterns, hit zones and penetration. */
export function shoot(room: Room, p: Player, msg: ShootInput, now: number): void {
  if (!p.alive || room.state !== 'play') return;
  room.ac?.onFireAttempt(p, now);
  tickWeapon(p, now);
  const w = p.weapon;
  if (now < p.nextFire || p.reloading) return;
  if (p.spr || p.mt > 0 || now - p.sprintEnd < SPRINT_OUT_MS) return; // gun lowered while sprinting / climbing
  if (p.mag[p.slot] <= 0) { startReload(p, now); return; }

  const yaw = msg.yaw;
  const pitch = clamp(msg.pitch, -1.55, 1.55);
  const delay = clamp(msg.d, 40, MAX_REWIND_MS); // client's interpolation delay
  p.mag[p.slot]--;
  p.nextFire = now + w.rate * 1000 - 5;
  if (p.mag[p.slot] <= 0) startReload(p, now);

  // recoil: the same fixed pattern the client shows, at the same point of the burst
  const ads = msg.ads === 1;
  p.rn = recoverRecoil(w, p.rn, (now - p.lastShot) / 1000);
  const [ry, rp] = recoilOffset(w, p.rn, recoilScale(ads, p.cr));
  p.rn += 1;
  p.lastShot = now;
  const aimYaw = yaw + ry, aimPitch = pitch + rp;
  const cone = inaccuracy(w, { ads, speed: Math.hypot(p.vx, p.vz), onGround: p.og, sliding: p.sld > 0, crouched: p.cr });

  const [ox, oy, oz] = eyePos(p, p.yaw, room.map);
  const rewind = Math.min(MAX_REWIND_MS, p.rtt / 2) + delay;
  const rewindTo = now - rewind;
  const targets: { q: Player; pos: Pose; prot: boolean }[] = [];
  for (const q of room.players.values()) {
    if (q === p || !q.alive || q.team === p.team) continue;
    targets.push({ q, pos: positionAt(q, rewindTo), prot: now < q.protectUntil });
  }

  const pattern = w.pellets > 1 ? pelletPattern(w.pellets) : null;
  const ends: Vec3[] = [];
  let hitDist = 0;
  const dmgBy = new Map<Player, { d: number; head: boolean; zone: HitZone; dist: number }>();
  let log: HitLogEntry | null = null;
  for (let i = 0; i < w.pellets; i++) {
    let dyaw = 0, dpitch = 0;
    if (pattern) {
      const [a, b] = pattern[i] as [number, number];
      const rad = ads ? w.adsSpread : w.hipSpread;
      dyaw = a * rad; dpitch = b * rad;
    }
    const extra = pattern ? cone - (ads ? 0 : w.hipSpread) : cone;
    if (extra > 0) { const ang = Math.random() * Math.PI * 2, rad = extra * Math.sqrt(Math.random()); dyaw += Math.cos(ang) * rad; dpitch += Math.sin(ang) * rad; }
    const [dx, dy, dz] = lookDir(aimYaw + dyaw, aimPitch + dpitch);
    const tr = traceShot(room.map, ox, oy, oz, dx, dy, dz, MAX_RANGE, w.pen);
    let best = tr.t;
    let hit: Player | null = null;
    let zone: HitZone = 'chest';
    let protHit: Player | null = null;
    for (const { q, pos, prot } of targets) {
      const h = hitZones(q, pos, ox, oy, oz, dx, dy, dz);
      if (!h || h.t >= best) continue;
      if (prot) { protHit = q; continue; }
      best = h.t; hit = q; zone = h.zone;
    }
    ends.push([r2(ox + dx * best), r2(oy + dy * best), r2(oz + dz * best)]);
    if (hit) {
      const [full, min, minMult] = w.falloff;
      let d = w.dmg * (zone === 'head' ? w.head : ZONE_MULT[zone]) * penMultAt(tr, best);
      if (best > full) d *= Math.max(minMult, 1 - ((best - full) / (min - full)) * (1 - minMult));
      if (!hitDist) hitDist = best;
      const e = dmgBy.get(hit) ?? { d: 0, head: false, zone, dist: best };
      e.d += d; e.head = e.head || zone === 'head';
      if (zone === 'head' || (zone === 'chest' && e.zone === 'legs')) e.zone = zone;
      dmgBy.set(hit, e);
    }
    // hit-confirmation log: verdict for the first pellet against the enemy closest to it
    if (i === 0 && (p.dbg || hitLog.sink)) log = verdict(room, w.id, Math.round(rewind), targets, hit, zone, protHit, tr.t, best, [ox, oy, oz], [dx, dy, dz]);
  }
  room.ac?.onShot(room, p, { yaw, pitch }, { hit: dmgBy.size > 0, head: [...dmgBy.values()].some((e) => e.head), dist: hitDist }, now);
  const origin: Vec3 = [r2(ox), r2(oy), r2(oz)];
  room.broadcast({ t: 'shot', id: p.id, w: w.id, sil: w.silent ? 1 : 0, o: origin, e: ends }, p);
  room.rec.shot(now, p.id, origin, ends);
  room.noise(p, now, w.silent ? 10 : 45);
  p.rs.shots++;
  if (dmgBy.size) p.rs.hits++;

  for (const [q, { d, head, zone, dist }] of dmgBy) {
    q.hp -= d;
    const killed = q.hp <= 0;
    p.rs.dmg += Math.min(d, d + q.hp);
    if (head) p.rs.heads++;
    p.send({ t: 'hit', d: Math.round(d), h: head ? 1 : 0, k: killed ? 1 : 0, z: zone });
    q.lastHurt = now;
    q.send({ t: 'dmg', a: p.id, hp: Math.max(0, Math.ceil(q.hp)), d: Math.round(d), z: zone });
    if (log && log.n === q.name) log.dmg = Math.round(d);
    if (killed) killPlayer(room, p, q, head, w.id, dist);
  }
  if (log) {
    if (p.dbg) p.send({ t: 'hlog', h: log });
    hitLog.sink?.({ at: now, room: room.name, shooter: p.name, ...log });
  }
}

function verdict(
  room: Room, w: HitLogEntry['w'], rw: number, targets: { q: Player; pos: Pose; prot: boolean }[],
  hit: Player | null, zone: HitZone, protHit: Player | null, wallT: number, best: number, o: Vec3, d: Vec3,
): HitLogEntry {
  if (hit) return { w, rw, r: 'hit', n: hit.name, d: r2(best), z: zone };
  if (protHit) return { w, rw, r: 'protected', n: protHit.name };
  let near: { q: Player; by: number; along: number } | null = null;
  for (const { q, pos } of targets) {
    const m = missDistance(pos, o[0], o[1], o[2], d[0], d[1], d[2]);
    if (m.along > 0 && (!near || m.by < near.by)) near = { q, ...m };
  }
  if (!near || near.by > 3) return { w, rw, r: 'none' };
  if (near.along > wallT && near.by < 0.05) {
    const stop = room.map.boxes.find((b) => {
      const x = o[0] + d[0] * wallT, y = o[1] + d[1] * wallT, z = o[2] + d[2] * wallT;
      return x >= b.x0 - 0.01 && x <= b.x1 + 0.01 && y >= b.y0 - 0.01 && y <= b.y1 + 0.01 && z >= b.z0 - 0.01 && z <= b.z1 + 0.01;
    });
    return { w, rw, r: 'blocked', n: near.q.name, d: r2(wallT), bl: stop ? (stop.prop ?? stop.mat) : 'floor' };
  }
  return { w, rw, r: 'miss', n: near.q.name, d: r2(near.along), by: Math.round(near.by * 100) };
}
