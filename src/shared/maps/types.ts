/** Role of a box. Each map's visual theme decides how a role looks (see client/render/themes.ts). */
export type Material = 'crate' | 'wall' | 'concrete' | 'metal' | 'thin';
/** A box that is drawn as a detailed prop instead of a plain block (it still collides as its box). */
export type PropKind = 'barrel' | 'sandbags' | 'jersey' | 'lamp' | 'tires' | 'fence' | 'pallets' | 'furniture';
/**
 * `model`: for 'furniture', the 3D model drawn in the box (client/public/models/furniture/<model>.glb);
 * `face`: which way its front points, in quarter turns (0 = +z, 1 = +x, 2 = -z, 3 = -x).
 */
export interface MapBox { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; mat: Material; prop?: PropKind; rot?: number; model?: string; face?: number }
/** A model drawn without collision (rugs, plants, things on tables). */
export interface Decor { model: string; x: number; y: number; z: number; w: number; d: number; h: number; face: number }
/** Search & Destroy: where each side starts and the two bomb sites. */
export interface SndDef { attack: Spawn[]; defend: Spawn[]; sites: { name: 'A' | 'B'; x: number; z: number; r: number }[] }
export interface Spawn { x: number; z: number; yaw: number }
/** Ground area that muffles footsteps (carpet, deep snow, soft sand). */
export interface SoftZone { x0: number; z0: number; x1: number; z1: number }
/** A lamp: the theme decides its colour. */
export interface MapLight { x: number; y: number; z: number; indoor: boolean }

export type MapId = 'warehouse' | 'dustbowl' | 'frostbite' | 'neon' | 'oldtown';

export interface MapDef {
  id: MapId;
  name: string;
  blurb: string;
  /** The arena spans -half..half on x and z. */
  half: number;
  boxes: MapBox[];
  spawns: Spawn[];
  zones: SoftZone[];
  lights: MapLight[];
  decor: Decor[];
  /** Present on maps that support Search & Destroy. */
  snd?: SndDef;
}
