/** Lag compensation: remember where players were so hitscan can be resolved against what the shooter saw. */
import type { Player } from '../Player';

const HISTORY_MS = 1000;

export function recordHistory(p: Player, now: number): void {
  p.hist.push({ t: now, x: p.x, y: p.y, z: p.z, cr: p.cr, ln: p.ln });
  while (p.hist.length && (p.hist[0] as { t: number }).t < now - HISTORY_MS) p.hist.shift();
}

export function positionAt(p: Player, t: number): { x: number; y: number; z: number; cr: boolean; ln: number } {
  const h = p.hist;
  const last = h[h.length - 1];
  if (!last || t >= last.t) return p;
  const first = h[0] as (typeof h)[number];
  if (t <= first.t) return first;
  for (let i = h.length - 1; i > 0; i--) {
    const a = h[i - 1] as (typeof h)[number];
    if (a.t <= t) {
      const b = h[i] as (typeof h)[number];
      const k = (t - a.t) / (b.t - a.t || 1);
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k, cr: b.cr, ln: b.ln };
    }
  }
  return first;
}
