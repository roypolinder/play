import type { ServerMsg } from '@shared/protocol';
import type { GrenadeState } from '@shared/sim';
import type { TeamId } from '@shared/teams';
import { MAPS, type MapDef, type MapId } from '@shared/maps';
import type { Player } from './Player';

export interface ServerGrenade extends GrenadeState { id: number; owner: number; team: TeamId; born: number }

export class Room {
  readonly players = new Map<number, Player>();
  nextId = 1;
  state: 'play' | 'over' = 'play';
  nextRoundAt = 0;
  score: [number, number] = [0, 0];
  uavUntil: [number, number] = [0, 0];
  grenades: ServerGrenade[] = [];
  nextGrenadeId = 1;
  lastSim = Date.now();

  map: MapDef;
  private mapIndex = 0;

  /** True when the room cycles through several maps. */
  get rotating(): boolean { return this.rotation.length > 1; }

  /** `rotation` is the list of maps this room cycles through, one per round. */
  constructor(readonly name: string, private readonly rotation: MapId[]) {
    this.map = MAPS[rotation[0] as MapId];
  }

  /** Switch to the next map in the rotation (no-op for single-map rooms). */
  advanceMap(): boolean {
    if (this.rotation.length < 2) return false;
    this.mapIndex = (this.mapIndex + 1) % this.rotation.length;
    this.map = MAPS[this.rotation[this.mapIndex] as MapId];
    return true;
  }

  broadcast(msg: ServerMsg, except: Player | null = null): void {
    const raw = JSON.stringify(msg);
    for (const p of this.players.values()) if (p !== except) p.send(raw);
  }

  resetRound(): void {
    this.score = [0, 0];
    this.uavUntil = [0, 0];
    this.grenades = [];
  }
}
