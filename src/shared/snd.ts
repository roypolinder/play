/** Search & Destroy rules shared by server and client. */
import { flagPoints } from './flags';
import type { MapDef, SndDef } from './maps';

export const SND = {
  /** Round time before the bomb is planted. */
  roundMs: 120_000,
  plantS: 3.2,
  defuseS: 6,
  /** Fuse once planted. */
  bombMs: 40_000,
  /** Pause between rounds. */
  postMs: 6000,
  /** Players who join this long into a round wait for the next one. */
  joinGraceMs: 15_000,
  /** How close you must be to the planted bomb to defuse it, and to a dropped bomb to pick it up. */
  useRange: 1.7,
  pickupRange: 1.4,
  /** Detonation: certain death inside `killR`, damage falls off to zero at `radius`. */
  killR: 7,
  radius: 15,
} as const;

/** Rounds needed to win, from the room's score limit setting. */
export const sndRounds = (scoreLimit: number): number => ({ 10: 3, 20: 4, 30: 5, 50: 6 } as Record<number, number>)[scoreLimit] ?? 4;

const cache = new WeakMap<MapDef, SndDef>();
/**
 * Sites and side spawns for a map. Maps built for S&D define them; on the others the two outer Domination points are the
 * bomb sites, defenders start at the spawns closest to them and attackers at the rest.
 */
export function sndDef(map: MapDef): SndDef {
  if (map.snd) return map.snd;
  let d = cache.get(map);
  if (d) return d;
  const pts = flagPoints(map);
  const [a, b] = [pts[1] ?? pts[0]!, pts[2] ?? pts[0]!];
  const sites = [{ name: 'A' as const, x: a.x, z: a.z, r: 3 }, { name: 'B' as const, x: b.x, z: b.z, r: 3 }];
  const near = (s: { x: number; z: number }) => Math.min(...sites.map((q) => Math.hypot(q.x - s.x, q.z - s.z)));
  const sorted = [...map.spawns].sort((p, q) => near(p) - near(q));
  const half = Math.max(1, Math.floor(sorted.length / 2));
  d = { defend: sorted.slice(0, half), attack: sorted.slice(half), sites };
  cache.set(map, d);
  return d;
}
