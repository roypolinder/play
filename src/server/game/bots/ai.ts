/** Bot brain: runs every server tick for each bot. Bots obey the same rules as humans (movement sim, weapons, spread). */
import { PLAYER } from '@shared/constants';
import { clamp, wrapAngle } from '@shared/math';
import { castMap } from '@shared/sim';
import { stepMove } from '@shared/sim';
import type { Player } from '../Player';
import type { Room } from '../Room';
import { shoot, startReload, tickWeapon } from '../systems/combat';

const SIGHT = 80;          // metres
const TURN_RATE = 5.5;     // rad/s
const REACTION_MS = 320;
const TICK = 1 / 30;

export interface BotBrain {
  target: Player | null;
  seenAt: number;
  wp: { x: number; z: number } | null;
  wpAt: number;
  strafe: 1 | -1;
  strafeUntil: number;
  stuckX: number; stuckZ: number; stuckAt: number;
  jumpUntil: number;
  /** 0 (clumsy) .. 1 (sharp). */
  skill: number;
}

export const newBrain = (skill = 0.55): BotBrain => ({ target: null, seenAt: 0, wp: null, wpAt: 0, strafe: 1, strafeUntil: 0, stuckX: 0, stuckZ: 0, stuckAt: 0, jumpUntil: 0, skill });

const rand = (a: number, b: number): number => a + Math.random() * (b - a);

function canSee(room: Room, from: Player, to: Player): boolean {
  const ox = from.x, oy = from.y + PLAYER.eye, oz = from.z;
  const tx = to.x, ty = to.y + (to.cr ? 0.8 : 1.2), tz = to.z;
  const dx = tx - ox, dy = ty - oy, dz = tz - oz;
  const dist = Math.hypot(dx, dy, dz);
  if (dist > SIGHT) return false;
  return castMap(room.map, ox, oy, oz, dx / dist, dy / dist, dz / dist, dist) >= dist - 0.4;
}

export function thinkBot(room: Room, p: Player, brain: BotBrain, now: number): void {
  if (!p.alive || room.state !== 'play') return;
  tickWeapon(p, now);
  p.lastActive = now;

  // --- target selection: nearest visible enemy
  let best: Player | null = null, bestD = Infinity;
  for (const q of room.players.values()) {
    if (q.team === p.team || !q.alive || now < q.protectUntil) continue;
    const d = Math.hypot(q.x - p.x, q.z - p.z);
    if (d < bestD && canSee(room, p, q)) { best = q; bestD = d; }
  }
  if (best !== brain.target) { brain.target = best; brain.seenAt = now; }

  let wantYaw = p.yaw, wantPitch = 0, f = 0, s = 0, jump = false, fire = false;

  if (best) {
    const dx = best.x - p.x, dz = best.z - p.z, dy = best.y + 1.35 - (p.y + PLAYER.eye);
    wantYaw = Math.atan2(-dx, -dz);
    wantPitch = Math.atan2(dy, Math.hypot(dx, dz));
    // keep a comfortable distance and strafe
    f = bestD > 18 ? 1 : bestD < 7 ? -1 : 0;
    if (now > brain.strafeUntil) { brain.strafe = Math.random() < 0.5 ? 1 : -1; brain.strafeUntil = now + rand(500, 1400); }
    s = brain.strafe;
    if (Math.random() < 0.004) jump = true;
    // lead the shot a bit less than the full reaction time: aim noise shrinks with skill and distance
    fire = now - brain.seenAt > REACTION_MS * (1.6 - brain.skill);
  } else {
    // roam between random waypoints
    const wp = brain.wp;
    if (!wp || Math.hypot(wp.x - p.x, wp.z - p.z) < 3 || now - brain.wpAt > 3500) {
      brain.wpAt = now;
      // hunt: head for where an enemy is (roughly), otherwise patrol between spawns and random points
      let foe: Player | null = null, foeD = Infinity;
      for (const q of room.players.values()) {
        if (q.team === p.team || !q.alive) continue;
        const d = Math.hypot(q.x - p.x, q.z - p.z);
        if (d < foeD) { foe = q; foeD = d; }
      }
      const sp = room.map.spawns[Math.floor(Math.random() * room.map.spawns.length)];
      const lim = room.map.half - 3;
      // Domination: head for a flag the team doesn't own
      const want = room.flags.filter((f) => f.owner !== p.team);
      const flag = want.length ? want[Math.floor(Math.random() * want.length)] : undefined;
      if (flag && Math.random() < 0.75) brain.wp = { x: flag.x + rand(-2, 2), z: flag.z + rand(-2, 2) };
      else if (foe && Math.random() < 0.8) brain.wp = { x: clamp(foe.x + rand(-6, 6), -lim, lim), z: clamp(foe.z + rand(-6, 6), -lim, lim) };
      else brain.wp = sp && Math.random() < 0.5 ? { x: sp.x, z: sp.z } : { x: rand(-lim, lim), z: rand(-lim, lim) };
    }
    const w = brain.wp as { x: number; z: number };
    wantYaw = Math.atan2(-(w.x - p.x), -(w.z - p.z));
    f = 1;
    // wall ahead? steer around it
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    if (castMap(room.map, p.x, p.y + 0.9, p.z, fx, 0, fz, 2.2) < 2.2) { s = brain.strafe; f = 0.4; if (now > brain.strafeUntil) { brain.strafe = Math.random() < 0.5 ? 1 : -1; brain.strafeUntil = now + 700; } }
  }

  // stuck detection → jump and pick a new route
  if (now - brain.stuckAt > 900) {
    if (Math.hypot(p.x - brain.stuckX, p.z - brain.stuckZ) < 0.35 && (f !== 0 || s !== 0)) { brain.jumpUntil = now + 300; brain.wp = null; brain.strafe = (brain.strafe * -1) as 1 | -1; }
    brain.stuckX = p.x; brain.stuckZ = p.z; brain.stuckAt = now;
  }
  if (now < brain.jumpUntil) jump = true;

  // turn towards the desired heading at a limited rate
  const maxTurn = TURN_RATE * (0.6 + brain.skill * 0.8) * TICK;
  p.yaw = wrapAngle(p.yaw + clamp(wrapAngle(wantYaw - p.yaw), -maxTurn, maxTurn));
  p.pitch = clamp(p.pitch + clamp(wantPitch - p.pitch, -maxTurn, maxTurn), -1.4, 1.4);

  // movement: two 60 Hz steps per 30 Hz tick, same sim as players
  for (let i = 0; i < 2; i++) stepMove(p, { f, s, j: jump && i === 0, yaw: p.yaw }, room.map);

  if (best && fire) {
    const aimErr = Math.abs(wrapAngle(wantYaw - p.yaw));
    if (aimErr < 0.12) {
      const noise = (1 - brain.skill) * 0.045 + Math.min(bestD, 60) * 0.0004;
      shoot(room, p, { yaw: p.yaw + rand(-noise, noise), pitch: p.pitch + rand(-noise, noise), ads: bestD > 20 ? 1 : 0, d: 40 }, now);
    }
  }
  if (p.mag[p.slot] < p.weapon.mag * 0.25 && !best) startReload(p, now);
}
