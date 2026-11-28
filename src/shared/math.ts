export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
export const r2 = (n: number): number => Math.round(n * 100) / 100;
export const r4 = (n: number): number => Math.round(n * 10000) / 10000;
/** O(1) wrap into [-PI, PI]; safe for huge or non-finite input. */
export const wrapAngle = (a: number): number => (Number.isFinite(a) ? a - 2 * Math.PI * Math.round(a / (2 * Math.PI)) : 0);
export const angleLerp = (a: number, b: number, k: number): number => a + wrapAngle(b - a) * k;
