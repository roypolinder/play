import { MAP_IDS, isMapChoice, type MapChoice } from './maps';

/** Settings of a custom game. The first player to open a room decides them. */
export interface RoomSettings {
  /** Players per team (1 = 1v1, 2 = 2v2 ...). 0 = open room: anyone can join, starts immediately, no bots. */
  teamSize: number;
  /** Bots fill empty slots (so you can play alone or with a partial party). Without bots the match waits for a full lobby of real players. */
  bots: boolean;
  /** Team score that wins the round. */
  scoreLimit: number;
  /** Listed in the public game browser. */
  isPublic: boolean;
}

export const TEAM_SIZES = [1, 2, 3, 4] as const;
export const SCORE_LIMITS = [10, 20, 30, 50] as const;
export const OPEN_ROOM: RoomSettings = { teamSize: 0, bots: false, scoreLimit: 30, isPublic: true };

export const BOT_NAMES = ['Viper', 'Ghost', 'Rook', 'Nova', 'Blaze', 'Echo', 'Falcon', 'Hex', 'Jinx', 'Kilo', 'Mako', 'Onyx', 'Raven', 'Sable', 'Talon', 'Zero'];

/** Validate untrusted settings; anything missing or odd falls back to the default. */
export function sanitizeSettings(v: unknown, maxPlayers: number, defaultScore: number): RoomSettings {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const ts = Number(o.teamSize);
  const teamSize = (TEAM_SIZES as readonly number[]).includes(ts) && ts * 2 <= maxPlayers ? ts : 0;
  const sl = Number(o.scoreLimit);
  const scoreLimit = (SCORE_LIMITS as readonly number[]).includes(sl) ? sl : defaultScore;
  return { teamSize, bots: teamSize > 0 && o.bots === true, scoreLimit, isPublic: o.isPublic !== false };
}

export { MAP_IDS, isMapChoice };
export type { MapChoice };

/** One line of the public game browser. */
export interface LobbyEntry {
  name: string;
  map: string;
  teamSize: number;
  bots: boolean;
  scoreLimit: number;
  humans: number;
  capacity: number;
  state: 'wait' | 'play' | 'over';
}
