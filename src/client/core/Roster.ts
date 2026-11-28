import type { BoardRow } from '@shared/protocol';
import type { TeamId } from '@shared/teams';
import type { CosmeticId } from '@shared/cosmetics';
import type { CamoId } from '@shared/weaponxp';

export interface RosterEntry { id: number; name: string; team: TeamId; cos: CosmeticId; camo: CamoId; prestige: number }

/** Who is in the match, plus scores. Updated from `welcome` and `board` messages. */
export class Roster {
  readonly players = new Map<number, RosterEntry>();
  myId = 0;
  myTeam: TeamId = 0;
  score: [number, number] = [0, 0];
  scoreLimit = 30;
  rows: BoardRow[] = [];

  nameOf(id: number): string { return this.players.get(id)?.name ?? '?'; }
  teamOf(id: number): TeamId { return this.players.get(id)?.team ?? 0; }

  reset(): void {
    this.players.clear();
    this.score = [0, 0];
    this.rows = [];
  }

  applyBoard(score: [number, number], rows: BoardRow[]): void {
    this.score = score;
    this.rows = rows;
    const present = new Set<number>();
    for (const [id, name, , , , team, cos, camo, prestige] of rows) { this.players.set(id, { id, name, team, cos: cos ?? 'standard', camo: camo ?? 'none', prestige: prestige ?? 0 }); present.add(id); }
    for (const id of [...this.players.keys()]) if (!present.has(id)) this.players.delete(id);
  }
}
