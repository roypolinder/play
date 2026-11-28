import { MAP_IDS, isMapChoice, type MapChoice } from './maps';

/** Settings of a custom game. The first player to open a room decides them. */
export type GameMode = 'tdm' | 'dom';
export const GAME_MODES: Record<GameMode, string> = { tdm: 'Team Deathmatch', dom: 'Domination' };

export interface RoomSettings {
  /** Team Deathmatch (kills) or Domination (hold capture points). */
  mode: GameMode;
  /** Players per team (1 = 1v1, 2 = 2v2 ...). 0 = open room: anyone can join, starts immediately, no bots. */
  teamSize: number;
  /** Bots fill empty slots (so you can play alone or with a partial party). Without bots the match waits for a full lobby of real players. */
  bots: boolean;
  /** Team score that wins the round. */
  scoreLimit: number;
  /** Bot difficulty. */
  difficulty: Difficulty;
  /** Listed in the public game browser. */
  isPublic: boolean;
  /** Ranked 2v2: accounts only, no bots, rating changes at the end. */
  ranked: boolean;
}

export type Difficulty = 'easy' | 'normal' | 'hard';
export const DIFFICULTIES: Difficulty[] = ['easy', 'normal', 'hard'];
/** Skill range (0 clumsy .. 1 sharp) for bots of each difficulty. */
export const BOT_SKILL: Record<Difficulty, [number, number]> = { easy: [0.15, 0.3], normal: [0.4, 0.65], hard: [0.75, 0.95] };

export const TEAM_SIZES = [1, 2, 3, 4] as const;
export const SCORE_LIMITS = [10, 20, 30, 50] as const;
export const OPEN_ROOM: RoomSettings = { mode: 'tdm', teamSize: 0, bots: false, scoreLimit: 30, difficulty: 'normal', isPublic: true, ranked: false };

export const BOT_NAMES = ['Viper', 'Ghost', 'Rook', 'Nova', 'Blaze', 'Echo', 'Falcon', 'Hex', 'Jinx', 'Kilo', 'Mako', 'Onyx', 'Raven', 'Sable', 'Talon', 'Zero'];

/** Validate untrusted settings; anything missing or odd falls back to the default. */
export function sanitizeSettings(v: unknown, maxPlayers: number, defaultScore: number): RoomSettings {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const ts = Number(o.teamSize);
  const teamSize = (TEAM_SIZES as readonly number[]).includes(ts) && ts * 2 <= maxPlayers ? ts : 0;
  const sl = Number(o.scoreLimit);
  const scoreLimit = (SCORE_LIMITS as readonly number[]).includes(sl) ? sl : defaultScore;
  const difficulty = DIFFICULTIES.includes(o.difficulty as Difficulty) ? (o.difficulty as Difficulty) : 'normal';
  const mode: GameMode = o.mode === 'dom' ? 'dom' : 'tdm';
  return { mode, teamSize, bots: teamSize > 0 && o.bots === true, scoreLimit, difficulty, isPublic: o.isPublic !== false, ranked: false };
}

export { MAP_IDS, isMapChoice };
export type { MapChoice };

/** One line of the public game browser. */
export interface LobbyEntry {
  name: string;
  map: string;
  mode?: GameMode;
  teamSize: number;
  bots: boolean;
  ranked?: boolean;
  difficulty?: Difficulty;
  scoreLimit: number;
  humans: number;
  capacity: number;
  state: 'wait' | 'play' | 'over';
}
