import type { ServerMsg } from '@shared/protocol';
import type { GrenadeState } from '@shared/sim';
import type { TeamId } from '@shared/teams';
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

  constructor(readonly name: string) {}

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
