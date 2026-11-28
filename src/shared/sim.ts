/** Deterministic movement, ray and grenade physics. Runs identically on client (prediction) and server. */
import type { MapBox, MapDef } from './maps/types';
import { CROUCH_SPEED, DT, LEAN, PLAYER, STANCE } from './constants';

export interface MoveState { x: number; y: number; z: number; vx: number; vy: number; vz: number; og: boolean; spd: number; cr: boolean; ln: number }
export interface MoveCmd { f: number; s: number; j: boolean; yaw: number; /** crouch held */ c?: boolean; /** lean -1 (left) .. 1 (right) */ l?: number }
export interface GrenadeState { x: number; y: number; z: number; vx: number; vy: number; vz: number }

const SPEED = 6.2;
const ACC_GROUND = 55;
const ACC_AIR = 10;
const GRAVITY = 24;
const JUMP = 8.6;
const EPS = 1e-4;

export const newMoveState = (x = 0, y = 0, z = 0): MoveState => ({ x, y, z, vx: 0, vy: 0, vz: 0, og: false, spd: 1, cr: false, ln: 0 });

export const heightOf = (crouched: boolean): number => (crouched ? STANCE.crouch.h : STANCE.stand.h);

function overlaps(s: MoveState, b: MapBox): boolean {
  const r = PLAYER.r;
  return s.x + r > b.x0 && s.x - r < b.x1 && s.y + heightOf(s.cr) > b.y0 && s.y < b.y1 && s.z + r > b.z0 && s.z - r < b.z1;
}

function approach(v: number, target: number, amount: number): number {
  return v < target ? Math.min(v + amount, target) : Math.max(v - amount, target);
}

/** Advance one fixed step (DT). Mutates `s`. */
export function stepMove(s: MoveState, cmd: MoveCmd, map: MapDef): void {
  // stance: crouching is instant; standing up needs headroom
  if (cmd.c) s.cr = true;
  else if (s.cr) {
    s.cr = false;
    if (map.boxes.some((b) => overlaps(s, b))) s.cr = true;
  }
  s.ln = cmd.l === undefined ? 0 : cmd.l > 0.5 ? 1 : cmd.l < -0.5 ? -1 : 0;
  const sin = Math.sin(cmd.yaw), cos = Math.cos(cmd.yaw);
  let wx = -sin * cmd.f + cos * cmd.s;
  let wz = -cos * cmd.f - sin * cmd.s;
  const len = Math.hypot(wx, wz);
  if (len > 1) { wx /= len; wz /= len; }
  const acc = (s.og ? ACC_GROUND : ACC_AIR) * DT;
  const sp = SPEED * (s.spd || 1) * (s.cr ? CROUCH_SPEED : 1);
  s.vx = approach(s.vx, wx * sp, acc);
  s.vz = approach(s.vz, wz * sp, acc);

  if (cmd.j && s.og && !s.cr) { s.vy = JUMP; s.og = false; }
  s.vy -= GRAVITY * DT;

  const r = PLAYER.r;
  s.x += s.vx * DT;
  for (const b of map.boxes) {
    if (overlaps(s, b)) {
      if (s.vx > 0) s.x = b.x0 - r - EPS; else if (s.vx < 0) s.x = b.x1 + r + EPS;
      s.vx = 0;
    }
  }
  s.z += s.vz * DT;
  for (const b of map.boxes) {
    if (overlaps(s, b)) {
      if (s.vz > 0) s.z = b.z0 - r - EPS; else if (s.vz < 0) s.z = b.z1 + r + EPS;
      s.vz = 0;
    }
  }
  s.y += s.vy * DT;
  s.og = false;
  for (const b of map.boxes) {
    if (overlaps(s, b)) {
      if (s.vy <= 0) { s.y = b.y1; s.og = true; } else { s.y = b.y0 - heightOf(s.cr) - EPS; }
      s.vy = 0;
    }
  }
  if (s.y <= 0) { s.y = 0; s.vy = 0; s.og = true; }
  const lim = map.half - r;
  s.x = Math.max(-lim, Math.min(lim, s.x));
  s.z = Math.max(-lim, Math.min(lim, s.z));
}

/** Ray vs AABB (slab test). Returns entry distance (>= 0) or -1. */
export function rayAABB(
  ox: number, oy: number, oz: number, dx: number, dy: number, dz: number,
  x0: number, y0: number, z0: number, x1: number, y1: number, z1: number,
): number {
  let tmin = 0, tmax = Infinity;
  const o = [ox, oy, oz], d = [dx, dy, dz], lo = [x0, y0, z0], hi = [x1, y1, z1];
  for (let i = 0; i < 3; i++) {
    const oi = o[i] as number, di = d[i] as number, li = lo[i] as number, hi_ = hi[i] as number;
    if (Math.abs(di) < 1e-9) {
      if (oi < li || oi > hi_) return -1;
    } else {
      let t1 = (li - oi) / di, t2 = (hi_ - oi) / di;
      if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return -1;
    }
  }
  return tmin;
}

/** Distance along a ray to the first map hit (walls, boxes, floor), capped at `max`. */
export function castMap(map: MapDef, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number): number {
  let best = max;
  for (const b of map.boxes) {
    const t = rayAABB(ox, oy, oz, dx, dy, dz, b.x0, b.y0, b.z0, b.x1, b.y1, b.z1);
    if (t >= 0 && t < best) best = t;
  }
  if (dy < -1e-9) {
    const t = -oy / dy;
    if (t >= 0 && t < best) best = t;
  }
  return best;
}

/** Where the eye is: stance height, shifted sideways when leaning (never into a wall). */
export function eyePos(s: { x: number; y: number; z: number; cr: boolean; ln: number }, yaw: number, map: MapDef): [number, number, number] {
  const ey = s.y + (s.cr ? STANCE.crouch.eye : STANCE.stand.eye);
  if (!s.ln) return [s.x, ey, s.z];
  const dx = Math.cos(yaw) * s.ln, dz = -Math.sin(yaw) * s.ln;
  const room = castMap(map, s.x, ey, s.z, dx, 0, dz, LEAN.dist + 0.3) - 0.3;
  const off = Math.max(0, Math.min(LEAN.dist, room));
  return [s.x + dx * off, ey - 0.06, s.z + dz * off];
}

export function lookDir(yaw: number, pitch: number): [number, number, number] {
  const cp = Math.cos(pitch);
  return [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
}

/** Grenade physics: a bouncing point. Mutates `g`. */
export function stepGrenade(g: GrenadeState, dt: number, map: MapDef): void {
  const R = 0.12;
  g.vy -= 18 * dt;
  g.x += g.vx * dt; g.y += g.vy * dt; g.z += g.vz * dt;
  for (const b of map.boxes) {
    if (g.x > b.x0 - R && g.x < b.x1 + R && g.y > b.y0 - R && g.y < b.y1 + R && g.z > b.z0 - R && g.z < b.z1 + R) {
      const d = [g.x - (b.x0 - R), b.x1 + R - g.x, g.y - (b.y0 - R), b.y1 + R - g.y, g.z - (b.z0 - R), b.z1 + R - g.z] as number[];
      let mi = 0;
      for (let i = 1; i < 6; i++) if ((d[i] as number) < (d[mi] as number)) mi = i;
      const fr = 0.85, rest = 0.45;
      if (mi === 0) { g.x = b.x0 - R; g.vx = -Math.abs(g.vx) * rest; g.vy *= fr; g.vz *= fr; }
      else if (mi === 1) { g.x = b.x1 + R; g.vx = Math.abs(g.vx) * rest; g.vy *= fr; g.vz *= fr; }
      else if (mi === 2) { g.y = b.y0 - R; g.vy = -Math.abs(g.vy) * rest; g.vx *= fr; g.vz *= fr; }
      else if (mi === 3) { g.y = b.y1 + R; g.vy = Math.abs(g.vy) * rest; if (g.vy < 1) g.vy = 0; g.vx *= 0.8; g.vz *= 0.8; }
      else if (mi === 4) { g.z = b.z0 - R; g.vz = -Math.abs(g.vz) * rest; g.vx *= fr; g.vy *= fr; }
      else { g.z = b.z1 + R; g.vz = Math.abs(g.vz) * rest; g.vx *= fr; g.vy *= fr; }
    }
  }
  if (g.y < R) { g.y = R; g.vy = g.vy < -1 ? -g.vy * 0.4 : 0; g.vx *= 0.8; g.vz *= 0.8; }
  const lim = map.half - R;
  g.x = Math.max(-lim, Math.min(lim, g.x));
  g.z = Math.max(-lim, Math.min(lim, g.z));
}
