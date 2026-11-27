// Deterministic player movement + ray helpers, shared by client prediction and server.
import { boxes, HALF } from './map.js';

export const DT = 1 / 60;
export const PLAYER = { r: 0.4, h: 1.8, eye: 1.62 };
const SPEED = 6.2;
const ACC_GROUND = 55;
const ACC_AIR = 10;
const GRAVITY = 24;
const JUMP = 8.6;
const EPS = 1e-4;

export function newState(x = 0, y = 0, z = 0) {
  return { x, y, z, vx: 0, vy: 0, vz: 0, og: false };
}

function overlaps(s, b) {
  const r = PLAYER.r;
  return s.x + r > b.x0 && s.x - r < b.x1 &&
         s.y + PLAYER.h > b.y0 && s.y < b.y1 &&
         s.z + r > b.z0 && s.z - r < b.z1;
}

function approach(v, target, amount) {
  if (v < target) return Math.min(v + amount, target);
  return Math.max(v - amount, target);
}

// cmd: { f: -1..1, s: -1..1, j: bool, yaw: number }
export function step(s, cmd) {
  const sin = Math.sin(cmd.yaw), cos = Math.cos(cmd.yaw);
  let wx = -sin * cmd.f + cos * cmd.s;
  let wz = -cos * cmd.f - sin * cmd.s;
  const len = Math.hypot(wx, wz);
  if (len > 1) { wx /= len; wz /= len; }
  const acc = (s.og ? ACC_GROUND : ACC_AIR) * DT;
  s.vx = approach(s.vx, wx * SPEED, acc);
  s.vz = approach(s.vz, wz * SPEED, acc);

  if (cmd.j && s.og) { s.vy = JUMP; s.og = false; }
  s.vy -= GRAVITY * DT;

  const r = PLAYER.r;
  // X
  s.x += s.vx * DT;
  for (const b of boxes) {
    if (overlaps(s, b)) {
      if (s.vx > 0) s.x = b.x0 - r - EPS; else if (s.vx < 0) s.x = b.x1 + r + EPS;
      s.vx = 0;
    }
  }
  // Z
  s.z += s.vz * DT;
  for (const b of boxes) {
    if (overlaps(s, b)) {
      if (s.vz > 0) s.z = b.z0 - r - EPS; else if (s.vz < 0) s.z = b.z1 + r + EPS;
      s.vz = 0;
    }
  }
  // Y
  s.y += s.vy * DT;
  s.og = false;
  for (const b of boxes) {
    if (overlaps(s, b)) {
      if (s.vy <= 0) { s.y = b.y1; s.og = true; } else { s.y = b.y0 - PLAYER.h - EPS; }
      s.vy = 0;
    }
  }
  if (s.y <= 0) { s.y = 0; s.vy = 0; s.og = true; }
  const lim = HALF - r;
  s.x = Math.max(-lim, Math.min(lim, s.x));
  s.z = Math.max(-lim, Math.min(lim, s.z));
}

// Ray vs AABB (slab). Returns entry distance (>= 0) or -1.
export function rayAABB(ox, oy, oz, dx, dy, dz, x0, y0, z0, x1, y1, z1) {
  let tmin = 0, tmax = Infinity;
  const o = [ox, oy, oz], d = [dx, dy, dz], lo = [x0, y0, z0], hi = [x1, y1, z1];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      if (o[i] < lo[i] || o[i] > hi[i]) return -1;
    } else {
      let t1 = (lo[i] - o[i]) / d[i], t2 = (hi[i] - o[i]) / d[i];
      if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return -1;
    }
  }
  return tmin;
}

// Distance along the ray to the first map hit (walls, boxes, floor), capped at max.
export function castMap(ox, oy, oz, dx, dy, dz, max) {
  let best = max;
  for (const b of boxes) {
    const t = rayAABB(ox, oy, oz, dx, dy, dz, b.x0, b.y0, b.z0, b.x1, b.y1, b.z1);
    if (t >= 0 && t < best) best = t;
  }
  if (dy < -1e-9) {
    const t = -oy / dy;
    if (t >= 0 && t < best) best = t;
  }
  return best;
}

export function lookDir(yaw, pitch) {
  const cp = Math.cos(pitch);
  return [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
}

// Hitboxes relative to feet position
export const HIT = { bodyHW: 0.35, bodyH: 1.45, headHW: 0.22, headTop: 1.8 };
