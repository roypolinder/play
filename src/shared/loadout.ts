import { ATTACHMENTS, isAttachmentId, type AttachmentId } from './attachments';
import { MAX_HP } from './constants';
import { isLethalId, type LethalId } from './equipment';
import { PERK_TIERS, type PerkId } from './perks';
import { MAX_STREAKS, isStreakId, type StreakId } from './streaks';
import { WEAPONS, isWeaponId, type WeaponDef, type WeaponId } from './weapons';
import { isCamoId, type CamoId } from './weaponxp';

export interface Loadout {
  name: string;
  primary: WeaponId;
  att: AttachmentId[];
  secondary: WeaponId;
  lethal: LethalId;
  perks: [PerkId, PerkId, PerkId];
  /** Up to 3 distinct killstreak rewards. */
  streaks: StreakId[];
  /** Camo on the primary weapon. */
  camo: CamoId;
}

export const DEFAULT_CLASSES: Loadout[] = [
  { name: 'Assault',   primary: 'raider',  att: ['reddot', 'foregrip'],   secondary: 'p45',    lethal: 'frag', perks: ['lightweight', 'fasthands', 'ghost'], streaks: ['uav', 'counteruav', 'airstrike'], camo: 'none' },
  { name: 'Rusher', primary: 'hornet',  att: ['extmag', 'suppressor'], secondary: 'magnum', lethal: 'frag', perks: ['lightweight', 'steady', 'tough'], streaks: ['uav', 'resupply', 'airstrike'], camo: 'none' },
  { name: 'Marksman',  primary: 'longbow', att: [],                       secondary: 'p45',    lethal: 'frag', perks: ['flak', 'fasthands', 'ghost'], streaks: ['uav', 'counteruav', 'airstrike'], camo: 'none' },
  { name: 'Heavy',     primary: 'bulldog', att: ['foregrip', 'extmag'],   secondary: 'p45',    lethal: 'frag', perks: ['flak', 'steady', 'tough'], streaks: ['resupply', 'counteruav', 'airstrike'], camo: 'none' },
  { name: 'Breacher',  primary: 'hammer',  att: [],                       secondary: 'magnum', lethal: 'frag', perks: ['lightweight', 'fasthands', 'tough'], streaks: ['uav', 'resupply', 'counteruav'], camo: 'none' },
];

export const cloneLoadout = (l: Loadout): Loadout => ({ ...l, att: [...l.att], perks: [...l.perks] as Loadout['perks'], streaks: [...l.streaks] });

/** Effective weapon stats after attachments and perks. */
export function effectiveStats(id: WeaponId, atts: readonly AttachmentId[], perks: readonly PerkId[]): WeaponDef {
  const s: WeaponDef = { ...WEAPONS[id], falloff: [...WEAPONS[id].falloff] };
  for (const a of atts) if (ATTACHMENTS[a].cats.includes(s.cat)) ATTACHMENTS[a].apply(s);
  if (perks.includes('fasthands')) { s.reload *= 0.75; s.swap *= 0.75; }
  if (perks.includes('steady')) s.hipSpread *= 0.7;
  return s;
}

export const speedMult = (stats: WeaponDef, perks: readonly PerkId[]): number =>
  stats.move * (perks.includes('lightweight') ? 1.08 : 1);
export const maxHpFor = (perks: readonly PerkId[]): number => MAX_HP + (perks.includes('tough') ? 25 : 0);

/** Validate/repair any (possibly hostile) loadout. Always returns a valid loadout. */
export function sanitizeLoadout(input: unknown): Loadout {
  const d = DEFAULT_CLASSES[0] as Loadout;
  if (!input || typeof input !== 'object') return cloneLoadout(d);
  const l = input as Record<string, unknown>;
  const name = typeof l.name === 'string' ? l.name.replace(/[^\p{L}\p{N} _.\-]/gu, '').slice(0, 14) || d.name : d.name;
  const primary = isWeaponId(l.primary) && WEAPONS[l.primary].slot === 'primary' ? l.primary : d.primary;
  const secondary = isWeaponId(l.secondary) && WEAPONS[l.secondary].slot === 'secondary' ? l.secondary : d.secondary;
  const att: AttachmentId[] = [];
  if (Array.isArray(l.att)) {
    for (const a of l.att) {
      if (att.length >= 2) break;
      if (isAttachmentId(a) && !att.includes(a) && ATTACHMENTS[a].cats.includes(WEAPONS[primary].cat)) att.push(a);
    }
  }
  const lethal = isLethalId(l.lethal) ? l.lethal : 'frag';
  const raw = Array.isArray(l.perks) ? l.perks : [];
  const perks = PERK_TIERS.map((tier, i) => (tier.find((p) => p.id === raw[i]) ?? tier[0]).id) as Loadout['perks'];
  const streaks: StreakId[] = [];
  if (Array.isArray(l.streaks)) for (const s of l.streaks) if (streaks.length < MAX_STREAKS && isStreakId(s) && !streaks.includes(s)) streaks.push(s);
  // a class saved before streaks existed has none: fall back to the default set
  if (!Array.isArray(l.streaks)) streaks.push(...d.streaks);
  const camo: CamoId = isCamoId(l.camo) ? l.camo : 'none';
  return { name, primary, att, secondary, lethal, perks, streaks, camo };
}
