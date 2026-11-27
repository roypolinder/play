import type { WeaponCategory, WeaponDef } from './weapons';

export type AttachmentId = 'reddot' | 'suppressor' | 'extmag' | 'fastmag' | 'foregrip';
export interface AttachmentDef {
  id: AttachmentId;
  name: string;
  desc: string;
  cats: WeaponCategory[];
  apply: (s: WeaponDef) => void;
}

const AUTO_CATS: WeaponCategory[] = ['Assault Rifle', 'SMG', 'LMG', 'Pistol'];

export const ATTACHMENTS: Record<AttachmentId, AttachmentDef> = {
  reddot:     { id: 'reddot', name: 'Red Dot Sight', desc: '+20% zoom, tighter aimed shots', cats: AUTO_CATS,
    apply: (s) => { s.zoom *= 1.2; s.adsSpread *= 0.9; } },
  suppressor: { id: 'suppressor', name: 'Suppressor', desc: 'Quiet shots, no muzzle flash, -15% range', cats: AUTO_CATS,
    apply: (s) => { s.silent = true; s.falloff = [s.falloff[0] * 0.85, s.falloff[1] * 0.85, s.falloff[2]]; } },
  extmag:     { id: 'extmag', name: 'Extended Mags', desc: '+50% magazine, slower reload', cats: AUTO_CATS,
    apply: (s) => { s.mag = Math.round(s.mag * 1.5); s.reload *= 1.1; } },
  fastmag:    { id: 'fastmag', name: 'Fast Mags', desc: '30% faster reload', cats: AUTO_CATS,
    apply: (s) => { s.reload *= 0.7; } },
  foregrip:   { id: 'foregrip', name: 'Foregrip', desc: '-30% recoil and bloom', cats: ['Assault Rifle', 'SMG', 'LMG'],
    apply: (s) => { s.kick *= 0.7; s.bloom *= 0.7; s.hipSpread *= 0.9; } },
};
export const isAttachmentId = (v: unknown): v is AttachmentId => typeof v === 'string' && Object.hasOwn(ATTACHMENTS, v);
