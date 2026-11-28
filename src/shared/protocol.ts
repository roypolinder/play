/** Wire protocol. Both sides import these types, so the compiler keeps client and server in sync. */
import type { Loadout } from './loadout';
import type { MapId } from './maps';
import type { StreakId } from './streaks';
import type { GameMode } from './lobby';
import type { TeamId } from './teams';
import type { WeaponId } from './weapons';

export type Vec3 = [number, number, number];
/** [seq, forward(-1..1, analog), strafe(-1..1, analog), jump(0|1), yaw, pitch, crouch(0|1), lean(-1|0|1)] */
export type CmdTuple = [number, number, number, 0 | 1, number, number, (0 | 1)?, (-1 | 0 | 1)?];
/** [id, x, y, z, yaw, pitch, hp(0=dead), weapon, onGround, protected, team, ghost, silenced, crouched, lean] */
export type PlayerSnap = [number, number, number, number, number, number, number, WeaponId, 0 | 1, 0 | 1, TeamId, 0 | 1, 0 | 1, 0 | 1, -1 | 0 | 1];
/** [id, name, kills, deaths, ping, team] */
export type BoardRow = [number, string, number, number, number, TeamId];

export interface MeState {
  x: number; y: number; z: number; vx: number; vy: number; vz: number; og: 0 | 1;
  crh: 0 | 1; ln: -1 | 0 | 1; hp: number; a: number; rs: number; g: number; rl: 0 | 1; sl: 0 | 1;
  /** ms of UAV left for your team (0 when none or jammed). */
  uav: number;
  /** ms your minimap stays jammed by an enemy Counter-UAV. */
  jam: number;
  /** Current kills-without-dying. */
  sk: number;
  /** Manual streaks you hold, ready to use. */
  rd: StreakId[];
  rtt: number;
}

// ---- client -> server
export type ClientMsg =
  | { t: 'join'; name: string; room: string; loadout?: unknown; map?: unknown; token?: unknown; mode?: unknown; rejoin?: unknown }
  | { t: 'c'; c: CmdTuple[] }
  | { t: 'f'; yaw: number; pitch: number; ads: 0 | 1; d: number }
  | { t: 'r' }
  | { t: 'w'; i: 0 | 1 }
  | { t: 'g'; yaw: number; pitch: number }
  | { t: 'use'; yaw: number; pitch: number }
  | { t: 'loadout'; l: unknown }
  | { t: 'pong'; n: number }
  | { t: 'chat'; m: string };

// ---- server -> client
export type ServerMsg =
  | { t: 'welcome'; id: number; team: TeamId; room: string; map: MapId; killLimit: number; mode: GameMode; flags: { x: number; z: number }[]; teamSize: number; bots: boolean; waiting: boolean; rejoin: string; loadout: Loadout; players: { id: number; name: string; team: TeamId }[] }
  | { t: 'respawn'; x: number; y: number; z: number; yaw: number; mh: number; spd: number; loadout: Loadout }
  | { t: 's'; n: number; ack: number; me: MeState; p: PlayerSnap[] }
  | { t: 'board'; s: [number, number]; p: BoardRow[] }
  | { t: 'shot'; id: number; w: WeaponId; sil: 0 | 1; o: Vec3; e: Vec3[] }
  | { t: 'hit'; d: number; h: 0 | 1; k: 0 | 1 }
  | { t: 'dmg'; a: number; hp: number; d: number }
  | { t: 'kill'; k: number; v: number; w: WeaponId | 'frag' | 'airstrike'; h: 0 | 1 }
  | { t: 'dead'; by: number; ms: number }
  | { t: 'gren'; id: number; by: number; o: Vec3; v: Vec3 }
  | { t: 'boom'; id: number; x: number; y: number; z: number }
  | { t: 'uav'; team: TeamId; by: number; ms: number }
  /** `team` is the team being jammed. */
  /** Your account XP changed (total). */
  | { t: 'prog'; xp: number; gained: number }
  | { t: 'cuav'; team: TeamId; by: number; ms: number }
  /** You earned a streak. `ready`: it is manual and waiting for you to use it. */
  | { t: 'streak'; id: StreakId; ready: boolean }
  /** An airstrike is inbound: target point and the direction of the bombing run. */
  | { t: 'strike'; by: number; team: TeamId; x: number; z: number; dx: number; dz: number; ms: number }
  | { t: 'over'; team: TeamId; ms: number; mvp: string; mvpKills: number }
  /** Ranked result: new rating and the change. */
  | { t: 'rank'; mmr: number; delta: number }
  | { t: 'newround'; map: MapId; flags: { x: number; z: number }[] }
  /** Waiting for a full lobby of real players. */
  | { t: 'wait'; have: number; need: number }
  /** Domination: per flag `[owner (-1 none), capture progress 0..100, team capturing (-1 none)]`. */
  | { t: 'flags'; f: [number, number, number][] }
  | { t: 'ping'; n: number }
  | { t: 'sys'; m: string }
  | { t: 'chat'; id: number; m: string }
  | { t: 'err'; m: string };

export type ServerMsgType = ServerMsg['t'];
export type ServerMsgOf<T extends ServerMsgType> = Extract<ServerMsg, { t: T }>;
