export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
export const r2 = (n: number): number => Math.round(n * 100) / 100;
export const r4 = (n: number): number => Math.round(n * 10000) / 10000;
export const wrapAngle = (a: number): number => {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
};
export const angleLerp = (a: number, b: number, k: number): number => a + wrapAngle(b - a) * k;
