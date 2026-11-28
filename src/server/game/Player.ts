import type { ServerMsg } from '@shared/protocol';
import type { MoveState } from '@shared/sim';
import { MAX_HP } from '@shared/constants';
import type { Loadout } from '@shared/loadout';
import type { TeamId } from '@shared/teams';
import type { StreakId } from '@shared/streaks';
import type { WeaponDef } from '@shared/weapons';
import type { Session } from '../net/session';
import { newAcState, type AcState } from '../anticheat/AntiCheat';
import type { Room } from './Room';

export interface HistEntry { t: number; x: number; y: number; z: number; cr: boolean; ln: number }

export class Player implements MoveState {
  // movement (authoritative)
  x = 0; y = 0; z = 0; vx = 0; vy = 0; vz = 0; og = true; spd = 1;
  yaw = 0; pitch = 0;
  /** Stance from the last command: crouched, lean (-1 left .. 1 right). */
  cr = false; ln = 0;

  // life
  hp = MAX_HP; maxHp = MAX_HP; alive = false;
  kills = 0; deaths = 0; streak = 0;
  /** Manual streaks earned and not yet used. */
  ready: StreakId[] = [];
  respawnAt = 0; protectUntil = 0;
  /** Account key when logged in (stats and XP are saved), else null. */
  account: string | null = null;
  isBot = false;
  /** Anti-cheat bookkeeping. */
  ac: AcState = newAcState();
  /** Secret handed out at join: lets the same client take this player back after a dropped connection. */
  readonly rejoin = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  /** Set while the connection is gone and the slot is being held (reconnect grace period). */
  detachedAt = 0;
  rankedSettled = false;
  /** Anti-wallhack: when each other player was last visible to this one (server time). */
  seen = new Map<number, number>();
  lastHurt = 0;
  /** Id of whoever killed this player last (the kill cam needs to see them). */
  killedBy = 0;

  // equipment
  loadout: Loadout;
  pending: Loadout | null = null;
  stats: [WeaponDef, WeaponDef] = [null as unknown as WeaponDef, null as unknown as WeaponDef];
  slot: 0 | 1 = 0;
  mag: [number, number] = [0, 0];
  res: [number, number] = [0, 0];
  grenades = 0;
  reloading = false; reloadEnd = 0;
  nextFire = 0; nextGren = 0;
  bloom = 0; lastShot = 0;

  // network bookkeeping
  /** Last time the player did something (moved, looked, shot...). Used for the AFK kick. */
  lastActive = Date.now();
  lastSeq = 0;
  tokens = 30; lastRefill = Date.now();
  rtt = 100; pingN = 0; pingSent = 0; lastPing = 0; lastChat = 0;
  /** Position history for lag compensation. */
  hist: HistEntry[] = [];

  constructor(
    readonly id: number,
    public session: Session,
    readonly room: Room,
    readonly name: string,
    readonly team: TeamId,
    loadout: Loadout,
  ) {
    this.loadout = loadout;
  }

  get weapon(): WeaponDef { return this.stats[this.slot]; }

  send(msg: ServerMsg | string): void { this.session.send(msg); }
  sendLossy(msg: string): void { this.session.sendLossy(msg); }
}
