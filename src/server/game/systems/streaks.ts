/** Killstreak rewards: awarding on kills, and executing them (UAV, Counter-UAV, Resupply, Airstrike). */
import { PLAYER } from '@shared/constants';
import { LETHALS } from '@shared/equipment';
import { r2 } from '@shared/math';
import { castMap, lookDir } from '@shared/sim';
import { AIRSTRIKE, COUNTER_UAV, STREAKS, UAV, type StreakId } from '@shared/streaks';
import type { TeamId } from '@shared/teams';
import type { Player } from '../Player';
import type { Room } from '../Room';
import { detonate } from './grenades';

const otherTeam = (t: TeamId): TeamId => (t === 0 ? 1 : 0);

/** Called after every kill: hand out any selected streak whose kill requirement was just reached. */
export function awardStreaks(room: Room, p: Player, now: number): void {
  for (const id of p.loadout.streaks) {
    if (STREAKS[id].kills !== p.streak) continue;
    activate(room, p, id, now);
  }
}

function activate(room: Room, p: Player, id: StreakId, now: number): void {
  switch (id) {
    case 'uav':
      room.uavUntil[p.team] = now + UAV.ms;
      room.broadcast({ t: 'uav', team: p.team, by: p.id, ms: UAV.ms });
      break;
    case 'counteruav': {
      const enemy = otherTeam(p.team);
      room.jamUntil[enemy] = now + COUNTER_UAV.ms;
      room.broadcast({ t: 'cuav', team: enemy, by: p.id, ms: COUNTER_UAV.ms });
      break;
    }
    case 'resupply':
      p.mag = [p.stats[0].mag, p.stats[1].mag];
      p.res = [p.stats[0].reserve, p.stats[1].reserve];
      p.grenades = LETHALS[p.loadout.lethal].count;
      p.reloading = false;
      p.send({ t: 'streak', id, ready: false });
      break;
    case 'airstrike':
      p.ready.push(id);
      p.send({ t: 'streak', id, ready: true });
      break;
  }
}

/** The player pressed "use streak": fire a held manual streak (currently only the airstrike). */
export function useStreak(room: Room, p: Player, yaw: number, pitch: number, now: number): void {
  if (!p.alive || room.state !== 'play') return;
  const i = p.ready.indexOf('airstrike');
  if (i < 0 || !Number.isFinite(yaw) || !Number.isFinite(pitch)) return;
  p.ready.splice(i, 1);

  // target = where the player is looking (floor or wall hit), clamped to the arena
  const [dx, dy, dz] = lookDir(yaw, Math.max(-1.4, Math.min(1.4, pitch)));
  const ex = p.x, ey = p.y + PLAYER.eye, ez = p.z;
  const t = castMap(room.map, ex, ey, ez, dx, dy, dz, AIRSTRIKE.range);
  const lim = room.map.half - 2;
  const tx = Math.max(-lim, Math.min(lim, ex + dx * t));
  const tz = Math.max(-lim, Math.min(lim, ez + dz * t));
  // the bombing run follows the player's facing direction
  const hx = -Math.sin(yaw), hz = -Math.cos(yaw);
  room.broadcast({ t: 'strike', by: p.id, team: p.team, x: r2(tx), z: r2(tz), dx: r2(hx), dz: r2(hz), ms: AIRSTRIKE.delayMs });

  for (let k = 0; k < AIRSTRIKE.impacts; k++) {
    const off = (k - (AIRSTRIKE.impacts - 1) / 2) * AIRSTRIKE.spacing;
    const bx = Math.max(-lim, Math.min(lim, tx + hx * off));
    const bz = Math.max(-lim, Math.min(lim, tz + hz * off));
    room.schedule(now + AIRSTRIKE.delayMs + k * AIRSTRIKE.gapMs, () => {
      if (room.state !== 'play') return;
      detonate(room, { x: bx, y: 0.3, z: bz, owner: p.id, team: p.team, weapon: 'airstrike', id: 0 }, Date.now());
    });
  }
}
