import type { AccountStore } from '../accounts/store';
import type { AntiCheat } from '../anticheat/AntiCheat';
import type { ServerMsg } from '@shared/protocol';
import type { GrenadeState } from '@shared/sim';
import type { TeamId } from '@shared/teams';
import { MAPS, type MapDef, type MapId } from '@shared/maps';
import type { RoomSettings } from '@shared/lobby';
import { flagPoints } from '@shared/flags';
import type { Player } from './Player';
import { Recorder } from './systems/replay';
import type { ReplayClip } from '@shared/protocol';
import type { SndState } from './systems/snd';

/** Something bots can hear: a shot, an explosion, footsteps. */
export interface Noise { x: number; z: number; t: number; team: number; r: number; id: number }

export interface ServerGrenade extends GrenadeState { id: number; owner: number; team: TeamId; born: number }

export class Room {
  readonly players = new Map<number, Player>();
  nextId = 1;
  /** `wait`: not enough real players yet (no kills count); `play`; `over`: between rounds. */
  state: 'wait' | 'play' | 'over' = 'play';
  nextRoundAt = 0;
  lastWaitMsg = 0;
  /** Domination capture points. `owner` -1 = nobody. */
  flags: { x: number; z: number; owner: number; cap: number; capTeam: number }[] = [];
  lastFlagScore = 0;
  lastFlagMsg = 0;
  score: [number, number] = [0, 0];
  /** Set by the RoomManager; receives XP and stats for logged-in players. */
  accounts: AccountStore | null = null;
  ac: AntiCheat | null = null;
  uavUntil: [number, number] = [0, 0];
  /** Per team: until when its minimap is jammed by an enemy Counter-UAV. */
  jamUntil: [number, number] = [0, 0];
  private scheduled: { at: number; run: () => void }[] = [];
  grenades: ServerGrenade[] = [];
  nextGrenadeId = 1;
  lastSim = Date.now();

  map: MapDef;
  private mapIndex = 0;
  /** Recent positions/shots for kill cams and the play of the game. */
  readonly rec = new Recorder();
  /** Recent sounds (bots react to them). */
  noises: Noise[] = [];
  /** Best highlight of the round so far (pending = waiting for the clip to be cut). */
  potg: { score: number; name: string; title: string; clip: ReplayClip } | null = null;
  potgPending: { score: number; at: number } | null = null;
  /** Search & Destroy round state (null until the first round starts). */
  snd: SndState | null = null;

  /** True when the room cycles through several maps. */
  get rotating(): boolean { return this.rotation.length > 1; }

  /** `rotation` is the list of maps this room cycles through, one per round. */
  constructor(readonly name: string, private readonly rotation: MapId[], readonly settings: RoomSettings, readonly maxPlayers: number) {
    this.map = MAPS[rotation[0] as MapId];
    this.flags = settings.mode === 'dom' ? flagPoints(this.map).map((p) => ({ ...p, owner: -1, cap: 0, capTeam: -1 })) : [];
    this.state = settings.teamSize > 0 && !settings.bots ? 'wait' : 'play';
  }

  /** Total slots: both teams full. */
  get capacity(): number { return this.settings.teamSize > 0 ? Math.min(this.maxPlayers, this.settings.teamSize * 2) : this.maxPlayers; }

  /** Switch to the next map in the rotation (no-op for single-map rooms). */
  advanceMap(): boolean {
    if (this.rotation.length < 2) return false;
    this.mapIndex = (this.mapIndex + 1) % this.rotation.length;
    this.map = MAPS[this.rotation[this.mapIndex] as MapId];
    if (this.settings.mode === 'dom') this.flags = flagPoints(this.map).map((p) => ({ ...p, owner: -1, cap: 0, capTeam: -1 }));
    return true;
  }

  broadcast(msg: ServerMsg, except: Player | null = null): void {
    const raw = JSON.stringify(msg);
    for (const p of this.players.values()) if (p !== except) p.send(raw);
  }

  /** Run `fn` at (server) time `at`. Cleared when the round resets. */
  schedule(at: number, fn: () => void): void { this.scheduled.push({ at, run: fn }); }

  runScheduled(now: number): void {
    if (!this.scheduled.length) return;
    const due = this.scheduled.filter((s) => s.at <= now);
    if (!due.length) return;
    this.scheduled = this.scheduled.filter((s) => s.at > now);
    for (const s of due) s.run();
  }

  /** Remember a sound for the bots (radius in metres). */
  noise(p: { x: number; z: number; team: number; id: number }, now: number, r: number): void {
    this.noises.push({ x: p.x, z: p.z, t: now, team: p.team, r, id: p.id });
    if (this.noises.length > 64) this.noises.splice(0, this.noises.length - 64);
  }

  resetRound(): void {
    this.score = [0, 0];
    this.noises = [];
    this.potg = null;
    this.potgPending = null;
    this.snd = null;
    this.rec.clear();
    this.uavUntil = [0, 0];
    this.jamUntil = [0, 0];
    this.grenades = [];
    this.scheduled = [];
    for (const f of this.flags) { f.owner = -1; f.cap = 0; f.capTeam = -1; }
  }
}
