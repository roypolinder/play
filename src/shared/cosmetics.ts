/** Soldier cosmetics (headgear and face). Unlocked by account level or prestige; purely visual. */
export type CosmeticId = 'standard' | 'cap' | 'beanie' | 'balaclava' | 'boonie' | 'heavy' | 'elite';
export interface CosmeticDef { id: CosmeticId; name: string; desc: string; level: number; prestige: number }

export const COSMETICS: Record<CosmeticId, CosmeticDef> = {
  standard:  { id: 'standard', name: 'Combat Helmet', desc: 'Standard issue helmet and goggles.', level: 1, prestige: 0 },
  cap:       { id: 'cap', name: 'Field Cap', desc: 'Backwards cap and headset.', level: 4, prestige: 0 },
  beanie:    { id: 'beanie', name: 'Beanie', desc: 'Knitted cap, for cold nights.', level: 8, prestige: 0 },
  balaclava: { id: 'balaclava', name: 'Balaclava', desc: 'Face covered, eyes only.', level: 15, prestige: 0 },
  boonie:    { id: 'boonie', name: 'Boonie Hat', desc: 'Wide brim and face paint.', level: 22, prestige: 0 },
  heavy:     { id: 'heavy', name: 'Heavy Visor', desc: 'Armoured helmet with a face shield.', level: 35, prestige: 0 },
  elite:     { id: 'elite', name: 'Elite Operator', desc: 'Gold-trimmed helmet. Prestige only.', level: 1, prestige: 1 },
};
export const COSMETIC_IDS = Object.keys(COSMETICS) as CosmeticId[];
export const isCosmeticId = (v: unknown): v is CosmeticId => typeof v === 'string' && Object.hasOwn(COSMETICS, v);
export const cosmeticUnlocked = (id: CosmeticId, level: number, prestige: number): boolean =>
  prestige >= COSMETICS[id].prestige && (prestige > 0 || level >= COSMETICS[id].level);
