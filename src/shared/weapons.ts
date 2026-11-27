/** Weapon definitions. To add a weapon: add its id to WeaponId and an entry to WEAPONS (and a model in client/render/models/guns.ts). */
export type WeaponId = 'raider' | 'warhawk' | 'hornet' | 'stinger' | 'bulldog' | 'hammer' | 'longbow' | 'p45' | 'magnum';
export type WeaponCategory = 'Assault Rifle' | 'SMG' | 'LMG' | 'Shotgun' | 'Sniper' | 'Pistol';
export type WeaponSlot = 'primary' | 'secondary';

export interface WeaponDef {
  id: WeaponId;
  name: string;
  cat: WeaponCategory;
  slot: WeaponSlot;
  dmg: number;
  head: number; // headshot multiplier
  pellets: number;
  auto: boolean;
  rate: number; // seconds between shots
  mag: number;
  reserve: number;
  reload: number; // seconds
  swap: number; // seconds to bring the weapon up
  move: number; // movement speed multiplier
  zoom: number; // ADS zoom factor
  scope: boolean; // full-screen scope overlay when aiming
  silent: boolean;
  adsSpread: number; // radians
  hipSpread: number;
  bloom: number; // spread added per consecutive shot
  maxBloom: number;
  bloomDecay: number; // radians per second
  kick: number; // camera pitch kick per shot (radians)
  falloff: [full: number, min: number, minMult: number]; // metres
}

const def = (o: Partial<WeaponDef> & Pick<WeaponDef, 'id' | 'name' | 'cat' | 'slot' | 'dmg' | 'rate' | 'mag' | 'reserve' | 'reload'>): WeaponDef => ({
  head: 1.5, pellets: 1, auto: true, move: 1, zoom: 1.5, swap: 0.4, scope: false, silent: false,
  adsSpread: 0.004, hipSpread: 0.03, bloom: 0.001, maxBloom: 0.02, bloomDecay: 0.05, kick: 0.004,
  falloff: [30, 70, 0.7], ...o,
});

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  raider:  def({ id: 'raider',  name: 'Raider',  cat: 'Assault Rifle', slot: 'primary', dmg: 28, rate: 0.09,  mag: 30,  reserve: 120, reload: 2.0, adsSpread: 0.004,  hipSpread: 0.035, bloom: 0.0012, maxBloom: 0.018, kick: 0.0038, falloff: [35, 80, 0.7],  move: 0.96, zoom: 1.6 }),
  warhawk: def({ id: 'warhawk', name: 'Warhawk', cat: 'Assault Rifle', slot: 'primary', dmg: 38, rate: 0.13,  mag: 24,  reserve: 96,  reload: 2.3, adsSpread: 0.0035, hipSpread: 0.04,  bloom: 0.0025, maxBloom: 0.02,  kick: 0.0055, falloff: [40, 90, 0.75], move: 0.94, zoom: 1.7 }),
  hornet:  def({ id: 'hornet',  name: 'Hornet',  cat: 'SMG',           slot: 'primary', dmg: 21, rate: 0.06,  mag: 32,  reserve: 128, reload: 1.7, adsSpread: 0.006,  hipSpread: 0.028, bloom: 0.0014, maxBloom: 0.02,  kick: 0.003,  falloff: [12, 32, 0.5],  move: 1.04, zoom: 1.3, swap: 0.3 }),
  stinger: def({ id: 'stinger', name: 'Stinger', cat: 'SMG',           slot: 'primary', dmg: 25, rate: 0.075, mag: 28,  reserve: 112, reload: 1.8, adsSpread: 0.005,  hipSpread: 0.03,  bloom: 0.0015, maxBloom: 0.02,  kick: 0.0034, falloff: [15, 40, 0.5],  move: 1.02, zoom: 1.35, swap: 0.3 }),
  bulldog: def({ id: 'bulldog', name: 'Bulldog', cat: 'LMG',           slot: 'primary', dmg: 27, rate: 0.088, mag: 100, reserve: 200, reload: 5.2, adsSpread: 0.006,  hipSpread: 0.05,  bloom: 0.0016, maxBloom: 0.025, kick: 0.0042, falloff: [35, 80, 0.7],  move: 0.86, zoom: 1.4, swap: 0.6 }),
  hammer:  def({ id: 'hammer',  name: 'Hammer',  cat: 'Shotgun',       slot: 'primary', dmg: 11, pellets: 10, rate: 0.8, mag: 6, reserve: 30, reload: 2.6, auto: false, adsSpread: 0.045, hipSpread: 0.06, bloom: 0, maxBloom: 0, kick: 0.03, falloff: [6, 24, 0.2], move: 0.98, zoom: 1.1, head: 1.4 }),
  longbow: def({ id: 'longbow', name: 'Longbow', cat: 'Sniper',        slot: 'primary', dmg: 92, rate: 1.3,   mag: 5,   reserve: 20,  reload: 2.8, auto: false, adsSpread: 0.0012, hipSpread: 0.07, bloom: 0, maxBloom: 0, kick: 0.035, falloff: [100, 300, 1], move: 0.92, zoom: 4.5, head: 2.0, scope: true, swap: 0.6 }),
  p45:     def({ id: 'p45',     name: 'P-45',    cat: 'Pistol',        slot: 'secondary', dmg: 24, rate: 0.13, mag: 12, reserve: 60, reload: 1.4, auto: false, adsSpread: 0.006, hipSpread: 0.03, bloom: 0.004, maxBloom: 0.03, kick: 0.006, falloff: [15, 40, 0.55], move: 1.03, zoom: 1.3, head: 1.7, swap: 0.25 }),
  magnum:  def({ id: 'magnum',  name: 'Magnum',  cat: 'Pistol',        slot: 'secondary', dmg: 55, rate: 0.5,  mag: 6,  reserve: 30, reload: 2.4, auto: false, adsSpread: 0.003, hipSpread: 0.03, bloom: 0, maxBloom: 0, kick: 0.02, falloff: [25, 60, 0.6], move: 1.02, zoom: 1.3, head: 2.0, swap: 0.3 }),
};

export const WEAPON_IDS = Object.keys(WEAPONS) as WeaponId[];
export const isWeaponId = (v: unknown): v is WeaponId => typeof v === 'string' && Object.hasOwn(WEAPONS, v);
