export type LethalId = 'frag' | 'none';
export const LETHALS: Record<LethalId, { id: LethalId; name: string; desc: string; count: number }> = {
  frag: { id: 'frag', name: 'Frag Grenade', desc: 'Throw with G. Two per life.', count: 2 },
  none: { id: 'none', name: 'None', desc: 'No lethal equipment', count: 0 },
};
export const isLethalId = (v: unknown): v is LethalId => typeof v === 'string' && Object.hasOwn(LETHALS, v);

export const GRENADE = { fuse: 2500, radius: 7, maxDmg: 140, speed: 15 } as const;
export const UAV = { streak: 3, ms: 30000 } as const;
