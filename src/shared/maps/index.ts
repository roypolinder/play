import { buildDustbowl } from './dustbowl';
import { buildFrostbite } from './frostbite';
import { buildNeon } from './neon';
import { buildWarehouse } from './warehouse';
import { buildOldtown } from './oldtown';
import type { MapDef, MapId } from './types';

export type { MapDef, MapId, MapBox, Material, Spawn, Decor, SndDef } from './types';

/** To add a map: write a builder in this folder, add its id to MapId (types.ts), register it here, then add a theme in client/render/themes.ts. */
export const MAPS: Record<MapId, MapDef> = {
  warehouse: buildWarehouse(),
  dustbowl: buildDustbowl(),
  frostbite: buildFrostbite(),
  neon: buildNeon(),
  oldtown: buildOldtown(),
};
export const MAP_IDS = Object.keys(MAPS) as MapId[];
export const DEFAULT_MAP: MapId = 'warehouse';
export const isMapId = (v: unknown): v is MapId => typeof v === 'string' && Object.hasOwn(MAPS, v);

/** Map selection when creating a room: one fixed map, or rotate through all of them each round. */
export type MapChoice = MapId | 'rotate';
export const isMapChoice = (v: unknown): v is MapChoice => v === 'rotate' || isMapId(v);
