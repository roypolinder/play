import type { MapId } from './maps';

/** GET /api/room/<name>: what the menu needs to know before joining. */
export interface RoomInfo {
  exists: boolean;
  /** Current map (when the room exists). */
  map?: MapId;
  /** True when the room cycles through all maps (the map cannot be chosen). */
  rotating?: boolean;
  players?: number;
  max: number;
}
