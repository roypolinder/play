/** Ranked rating (Elo) and tiers. */
export const START_MMR = 1000;
export const TIERS = [
  { name: 'Bronze', min: 0, color: '#c58b5a' },
  { name: 'Silver', min: 1000, color: '#c3ccd6' },
  { name: 'Gold', min: 1200, color: '#ffc83d' },
  { name: 'Platinum', min: 1400, color: '#5fe0d0' },
  { name: 'Diamond', min: 1600, color: '#6aa8ff' },
  { name: 'Master', min: 1800, color: '#ff5a8a' },
] as const;

export const tierFor = (mmr: number): (typeof TIERS)[number] => [...TIERS].reverse().find((t) => mmr >= t.min) ?? TIERS[0];

/** Elo change for a team with average rating `mine` against `theirs`. K = 32. */
export function eloDelta(mine: number, theirs: number, won: boolean, k = 32): number {
  const expected = 1 / (1 + 10 ** ((theirs - mine) / 400));
  return Math.round(k * ((won ? 1 : 0) - expected));
}
