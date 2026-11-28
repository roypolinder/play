/** Team assignment, spawning, kills/score, weapon XP, kill cams, play of the game, awards, round lifecycle. */
import type { Award, BoardRow, EndRow, ServerMsg } from '@shared/protocol';
import { LONGSHOT_M, RESPAWN_MS, SPAWN_PROTECT_MS } from '@shared/constants';
import { LETHALS } from '@shared/equipment';
import { effectiveStats, maxHpFor, speedMult } from '@shared/loadout';
import { r2, r4 } from '@shared/math';
import type { TeamId } from '@shared/teams';
import { isWeaponId, type WeaponId } from '@shared/weapons';
import { XP } from '@shared/progression';
import { WXP } from '@shared/weaponxp';
import { isSoft } from '@shared/sim';
import { awardStreaks } from './streaks';
import { settleRanked } from './ranked';
import { scoreTarget } from './flags';
import { highlightScore, highlightTitle } from './replay';
import { newRoundStats, type Player } from '../Player';
import type { Room } from '../Room';
import { lateForRound, sndSpawn } from './snd';
import { cloneLoadout } from '@shared/loadout';
import { ATTACHMENTS } from '@shared/attachments';
import { WEAPONS } from '@shared/weapons';

/** Intermission between rounds (scoreboard, awards and the play of the game). */
export const OVER_MS = 12_000;
/** How long before a death the kill cam starts, and how long after the last kill a highlight runs on. */
const KILLCAM_MS = 3200;
const HIGHLIGHT_WINDOW_MS = 6000;
const HIGHLIGHT_TAIL_MS = 1400;

export function pickTeam(room: Room): TeamId {
  const counts = [0, 0];
  for (const q of room.players.values()) counts[q.team] = (counts[q.team] ?? 0) + 1;
  if (counts[0] === counts[1]) return Math.random() < 0.5 ? 0 : 1;
  return (counts[0] as number) < (counts[1] as number) ? 0 : 1;
}

function applyLoadout(p: Player): void {
  if (p.pending) { p.loadout = p.pending; p.pending = null; }
  // Sniper Only: everyone's primary is the Longbow (attachments kept when they fit a sniper)
  if (p.room.settings.mode === 'snipers' && p.loadout.primary !== 'longbow') {
    const l = cloneLoadout(p.loadout);
    l.primary = 'longbow';
    l.att = l.att.filter((a) => ATTACHMENTS[a].cats.includes(WEAPONS.longbow.cat));
    p.loadout = l;
  }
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
  // Search & Destroy: no respawns. Someone who arrives mid-round waits (spectating) for the next one.
  if (room.settings.mode === 'snd' && room.snd && lateForRound(room, now)) {
    p.alive = false; p.hp = 0; p.respawnAt = 0;
    Object.assign(p, { x: 0, y: -50, z: 0 });
    p.send({ t: 'dead', by: 0, ms: 0 });
    return;
  }
  const enemies = [...room.players.values()].filter((q) => q.team !== p.team && q.alive);
  const best = room.map.spawns.map((s) => {
    let d = 1e6; // no enemies alive: all spawns equal, so the random term decides
    for (const q of enemies) d = Math.min(d, Math.hypot(q.x - s.x, q.z - s.z));
    return { s, d: d + Math.random() * 6 };
  }).sort((a, b) => b.d - a.d)[0]!.s;
  const at = room.settings.mode === 'snd' && room.snd ? sndSpawn(room, p) : best;
  Object.assign(p, { x: at.x, y: 0, z: at.z, vx: 0, vy: 0, vz: 0, og: true, yaw: at.yaw, pitch: 0, cr: false, ln: 0, st: 1, spr: false, sld: 0, pc: false, mt: 0 });
  p.hp = p.maxHp;
  p.alive = true;
  p.respawnAt = 0;
  p.reloading = false; p.reloadEnd = 0;
  p.nextFire = now + 300; p.nextGren = now + 500;
  p.rn = 0; p.lastShot = 0; p.sprintEnd = 0;
  p.protectUntil = now + SPAWN_PROTECT_MS;
  p.ac.ignoreUntil = now + 1500;
  p.hist = [];
  p.send({ t: 'respawn', x: r4(p.x), y: 0, z: r4(p.z), yaw: r2(p.yaw), mh: p.maxHp, spd: r4(p.spd), loadout: p.loadout });
}

export const REGEN_DELAY_MS = 7000;
export const REGEN_PER_SEC = 10;

export function boardMsg(room: Room): Extract<ServerMsg, { t: 'board' }> {
  const rows: BoardRow[] = [...room.players.values()].map((p) => [p.id, p.name, p.kills, p.deaths, p.isBot ? 0 : Math.round(p.rtt), p.team, p.cos, p.loadout.camo, p.prestige]);
  return { t: 'board', s: room.score, p: rows };
}

/** `killer` is null for suicides (e.g. own grenade). `dist`: how far the killing shot travelled (metres). */
export function killPlayer(room: Room, killer: Player | null, victim: Player, head: boolean, weapon: WeaponId | 'frag' | 'airstrike', dist = 0): void {
  const now = Date.now();
  victim.alive = false;
  victim.hp = 0;
  victim.deaths++;
  victim.streak = 0;
  const snd = room.settings.mode === 'snd';
  victim.respawnAt = snd ? 0 : now + RESPAWN_MS;
  victim.killedBy = killer && killer !== victim ? killer.id : 0;
  victim.spr = false; victim.sld = 0; victim.mt = 0;
  if (victim.account) room.accounts?.addStats(victim.account, { deaths: 1 });
  room.rec.kill(now, killer ? killer.id : 0, victim.id, head);
  if (killer && killer !== victim) {
    killer.kills++;
    if (room.settings.mode === 'tdm' || room.settings.mode === 'snipers') room.score[killer.team]++; // Domination: flags score; S&D: rounds
    killer.rs.longest = Math.max(killer.rs.longest, dist);
    if (killer.account && room.accounts) {
      const gained = XP.kill + (head ? XP.headshot : 0);
      killer.send({ t: 'prog', xp: room.accounts.addStats(killer.account, { xp: gained, kills: 1 }), gained });
      if (isWeaponId(weapon)) {
        const long = dist >= LONGSHOT_M;
        const wg = WXP.kill + (head ? WXP.headshot : 0) + (long ? WXP.longshot : 0);
        const t = room.accounts.addWeaponStats(killer.account, weapon, { xp: wg, kills: 1, heads: head ? 1 : 0, longs: long ? 1 : 0 });
        killer.wprog[weapon] = t;
        killer.send({ t: 'wprog', w: weapon, gained: wg, ...t });
      }
    }
    if (weapon !== 'airstrike') { // kills made with a streak don't chain into more streaks
      killer.streak++;
      killer.rs.best = Math.max(killer.rs.best, killer.streak);
      awardStreaks(room, killer, now);
    }
    trackHighlight(room, killer, head, dist, now);
    // kill cam: the last seconds from the killer's point of view (only killer and victim, nobody else is revealed)
    if (!victim.isBot) {
      room.schedule(now + 350, () => {
        const clip = room.rec.clip(room, now - KILLCAM_MS, now + 300, killer.id, new Set([killer.id, victim.id]), 20);
        if (clip) victim.send({ t: 'cam', clip });
      });
    }
  }
  room.broadcast({ t: 'kill', k: killer ? killer.id : 0, v: victim.id, w: weapon, h: head ? 1 : 0 });
  victim.send({ t: 'dead', by: killer ? killer.id : 0, ms: snd ? 0 : RESPAWN_MS });
  room.broadcast(boardMsg(room));
}

/** Play of the game: the best run of kills close together. The clip is cut shortly after the last kill. */
function trackHighlight(room: Room, killer: Player, head: boolean, dist: number, now: number): void {
  killer.killTimes.push({ t: now, head });
  killer.killTimes = killer.killTimes.filter((k) => now - k.t <= HIGHLIGHT_WINDOW_MS);
  const run = killer.killTimes;
  const score = highlightScore(run, dist);
  if (score <= (room.potgPending?.score ?? room.potg?.score ?? 0)) return;
  const first = (run[0] as { t: number }).t;
  room.potgPending = { score, at: now };
  const title = highlightTitle(run.length, run.filter((k) => k.head).length);
  room.schedule(now + HIGHLIGHT_TAIL_MS, () => {
    if (room.potgPending?.at !== now) return; // a better one came along
    const end = now + HIGHLIGHT_TAIL_MS;
    const clip = room.rec.clip(room, Math.max(first - 2200, end - 7000), end, killer.id, null, 15);
    room.potgPending = null;
    if (clip) room.potg = { score, name: killer.name, title, clip };
  });
}

/** End-of-match awards from the round statistics. */
export function computeAwards(players: Player[]): Award[] {
  const out: Award[] = [];
  const best = (title: string, score: (p: Player) => number, value: (p: Player) => string, min = 1) => {
    let top: Player | null = null, s = -Infinity;
    for (const p of players) { const v = score(p); if (v > s) { s = v; top = p; } }
    if (top && s >= min) out.push({ title, name: top.name, value: value(top) });
  };
  best('MVP', (p) => p.kills * 10 - p.deaths * 3 + p.rs.dmg / 100, (p) => `${p.kills} kills · ${p.deaths} deaths`, -1e9);
  best('SHARPSHOOTER', (p) => (p.rs.shots >= 15 ? Math.round((p.rs.hits / p.rs.shots) * 100) : 0), (p) => `${Math.round((p.rs.hits / p.rs.shots) * 100)}% accuracy`);
  best('HEADHUNTER', (p) => p.rs.heads, (p) => `${p.rs.heads} headshots`);
  best('UNSTOPPABLE', (p) => p.rs.best, (p) => `${p.rs.best} kill streak`, 3);
  best('LONGSHOT', (p) => Math.round(p.rs.longest), (p) => `${Math.round(p.rs.longest)} m kill`, LONGSHOT_M);
  best('DEMOLITION', (p) => p.rs.boom, (p) => `${p.rs.boom} explosive kills`);
  best('DAMAGE DEALER', (p) => Math.round(p.rs.dmg), (p) => `${Math.round(p.rs.dmg)} damage`, 100);
  best('SURVIVOR', (p) => (p.kills > 0 ? 100 - p.deaths : -1), (p) => `only ${p.deaths} death${p.deaths === 1 ? '' : 's'}`, 0);
  return out;
}

const endRows = (players: Player[]): EndRow[] => players.map((p) => [p.id, p.kills, p.deaths, p.rs.shots ? Math.round((p.rs.hits / p.rs.shots) * 100) : 0, Math.round(p.rs.dmg), p.rs.heads, p.rs.best]);

function startRound(room: Room, now: number): void {
  room.state = 'play';
  room.resetRound();
  room.broadcast({ t: 'newround', map: room.map.id, flags: room.flags.map((f) => ({ x: f.x, z: f.z })) });
  for (const p of room.players.values()) {
    p.kills = 0; p.deaths = 0; p.streak = 0; p.ready = []; p.rs = newRoundStats(); p.killTimes = [];
    if (!p.detachedAt) spawnPlayer(room, p, now);
  }
  room.broadcast(boardMsg(room));
}

/** Respawns and round lifecycle; called every server tick. */
export function tickMatch(room: Room, now: number): void {
  if (room.state === 'wait') {
    const have = [...room.players.values()].filter((p) => !p.detachedAt).length;
    if (have >= room.capacity) startRound(room, now);
    else if (now - room.lastWaitMsg > 1000) {
      room.lastWaitMsg = now;
      room.broadcast({ t: 'wait', have, need: room.capacity });
    }
    return;
  }
  if (room.state === 'play') {
    room.rec.record(room, now);
    const win = room.score.findIndex((s) => s >= scoreTarget(room.settings));
    if (win >= 0) {
      room.state = 'over';
      room.nextRoundAt = now + OVER_MS;
      const all = [...room.players.values()];
      const best = [...all].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths)[0];
      room.broadcast({ t: 'over', team: win as TeamId, ms: OVER_MS, mvp: best?.name ?? '', mvpKills: best?.kills ?? 0, awards: computeAwards(all), stats: endRows(all) });
      // the play of the game, once the clip of the winning kill has been cut
      room.schedule(now + HIGHLIGHT_TAIL_MS + 200, () => {
        if (room.potg) room.broadcast({ t: 'potg', name: room.potg.name, title: room.potg.title, clip: room.potg.clip });
      });
      settleRanked(room, win);
      if (room.accounts) for (const p of all) {
        if (!p.account) continue;
        const won = p.team === win, gained = XP.played + (won ? XP.win : 0);
        p.send({ t: 'prog', xp: room.accounts.addStats(p.account, { xp: gained, wins: won ? 1 : 0, losses: won ? 0 : 1 }), gained });
      }
    }
  } else if (now >= room.nextRoundAt) {
    room.advanceMap();
    startRound(room, now);
    return;
  }
  if (room.state === 'play') {
    for (const p of room.players.values()) {
      // health regenerates slowly once you've been out of a fight for a few seconds
      // (by elapsed time, so a late or slow tick doesn't slow it down; capped so a long stall doesn't heal in one jump)
      if (p.alive && p.hp < p.maxHp && now - p.lastHurt > REGEN_DELAY_MS) {
        const dt = Math.min(0.25, Math.max(0, now - Math.max(p.regenAt, p.lastHurt + REGEN_DELAY_MS)) / 1000);
        p.hp = Math.min(p.maxHp, p.hp + REGEN_PER_SEC * dt);
      }
      p.regenAt = now;
      // sprinting is loud (bots hear it)
      if (p.alive && p.spr && !p.isBot && !isSoft(room.map, p.x, p.z) && Math.floor(now / 400) !== Math.floor((now - 34) / 400)) room.noise(p, now, 14);
    }
  }
  for (const p of room.players.values()) {
    if (!p.alive && room.state === 'play' && p.respawnAt && now >= p.respawnAt) spawnPlayer(room, p, now);
  }
}
