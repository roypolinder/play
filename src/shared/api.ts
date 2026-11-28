import type { MapId } from './maps';
import type { ProgressMap } from './weaponxp';
import type { CosmeticId } from './cosmetics';

/** GET /api/room/<name>: what the menu needs to know before joining. */
export interface RoomInfo {
  exists: boolean;
  /** Current map (when the room exists). */
  map?: MapId;
  /** True when the room cycles through all maps (the map cannot be chosen). */
  rotating?: boolean;
  players?: number;
  max: number;
  teamSize?: number;
  bots?: boolean;
  scoreLimit?: number;
  state?: 'wait' | 'play' | 'over';
}

/** Account data the client may see. */
export interface Profile {
  name: string;
  xp: number;
  level: number;
  kills: number;
  deaths: number;
  wins: number;
  losses: number;
  mmr: number;
  rankedGames: number;
  /** Saved classes (already sanitised), or null if none saved yet. */
  classes: unknown[] | null;
  prestige: number;
  /** Per-weapon XP, kills, headshots and longshots. */
  weapons: ProgressMap;
  /** Selected soldier cosmetic. */
  cosmetic: CosmeticId;
}
export interface AuthResult { token: string; profile: Profile }

export interface LeaderRow { name: string; mmr: number; level: number; xp: number; wins: number; kills: number; rankedGames: number; prestige?: number }
export interface FriendRow { name: string; online: boolean; room: string | null; level: number; mmr: number }
export interface ServerInfo { unlockAll: boolean }
/** One entry of the server / region picker (`url` '' = this server). */
export interface ServerEntry { name: string; region: string; url: string }
