/** Deterministic movement, ray and grenade physics. Runs identically on client (prediction) and server. */
import type { MapBox, MapDef, Material } from './maps/types';
import { CROUCH_SPEED, DT, LEAN, PLAYER, STANCE } from './constants';

export interface MoveState {
  x: number; y: number; z: number; vx: number; vy: number; vz: number; og: boolean; spd: number; cr: boolean; ln: number;
  /** Stamina 0..1 (sprinting drains it). */
  st: number;
  /** Sprinting this step. */
  spr: boolean;
  /** Seconds of slide left (0 = not sliding). */
  sld: number;
  /** Crouch was held last step (a slide starts on the press, not while holding). */
  pc: boolean;
  /** Mantle: seconds left, target height, climb speed and the forward direction. */
  mt: number; my: number; mv: number; mx: number; mz: number;
}
export interface MoveCmd {
  f: number; s: number; j: boolean; yaw: number;
  /** crouch held */ c?: boolean;
  /** lean -1 (left) .. 1 (right) */ l?: number;
  /** sprint held */ sp?: boolean;
}
export interface GrenadeState { x: number; y: number; z: number; vx: number; vy: number; vz: number }

const SPEED = 6.2;
const ACC_GROUND = 55;
const ACC_AIR = 10;
const GRAVITY = 24;
const JUMP = 8.6;
const EPS = 1e-4;

/** Tactical movement tuning. */
export const MOVE = {
  /** Sprint speed multiplier (forward only). */
  sprint: 1.42,
  /** Stamina drained per second of sprinting / regained per second otherwise; sprint needs `stamMin` to start. */
  drain: 1 / 6, regen: 1 / 4, stamMin: 0.2,
  /** Slide: duration, speed boost on entry, friction (m/s²). */
  slideTime: 0.85, slideBoost: 1.18, slideFriction: 6.5,
  /** Ledges this high above your feet can be mantled (jump while moving into them). */
  mantleMin: 0.55, mantleMax: 2.45,
} as const;

export const newMoveState = (x = 0, y = 0, z = 0): MoveState => ({
  x, y, z, vx: 0, vy: 0, vz: 0, og: false, spd: 1, cr: false, ln: 0, st: 1, spr: false, sld: 0, pc: false, mt: 0, my: 0, mv: 0, mx: 0, mz: 0,
});

export const heightOf = (crouched: boolean): number => (crouched ? STANCE.crouch.h : STANCE.stand.h);

function overlaps(s: { x: number; y: number; z: number; cr: boolean }, b: MapBox): boolean {
  const r = PLAYER.r;
  return s.x + r > b.x0 && s.x - r < b.x1 && s.y + heightOf(s.cr) > b.y0 && s.y < b.y1 && s.z + r > b.z0 && s.z - r < b.z1;
}

function approach(v: number, target: number, amount: number): number {
  return v < target ? Math.min(v + amount, target) : Math.max(v - amount, target);
}

/** Integrate velocity with axis-separated collision against the map. */
function integrate(s: MoveState, map: MapDef, gravity: boolean): void {
  const r = PLAYER.r;
  if (gravity) s.vy -= GRAVITY * DT;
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

/** A ledge in front of the player that can be climbed: its top height, or -1. */
export function findLedge(s: MoveState, yaw: number, map: MapDef): number {
  const dx = -Math.sin(yaw), dz = -Math.cos(yaw);
  const reach = PLAYER.r + 0.35;
  const px = s.x + dx * reach, pz = s.z + dz * reach;
  const contains = (b: MapBox) => px > b.x0 && px < b.x1 && pz > b.z0 && pz < b.z1;
  let top = -1;
  for (const b of map.boxes) {
    if (!contains(b) || b.y0 > s.y + 1.0 || b.y1 <= s.y + MOVE.mantleMin || b.y1 > s.y + MOVE.mantleMax) continue;
    if (b.y1 > top) top = b.y1;
  }
  if (top < 0) return -1;
  // stacked boxes (a crate on a crate): climb to the top of the stack if it is still within reach
  for (let changed = true; changed;) {
    changed = false;
    for (const b of map.boxes) {
      if (contains(b) && Math.abs(b.y0 - top) < 0.05 && b.y1 > top && b.y1 <= s.y + MOVE.mantleMax) { top = b.y1; changed = true; }
    }
  }
  const lim = map.half - PLAYER.r;
  if (Math.abs(px) > lim || Math.abs(pz) > lim) return -1;
  // room to stand on top, and nothing above our head on the way up
  const onTop = { x: s.x + dx * (PLAYER.r + 0.45), y: top, z: s.z + dz * (PLAYER.r + 0.45), cr: false };
  const column = { x: s.x, z: s.z, cr: false };
  for (const b of map.boxes) {
    if (overlaps(onTop, b)) return -1;
    const r = PLAYER.r;
    if (column.x + r > b.x0 && column.x - r < b.x1 && column.z + r > b.z0 && column.z - r < b.z1 && b.y1 > s.y + 0.01 && b.y0 < top + STANCE.stand.h) return -1;
  }
  return top;
}

function stepMantle(s: MoveState, map: MapDef): void {
  s.mt -= DT;
  if (s.y < s.my - 1e-6) {
    s.y = Math.min(s.my, s.y + s.mv * DT);
    s.vx = s.vz = s.vy = 0;
  } else {
    s.y = s.my;
    s.vx = s.mx * 3.2; s.vz = s.mz * 3.2; s.vy = 0;
    integrate(s, map, false);
    s.y = Math.max(s.y, s.my);
  }
  s.og = false;
  if (s.mt <= 0) { s.mt = 0; s.vx = s.mx * 2; s.vz = s.mz * 2; s.vy = 0; }
}

/** Advance one fixed step (DT). Mutates `s`. */
export function stepMove(s: MoveState, cmd: MoveCmd, map: MapDef): void {
  const crouchHeld = !!cmd.c;
  if (s.mt > 0) { stepMantle(s, map); s.pc = crouchHeld; return; }

  // mantle: jump while moving into a ledge you can climb
  if (cmd.j && cmd.f > 0.3) {
    const top = findLedge(s, cmd.yaw, map);
    if (top > 0) {
      const rise = top - s.y;
      s.mt = 0.24 + rise * 0.11;
      s.my = top;
      s.mv = rise / (s.mt * 0.62);
      s.mx = -Math.sin(cmd.yaw); s.mz = -Math.cos(cmd.yaw);
      s.cr = false; s.spr = false; s.sld = 0; s.ln = 0;
      stepMantle(s, map);
      s.pc = crouchHeld;
      return;
    }
  }

  const sin = Math.sin(cmd.yaw), cos = Math.cos(cmd.yaw);
  const hs = Math.hypot(s.vx, s.vz);

  // slide: press crouch while sprinting on the ground
  if (crouchHeld && !s.pc && s.spr && s.og && hs > SPEED * 0.9 && s.sld <= 0) {
    s.sld = MOVE.slideTime;
    const k = Math.max(hs, SPEED * MOVE.sprint) * MOVE.slideBoost / (hs || 1);
    s.vx *= k; s.vz *= k;
  }
  const sliding = s.sld > 0;

  // stance: crouching is instant; standing up needs headroom
  if (crouchHeld || sliding) s.cr = true;
  else if (s.cr) {
    s.cr = false;
    if (map.boxes.some((b) => overlaps(s, b))) s.cr = true;
  }

  // sprint (forward only, not crouched, needs stamina)
  const wantSprint = !!cmd.sp && cmd.f > 0.5 && !s.cr && !sliding;
  s.spr = wantSprint && (s.spr ? s.st > 0 : s.st > MOVE.stamMin);
  if (s.spr && hs > 1) s.st = Math.max(0, s.st - MOVE.drain * DT);
  else if (!s.spr) s.st = Math.min(1, s.st + MOVE.regen * DT * (sliding ? 0.3 : 1));

  s.ln = s.spr || sliding || cmd.l === undefined ? 0 : cmd.l > 0.5 ? 1 : cmd.l < -0.5 ? -1 : 0;

  if (sliding) {
    // keep the momentum, bleed it off with friction, barely steerable
    const sp = Math.hypot(s.vx, s.vz);
    const ns = Math.max(0, sp - MOVE.slideFriction * DT);
    if (sp > 0) { s.vx *= ns / sp; s.vz *= ns / sp; }
    s.vx += (-sin * cmd.f + cos * cmd.s) * 2 * DT;
    s.vz += (-cos * cmd.f - sin * cmd.s) * 2 * DT;
    s.sld -= DT;
    if (cmd.j && s.og) { // slide-jump: stand up (if there is room) and hop out of it
      s.sld = 0; s.cr = false;
      if (map.boxes.some((b) => overlaps(s, b))) s.cr = true;
    }
    if (s.sld <= 0 || ns < 2.5 || !s.og) s.sld = 0;
  } else {
    let wx = -sin * cmd.f + cos * cmd.s;
    let wz = -cos * cmd.f - sin * cmd.s;
    const len = Math.hypot(wx, wz);
    if (len > 1) { wx /= len; wz /= len; }
    const acc = (s.og ? ACC_GROUND : ACC_AIR) * DT;
    const sp = SPEED * (s.spd || 1) * (s.cr ? CROUCH_SPEED : 1) * (s.spr ? MOVE.sprint : 1);
    s.vx = approach(s.vx, wx * sp, acc);
    s.vz = approach(s.vz, wz * sp, acc);
  }

  if (cmd.j && s.og && !s.cr) { s.vy = JUMP; s.og = false; }
  integrate(s, map, true);
  s.pc = crouchHeld;
}

/** Ray vs AABB (slab test). Returns entry distance (>= 0) or -1. */
export function rayAABB(
  ox: number, oy: number, oz: number, dx: number, dy: number, dz: number,
  x0: number, y0: number, z0: number, x1: number, y1: number, z1: number,
): number {
  return raySlab(ox, oy, oz, dx, dy, dz, x0, y0, z0, x1, y1, z1)?.t0 ?? -1;
}

/** Slab test with entry/exit distances and the axis of the entry face (0 x, 1 y, 2 z; -1 = started inside). */
function raySlab(
  ox: number, oy: number, oz: number, dx: number, dy: number, dz: number,
  x0: number, y0: number, z0: number, x1: number, y1: number, z1: number,
): { t0: number; t1: number; axis: number } | null {
  let tmin = 0, tmax = Infinity, axis = -1;
  const o = [ox, oy, oz], d = [dx, dy, dz], lo = [x0, y0, z0], hi = [x1, y1, z1];
  for (let i = 0; i < 3; i++) {
    const oi = o[i] as number, di = d[i] as number, li = lo[i] as number, hi_ = hi[i] as number;
    if (Math.abs(di) < 1e-9) {
      if (oi < li || oi > hi_) return null;
    } else {
      let t1 = (li - oi) / di, t2 = (hi_ - oi) / di;
      if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
      if (t1 > tmin) { tmin = t1; axis = i; }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return null;
    }
  }
  return { t0: tmin, t1: tmax, axis };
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

export interface RayHit { t: number; n: [number, number, number]; box: MapBox | null }

/** Like castMap, but also returns the surface normal and the box that was hit (null = floor or nothing). */
export function castMapHit(map: MapDef, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number): RayHit {
  let best: RayHit = { t: max, n: [0, 1, 0], box: null };
  for (const b of map.boxes) {
    const h = raySlab(ox, oy, oz, dx, dy, dz, b.x0, b.y0, b.z0, b.x1, b.y1, b.z1);
    if (!h || h.t0 >= best.t) continue;
    const n: [number, number, number] = [0, 0, 0];
    if (h.axis >= 0) n[h.axis] = -Math.sign([dx, dy, dz][h.axis] as number) || 1;
    best = { t: h.t0, n, box: b };
  }
  if (dy < -1e-9) {
    const t = -oy / dy;
    if (t >= 0 && t < best.t) best = { t, n: [0, 1, 0], box: null };
  }
  return best;
}

/** How hard each material is to shoot through (metres of wood per metre of material). */
export const MAT_RESIST: Record<Material, number> = { thin: 0.8, crate: 1, wall: 2.4, concrete: 4, metal: 5 };

export interface Shot {
  /** Where the bullet stopped. */
  t: number;
  /** Damage multiplier left after each piece of cover it went through: applies to targets beyond `at`. */
  layers: { at: number; mult: number }[];
  /** Surfaces the bullet hit or went through (for bullet holes), in order. */
  surfaces: { t: number; n: [number, number, number]; exit: boolean }[];
}

/**
 * A bullet against the map: stops at the first surface unless the cover is thin enough for its penetration power
 * (`pen` metres of wood; see MAT_RESIST). Each piece of cover it passes reduces the damage.
 */
export function traceShot(map: MapDef, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, pen: number): Shot {
  const hits: { t0: number; t1: number; axis: number; b: MapBox }[] = [];
  for (const b of map.boxes) {
    const h = raySlab(ox, oy, oz, dx, dy, dz, b.x0, b.y0, b.z0, b.x1, b.y1, b.z1);
    if (h && h.t0 < max) hits.push({ ...h, b });
  }
  hits.sort((a, b) => a.t0 - b.t0);
  let stop = max;
  if (dy < -1e-9) { const t = -oy / dy; if (t >= 0 && t < stop) stop = t; }
  const layers: Shot['layers'] = [];
  const surfaces: Shot['surfaces'] = [];
  const d = [dx, dy, dz];
  const normal = (axis: number, exit: boolean): [number, number, number] => {
    const n: [number, number, number] = [0, 0, 0];
    if (axis >= 0) n[axis] = (exit ? 1 : -1) * (Math.sign(d[axis] as number) || 1);
    else n[1] = 1;
    return n;
  };
  let left = pen, mult = 1;
  for (const h of hits) {
    if (h.t0 >= stop) break;
    surfaces.push({ t: h.t0, n: normal(h.axis, false), exit: false });
    const eff = (Math.min(h.t1, stop) - h.t0) * MAT_RESIST[h.b.mat];
    if (pen <= 0 || eff > left || h.t1 >= stop) { stop = h.t0; break; }
    left -= eff;
    mult *= Math.max(0.3, 1 - (eff / pen) * 0.7);
    layers.push({ at: h.t1, mult });
    // exit face: the axis where the ray leaves the box
    const p = [ox + dx * h.t1, oy + dy * h.t1, oz + dz * h.t1];
    const lo = [h.b.x0, h.b.y0, h.b.z0], hi = [h.b.x1, h.b.y1, h.b.z1];
    let ax = 0, bestGap = Infinity;
    for (let i = 0; i < 3; i++) {
      const gap = Math.min(Math.abs((p[i] as number) - (lo[i] as number)), Math.abs((p[i] as number) - (hi[i] as number)));
      if (gap < bestGap) { bestGap = gap; ax = i; }
    }
    surfaces.push({ t: h.t1, n: normal(ax, true), exit: true });
  }
  return { t: stop, layers, surfaces };
}

/** Damage multiplier left for a target at distance `t` along a traced shot. */
export function penMultAt(shot: Shot, t: number): number {
  let m = 1;
  for (const l of shot.layers) if (l.at <= t) m = l.mult;
  return m;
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

/** Is there a roof (or other cover) right above this point? Used for indoor acoustics. */
export function isIndoor(map: MapDef, x: number, y: number, z: number): boolean {
  return castMap(map, x, y + 0.2, z, 0, 1, 0, 12) < 11.5;
}

/** Is (x, z) on a sound-dampening surface (footsteps are muffled there)? */
export function isSoft(map: MapDef, x: number, z: number): boolean {
  for (const s of map.zones) if (x >= s.x0 && x <= s.x1 && z >= s.z0 && z <= s.z1) return true;
  return false;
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
