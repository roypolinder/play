/** XP and levels. Level n needs 100*(n-1)^2 total XP (level 2 at 100, 5 at 1600, 20 at 36100). */
export const MAX_LEVEL = 60;
/** At max level you may prestige: level (and level unlocks) reset, weapon progress is kept, you get a badge and prestige rewards. */
export const MAX_PRESTIGE = 10;
export const XP = { kill: 100, headshot: 50, win: 250, played: 50 } as const;

export const levelFor = (xp: number): number => Math.min(MAX_LEVEL, 1 + Math.floor(Math.sqrt(Math.max(0, xp) / 100)));
export const xpForLevel = (level: number): number => 100 * (level - 1) ** 2;
/** Progress through the current level, 0..1. */
export const levelProgress = (xp: number): number => {
  const l = levelFor(xp);
  if (l >= MAX_LEVEL) return 1;
  const a = xpForLevel(l), b = xpForLevel(l + 1);
  return (xp - a) / (b - a);
};
