import type { BoardRow } from '@shared/protocol';
import type { TeamId } from '@shared/teams';

export interface RosterEntry { id: number; name: string; team: TeamId }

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
    for (const [id, name, , , , team] of rows) { this.players.set(id, { id, name, team }); present.add(id); }
    for (const id of [...this.players.keys()]) if (!present.has(id)) this.players.delete(id);
  }
}
