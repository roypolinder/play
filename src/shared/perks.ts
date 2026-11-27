export type PerkId = 'lightweight' | 'flak' | 'fasthands' | 'steady' | 'ghost' | 'tough';
export interface PerkDef { id: PerkId; name: string; desc: string }

/** One pick per tier. */
export const PERK_TIERS: readonly (readonly [PerkDef, PerkDef])[] = [
  [{ id: 'lightweight', name: 'Lightweight', desc: 'Move 8% faster' }, { id: 'flak', name: 'Flak Jacket', desc: 'Explosives deal 60% less damage' }],
  [{ id: 'fasthands', name: 'Fast Hands', desc: 'Reload and weapon swap 25% faster' }, { id: 'steady', name: 'Steady Aim', desc: '30% less hip-fire spread' }],
  [{ id: 'ghost', name: 'Ghost', desc: 'Invisible to enemy UAV' }, { id: 'tough', name: 'Tough Skin', desc: '+25 max health' }],
];
