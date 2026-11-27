import { DEFAULT_MAP, MAPS, type MapDef } from '@shared/maps';

/** Holds the map currently being played (or previewed in the menu). Modules read `arena.map` instead of a global. */
export class Arena {
  map: MapDef = MAPS[DEFAULT_MAP];
}
