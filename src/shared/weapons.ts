/** Weapon definitions. To add a weapon: add its id to WeaponId and an entry to WEAPONS (and a model in client/render/models/guns.ts). */
export type WeaponId = 'raider' | 'warhawk' | 'hornet' | 'stinger' | 'bulldog' | 'hammer' | 'longbow' | 'p45' | 'magnum';
export type WeaponCategory = 'Assault Rifle' | 'SMG' | 'LMG' | 'Shotgun' | 'Sniper' | 'Pistol';
export type WeaponSlot = 'primary' | 'secondary';

/**
 * Fixed, learnable spray pattern (see shared/recoil.ts). Every shot of a burst moves the aim by `kick` radians up,
 * blended with a sideways drift: the first few shots go nearly straight up, then the pattern leans towards `dir` and
 * wobbles a little. The same pattern is applied by the server, so bullets land exactly where the client shows them.
 */
export interface RecoilDef {
  /** Sideways drift as a fraction of the vertical kick, once the burst settles. */
  side: number;
  /** Which side the pattern leans to: 1 = left, -1 = right. */
  dir: 1 | -1;
  /** Sideways wobble (fraction of the kick) on top of the drift. */
  wobble: number;
  /** Phase of the wobble, so every gun has its own shape. */
  phase: number;
  /** How many shots of the pattern recover per second once you stop firing. */
  recover: number;
}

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
  adsSpread: number; // radians (shotguns: pellet spread; other guns are perfectly accurate when aimed and still)
  hipSpread: number; // radians: random cone when firing from the hip
  kick: number; // recoil per shot (radians), see RecoilDef
  recoil: RecoilDef;
  /** Bullet penetration: metres of wood the bullet can go through (other materials count as thicker, see sim.ts). */
  pen: number;
  falloff: [full: number, min: number, minMult: number]; // metres
}

const def = (o: Partial<WeaponDef> & Pick<WeaponDef, 'id' | 'name' | 'cat' | 'slot' | 'dmg' | 'rate' | 'mag' | 'reserve' | 'reload'>): WeaponDef => ({
  head: 1.5, pellets: 1, auto: true, move: 1, zoom: 1.5, swap: 0.4, scope: false, silent: false,
  adsSpread: 0, hipSpread: 0.03, kick: 0.004, pen: 0.5,
  recoil: { side: 0.4, dir: 1, wobble: 0.3, phase: 0, recover: 9 },
  falloff: [30, 70, 0.7], ...o,
});

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  raider:  def({ id: 'raider',  name: 'Raider',  cat: 'Assault Rifle', slot: 'primary', dmg: 28, rate: 0.09,  mag: 30,  reserve: 120, reload: 2.0, hipSpread: 0.035, kick: 0.008, recoil: { side: 0.45, dir: 1, wobble: 0.35, phase: 0.4, recover: 9 }, pen: 0.6, falloff: [35, 80, 0.7],  move: 0.96, zoom: 1.6 }),
  warhawk: def({ id: 'warhawk', name: 'Warhawk', cat: 'Assault Rifle', slot: 'primary', dmg: 38, rate: 0.13,  mag: 24,  reserve: 96,  reload: 2.3, hipSpread: 0.04,  kick: 0.0108,  recoil: { side: 0.6, dir: -1, wobble: 0.25, phase: 1.7, recover: 7 }, pen: 0.7, falloff: [40, 90, 0.75], move: 0.94, zoom: 1.7 }),
  hornet:  def({ id: 'hornet',  name: 'Hornet',  cat: 'SMG',           slot: 'primary', dmg: 21, rate: 0.06,  mag: 32,  reserve: 128, reload: 1.7, hipSpread: 0.028, kick: 0.0061, recoil: { side: 0.35, dir: -1, wobble: 0.6, phase: 2.3, recover: 13 }, pen: 0.3, falloff: [12, 32, 0.5],  move: 1.04, zoom: 1.3, swap: 0.3 }),
  stinger: def({ id: 'stinger', name: 'Stinger', cat: 'SMG',           slot: 'primary', dmg: 25, rate: 0.075, mag: 28,  reserve: 112, reload: 1.8, hipSpread: 0.03,  kick: 0.0068, recoil: { side: 0.5, dir: 1, wobble: 0.45, phase: 0.9, recover: 12 }, pen: 0.35, falloff: [15, 40, 0.5],  move: 1.02, zoom: 1.35, swap: 0.3 }),
  bulldog: def({ id: 'bulldog', name: 'Bulldog', cat: 'LMG',           slot: 'primary', dmg: 27, rate: 0.088, mag: 100, reserve: 200, reload: 5.2, hipSpread: 0.05,  kick: 0.0085, recoil: { side: 0.7, dir: 1, wobble: 0.2, phase: 3.1, recover: 8 }, pen: 1.0, falloff: [35, 80, 0.7],  move: 0.86, zoom: 1.4, swap: 0.6 }),
  hammer:  def({ id: 'hammer',  name: 'Hammer',  cat: 'Shotgun',       slot: 'primary', dmg: 11, pellets: 10, rate: 0.8, mag: 6, reserve: 30, reload: 2.6, auto: false, adsSpread: 0.045, hipSpread: 0.06, kick: 0.03, recoil: { side: 0.15, dir: -1, wobble: 0.1, phase: 0, recover: 4 }, pen: 0.15, falloff: [6, 24, 0.2], move: 0.98, zoom: 1.1, head: 1.4 }),
  longbow: def({ id: 'longbow', name: 'Longbow', cat: 'Sniper',        slot: 'primary', dmg: 92, rate: 1.3,   mag: 5,   reserve: 20,  reload: 2.8, auto: false, hipSpread: 0.07, kick: 0.035, recoil: { side: 0.1, dir: 1, wobble: 0.05, phase: 0, recover: 2 }, pen: 1.2, falloff: [100, 300, 1], move: 0.92, zoom: 4.5, head: 2.0, scope: true, swap: 0.6 }),
  p45:     def({ id: 'p45',     name: 'P-45',    cat: 'Pistol',        slot: 'secondary', dmg: 24, rate: 0.13, mag: 12, reserve: 60, reload: 1.4, auto: false, hipSpread: 0.03, kick: 0.0126, recoil: { side: 0.3, dir: -1, wobble: 0.5, phase: 1.2, recover: 8 }, pen: 0.25, falloff: [15, 40, 0.55], move: 1.03, zoom: 1.3, head: 1.7, swap: 0.25 }),
  magnum:  def({ id: 'magnum',  name: 'Magnum',  cat: 'Pistol',        slot: 'secondary', dmg: 55, rate: 0.5,  mag: 6,  reserve: 30, reload: 2.4, auto: false, hipSpread: 0.03, kick: 0.026, recoil: { side: 0.2, dir: 1, wobble: 0.2, phase: 0.3, recover: 3.5 }, pen: 0.5, falloff: [25, 60, 0.6], move: 1.02, zoom: 1.3, head: 2.0, swap: 0.3 }),
};

export const WEAPON_IDS = Object.keys(WEAPONS) as WeaponId[];
export const isWeaponId = (v: unknown): v is WeaponId => typeof v === 'string' && Object.hasOwn(WEAPONS, v);
