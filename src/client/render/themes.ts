import type { MapId, Material } from '@shared/maps';

/** How a surface texture is painted. */
export type SurfaceStyle = 'concrete' | 'crate' | 'panel' | 'metal' | 'adobe' | 'sandstone' | 'ice' | 'snow' | 'neon';
export type FloorStyle = 'asphalt' | 'sand' | 'snow' | 'grid';

export interface SurfaceDef {
  style: SurfaceStyle;
  base: string;
  accent: string;
  tile: number; // metres per texture repeat
  roughness: number;
  metalness: number;
  /** Texture also drives emissive (glowing lines). */
  glow?: boolean;
}

/** Visual identity of a map. Pure data: add one entry here for each new map. */
export interface Theme {
  sky: { top: number; bottom: number; sunDir: [number, number, number]; stars: boolean };
  fog: { color: number; near: number; far: number };
  hemi: { sky: number; ground: number; intensity: number };
  sun: { color: number; intensity: number; pos: [number, number, number] };
  floor: { style: FloorStyle; base: string; accent: string };
  surfaces: Record<Material, SurfaceDef>;
  /** Four glowing strips along the arena walls (null = none). */
  strips: [number, number, number, number] | null;
  css: string; // accent shown on the map card
}

export const THEMES: Record<MapId, Theme> = {
  warehouse: {
    sky: { top: 0x2f6fc0, bottom: 0xb7c4d2, sunDir: [0.45, 0.65, 0.35], stars: false },
    fog: { color: 0xb7c4d2, near: 45, far: 170 },
    hemi: { sky: 0xd6e6ff, ground: 0x6a6458, intensity: 1.1 },
    sun: { color: 0xfff0d6, intensity: 2.6, pos: [30, 55, 22] },
    floor: { style: 'asphalt', base: '#6d7269', accent: '#000000' },
    surfaces: {
      wall: { style: 'panel', base: '#5f6b78', accent: '#e7b416', tile: 4, roughness: 0.7, metalness: 0.15 },
      concrete: { style: 'concrete', base: '#8b8e92', accent: '#000000', tile: 3, roughness: 0.95, metalness: 0 },
      crate: { style: 'crate', base: '#a77b4b', accent: '#5a3d20', tile: 2, roughness: 0.85, metalness: 0 },
      metal: { style: 'metal', base: '#48525c', accent: '#d9a517', tile: 3, roughness: 0.45, metalness: 0.5 },
    },
    strips: [0x20e0ff, 0xff3fa4, 0xffb020, 0x60ff70],
    css: '#8fa0b3',
  },
  dustbowl: {
    sky: { top: 0x3b86dc, bottom: 0xf0d7a6, sunDir: [0.3, 0.8, 0.2], stars: false },
    fog: { color: 0xe9d2a4, near: 55, far: 210 },
    hemi: { sky: 0xfff0cf, ground: 0xb08850, intensity: 1.25 },
    sun: { color: 0xffe2a8, intensity: 3.1, pos: [20, 70, 15] },
    floor: { style: 'sand', base: '#cfb27a', accent: '#a88c58' },
    surfaces: {
      wall: { style: 'adobe', base: '#c9a56b', accent: '#9c7a45', tile: 4, roughness: 1, metalness: 0 },
      concrete: { style: 'sandstone', base: '#d9c18f', accent: '#b69b66', tile: 3, roughness: 1, metalness: 0 },
      crate: { style: 'crate', base: '#b58a55', accent: '#6f4f2a', tile: 2, roughness: 0.9, metalness: 0 },
      metal: { style: 'metal', base: '#7d6a58', accent: '#c26a2a', tile: 3, roughness: 0.6, metalness: 0.35 },
    },
    strips: null,
    css: '#e6b25c',
  },
  frostbite: {
    sky: { top: 0x7f9bb8, bottom: 0xe2ebf3, sunDir: [0.2, 0.45, 0.5], stars: false },
    fog: { color: 0xdfe8f0, near: 24, far: 125 },
    hemi: { sky: 0xeaf3ff, ground: 0xb7c6d6, intensity: 1.5 },
    sun: { color: 0xdde8ff, intensity: 1.8, pos: [-20, 40, 30] },
    floor: { style: 'snow', base: '#e8eff5', accent: '#c4d3e0' },
    surfaces: {
      wall: { style: 'ice', base: '#b9d2e6', accent: '#7fa6c6', tile: 4, roughness: 0.25, metalness: 0.1 },
      concrete: { style: 'snow', base: '#e9f0f6', accent: '#b9cad9', tile: 3, roughness: 1, metalness: 0 },
      crate: { style: 'crate', base: '#6e5c47', accent: '#3d3124', tile: 2, roughness: 0.85, metalness: 0 },
      metal: { style: 'metal', base: '#4f6377', accent: '#e8731a', tile: 3, roughness: 0.4, metalness: 0.55 },
    },
    strips: null,
    css: '#9fd0ff',
  },
  neon: {
    sky: { top: 0x03041a, bottom: 0x1a0b3d, sunDir: [0.2, 0.5, -0.8], stars: true },
    fog: { color: 0x0c0a26, near: 18, far: 105 },
    hemi: { sky: 0x4a55b8, ground: 0x14122e, intensity: 1.05 },
    sun: { color: 0x7a86ff, intensity: 0.9, pos: [-25, 50, 20] },
    floor: { style: 'grid', base: '#0b0e1b', accent: '#20e0ff' },
    surfaces: {
      wall: { style: 'neon', base: '#10142b', accent: '#20e0ff', tile: 4, roughness: 0.5, metalness: 0.3, glow: true },
      concrete: { style: 'neon', base: '#171a33', accent: '#ff3fa4', tile: 3, roughness: 0.6, metalness: 0.2, glow: true },
      crate: { style: 'neon', base: '#14122a', accent: '#ffb020', tile: 2, roughness: 0.6, metalness: 0.2, glow: true },
      metal: { style: 'neon', base: '#0e1226', accent: '#60ff70', tile: 3, roughness: 0.4, metalness: 0.5, glow: true },
    },
    strips: [0x20e0ff, 0xff3fa4, 0xffb020, 0x60ff70],
    css: '#ff3fa4',
  },
};
