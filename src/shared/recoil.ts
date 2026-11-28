/**
 * Deterministic recoil. Client and server run exactly this code, so a spray lands where the client draws it.
 *
 * A burst has a (fractional) shot index `n`: every shot adds 1, and while you are not firing it recovers at
 * `recoil.recover` shots per second. Shot `n` leaves the barrel at `view + recoilOffset(w, n)`, and the client
 * draws the camera at the same offset, so the crosshair always shows where the next bullet goes. Pull the mouse
 * against the pattern to keep the spray on target.
 */
import type { WeaponDef } from './weapons';

/** Aiming down sights and crouching both tame the pattern. */
export const RECOIL_ADS = 0.75;
export const RECOIL_CROUCH = 0.85;
/** Beyond this many shots the pattern no longer climbs (it keeps wobbling sideways). */
const MAX_STEPS = 60;

/** Aim change caused by shot `i` of a burst: [yaw, pitch] in radians (positive yaw = left, positive pitch = up). */
export function recoilStep(w: WeaponDef, i: number): [number, number] {
  const r = w.recoil;
  const up = w.kick * (i < 3 ? 1.15 : i < 10 ? 0.85 : i < MAX_STEPS ? 0.4 : 0);
  const lean = i < 3 ? 0.1 : i < 7 ? 0.55 : 1;
  const side = w.kick * (r.side * lean * r.dir + r.wobble * Math.sin(i * 0.85 + r.phase) * (i < 3 ? 0.3 : 1));
  return [side, up];
}

/** Total aim offset at (fractional) burst position `n`. `n = 0` (first shot, or fully recovered) is exactly 0. */
export function recoilOffset(w: WeaponDef, n: number, scale = 1): [number, number] {
  if (!(n > 0)) return [0, 0];
  const whole = Math.floor(Math.min(n, 200));
  let yaw = 0, pitch = 0;
  for (let i = 0; i < whole; i++) { const [y, p] = recoilStep(w, i); yaw += y; pitch += p; }
  const frac = Math.min(n, 200) - whole;
  if (frac > 0) { const [y, p] = recoilStep(w, whole); yaw += y * frac; pitch += p * frac; }
  return [yaw * scale, pitch * scale];
}

/** Recover the burst position over `seconds` of not firing. */
export const recoverRecoil = (w: WeaponDef, n: number, seconds: number): number => Math.max(0, n - Math.max(0, seconds) * w.recoil.recover);

export const recoilScale = (ads: boolean, crouched: boolean): number => (ads ? RECOIL_ADS : 1) * (crouched ? RECOIL_CROUCH : 1);

/**
 * Pellet directions for shotguns: a fixed ring pattern (no randomness), so the spread is learnable too.
 * Returns [yaw, pitch] offsets in units of the spread radius.
 */
export function pelletPattern(count: number): [number, number][] {
  const out: [number, number][] = [[0, 0]];
  const inner = Math.min(count - 1, Math.max(0, Math.round((count - 1) / 3)));
  for (let i = 0; i < inner; i++) { const a = (i / inner) * Math.PI * 2 + 0.3; out.push([Math.cos(a) * 0.45, Math.sin(a) * 0.45]); }
  const outer = count - 1 - inner;
  for (let i = 0; i < outer; i++) { const a = (i / outer) * Math.PI * 2; out.push([Math.cos(a), Math.sin(a) * 0.8]); }
  return out.slice(0, count);
}

/** Extra random cone (radians) for hip fire, moving and jumping. Aimed, standing shots have none. */
export function inaccuracy(w: WeaponDef, o: { ads: boolean; speed: number; onGround: boolean; sliding: boolean; crouched: boolean }): number {
  let s = o.ads ? 0 : w.hipSpread * (o.crouched ? 0.8 : 1);
  s += Math.min(o.speed, 7) * (o.ads ? 0.0006 : 0.0012);
  if (!o.onGround) s += 0.012;
  if (o.sliding) s += 0.01;
  return s;
}
