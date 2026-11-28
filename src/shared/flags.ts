import type { MapDef } from './maps';

export const FLAG_RADIUS = 4.5;
export const FLAG_CAPTURE_S = 5; // one player alone captures in this many seconds; more players are faster
export const DOM_POINT_MS = 1000;  // each owned flag gives its team a point this often
export const DOM_LIMIT_MULT = 4;   // score limit multiplier for domination (points, not kills)
export const FLAG_NAMES = ['A', 'B', 'C'] as const;

export interface FlagPoint { x: number; z: number }

/** Is the square around (x,z) free of anything you'd collide with on the ground? */
function open(map: MapDef, x: number, z: number, r: number): boolean {
  if (Math.abs(x) > map.half - 3 || Math.abs(z) > map.half - 3) return false;
  for (const b of map.boxes) {
    if (b.y1 < 0.3 || b.y0 > 2.2) continue; // can't be walked into
    if (x + r > b.x0 && x - r < b.x1 && z + r > b.z0 && z - r < b.z1) return false;
  }
  return true;
}

/** Three capture points: one in the middle, one on each side, all on open ground. Deterministic per map. */
export function flagPoints(map: MapDef): FlagPoint[] {
  const spots: FlagPoint[] = [];
  for (let x = -map.half; x <= map.half; x += 1) for (let z = -map.half; z <= map.half; z += 1) if (open(map, x, z, FLAG_RADIUS * 0.6)) spots.push({ x, z });
  const nearest = (tx: number, tz: number, avoid: FlagPoint[] = []): FlagPoint => {
    let best = spots[0] as FlagPoint, bd = Infinity;
    for (const s of spots) {
      if (avoid.some((a) => Math.hypot(a.x - s.x, a.z - s.z) < map.half * 0.45)) continue;
      const d = Math.hypot(s.x - tx, s.z - tz);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  };
  const mid = nearest(0, 0);
  const a = nearest(-map.half * 0.6, 0, [mid]);
  const c = nearest(map.half * 0.6, 0, [mid, a]);
  return [a, mid, c];
}
