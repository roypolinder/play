/**
 * Per-weapon progression: every gun earns its own XP from kills with it. Weapon levels unlock that gun's attachments
 * and camos; challenges (kills, headshots, longshots) unlock the special camos.
 */
import type { AttachmentId } from './attachments';
import type { WeaponId } from './weapons';

export const MAX_WLEVEL = 20;
export const WXP = { kill: 100, headshot: 50, longshot: 50 } as const;

/** Weapon level n needs 120*(n-1)^2 weapon XP (level 2 at 120, 5 at 1920, 10 at 9720, 20 at 43320). */
export const wlevelFor = (xp: number): number => Math.min(MAX_WLEVEL, 1 + Math.floor(Math.sqrt(Math.max(0, xp) / 120)));
export const wxpForLevel = (level: number): number => 120 * (level - 1) ** 2;
export const wlevelProgress = (xp: number): number => {
  const l = wlevelFor(xp);
  if (l >= MAX_WLEVEL) return 1;
  return (xp - wxpForLevel(l)) / (wxpForLevel(l + 1) - wxpForLevel(l));
};

export interface WeaponProgress { xp: number; kills: number; heads: number; longs: number }
export type ProgressMap = Partial<Record<WeaponId, WeaponProgress>>;
export const NO_PROGRESS: WeaponProgress = { xp: 0, kills: 0, heads: 0, longs: 0 };
export const progressOf = (m: ProgressMap | null | undefined, w: WeaponId): WeaponProgress => m?.[w] ?? NO_PROGRESS;

/** Weapon level that unlocks each attachment (on that weapon). */
export const ATTACHMENT_WLEVEL: Record<AttachmentId, number> = { reddot: 1, foregrip: 3, extmag: 5, suppressor: 8, fastmag: 11 };

export type CamoId = 'none' | 'woodland' | 'desert' | 'urban' | 'tiger' | 'digital' | 'crimson' | 'arctic' | 'gold' | 'diamond';
export interface CamoReq { wlevel?: number; kills?: number; heads?: number; longs?: number; prestige?: number }
export interface CamoDef {
  id: CamoId; name: string; req: CamoReq;
  /** Paint: pattern style and its three colours. */
  style: 'solid' | 'blotch' | 'stripes' | 'digital' | 'metal';
  colors: [string, string, string];
}

export const CAMOS: Record<CamoId, CamoDef> = {
  none:     { id: 'none', name: 'Factory', req: {}, style: 'solid', colors: ['#23262b', '#23262b', '#23262b'] },
  woodland: { id: 'woodland', name: 'Woodland', req: { wlevel: 3 }, style: 'blotch', colors: ['#4b5a32', '#2e3a1f', '#7a6a45'] },
  desert:   { id: 'desert', name: 'Desert', req: { wlevel: 6 }, style: 'blotch', colors: ['#c2a66e', '#8f7445', '#e0cfa0'] },
  urban:    { id: 'urban', name: 'Urban', req: { wlevel: 9 }, style: 'digital', colors: ['#6f7378', '#3b3f44', '#a9adb2'] },
  tiger:    { id: 'tiger', name: 'Tiger', req: { wlevel: 12 }, style: 'stripes', colors: ['#d07a1e', '#1b1b1b', '#e9a24a'] },
  digital:  { id: 'digital', name: 'Digital', req: { wlevel: 15 }, style: 'digital', colors: ['#2c4d7a', '#14243d', '#5f8fd1'] },
  crimson:  { id: 'crimson', name: 'Crimson', req: { heads: 40 }, style: 'stripes', colors: ['#7a1420', '#2a0508', '#c42a3a'] },
  arctic:   { id: 'arctic', name: 'Arctic', req: { longs: 25 }, style: 'blotch', colors: ['#dfe8ef', '#9fb3c4', '#ffffff'] },
  gold:     { id: 'gold', name: 'Gold', req: { kills: 150 }, style: 'metal', colors: ['#d4a72c', '#8a6510', '#ffe27a'] },
  diamond:  { id: 'diamond', name: 'Diamond', req: { kills: 300, prestige: 1 }, style: 'metal', colors: ['#9ee7ff', '#4fb6e0', '#ffffff'] },
};
export const CAMO_IDS = Object.keys(CAMOS) as CamoId[];
export const isCamoId = (v: unknown): v is CamoId => typeof v === 'string' && Object.hasOwn(CAMOS, v);

export function camoUnlocked(id: CamoId, p: WeaponProgress, prestige: number): boolean {
  const r = CAMOS[id].req;
  return (r.wlevel ?? 0) <= wlevelFor(p.xp) && (r.kills ?? 0) <= p.kills && (r.heads ?? 0) <= p.heads && (r.longs ?? 0) <= p.longs && (r.prestige ?? 0) <= prestige;
}

/** Human-readable requirement, e.g. "Weapon level 6" or "40 headshots". */
export function camoReqText(id: CamoId): string {
  const r = CAMOS[id].req, parts: string[] = [];
  if (r.wlevel) parts.push(`Weapon level ${r.wlevel}`);
  if (r.kills) parts.push(`${r.kills} kills`);
  if (r.heads) parts.push(`${r.heads} headshots`);
  if (r.longs) parts.push(`${r.longs} longshots`);
  if (r.prestige) parts.push(`Prestige ${r.prestige}`);
  return parts.join(' · ') || 'Unlocked';
}

/** The per-weapon challenges shown in the class editor (each one is a step towards a camo). */
export interface Challenge { name: string; stat: 'kills' | 'heads' | 'longs'; goal: number; reward?: CamoId }
export const CHALLENGES: Challenge[] = [
  { name: 'Get 25 kills', stat: 'kills', goal: 25 },
  { name: 'Get 150 kills', stat: 'kills', goal: 150, reward: 'gold' },
  { name: 'Get 10 headshots', stat: 'heads', goal: 10 },
  { name: 'Get 40 headshots', stat: 'heads', goal: 40, reward: 'crimson' },
  { name: 'Get 25 longshots (30 m+)', stat: 'longs', goal: 25, reward: 'arctic' },
];
