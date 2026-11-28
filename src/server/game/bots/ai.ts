/**
 * Bot brain: runs every server tick for each bot. Bots obey the same rules as humans (movement sim, recoil, weapons).
 *
 * Behaviour: roam / capture flags; react to what they hear (shots, explosions, sprinting); engage with a human-like
 * reaction time and an aim that starts off and settles; control recoil (better with skill) and fire in bursts at range;
 * fall back to cover when hurt or reloading; flank or throw a grenade at an enemy who just ducked out of sight.
 */
import { GRENADE } from '@shared/equipment';
import { PLAYER, STANCE } from '@shared/constants';
import { clamp, wrapAngle } from '@shared/math';
import { recoilOffset, recoilScale, recoverRecoil } from '@shared/recoil';
import { castMap, isSoft, lookDir, stepGrenade, stepMove, type GrenadeState } from '@shared/sim';
import type { Player } from '../Player';
import type { Room } from '../Room';
import { shoot, startReload, tickWeapon } from '../systems/combat';
import { throwGrenade } from '../systems/grenades';
import { findPath } from './nav';
import { sndBotGoal } from '../systems/snd';

/** How far a bot notices enemies: weak bots are short-sighted. */
const sightFor = (sk: number): number => 38 + sk * 45;
const TURN_RATE = 5.5;     // rad/s
const TICK = 1 / 30;

type Mode = 'roam' | 'engage' | 'cover' | 'investigate' | 'flank';

export interface BotBrain {
  /** 0 (clumsy) .. 1 (sharp). */
  skill: number;
  mode: Mode;
  target: Player | null;
  /** When the current target was first seen (reaction time runs from here). */
  seenAt: number;
  reaction: number;
  /** Aim error that shrinks while tracking a target: [yaw, pitch]. */
  aimErr: [number, number];
  /** Random phase for the aim wobble. */
  phase: number;
  /** Last place an enemy was seen. */
  last: { x: number; z: number; t: number; id: number } | null;
  wp: { x: number; z: number } | null;
  wpAt: number;
  /** Flank: first go to `wp`, then on to `then`. */
  then: { x: number; z: number } | null;
  strafe: 1 | -1;
  strafeUntil: number;
  stuckX: number; stuckZ: number; stuckAt: number;
  jumpUntil: number;
  cover: { x: number; z: number } | null;
  coverUntil: number;
  nextCoverAt: number;
  burst: number;
  pauseUntil: number;
  nextGrenadeAt: number;
  heardAt: number;
  crouch: boolean;
  /** A bot sometimes "forgets" to reload in a lull: a human mistake. */
  lazyReload: boolean;
  /** Route to `wp` (through doors and around houses), computed by nav.ts. */
  path: { x: number; z: number }[] | null;
  pathFor: { x: number; z: number } | null;
  pathAt: number;
}

export const newBrain = (skill = 0.55): BotBrain => ({
  skill, mode: 'roam', target: null, seenAt: 0, reaction: 400, aimErr: [0, 0], phase: Math.random() * 100, last: null, wp: null, wpAt: 0, then: null,
  strafe: 1, strafeUntil: 0, stuckX: 0, stuckZ: 0, stuckAt: 0, jumpUntil: 0, cover: null, coverUntil: 0, nextCoverAt: 0,
  burst: 0, pauseUntil: 0, nextGrenadeAt: Date.now() + 6000, heardAt: 0, crouch: false, lazyReload: Math.random() < 0.25,
  path: null, pathFor: null, pathAt: 0,
});

const rand = (a: number, b: number): number => a + Math.random() * (b - a);
const eye = (p: Player) => p.y + (p.cr ? STANCE.crouch.eye : STANCE.stand.eye);

function canSee(room: Room, from: Player, to: Player, sight = 80): boolean {
  const ox = from.x, oy = eye(from), oz = from.z;
  const tx = to.x, ty = to.y + (to.cr ? 0.8 : 1.2), tz = to.z;
  const dx = tx - ox, dy = ty - oy, dz = tz - oz;
  const dist = Math.hypot(dx, dy, dz);
  if (dist > sight) return false;
  return castMap(room.map, ox, oy, oz, dx / dist, dy / dist, dz / dist, dist) >= dist - 0.4;
}

/** Is (x, z) a free spot to stand on the ground? */
function freeSpot(room: Room, x: number, z: number): boolean {
  const r = PLAYER.r + 0.15, lim = room.map.half - 1.5;
  if (Math.abs(x) > lim || Math.abs(z) > lim) return false;
  for (const b of room.map.boxes) if (b.y0 < 1.7 && b.y1 > 0.1 && x + r > b.x0 && x - r < b.x1 && z + r > b.z0 && z - r < b.z1) return false;
  return true;
}

/** A nearby spot that is hidden from `threat` and reachable in a straight line. */
function findCover(room: Room, p: Player, threat: Player): { x: number; z: number } | null {
  let best: { x: number; z: number; s: number } | null = null;
  const ty = eye(threat);
  for (const rad of [3.5, 6, 9]) {
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2 + rad;
      const x = p.x + Math.cos(a) * rad, z = p.z + Math.sin(a) * rad;
      if (!freeSpot(room, x, z)) continue;
      const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz);
      if (castMap(room.map, p.x, p.y + 0.6, p.z, dx / d, 0, dz / d, d) < d - 0.3) continue; // can't get there directly
      const hx = x - threat.x, hy = 1.0 - ty, hz = z - threat.z, hd = Math.hypot(hx, hy, hz);
      if (castMap(room.map, threat.x, ty, threat.z, hx / hd, hy / hd, hz / hd, hd) >= hd - 0.5) continue; // still visible
      const s = d + (Math.hypot(x - threat.x, z - threat.z) < 8 ? 10 : 0);
      if (!best || s < best.s) best = { x, z, s };
    }
    if (best) break;
  }
  return best;
}

/** Throw pitch that lands a grenade closest to (tx, tz), by simulating the same physics as a real throw. */
function solveThrow(room: Room, p: Player, yaw: number, tx: number, tz: number): { pitch: number; miss: number } {
  let best = { pitch: 0.3, miss: Infinity };
  for (let pitch = -0.15; pitch <= 1.1; pitch += 0.07) {
    const [dx, dy, dz] = lookDir(yaw, pitch + 0.12);
    const g: GrenadeState = { x: p.x + dx * 0.5, y: eye(p) + dy * 0.5 - 0.1, z: p.z + dz * 0.5, vx: dx * GRENADE.speed, vy: dy * GRENADE.speed + 2, vz: dz * GRENADE.speed };
    for (let t = 0; t < GRENADE.fuse / 1000; t += 1 / 30) stepGrenade(g, 1 / 30, room.map);
    const miss = Math.hypot(g.x - tx, g.z - tz);
    if (miss < best.miss) best = { pitch, miss };
  }
  return best;
}

function setWaypoint(brain: BotBrain, x: number, z: number, now: number, room: Room): void {
  const lim = room.map.half - 3;
  brain.wp = { x: clamp(x, -lim, lim), z: clamp(z, -lim, lim) };
  brain.wpAt = now;
}

function pickRoamWaypoint(room: Room, p: Player, brain: BotBrain, now: number): void {
  const lim = room.map.half - 3;
  const want = room.flags.filter((f) => f.owner !== p.team);
  const flag = want.length ? want[Math.floor(Math.random() * want.length)] : undefined;
  if (flag && Math.random() < 0.75) { setWaypoint(brain, flag.x + rand(-2, 2), flag.z + rand(-2, 2), now, room); return; }
  // a rough idea of where the fight is (like a human reading the minimap / kill feed), not an exact position
  let foe: Player | null = null, foeD = Infinity;
  for (const q of room.players.values()) {
    if (q.team === p.team || !q.alive) continue;
    const d = Math.hypot(q.x - p.x, q.z - p.z);
    if (d < foeD) { foe = q; foeD = d; }
  }
  if (foe && Math.random() < 0.55) { setWaypoint(brain, foe.x + rand(-12, 12), foe.z + rand(-12, 12), now, room); return; }
  const sp = room.map.spawns[Math.floor(Math.random() * room.map.spawns.length)];
  if (sp && Math.random() < 0.4) setWaypoint(brain, sp.x, sp.z, now, room);
  else setWaypoint(brain, rand(-lim, lim), rand(-lim, lim), now, room);
}

/** Next point to walk to on the way to `w`: follows an A* route, recomputed when the goal changes (or now and then). */
function followPath(room: Room, p: Player, brain: BotBrain, w: { x: number; z: number }, now: number): { x: number; z: number } {
  if ((brain.pathFor !== w || now - brain.pathAt > 4000) && now - brain.pathAt > 300) {
    brain.path = findPath(room.map, p.x, p.z, w.x, w.z);
    brain.pathFor = w;
    brain.pathAt = now;
  }
  const path = brain.path;
  if (!path || brain.pathFor !== w) return w;
  while (path.length > 1 && Math.hypot((path[0] as { x: number }).x - p.x, (path[0] as { z: number }).z - p.z) < 0.9) path.shift();
  return path[0] ?? w;
}

export function thinkBot(room: Room, p: Player, brain: BotBrain, now: number): void {
  if (!p.alive || room.state !== 'play') return;
  tickWeapon(p, now);
  p.lastActive = now;
  p.using = false;
  const sk = brain.skill;

  // ---- perception: nearest visible enemy
  let best: Player | null = null, bestD = Infinity;
  for (const q of room.players.values()) {
    if (q.team === p.team || !q.alive || now < q.protectUntil) continue;
    const d = Math.hypot(q.x - p.x, q.z - p.z);
    if (d < bestD && canSee(room, p, q, sightFor(sk))) { best = q; bestD = d; }
  }
  if (best !== brain.target) {
    brain.target = best;
    if (best) {
      brain.seenAt = now;
      // human reaction time, and a first aim that is off by a bit (more for weaker bots; sometimes a bad overshoot)
      brain.reaction = rand(200, 420) + (1 - sk) * rand(450, 900);
      const err = rand(0.05, 0.2) * (1.5 - sk) * (Math.random() < 0.2 * (1 - sk) ? 2.5 : 1);
      const a = Math.random() * Math.PI * 2;
      brain.aimErr = [Math.cos(a) * err, Math.sin(a) * err * 0.6];
      brain.burst = 0;
    }
  }
  if (best) brain.last = { x: best.x, z: best.z, t: now, id: best.id };

  // ---- hearing: shots, explosions and sprinting nearby (only when not already fighting)
  if (!best) {
    for (let i = room.noises.length - 1; i >= 0; i--) {
      const n = room.noises[i]!;
      if (n.t <= brain.heardAt || now - n.t > 1500) break;
      if (n.team === p.team) continue;
      const d = Math.hypot(n.x - p.x, n.z - p.z);
      if (d > n.r) continue;
      brain.heardAt = n.t;
      if (brain.mode !== 'cover') {
        const err = d * 0.12;
        setWaypoint(brain, n.x + rand(-err, err), n.z + rand(-err, err), now, room);
        brain.mode = 'investigate';
        brain.then = null;
      }
      break;
    }
    // hit by someone we can't see: look around and move
    if (now - p.lastHurt < 200 && brain.mode !== 'cover') { brain.strafe = (brain.strafe * -1) as 1 | -1; brain.jumpUntil = now + 150; }
  }

  let wantYaw = p.yaw, wantPitch = 0, f = 0, s = 0, jump = false, fire = false, sprint = false, ads = 0 as 0 | 1;
  brain.crouch = false;

  // ---- decide what to do
  const hurt = p.hp < p.maxHp * 0.45;
  const empty = p.mag[p.slot] === 0;
  if (best && (hurt || empty) && now > brain.nextCoverAt && brain.mode !== 'cover') {
    const c = findCover(room, p, best);
    brain.nextCoverAt = now + 4000;
    if (c) { brain.mode = 'cover'; brain.cover = c; brain.coverUntil = now + rand(2500, 4500); }
  }
  if (brain.mode === 'cover' && (now > brain.coverUntil && p.hp > p.maxHp * 0.7 || now > brain.coverUntil + 4000)) { brain.mode = 'roam'; brain.cover = null; }
  if (brain.mode !== 'cover') {
    if (best) brain.mode = 'engage';
    else if (brain.mode === 'engage') {
      // just lost sight: grenade, flank, or push to the last seen spot
      const l = brain.last;
      brain.mode = 'investigate';
      if (l) {
        const dl = Math.hypot(l.x - p.x, l.z - p.z);
        if (sk > 0.3 && p.grenades > 0 && now > brain.nextGrenadeAt && dl > 8 && dl < 30 && Math.random() < 0.2 + sk * 0.4) {
          const yaw = Math.atan2(-(l.x - p.x), -(l.z - p.z));
          const sol = solveThrow(room, p, yaw, l.x, l.z);
          if (sol.miss < 4) { p.yaw = yaw; throwGrenade(room, p, yaw, sol.pitch, now); brain.nextGrenadeAt = now + rand(9000, 15000); }
        }
        if (sk > 0.45 && dl > 10 && Math.random() < 0.3 + sk * 0.3) {
          const nx = (l.z - p.z) / dl, nz = -(l.x - p.x) / dl, side = Math.random() < 0.5 ? 1 : -1;
          setWaypoint(brain, (p.x + l.x) / 2 + nx * side * 12, (p.z + l.z) / 2 + nz * side * 12, now, room);
          brain.then = { x: l.x, z: l.z };
          brain.mode = 'flank';
        } else setWaypoint(brain, l.x, l.z, now, room);
      }
    }
  }

  if (brain.mode === 'engage' && best) {
    const dx = best.x - p.x, dz = best.z - p.z, dy = best.y + (best.cr ? 0.9 : 1.3) - eye(p);
    const k = Math.exp(-TICK * (0.8 + sk * 6));
    brain.aimErr = [brain.aimErr[0] * k, brain.aimErr[1] * k];
    // a tracking wobble that never settles: big for weak bots (most of their shots miss), tiny for sharp ones
    const wob = 0.004 + (1 - sk) ** 2 * 0.06;
    // two out-of-step waves with a random phase per bot: no lucky rhythm where the wobble keeps crossing the target
    const ph = brain.phase;
    wantYaw = Math.atan2(-dx, -dz) + brain.aimErr[0] + wob * (0.65 * Math.sin(now / 370 + ph) + 0.35 * Math.sin(now / 133 + ph * 2.3));
    wantPitch = Math.atan2(dy, Math.hypot(dx, dz)) + brain.aimErr[1] + wob * 0.6 * (0.65 * Math.sin(now / 290 + ph * 1.7) + 0.35 * Math.sin(now / 111 + ph * 0.7));
    // movement while fighting: hold a comfortable range, strafe, crouch for long shots
    const ideal = p.weapon.cat === 'Shotgun' ? 5 : p.weapon.cat === 'SMG' ? 9 : p.weapon.cat === 'Sniper' ? 30 : 16;
    f = bestD > ideal * 1.4 ? 1 : bestD < ideal * 0.5 ? -1 : 0;
    if (now > brain.strafeUntil) { brain.strafe = Math.random() < 0.5 ? 1 : -1; brain.strafeUntil = now + rand(450, 1300); }
    s = brain.strafe;
    if (bestD > 22 && sk > 0.35) { brain.crouch = Math.sin(now / 900 + p.id) > -0.2; if (brain.crouch) { s *= 0.4; f = 0; } }
    if (Math.random() < 0.003) jump = true;
    ads = bestD > 14 ? 1 : 0;
    const ready = now - brain.seenAt > brain.reaction;
    // trigger discipline: bursts at range for automatic weapons, short pauses in between
    if (ready && now > brain.pauseUntil) {
      fire = true;
      if (p.weapon.auto && bestD > 18) {
        brain.burst++;
        if (brain.burst >= 2 + Math.round(sk * 5)) { brain.burst = 0; brain.pauseUntil = now + rand(250, 550) * (1.8 - sk); }
      } else if (sk < 0.5 && Math.random() < (0.5 - sk) * 0.12) brain.pauseUntil = now + rand(150, 400); // hesitates
    }
  } else if (brain.mode === 'cover' && brain.cover) {
    const c = brain.cover, d = Math.hypot(c.x - p.x, c.z - p.z);
    wantYaw = Math.atan2(-(c.x - p.x), -(c.z - p.z));
    if (d > 0.8) { f = 1; sprint = d > 3; } else { brain.crouch = true; if (!p.reloading) startReload(p, now); }
    if (best && d < 0.8) { // cornered: fight back from cover
      const dx = best.x - p.x, dz = best.z - p.z;
      wantYaw = Math.atan2(-dx, -dz) + brain.aimErr[0];
      wantPitch = Math.atan2(best.y + 1.2 - eye(p), Math.hypot(dx, dz));
      fire = now - brain.seenAt > brain.reaction;
      f = 0;
    }
  } else {
    // roam / investigate / flank: walk (or sprint) to the waypoint. In Search & Destroy the objective decides where to go
    // (a fresh sound can still pull a bot away, unless it is planting or defusing).
    const goal = sndBotGoal(room, p, now);
    const curious = brain.mode === 'investigate' && now - brain.heardAt < 5000;
    if (goal && (goal.use || !curious || !brain.wp)) {
      if (!brain.wp || Math.hypot(brain.wp.x - goal.x, brain.wp.z - goal.z) > 1.5) { setWaypoint(brain, goal.x, goal.z, now, room); brain.mode = 'roam'; brain.then = null; }
      brain.wpAt = now;
    }
    const w0 = brain.wp;
    if (!goal && (!w0 || Math.hypot(w0.x - p.x, w0.z - p.z) < 2.5 || now - brain.wpAt > 7000)) {
      if (brain.mode === 'flank' && brain.then && w0 && Math.hypot(w0.x - p.x, w0.z - p.z) < 2.5) { setWaypoint(brain, brain.then.x, brain.then.z, now, room); brain.then = null; brain.mode = 'investigate'; }
      else { brain.mode = 'roam'; brain.then = null; pickRoamWaypoint(room, p, brain, now); }
    }
    // never move without a waypoint (stuck detection clears it; an investigating bot may have none left)
    if (!brain.wp) { brain.mode = 'roam'; brain.then = null; if (goal) setWaypoint(brain, goal.x, goal.z, now, room); else pickRoamWaypoint(room, p, brain, now); }
    const w = brain.wp ?? { x: p.x, z: p.z };
    const atGoal = goal && Math.hypot(goal.x - p.x, goal.z - p.z) < goal.r;
    if (atGoal) {
      // hold position: plant / defuse, or watch the area (crouched, turning slowly)
      p.using = goal.use;
      brain.crouch = !goal.use && sk > 0.3;
      wantYaw = p.yaw + (goal.use ? 0 : 0.6 * TICK * Math.sin(now / 1500 + p.id));
    } else {
      const next = followPath(room, p, brain, w, now);
      wantYaw = Math.atan2(-(next.x - p.x), -(next.z - p.z));
      f = 1;
      sprint = brain.mode !== 'investigate' || Math.hypot(w.x - p.x, w.z - p.z) > 12;
    }
    // no route found: wall ahead? steer around it (or climb it)
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    const routed = !!brain.path && brain.pathFor === w;
    if (!atGoal && !routed && castMap(room.map, p.x, p.y + 0.9, p.z, fx, 0, fz, 2.2) < 2.2) {
      s = brain.strafe; f = 0.6;
      if (now > brain.strafeUntil) { brain.strafe = Math.random() < 0.5 ? 1 : -1; brain.strafeUntil = now + 700; }
      if (castMap(room.map, p.x, p.y + 0.9, p.z, fx, 0, fz, 1.0) < 1.0) jump = true; // mantle low cover
    }
    if (!p.reloading && p.mag[p.slot] < p.weapon.mag * 0.4 && !brain.lazyReload) startReload(p, now);
  }

  // stuck detection → jump (mantles if there is a ledge) and pick a new route
  if (now - brain.stuckAt > 900) {
    if (Math.hypot(p.x - brain.stuckX, p.z - brain.stuckZ) < 0.35 && (f !== 0 || s !== 0) && !brain.crouch) { brain.jumpUntil = now + 300; brain.wp = null; brain.strafe = (brain.strafe * -1) as 1 | -1; }
    brain.stuckX = p.x; brain.stuckZ = p.z; brain.stuckAt = now;
  }
  if (now < brain.jumpUntil) jump = true;
  if (p.st < 0.15) sprint = false;
  if (fire) sprint = false;

  // turn towards the desired heading at a limited rate
  const maxTurn = TURN_RATE * (0.4 + sk * 1.0) * TICK;
  p.yaw = wrapAngle(p.yaw + clamp(wrapAngle(wantYaw - p.yaw), -maxTurn, maxTurn));
  p.pitch = clamp(p.pitch + clamp(wantPitch - p.pitch, -maxTurn, maxTurn), -1.4, 1.4);

  // movement: two 60 Hz steps per 30 Hz tick, same sim as players
  const wasSprinting = p.spr;
  for (let i = 0; i < 2; i++) stepMove(p, { f, s, j: jump && i === 0, yaw: p.yaw, c: brain.crouch, sp: sprint }, room.map);
  if (wasSprinting && !p.spr) p.sprintEnd = now;
  if (p.spr && !isSoft(room.map, p.x, p.z) && Math.floor(now / 400) !== Math.floor((now - 34) / 400)) room.noise(p, now, 14);

  if (fire && (brain.target || brain.mode === 'cover')) {
    const t = brain.target;
    const aimOff = t ? Math.abs(wrapAngle(Math.atan2(-(t.x - p.x), -(t.z - p.z)) - p.yaw)) : 1;
    if (aimOff < 0.12 + (1 - sk) * 0.06) {
      // pull against the recoil pattern: sharp bots control most of it, clumsy ones barely
      const w = p.weapon;
      const [ry, rp] = recoilOffset(w, recoverRecoil(w, p.rn, (now - p.lastShot) / 1000), recoilScale(ads === 1, p.cr));
      const comp = 0.05 + sk * 0.85;
      const shake = (1 - sk) * 0.02;
      // how often a shot is meant to land: easy ~20%, normal ~60%, hard ~90%+. A planned miss goes just past the body
      // (a near miss that still cracks by), so accuracy follows the skill instead of the luck of the wobble.
      let missYaw = 0, missPitch = 0;
      if (t && Math.random() > 0.15 + sk * 0.85) {
        const dist = Math.max(2, Math.hypot(t.x - p.x, t.z - p.z));
        const off = (0.75 + Math.random() * 0.9) / dist, a = Math.random() * Math.PI * 2;
        missYaw = Math.cos(a) * off; missPitch = Math.sin(a) * off * 1.4;
      }
      shoot(room, p, { yaw: p.yaw - ry * comp + rand(-shake, shake) + missYaw, pitch: p.pitch - rp * comp + rand(-shake, shake) + missPitch, ads, d: 40 }, now);
    }
  }
  if (p.mag[p.slot] === 0 && !p.reloading) startReload(p, now);
}
