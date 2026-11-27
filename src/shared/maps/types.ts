/** Role of a box. Each map's visual theme decides how a role looks (see client/render/themes.ts). */
export type Material = 'crate' | 'wall' | 'concrete' | 'metal';
export interface MapBox { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; mat: Material }
export interface Spawn { x: number; z: number; yaw: number }

export type MapId = 'warehouse' | 'dustbowl' | 'frostbite' | 'neon';

export interface MapDef {
  id: MapId;
  name: string;
  blurb: string;
  /** The arena spans -half..half on x and z. */
  half: number;
  boxes: MapBox[];
  spawns: Spawn[];
}
