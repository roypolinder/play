/** Ranked 2v2: Elo changes at the end of a match, and a forfeit penalty for leaving early. */
import { eloDelta } from '@shared/ranks';
import type { Player } from '../Player';
import type { Room } from '../Room';
import { humans } from './bots';

const avg = (xs: number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 1000);

function teamMmr(room: Room, team: number): number {
  return avg(humans(room).filter((p) => p.team === team && p.account).map((p) => room.accounts!.mmrOf(p.account!)));
}

export function settleRanked(room: Room, winTeam: number): void {
  if (!room.settings.ranked || !room.accounts) return;
  const mine = [teamMmr(room, 0), teamMmr(room, 1)];
  for (const p of humans(room)) {
    if (!p.account || p.rankedSettled) continue;
    p.rankedSettled = true;
    const won = p.team === winTeam;
    const delta = eloDelta(mine[p.team] as number, mine[1 - p.team] as number, won);
    const mmr = room.accounts.applyRanked(p.account, delta, won);
    p.send({ t: 'rank', mmr, delta });
  }
}

/** Leaving a ranked match that is still being played counts as a loss. */
export function forfeit(room: Room, p: Player): void {
  if (!room.settings.ranked || !room.accounts || !p.account || p.rankedSettled || room.state !== 'play') return;
  p.rankedSettled = true;
  const mine = [teamMmr(room, 0), teamMmr(room, 1)];
  room.accounts.applyRanked(p.account, eloDelta(mine[p.team] as number, mine[1 - p.team] as number, false), false);
}
