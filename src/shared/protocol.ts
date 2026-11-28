/** Wire protocol. Both sides import these types, so the compiler keeps client and server in sync. */
import type { Loadout } from './loadout';
import type { MapId } from './maps';
import type { StreakId } from './streaks';
import type { GameMode } from './lobby';
import type { TeamId } from './teams';
import type { WeaponId } from './weapons';
import type { HitZone } from './constants';
import type { CosmeticId } from './cosmetics';
import type { CamoId } from './weaponxp';

export type Vec3 = [number, number, number];
/** [seq, forward(-1..1, analog), strafe(-1..1, analog), jump(0|1), yaw, pitch, crouch(0|1), lean(-1|0|1), sprint(0|1)] */
export type CmdTuple = [number, number, number, 0 | 1, number, number, (0 | 1)?, (-1 | 0 | 1)?, (0 | 1)?];
/**
 * [id, x, y, z, yaw, pitch, hp(0=dead), weapon, onGround, protected, team, ghost, silenced, crouched, lean,
 *  sprinting, reloading, sliding, mantling]
 */
export type PlayerSnap = [number, number, number, number, number, number, number, WeaponId, 0 | 1, 0 | 1, TeamId, 0 | 1, 0 | 1, 0 | 1, -1 | 0 | 1, 0 | 1, 0 | 1, 0 | 1, 0 | 1];
/** [id, name, kills, deaths, ping, team, cosmetic, primary camo, prestige] */
export type BoardRow = [number, string, number, number, number, TeamId, CosmeticId, CamoId, number];

export interface MeState {
  x: number; y: number; z: number; vx: number; vy: number; vz: number; og: 0 | 1;
  crh: 0 | 1; ln: -1 | 0 | 1; hp: number; a: number; rs: number; g: number; rl: 0 | 1; sl: 0 | 1;
  /** Movement state the client replays from: stamina, sprinting, slide time, crouch held, mantle (time, y, speed, dir). */
  st: number; spr: 0 | 1; sld: number; pc: 0 | 1; mt: number; my: number; mv: number; mx: number; mz: number;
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

/** One recorded player in a replay frame: [id, x, y, z, yaw, pitch, alive, crouched, lean, weapon, sprinting, reloading] */
export type RecPlayer = [number, number, number, number, number, number, 0 | 1, 0 | 1, -1 | 0 | 1, WeaponId, 0 | 1, 0 | 1];
/** A short server-side recording, played back as a kill cam or play of the game. Times are ms relative to `t0`. */
export interface ReplayClip {
  /** Whose eyes the camera follows. */
  subject: number;
  /** Length in ms. */
  len: number;
  frames: [number, RecPlayer[]][];
  /** [t, shooter id, origin, end points] */
  shots: [number, number, Vec3, Vec3[]][];
  /** [t, killer id, victim id, headshot] */
  kills: [number, number, number, 0 | 1][];
  /** [t, x, y, z] explosions */
  booms: [number, number, number, number][];
  /** Everyone appearing in the clip: [id, name, team, cosmetic, camo] */
  cast: [number, string, TeamId, CosmeticId, CamoId][];
}

/** End-of-match award. */
export interface Award { title: string; name: string; value: string }
/** End-of-match stats row: [id, kills, deaths, accuracy %, damage, headshots, best streak] */
export type EndRow = [number, number, number, number, number, number, number];

/** One line of the server's hit-confirmation log, sent to clients that turned on the debug overlay. */
export interface HitLogEntry {
  /** Weapon, rewind (ms), and the verdict for the closest enemy to the shot. */
  w: WeaponId; rw: number;
  r: 'hit' | 'miss' | 'blocked' | 'protected' | 'none';
  /** Target name, distance (m), zone hit, damage, and by how much it missed (cm, from the hitbox edge). */
  n?: string; d?: number; z?: HitZone; dmg?: number; by?: number;
  /** What stopped the bullet ('wall', 'crate', ...) when blocked. */
  bl?: string;
}

// ---- client -> server
export type ClientMsg =
  | { t: 'join'; name: string; room: string; loadout?: unknown; map?: unknown; token?: unknown; mode?: unknown; rejoin?: unknown; cos?: unknown }
  | { t: 'c'; c: CmdTuple[] }
  | { t: 'f'; yaw: number; pitch: number; ads: 0 | 1; d: number }
  | { t: 'r' }
  | { t: 'w'; i: 0 | 1 }
  | { t: 'g'; yaw: number; pitch: number }
  | { t: 'use'; yaw: number; pitch: number }
  | { t: 'loadout'; l: unknown }
  | { t: 'pong'; n: number }
  | { t: 'chat'; m: string }
  /** Ping marker where you look. */
  | { t: 'mark'; yaw: number; pitch: number }
  /** Holding the use key (plant / defuse in Search & Destroy). */
  | { t: 'act'; on: 0 | 1 }
  /** Report a player (reason: 'cheat' | 'abuse' | 'grief'). */
  | { t: 'report'; id: number; r: 'cheat' | 'abuse' | 'grief' }
  /** Turn the server hit-confirmation log on/off for yourself. */
  | { t: 'dbg'; on: 0 | 1 };

// ---- server -> client
export type ServerMsg =
  | { t: 'welcome'; id: number; team: TeamId; room: string; map: MapId; killLimit: number; mode: GameMode; flags: { x: number; z: number }[]; teamSize: number; bots: boolean; waiting: boolean; rejoin: string; loadout: Loadout; players: { id: number; name: string; team: TeamId }[] }
  | { t: 'respawn'; x: number; y: number; z: number; yaw: number; mh: number; spd: number; loadout: Loadout }
  | { t: 's'; n: number; ack: number; me: MeState; p: PlayerSnap[] }
  | { t: 'board'; s: [number, number]; p: BoardRow[] }
  | { t: 'shot'; id: number; w: WeaponId; sil: 0 | 1; o: Vec3; e: Vec3[] }
  /** You hit someone: damage, headshot, kill, zone. */
  | { t: 'hit'; d: number; h: 0 | 1; k: 0 | 1; z?: HitZone }
  /** You were hit: attacker, hp left, damage, zone. */
  | { t: 'dmg'; a: number; hp: number; d: number; z?: HitZone }
  | { t: 'kill'; k: number; v: number; w: WeaponId | 'frag' | 'airstrike'; h: 0 | 1 }
  | { t: 'dead'; by: number; ms: number }
  | { t: 'gren'; id: number; by: number; o: Vec3; v: Vec3 }
  | { t: 'boom'; id: number; x: number; y: number; z: number }
  | { t: 'uav'; team: TeamId; by: number; ms: number }
  /** Your account XP changed (total). */
  | { t: 'prog'; xp: number; gained: number }
  /** Weapon XP changed: new totals for that weapon. */
  | { t: 'wprog'; w: WeaponId; xp: number; gained: number; kills: number; heads: number; longs: number }
  /** `team` is the team being jammed. */
  | { t: 'cuav'; team: TeamId; by: number; ms: number }
  /** You earned a streak. `ready`: it is manual and waiting for you to use it. */
  | { t: 'streak'; id: StreakId; ready: boolean }
  /** An airstrike is inbound: target point and the direction of the bombing run. */
  | { t: 'strike'; by: number; team: TeamId; x: number; z: number; dx: number; dz: number; ms: number }
  | { t: 'over'; team: TeamId; ms: number; mvp: string; mvpKills: number; awards: Award[]; stats: EndRow[] }
  /** Kill cam: the last seconds before you died, from your killer's point of view. */
  | { t: 'cam'; clip: ReplayClip }
  /** Play of the game, shown between rounds. */
  | { t: 'potg'; name: string; title: string; clip: ReplayClip }
  /** Ranked result: new rating and the change. */
  | { t: 'rank'; mmr: number; delta: number }
  | { t: 'newround'; map: MapId; flags: { x: number; z: number }[] }
  /** Search & Destroy state (per team: defenders don't learn who carries the bomb or where it was dropped). */
  | { t: 'snd'; r: number; atk: TeamId; ph: 'live' | 'post'; left: number; carrier: number; drop: Vec3 | null; bomb: { s: 'A' | 'B'; p: Vec3; left: number } | null; prog: { k: 'plant' | 'defuse'; id: number; v: number } | null; sites: { name: 'A' | 'B'; x: number; z: number; r: number }[] }
  /** A Search & Destroy round ended. */
  | { t: 'sndend'; win: TeamId; why: 'elim' | 'time' | 'bomb' | 'defuse'; score: [number, number] }
  /** Waiting for a full lobby of real players. */
  | { t: 'wait'; have: number; need: number }
  /** Domination: per flag `[owner (-1 none), capture progress 0..100, team capturing (-1 none)]`. */
  | { t: 'flags'; f: [number, number, number][] }
  /** A teammate's ping marker (`e`: the enemy it points at, if any). */
  | { t: 'mark'; by: number; x: number; y: number; z: number; e: number }
  /** Server verdict on one of your shots (only when the debug log is on). */
  | { t: 'hlog'; h: HitLogEntry }
  | { t: 'ping'; n: number }
  | { t: 'sys'; m: string }
  | { t: 'chat'; id: number; m: string }
  | { t: 'err'; m: string };

export type ServerMsgType = ServerMsg['t'];
export type ServerMsgOf<T extends ServerMsgType> = Extract<ServerMsg, { t: T }>;
