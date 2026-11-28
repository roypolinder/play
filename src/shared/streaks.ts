/** Killstreak rewards. Each class picks up to 3; a streak is earned when your kills-without-dying count reaches `kills`. */
export type StreakId = 'uav' | 'resupply' | 'counteruav' | 'airstrike';
export interface StreakDef {
  id: StreakId;
  name: string;
  desc: string;
  kills: number;
  /** Manual streaks are held until you press the use key; others trigger immediately. */
  manual: boolean;
}

export const STREAKS: Record<StreakId, StreakDef> = {
  uav:        { id: 'uav', name: 'UAV', kills: 3, manual: false, desc: 'Radar sweep: every enemy shows on your minimap for 30 s (arrows at the edge when out of range).' },
  resupply:   { id: 'resupply', name: 'Resupply', kills: 3, manual: false, desc: 'Instantly refills all ammo and grenades.' },
  counteruav: { id: 'counteruav', name: 'Counter-UAV', kills: 4, manual: false, desc: 'Jams the enemy team\'s minimap for 30 s.' },
  airstrike:  { id: 'airstrike', name: 'Airstrike', kills: 5, manual: true, desc: 'Call a bombing run where you aim (press X / the strike button).' },
};
export const STREAK_IDS = Object.keys(STREAKS) as StreakId[];
export const isStreakId = (v: unknown): v is StreakId => typeof v === 'string' && Object.hasOwn(STREAKS, v);
export const MAX_STREAKS = 3;

export const UAV = { ms: 30000 } as const;
export const COUNTER_UAV = { ms: 30000 } as const;
export const AIRSTRIKE = { impacts: 6, spacing: 4.5, delayMs: 1600, gapMs: 280, range: 90 } as const;
