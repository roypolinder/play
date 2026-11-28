/** Team assignment, spawning, kills/score, UAV streak, round lifecycle. */
import type { BoardRow, ServerMsg } from '@shared/protocol';
import { RESPAWN_MS, SPAWN_PROTECT_MS } from '@shared/constants';
import { LETHALS } from '@shared/equipment';
import { effectiveStats, maxHpFor, speedMult } from '@shared/loadout';
import { r2, r4 } from '@shared/math';
import type { TeamId } from '@shared/teams';
import type { WeaponId } from '@shared/weapons';
import { XP } from '@shared/progression';
import { awardStreaks } from './streaks';
import { settleRanked } from './ranked';
import { scoreTarget } from './flags';
import type { Player } from '../Player';
import type { Room } from '../Room';

export function pickTeam(room: Room): TeamId {
  const counts = [0, 0];
  for (const q of room.players.values()) counts[q.team] = (counts[q.team] ?? 0) + 1;
  if (counts[0] === counts[1]) return Math.random() < 0.5 ? 0 : 1;
  return (counts[0] as number) < (counts[1] as number) ? 0 : 1;
}

function applyLoadout(p: Player): void {
  if (p.pending) { p.loadout = p.pending; p.pending = null; }
  const l = p.loadout;
  p.stats = [effectiveStats(l.primary, l.att, l.perks), effectiveStats(l.secondary, [], l.perks)];
  p.maxHp = maxHpFor(l.perks);
  p.slot = 0;
  p.mag = [p.stats[0].mag, p.stats[1].mag];
  p.res = [p.stats[0].reserve, p.stats[1].reserve];
  p.grenades = LETHALS[l.lethal].count;
  p.spd = speedMult(p.stats[0], l.perks);
}

export function spawnPlayer(room: Room, p: Player, now = Date.now()): void {
  applyLoadout(p);
  const enemies = [...room.players.values()].filter((q) => q.team !== p.team && q.alive);
  const best = room.map.spawns.map((s) => {
    let d = 1e6; // no enemies alive: all spawns equal, so the random term decides
    for (const q of enemies) d = Math.min(d, Math.hypot(q.x - s.x, q.z - s.z));
    return { s, d: d + Math.random() * 6 };
  }).sort((a, b) => b.d - a.d)[0]!.s;
  Object.assign(p, { x: best.x, y: 0, z: best.z, vx: 0, vy: 0, vz: 0, og: true, yaw: best.yaw, pitch: 0 });
  p.hp = p.maxHp;
  p.alive = true;
  p.respawnAt = 0;
  p.reloading = false; p.reloadEnd = 0;
  p.nextFire = now + 300; p.nextGren = now + 500;
  p.bloom = 0; p.lastShot = 0;
  p.protectUntil = now + SPAWN_PROTECT_MS;
  p.ac.ignoreUntil = now + 1500;
  p.hist = [];
  p.send({ t: 'respawn', x: r4(p.x), y: 0, z: r4(p.z), yaw: r2(p.yaw), mh: p.maxHp, spd: r4(p.spd), loadout: p.loadout });
}

export const REGEN_DELAY_MS = 5000;
export const REGEN_PER_SEC = 35;

export function boardMsg(room: Room): Extract<ServerMsg, { t: 'board' }> {
  const rows: BoardRow[] = [...room.players.values()].map((p) => [p.id, p.name, p.kills, p.deaths, p.isBot ? 0 : Math.round(p.rtt), p.team]);
  return { t: 'board', s: room.score, p: rows };
}

/** `killer` is null for suicides (e.g. own grenade). */
export function killPlayer(room: Room, killer: Player | null, victim: Player, head: boolean, weapon: WeaponId | 'frag' | 'airstrike'): void {
  const now = Date.now();
  victim.alive = false;
  victim.hp = 0;
  victim.deaths++;
  victim.streak = 0;
  victim.respawnAt = now + RESPAWN_MS;
  victim.killedBy = killer && killer !== victim ? killer.id : 0;
  if (victim.account) room.accounts?.addStats(victim.account, { deaths: 1 });
  if (killer && killer !== victim) {
    killer.kills++;
    if (room.settings.mode === 'tdm') room.score[killer.team]++; // in Domination only held flags score
    if (killer.account && room.accounts) {
      const gained = XP.kill + (head ? XP.headshot : 0);
      killer.send({ t: 'prog', xp: room.accounts.addStats(killer.account, { xp: gained, kills: 1 }), gained });
    }
    if (weapon !== 'airstrike') { // kills made with a streak don't chain into more streaks
      killer.streak++;
      awardStreaks(room, killer, now);
    }
  }
  room.broadcast({ t: 'kill', k: killer ? killer.id : 0, v: victim.id, w: weapon, h: head ? 1 : 0 });
  victim.send({ t: 'dead', by: killer ? killer.id : 0, ms: RESPAWN_MS });
  room.broadcast(boardMsg(room));
}

/** Respawns and round lifecycle; called every server tick. */
export function tickMatch(room: Room, now: number): void {
  if (room.state === 'wait') {
    const have = [...room.players.values()].filter((p) => !p.detachedAt).length;
    if (have >= room.capacity) {
      room.state = 'play';
      room.resetRound();
      room.broadcast({ t: 'newround', map: room.map.id, flags: room.flags.map((f) => ({ x: f.x, z: f.z })) });
      for (const p of room.players.values()) { p.kills = 0; p.deaths = 0; p.streak = 0; p.ready = []; if (!p.detachedAt) spawnPlayer(room, p, now); }
      room.broadcast(boardMsg(room));
    } else if (now - room.lastWaitMsg > 1000) {
      room.lastWaitMsg = now;
      room.broadcast({ t: 'wait', have, need: room.capacity });
    }
    return;
  }
  if (room.state === 'play') {
    const win = room.score.findIndex((s) => s >= scoreTarget(room.settings));
    if (win >= 0) {
      room.state = 'over';
      room.nextRoundAt = now + 8000;
      const best = [...room.players.values()].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths)[0];
      room.broadcast({ t: 'over', team: win as TeamId, ms: 8000, mvp: best?.name ?? '', mvpKills: best?.kills ?? 0 });
      settleRanked(room, win);
      if (room.accounts) for (const p of room.players.values()) {
        if (!p.account) continue;
        const won = p.team === win, gained = XP.played + (won ? XP.win : 0);
        p.send({ t: 'prog', xp: room.accounts.addStats(p.account, { xp: gained, wins: won ? 1 : 0, losses: won ? 0 : 1 }), gained });
      }
    }
  } else if (now >= room.nextRoundAt) {
    room.state = 'play';
    room.resetRound();
    room.advanceMap();
    room.broadcast({ t: 'newround', map: room.map.id, flags: room.flags.map((f) => ({ x: f.x, z: f.z })) });
    for (const p of room.players.values()) { p.kills = 0; p.deaths = 0; p.streak = 0; p.ready = []; if (!p.detachedAt) spawnPlayer(room, p, now); }
    room.broadcast(boardMsg(room));
    return;
  }
  if (room.state === 'play') {
    for (const p of room.players.values()) {
      // health regenerates quickly once you've been out of a fight for a few seconds
      if (p.alive && p.hp < p.maxHp && now - p.lastHurt > REGEN_DELAY_MS) p.hp = Math.min(p.maxHp, p.hp + REGEN_PER_SEC / 30);
    }
  }
  for (const p of room.players.values()) {
    if (!p.alive && room.state === 'play' && p.respawnAt && now >= p.respawnAt) spawnPlayer(room, p, now);
  }
}
