/**
 * Search & Destroy: rounds without respawns. Attackers carry one bomb (dropped where its carrier dies, picked up by
 * walking over it) and win by planting it at site A or B and letting it explode, or by eliminating the defenders.
 * Defenders win by eliminating the attackers before a plant, by running out the clock, or by defusing the bomb.
 * Sides swap at half time.
 */
import type { ServerMsg, Vec3 } from '@shared/protocol';
import { SND, sndDef, sndRounds } from '@shared/snd';
import { r2 } from '@shared/math';
import type { TeamId } from '@shared/teams';
import type { SndDef } from '@shared/maps';
import { castMap } from '@shared/sim';
import type { Player } from '../Player';
import type { Room } from '../Room';
import { boardMsg, killPlayer, spawnPlayer } from './match';

export interface SndState {
  round: number;
  phase: 'live' | 'post';
  attackers: TeamId;
  startedAt: number;
  /** live: when the clock runs out; post: when the next round starts. */
  endsAt: number;
  carrier: number;
  drop: { x: number; y: number; z: number } | null;
  planted: { site: 'A' | 'B'; x: number; y: number; z: number; explodeAt: number; by: number } | null;
  plant: { id: number; prog: number } | null;
  defuse: { id: number; prog: number } | null;
  lastSent: number;
}

const DT = 1 / 30;
const isSnd = (room: Room): boolean => room.settings.mode === 'snd';
export const defOf = (room: Room): SndDef => sndDef(room.map);

/** Which team attacks in round `r` (sides swap once, after half of the most rounds a match can take). */
export function attackersFor(room: Room, r: number): TeamId {
  const win = sndRounds(room.settings.scoreLimit);
  const half = win - 1;
  return r <= half ? 0 : 1;
}

const members = (room: Room, team: TeamId): Player[] => [...room.players.values()].filter((p) => p.team === team && !p.detachedAt);
const aliveOf = (room: Room, team: TeamId): Player[] => members(room, team).filter((p) => p.alive);

/** Spawn point for a player at the start of a round: their side's spawns, spread out. */
export function sndSpawn(room: Room, p: Player): { x: number; z: number; yaw: number } {
  const s = room.snd!;
  const d = defOf(room);
  const list = p.team === s.attackers ? d.attack : d.defend;
  const mates = [...room.players.values()].filter((q) => q !== p && q.team === p.team && q.alive);
  let best = list[0]!, bestD = -1;
  for (const sp of list) {
    let m = 1e6;
    for (const q of mates) m = Math.min(m, Math.hypot(q.x - sp.x, q.z - sp.z));
    const sc = m + Math.random() * 0.5;
    if (sc > bestD) { bestD = sc; best = sp; }
  }
  return best;
}

export function startSndRound(room: Room, now: number, round: number): void {
  const attackers = attackersFor(room, round);
  room.snd = { round, phase: 'live', attackers, startedAt: now, endsAt: now + SND.roundMs, carrier: 0, drop: null, planted: null, plant: null, defuse: null, lastSent: 0 };
  room.grenades = [];
  for (const p of room.players.values()) {
    p.using = false;
    if (!p.detachedAt) spawnPlayer(room, p, now);
  }
  const atk = aliveOf(room, attackers);
  const carrier = atk.find((p) => !p.isBot) && Math.random() < 0.6 ? atk.find((p) => !p.isBot) : atk[Math.floor(Math.random() * atk.length)];
  room.snd.carrier = carrier?.id ?? 0;
  const half = round === sndRounds(room.settings.scoreLimit) ? ' · SIDES SWAPPED' : '';
  for (const p of room.players.values()) p.send({ t: 'sys', m: `Round ${round}: you are ${p.team === attackers ? 'ATTACKING. Plant the bomb at A or B.' : 'DEFENDING. Protect sites A and B.'}${half}` });
  room.broadcast(boardMsg(room));
  sendSnd(room, now, true);
}

/** Should this (just joined or respawning) player sit the round out? */
export function lateForRound(room: Room, now: number): boolean {
  return isSnd(room) && !!room.snd && (room.snd.phase === 'post' || now - room.snd.startedAt > SND.joinGraceMs);
}

function endRound(room: Room, now: number, win: TeamId, why: 'elim' | 'time' | 'bomb' | 'defuse'): void {
  const s = room.snd!;
  if (s.phase !== 'live') return;
  s.phase = 'post';
  s.endsAt = now + SND.postMs;
  s.plant = null; s.defuse = null;
  room.score[win]++;
  room.broadcast({ t: 'sndend', win, why, score: [room.score[0], room.score[1]] });
  room.broadcast(boardMsg(room));
  sendSnd(room, now, true);
}

function detonateBomb(room: Room, now: number): void {
  const b = room.snd!.planted!;
  room.broadcast({ t: 'boom', id: 0, x: r2(b.x), y: r2(b.y + 0.3), z: r2(b.z) });
  room.rec.boom(now, b.x, b.y + 0.3, b.z);
  const planter = room.players.get(b.by) ?? null;
  for (const q of [...room.players.values()]) {
    if (!q.alive) continue;
    const dist = Math.hypot(q.x - b.x, q.y + 1 - b.y, q.z - b.z);
    if (dist > SND.radius) continue;
    // walls shelter you from the edge of the blast, not from its centre
    if (dist > SND.killR) {
      const dx = (q.x - b.x) / dist, dy = (q.y + 1 - b.y - 0.3) / dist, dz = (q.z - b.z) / dist;
      if (castMap(room.map, b.x, b.y + 0.3, b.z, dx, dy, dz, dist) < dist - 0.6) continue;
    }
    const d = dist <= SND.killR ? q.hp + 1 : Math.round(150 * (1 - (dist - SND.killR) / (SND.radius - SND.killR)));
    q.hp -= d;
    q.lastHurt = now;
    q.send({ t: 'dmg', a: 0, hp: Math.max(0, Math.ceil(q.hp)), d });
    if (q.hp <= 0) killPlayer(room, planter && planter.team !== q.team ? planter : null, q, false, 'frag', dist);
  }
}

/** Per-team state message: only attackers learn who carries the bomb and where it lies. */
export function sndMsg(room: Room, team: TeamId, now: number): Extract<ServerMsg, { t: 'snd' }> {
  const s = room.snd!;
  const atk = team === s.attackers;
  const v = (x: number, y: number, z: number): Vec3 => [r2(x), r2(y), r2(z)];
  const prog = s.plant && atk ? { k: 'plant' as const, id: s.plant.id, v: Math.min(1, s.plant.prog / SND.plantS) }
    : s.defuse ? { k: 'defuse' as const, id: s.defuse.id, v: Math.min(1, s.defuse.prog / SND.defuseS) } : null;
  return {
    t: 'snd', r: s.round, atk: s.attackers, ph: s.phase,
    left: Math.max(0, (s.planted && s.phase === 'live' ? s.planted.explodeAt : s.endsAt) - now),
    carrier: atk ? s.carrier : 0,
    drop: atk && s.drop ? v(s.drop.x, s.drop.y, s.drop.z) : null,
    bomb: s.planted ? { s: s.planted.site, p: v(s.planted.x, s.planted.y, s.planted.z), left: Math.max(0, s.planted.explodeAt - now) } : null,
    prog, sites: defOf(room).sites,
  };
}

export function sendSnd(room: Room, now: number, force = false): void {
  const s = room.snd;
  if (!s || (!force && now - s.lastSent < 250)) return;
  s.lastSent = now;
  const msgs = [JSON.stringify(sndMsg(room, 0, now)), JSON.stringify(sndMsg(room, 1, now))];
  for (const p of room.players.values()) p.send(msgs[p.team] as string);
}

const still = (p: Player): boolean => p.og && Math.hypot(p.vx, p.vz) < 1.2;

export function tickSnd(room: Room, now: number): void {
  if (!isSnd(room) || room.state !== 'play') return;
  if (!room.snd) { startSndRound(room, now, 1); return; }
  const s = room.snd;
  if (s.phase === 'post') {
    if (now >= s.endsAt) startSndRound(room, now, s.round + 1);
    else sendSnd(room, now);
    return;
  }
  const def = defOf(room);
  const atkTeam = s.attackers, defTeam = (1 - atkTeam) as TeamId;

  // the bomb: dropped where its carrier fell, picked up by any living attacker who walks over it
  const carrier = s.carrier ? room.players.get(s.carrier) : undefined;
  if (s.carrier && (!carrier || !carrier.alive || carrier.detachedAt || carrier.team !== atkTeam)) {
    if (carrier) s.drop = { x: carrier.x, y: carrier.y, z: carrier.z };
    s.carrier = 0;
    s.plant = null;
  }
  if (!s.carrier && s.drop && !s.planted) {
    for (const p of aliveOf(room, atkTeam)) {
      if (Math.hypot(p.x - s.drop.x, p.z - s.drop.z) < SND.pickupRange && Math.abs(p.y - s.drop.y) < 1.5) {
        s.carrier = p.id; s.drop = null;
        p.send({ t: 'sys', m: 'You picked up the bomb.' });
        break;
      }
    }
  }

  // planting: hold use inside a site, standing still
  if (!s.planted) {
    const c = s.carrier ? room.players.get(s.carrier) : undefined;
    const site = c && def.sites.find((q) => Math.hypot(c.x - q.x, c.z - q.z) < q.r);
    if (c && site && c.using && still(c)) {
      s.plant = s.plant?.id === c.id ? { id: c.id, prog: s.plant.prog + DT } : { id: c.id, prog: DT };
      if (s.plant.prog >= SND.plantS) {
        s.planted = { site: site.name, x: c.x, y: c.y, z: c.z, explodeAt: now + SND.bombMs, by: c.id };
        s.carrier = 0; s.plant = null;
        room.broadcast({ t: 'sys', m: `Bomb planted at ${site.name}!` });
        room.noise(c, now, 40);
        sendSnd(room, now, true);
      }
    } else s.plant = null;
  }

  // defusing: a defender holds use next to the planted bomb
  if (s.planted) {
    const b = s.planted;
    const dfs = aliveOf(room, defTeam).filter((p) => p.using && still(p) && Math.hypot(p.x - b.x, p.z - b.z) < SND.useRange && Math.abs(p.y - b.y) < 1.5);
    const d = dfs.find((p) => p.id === s.defuse?.id) ?? dfs[0];
    if (d) {
      s.defuse = s.defuse?.id === d.id ? { id: d.id, prog: s.defuse.prog + DT } : { id: d.id, prog: DT };
      if (s.defuse.prog >= SND.defuseS) {
        room.broadcast({ t: 'sys', m: `${d.name} defused the bomb!` });
        endRound(room, now, defTeam, 'defuse');
        return;
      }
    } else s.defuse = null;
    if (now >= b.explodeAt) {
      detonateBomb(room, now);
      endRound(room, now, atkTeam, 'bomb');
      return;
    }
  }

  // elimination (a team with nobody in it doesn't lose by elimination) and the clock
  const atkAlive = aliveOf(room, atkTeam).length, defAlive = aliveOf(room, defTeam).length;
  const atkAny = members(room, atkTeam).length, defAny = members(room, defTeam).length;
  if (defAny && defAlive === 0) { endRound(room, now, atkTeam, 'elim'); return; }
  if (atkAny && atkAlive === 0 && !s.planted) { endRound(room, now, defTeam, 'elim'); return; }
  if (!s.planted && now >= s.endsAt) { endRound(room, now, defTeam, 'time'); return; }
  sendSnd(room, now);
}

/** What a bot should do in S&D when it is not fighting: where to go, and whether to hold "use" once there. */
export function sndBotGoal(room: Room, p: Player, now: number): { x: number; z: number; use: boolean; r: number } | null {
  const s = room.snd;
  if (!isSnd(room) || !s || s.phase !== 'live') return null;
  const def = defOf(room);
  const site = def.sites[(p.id + s.round) % def.sites.length]!;
  const wander = (x: number, z: number, r: number, seed: number) => {
    const a = (Math.floor(now / 9000) * 1.3 + seed) % (Math.PI * 2);
    return { x: x + Math.cos(a) * r, z: z + Math.sin(a) * r };
  };
  if (p.team === s.attackers) {
    if (s.planted) { const g = wander(s.planted.x, s.planted.z, 6, p.id); return { ...g, use: false, r: 2 }; }
    if (s.carrier === p.id) return { x: site.x, z: site.z, use: true, r: site.r * 0.6 };
    if (s.drop) {
      // the closest attacker goes for a dropped bomb
      const closest = aliveOf(room, s.attackers).sort((a, b) => Math.hypot(a.x - s.drop!.x, a.z - s.drop!.z) - Math.hypot(b.x - s.drop!.x, b.z - s.drop!.z))[0];
      if (closest === p) return { x: s.drop.x, z: s.drop.z, use: false, r: 0.6 };
    }
    // escort: head for the site the carrier is going to
    const c = s.carrier ? room.players.get(s.carrier) : undefined;
    const target = c ? def.sites[(c.id + s.round) % def.sites.length]! : site;
    const g = wander(target.x, target.z, 7, p.id);
    return { ...g, use: false, r: 2.5 };
  }
  if (s.planted) {
    const b = s.planted;
    return { x: b.x, z: b.z, use: true, r: SND.useRange * 0.6 };
  }
  // defenders hold a site, moving between spots so they don't stand still for the whole round
  const g = wander(site.x, site.z, 6, p.id * 2.1);
  return { ...g, use: false, r: 2 };
}
