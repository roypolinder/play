/** Level requirements for weapons, attachments, perks and streaks. Level 1 gives a complete starter class. */
import type { AttachmentId } from './attachments';
import type { Loadout } from './loadout';
import type { PerkId } from './perks';
import { PERK_TIERS } from './perks';
import type { StreakId } from './streaks';
import type { WeaponId } from './weapons';
import { WEAPONS } from './weapons';
import { MAX_STREAKS } from './streaks';

export const WEAPON_LEVEL: Record<WeaponId, number> = {
  raider: 1, p45: 1, magnum: 1, hornet: 1, bulldog: 3, warhawk: 5, stinger: 8, hammer: 11, longbow: 14,
};
export const ATTACHMENT_LEVEL: Record<AttachmentId, number> = { reddot: 1, foregrip: 2, extmag: 4, suppressor: 6, fastmag: 9 };
export const STREAK_LEVEL: Record<StreakId, number> = { uav: 1, resupply: 1, counteruav: 5, airstrike: 12 };
/** Perk tiers: the first perk of each tier is free; the second unlocks at these levels. */
export const PERK2_LEVEL = [7, 10, 13] as const;

export const perkLevel = (tier: number, id: PerkId): number => (PERK_TIERS[tier]?.[0]?.id === id ? 1 : (PERK2_LEVEL[tier] ?? 1));

/** Starter items the game falls back to when something is locked. */
export function applyUnlocks(l: Loadout, level: number): Loadout {
  const out: Loadout = { ...l, att: [...l.att], perks: [...l.perks] as Loadout['perks'], streaks: [...l.streaks] };
  if (WEAPON_LEVEL[out.primary] > level) out.primary = 'raider';
  if (WEAPON_LEVEL[out.secondary] > level) out.secondary = 'p45';
  out.att = out.att.filter((a) => ATTACHMENT_LEVEL[a] <= level && (WEAPONS[out.primary].cat === WEAPONS[l.primary].cat));
  out.perks = out.perks.map((p, i) => (perkLevel(i, p) <= level ? p : (PERK_TIERS[i]?.[0]?.id ?? p))) as Loadout['perks'];
  out.streaks = out.streaks.filter((s) => STREAK_LEVEL[s] <= level).slice(0, MAX_STREAKS);
  return out;
}
