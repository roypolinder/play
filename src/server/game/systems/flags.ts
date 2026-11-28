import { sndRounds } from '@shared/snd';
/** Domination: capture points, held-point scoring, and the win target for each mode. */
import { DOM_LIMIT_MULT, DOM_POINT_MS, FLAG_CAPTURE_S, FLAG_RADIUS } from '@shared/flags';
import type { RoomSettings } from '@shared/lobby';
import type { Room } from '../Room';

/** Team score needed to win the round. */
export const scoreTarget = (s: RoomSettings): number => (s.mode === 'dom' ? s.scoreLimit * DOM_LIMIT_MULT : s.mode === 'snd' ? sndRounds(s.scoreLimit) : s.scoreLimit);

export function tickFlags(room: Room, now: number): void {
  if (room.settings.mode !== 'dom' || room.state !== 'play') return;
  const dt = 1 / 30;
  for (const f of room.flags) {
    const near = [0, 0];
    for (const p of room.players.values()) {
      if (p.alive && Math.hypot(p.x - f.x, p.z - f.z) <= FLAG_RADIUS && Math.abs(p.y - 0) < 4) near[p.team] = (near[p.team] as number) + 1;
    }
    const sole = near[0] && !near[1] ? 0 : near[1] && !near[0] ? 1 : -1;
    if (sole >= 0 && f.owner !== sole) {
      if (f.capTeam !== sole) { f.capTeam = sole; f.cap = 0; }
      f.cap += (100 / FLAG_CAPTURE_S) * dt * Math.min(2, 0.6 + 0.4 * (near[sole] as number)); // more players capture a little faster
      if (f.cap >= 100) { f.owner = sole; f.cap = 0; f.capTeam = -1; }
    } else if (near[0] === 0 && near[1] === 0) {
      f.cap = Math.max(0, f.cap - 30 * dt); // an abandoned capture slowly drains
      if (f.cap === 0) f.capTeam = -1;
    }
  }
  if (now - room.lastFlagScore >= DOM_POINT_MS) {
    room.lastFlagScore = now;
    for (const f of room.flags) if (f.owner >= 0) room.score[f.owner as 0 | 1]++;
  }
  if (now - room.lastFlagMsg >= 250) {
    room.lastFlagMsg = now;
    room.broadcast({ t: 'flags', f: room.flags.map((f): [number, number, number] => [f.owner, Math.round(f.cap), f.capTeam]) });
  }
}
