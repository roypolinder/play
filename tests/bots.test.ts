import { killPlayer, spawnPlayer } from '../src/server/game/systems/match';
import { findPath } from '../src/server/game/bots/nav';
import { thinkBot } from '../src/server/game/bots/ai';
import { brains } from '../src/server/game/systems/bots';
import { DEFAULT_CLASSES, cloneLoadout } from '@shared/loadout';
import { MAPS } from '@shared/maps';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { castMap } from '@shared/sim';
import { connectBot, sleep, startServer } from './helpers';

let ctx: Awaited<ReturnType<typeof startServer>>;
beforeAll(async () => { ctx = await startServer(); });
afterAll(async () => { await ctx.server.close(); });
const room = (n: string) => ctx.server.game.rooms.rooms.get(n)!;
const botsOf = (n: string) => [...room(n).players.values()].filter((p) => p.isBot);

describe('custom lobbies', () => {
  it('1v1 without bots waits for the second real player, then starts', async () => {
    const A = (await connectBot(ctx.url, ctx.origin, { name: 'Solo', room: 'duel', mode: { teamSize: 1, bots: false, scoreLimit: 10 } }))!;
    await sleep(1300);
    expect(room('duel').state).toBe('wait');
    expect(A.events.some((e) => e.t === 'wait' && e.have === 1 && e.need === 2)).toBe(true);
    expect(room('duel').settings.scoreLimit).toBe(10);
    const B = (await connectBot(ctx.url, ctx.origin, { name: 'Rival', room: 'duel', mode: { teamSize: 4 } }))!; // later settings are ignored
    await sleep(300);
    expect(room('duel').state).toBe('play');
    expect(A.team).not.toBe(B.team);
    expect(room('duel').settings.teamSize).toBe(1);
    const C = await connectBot(ctx.url, ctx.origin, { name: 'Third', room: 'duel' });
    expect(C === null || C.events.some((e) => e.t === 'err')).toBe(true); // 1v1 is full
  });

  it('with bots, the match starts at once and bots fill both teams; they step aside for humans', async () => {
    const A = (await connectBot(ctx.url, ctx.origin, { name: 'Party', room: 'fill', mode: { teamSize: 2, bots: true } }))!;
    await sleep(300);
    expect(room('fill').state).toBe('play');
    expect(room('fill').players.size).toBe(4);
    expect(botsOf('fill').length).toBe(3);
    expect(botsOf('fill').filter((b) => b.team === A.team).length).toBe(1);
    const B = (await connectBot(ctx.url, ctx.origin, { name: 'Friend', room: 'fill' }))!;
    await sleep(300);
    expect(room('fill').players.size).toBe(4);
    expect(botsOf('fill').length).toBe(2);
    expect(B.team).toBeDefined();
    A.ws.close(); B.ws.close();
    await sleep(1500);
    expect(ctx.server.game.rooms.rooms.has('fill')).toBe(false); // bots alone don't keep a room alive
  });

  it('public browser lists joinable games, not private ones', async () => {
    await connectBot(ctx.url, ctx.origin, { name: 'P1', room: 'pubroom', mode: { teamSize: 2, bots: true, isPublic: true } });
    await connectBot(ctx.url, ctx.origin, { name: 'P2', room: 'privroom', mode: { teamSize: 2, bots: true, isPublic: false } });
    const list = ctx.server.game.listPublic().map((e) => e.name);
    expect(list).toContain('pubroom');
    expect(list).not.toContain('privroom');
  });
});

describe('bot behaviour', () => {
  it('bots move around, find a stationary human, and kill them', async () => {
    const A = (await connectBot(ctx.url, ctx.origin, { name: 'Target', room: 'fight', map: 'warehouse', mode: { teamSize: 1, bots: true, scoreLimit: 30 } }))!;
    const r = room('fight');
    const me = r.players.get(A.id)!;
    const bot = botsOf('fight')[0]!;
    expect(bot.team).not.toBe(me.team);
    // stand on a spawn and put the bot 14 m away along a direction with a clear line of sight
    const sp = r.map.spawns[0]!;
    Object.assign(me, { x: sp.x, z: sp.z, protectUntil: 0 });
    let placed = false;
    for (let a = 0; a < 6.28 && !placed; a += 0.2) {
      const dx = Math.sin(a), dz = Math.cos(a);
      const lim = r.map.half - 2;
      const bx = sp.x + dx * 14, bz = sp.z + dz * 14;
      if (Math.abs(bx) < lim && Math.abs(bz) < lim && castMap(r.map, sp.x, 1.5, sp.z, dx, 0, dz, 14.5) >= 14.5) { Object.assign(bot, { x: bx, z: bz, protectUntil: 0 }); placed = true; }
    }
    expect(placed).toBe(true);
    const start = Date.now();
    while (me.alive && Date.now() - start < 25000) await sleep(200);
    expect(me.alive).toBe(false);
    expect(me.deaths).toBe(1);
    expect(bot.kills).toBe(1);
  }, 40000);

  it('bots wander (they do not stand still) when nobody is in sight', async () => {
    const A = (await connectBot(ctx.url, ctx.origin, { name: 'Watcher', room: 'wander', mode: { teamSize: 1, bots: true } }))!;
    const r = room('wander');
    const bot = botsOf('wander')[0]!;
    const me = r.players.get(A.id)!;
    me.protectUntil = Date.now() + 60000; // can't be targeted
    const x0 = bot.x, z0 = bot.z;
    await sleep(4000);
    expect(Math.hypot(bot.x - x0, bot.z - z0)).toBeGreaterThan(3);
  }, 15000);
});

import { castMap as cm } from '@shared/sim';
describe('visibility culling and regeneration', () => {
  it('enemies behind walls are not sent; teammates and in-sight enemies are; UAV reveals', async () => {
    const A = (await connectBot(ctx.url, ctx.origin, { name: 'Looker', room: 'cull', map: 'warehouse', mode: { teamSize: 1, bots: false } }))!;
    const B = (await connectBot(ctx.url, ctx.origin, { name: 'Hider', room: 'cull' }))!;
    await sleep(300);
    const r = room('cull');
    const a = r.players.get(A.id)!, b = r.players.get(B.id)!;
    for (const p of [a, b]) { p.protectUntil = 0; p.loadout = { ...p.loadout, perks: ['lightweight', 'fasthands', 'tough'] }; }
    // find two points with NO line of sight: scan pairs of spawns
    const pts = r.map.spawns;
    let blocked: [typeof pts[number], typeof pts[number]] | null = null;
    for (const s1 of pts) for (const s2 of pts) {
      const dx = s2.x - s1.x, dz = s2.z - s1.z, d = Math.hypot(dx, dz);
      if (!blocked && d > 15 && cm(r.map, s1.x, 1.6, s1.z, dx / d, 0, dz / d, d) < d - 1) blocked = [s1, s2];
    }
    expect(blocked).not.toBeNull();
    Object.assign(a, { x: blocked![0].x, z: blocked![0].z }); Object.assign(b, { x: blocked![1].x, z: blocked![1].z });
    await sleep(1200); // beyond the grace period
    const idsIn = (bot: typeof A) => bot.players.map((e) => e[0]);
    expect(idsIn(A)).not.toContain(B.id);
    expect(idsIn(A)).toContain(A.id);
    r.uavUntil[a.team] = Date.now() + 5000;
    await sleep(300);
    expect(idsIn(A)).toContain(B.id);
    r.uavUntil[a.team] = 0;
    // line of sight: put both in the open facing each other
    const sp = r.map.spawns[0]!;
    Object.assign(a, { x: sp.x, z: sp.z });
    for (let ang = 0; ang < 6.28; ang += 0.2) {
      const dx = Math.sin(ang), dz = Math.cos(ang);
      if (cm(r.map, sp.x, 1.6, sp.z, dx, 0, dz, 10.5) >= 10.5) { Object.assign(b, { x: sp.x + dx * 10, z: sp.z + dz * 10 }); break; }
    }
    await sleep(300);
    expect(idsIn(A)).toContain(B.id);
  }, 20000);

  it('health regenerates after a few seconds without damage', async () => {
    const A = (await connectBot(ctx.url, ctx.origin, { name: 'Healer', room: 'regen', mode: { teamSize: 1, bots: true } }))!;
    const p = room('regen').players.get(A.id)!;
    // stay protected: this tests regen, and the room's bot would otherwise find and shoot us during the wait
    p.protectUntil = Date.now() + 60_000; p.hp = 40; p.lastHurt = Date.now();
    await sleep(2000);
    expect(p.hp).toBe(40); // still in the delay
    p.lastHurt = Date.now() - 8000;
    await sleep(1500);
    expect(p.hp).toBeGreaterThan(50);
    expect(A.me!.hp).toBeGreaterThan(40);
  }, 15000);
});

describe('reconnect', () => {
  it('a dropped client can take its slot back with the rejoin token; the slot expires otherwise', async () => {
    const A = (await connectBot(ctx.url, ctx.origin, { name: 'Flaky', room: 'recon', mode: { teamSize: 1, bots: true } }))!;
    const welcome = A.events.find((e) => e.t === 'welcome');
    const token = welcome && welcome.t === 'welcome' ? welcome.rejoin : '';
    expect(token.length).toBeGreaterThan(8);
    const id = A.id;
    A.ws.close();
    await sleep(300);
    const r = room('recon');
    expect(r.players.get(id)!.detachedAt).toBeGreaterThan(0); // held, not removed
    expect(r.players.get(id)!.alive).toBe(false);
    const B = (await connectBot(ctx.url, ctx.origin, { name: 'Flaky', room: 'recon', rejoin: token }))!;
    await sleep(300);
    expect(B.id).toBe(id);
    expect(r.players.get(id)!.detachedAt).toBe(0);
    expect(r.players.get(id)!.alive).toBe(true);
    expect([...r.players.values()].filter((p) => !p.isBot).length).toBe(1);
    // a wrong token is just a new player
    B.ws.close();
    await sleep(300);
    const C = (await connectBot(ctx.url, ctx.origin, { name: 'Other', room: 'recon', rejoin: 'nope' }))!;
    await sleep(200);
    expect(C.id).not.toBe(id);
  }, 15000);
});

describe('domination', () => {
  it('standing on a flag captures it, owned flags score, and kills do not', async () => {
    const A = (await connectBot(ctx.url, ctx.origin, { name: 'Capper', room: 'domr', map: 'warehouse', mode: { mode: 'dom', teamSize: 1, bots: true, scoreLimit: 10 } }))!;
    const welcome = A.events.find((e) => e.t === 'welcome');
    expect(welcome && welcome.t === 'welcome' && welcome.mode).toBe('dom');
    expect(welcome && welcome.t === 'welcome' && welcome.flags.length).toBe(3);
    expect(welcome && welcome.t === 'welcome' && welcome.killLimit).toBe(40); // 10 x 4 points
    const r = room('domr');
    const me = r.players.get(A.id)!;
    for (const b of botsOf('domr')) b.hp = 100;
    const flag = r.flags[1]!;
    Object.assign(me, { x: flag.x, z: flag.z, y: 0, protectUntil: Date.now() + 60000 });
    // keep the bot away from the flag
    // (bots sprint to the flags now, so put it back every half second)
    for (let i = 0; i < 13; i++) { Object.assign(botsOf('domr')[0]!, { x: -30, z: -30, protectUntil: Date.now() + 60000 }); await sleep(500); }
    expect(flag.owner).toBe(me.team);
    const mine = r.score[me.team]!;
    expect(mine).toBeGreaterThanOrEqual(1);
    killPlayer(r, me, botsOf('domr')[0]!, false, 'raider');
    expect(r.score[me.team]).toBe(mine); // a kill does not score in domination
    expect(A.events.some((e) => e.t === 'flags')).toBe(true);
  }, 20000);
});

describe('stance over the network', () => {
  it('crouch/lean reach the server, the snapshot and the hitbox', async () => {
    const A = (await connectBot(ctx.url, ctx.origin, { name: 'Shooter', room: 'stance', map: 'warehouse', mode: { teamSize: 1, bots: false } }))!;
    const B = (await connectBot(ctx.url, ctx.origin, { name: 'Ducker', room: 'stance' }))!;
    await sleep(300);
    const r = room('stance');
    const a = r.players.get(A.id)!, b = r.players.get(B.id)!;
    for (const p of [a, b]) { p.protectUntil = 0; p.loadout = { ...p.loadout, perks: ['lightweight', 'fasthands', 'tough'] }; }
    const sp = r.map.spawns[0]!;
    // clear 12 m line: shooter at spawn, target east of it
    let placed = false;
    for (let ang = 0; ang < 6.28 && !placed; ang += 0.2) {
      const dx = Math.sin(ang), dz = Math.cos(ang);
      if (castMap(r.map, sp.x, 1.2, sp.z, dx, 0, dz, 12.5) >= 12.5 && Math.abs(sp.x + dx * 12) < r.map.half - 2 && Math.abs(sp.z + dz * 12) < r.map.half - 2) {
        Object.assign(a, { x: sp.x, z: sp.z, yaw: Math.atan2(-dx, -dz), pitch: 0 });
        Object.assign(b, { x: sp.x + dx * 12, z: sp.z + dz * 12 });
        placed = true;
      }
    }
    expect(placed).toBe(true);
    B.send({ t: 'c', c: [[++B.seq, 0, 0, 0, 0, 0, 1, 1]] }); // crouch + lean right
    await sleep(200);
    expect(b.cr).toBe(true);
    expect(b.ln).toBe(1);
    expect(B.me!.crh).toBe(1);
    const mine = A.players.find((p) => p[0] === B.id)!;
    expect(mine[13]).toBe(1);
    expect(mine[14]).toBe(1);
  }, 15000);
});

describe('difficulty', () => {
  /** One bot with a rifle shoots at a standing target 18 m away for `ms`; returns its shots and hits. */
  async function trial(diff: 'easy' | 'hard', ms: number): Promise<{ shots: number; hits: number }> {
    const name = `diff-${diff}`;
    const A = (await connectBot(ctx.url, ctx.origin, { name: 'Target', room: name, map: 'warehouse', mode: { teamSize: 1, bots: true, scoreLimit: 30, difficulty: diff } }))!;
    const r = room(name), me = r.players.get(A.id)!, bot = botsOf(name)[0]!;
    const l = cloneLoadout(DEFAULT_CLASSES[0]!); l.primary = 'raider'; l.att = []; bot.loadout = l; spawnPlayer(r, bot);
    const sp = r.map.spawns[0]!;
    let bx = 0, bz = 0;
    for (let a = 0; a < 6.28; a += 0.2) {
      const dx = Math.sin(a), dz = Math.cos(a), lim = r.map.half - 2, x = sp.x + dx * 18, z = sp.z + dz * 18;
      if (Math.abs(x) < lim && Math.abs(z) < lim && castMap(r.map, sp.x, 1.5, sp.z, dx, 0, dz, 18.5) >= 18.5) { bx = x; bz = z; break; }
    }
    bot.rs.shots = 0; bot.rs.hits = 0;
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      Object.assign(me, { x: sp.x, z: sp.z, protectUntil: 0, hp: 1000, alive: true });
      Object.assign(bot, { x: bx, z: bz, protectUntil: 0, hp: 1000 });
      await sleep(100);
    }
    A.ws.close();
    return { shots: bot.rs.shots, hits: bot.rs.hits };
  }

  it('easy bots miss far more and shoot less than hard bots', async () => {
    const [easy, hard] = await Promise.all([trial('easy', 6000), trial('hard', 6000)]);
    // measured without load: easy ~16% accuracy, hard ~97%, hard fires about twice as often; margins leave room for a busy CI
    const info = `easy ${easy.hits}/${easy.shots}, hard ${hard.hits}/${hard.shots}`;
    expect(hard.hits, info).toBeGreaterThan(easy.hits * 2);
    expect(hard.hits / Math.max(1, hard.shots), info).toBeGreaterThan(0.6);
    expect(easy.hits / Math.max(1, easy.shots), info).toBeLessThan(0.5);
  }, 20000);
});

describe('search & destroy', () => {
  it('bots carry the bomb from the attacker spawn into a site and plant it', async () => {
    const A = (await connectBot(ctx.url, ctx.origin, { name: 'Ref', room: 'snd1', map: 'oldtown', mode: { mode: 'snd', teamSize: 3, bots: true, scoreLimit: 20, difficulty: 'hard' } }))!;
    const r = room('snd1');
    const me = r.players.get(A.id)!;
    // This tests the bomb run (finding the way from the spawn into a site and planting), not who wins the fights:
    // everyone is kept protected (bots don't shoot protected players), so no round ends by elimination first.
    const t0 = Date.now();
    let planted = false;
    while (Date.now() - t0 < 40000 && !planted) {
      const s = r.snd;
      for (const p of r.players.values()) p.protectUntil = Date.now() + 5000;
      // humans are preferred as carrier: hand the bomb to a bot so the test doesn't wait on our idle player
      if (s && !s.planted && (s.carrier === me.id || (!s.carrier && s.drop))) {
        const bot = [...r.players.values()].find((p) => p.isBot && p.alive && p.team === s.attackers);
        if (bot) { s.carrier = bot.id; s.drop = null; }
      }
      planted = !!s?.planted;
      await sleep(250);
    }
    const s = r.snd!;
    expect(planted, `round ${s.round} ${s.phase}, carrier ${s.carrier}`).toBe(true);
    const site = s.planted && r.map.snd!.sites.find((q) => q.name === s.planted!.site)!;
    expect(site && Math.hypot(s.planted!.x - site.x, s.planted!.z - site.z)).toBeLessThan(site ? site.r : 0);
    A.ws.close();
  }, 50000);

  it('a bot with no waypoint while investigating a sound does not crash the server tick', async () => {
    const A = (await connectBot(ctx.url, ctx.origin, { name: 'Ears', room: 'snd3', map: 'oldtown', mode: { mode: 'snd', teamSize: 2, bots: true, scoreLimit: 10 } }))!;
    await sleep(300);
    const r = room('snd3');
    for (const b of botsOf('snd3')) {
      const brain = brains.get(b)!;
      // exactly the state that used to crash: no waypoint, investigating a fresh sound, not planting/defusing
      Object.assign(brain, { wp: null, mode: 'investigate', heardAt: Date.now(), target: null });
      expect(() => thinkBot(r, b, brain, Date.now())).not.toThrow();
      expect(brain.wp).not.toBeNull();
    }
    A.ws.close();
  });

  it('a player who joins mid-round waits for the next one', async () => {
    const A = (await connectBot(ctx.url, ctx.origin, { name: 'First', room: 'snd2', map: 'oldtown', mode: { mode: 'snd', teamSize: 0, bots: false, scoreLimit: 10 } }))!;
    await sleep(300);
    const r = room('snd2');
    expect(r.snd?.phase).toBe('live');
    r.snd!.startedAt -= 60_000; // pretend the round has been running for a minute
    const B = (await connectBot(ctx.url, ctx.origin, { name: 'Late', room: 'snd2' }))!;
    await sleep(200);
    expect(r.players.get(B.id)!.alive).toBe(false);
    expect(B.events.some((e) => e.t === 'dead' && e.ms === 0)).toBe(true);
    A.ws.close(); B.ws.close();
  });
});

describe('sniper only', () => {
  it('re-creating a just-left room code with new settings (2v2 sniper only + bots) gets those settings and bots', async () => {
    const A = (await connectBot(ctx.url, ctx.origin, { name: 'Before', room: 'reuse', mode: { mode: 'tdm', teamSize: 0, bots: false, scoreLimit: 30 } }))!;
    A.ws.close(); // the room lingers while A's reconnect grace runs
    await sleep(100);
    expect(room('reuse')).toBeDefined();
    const B = (await connectBot(ctx.url, ctx.origin, { name: 'After', room: 'reuse', mode: { mode: 'snipers', teamSize: 2, bots: true, scoreLimit: 10 } }))!;
    await sleep(300);
    const r = room('reuse');
    expect(r.settings.mode).toBe('snipers');
    expect(botsOf('reuse').length).toBe(3);
    expect(r.players.get(A.id)?.name).not.toBe('Before');
    B.ws.close();
  });


  it('gives everyone the Longbow as primary', async () => {
    const A = (await connectBot(ctx.url, ctx.origin, { name: 'Scope', room: 'snipe', mode: { mode: 'snipers', teamSize: 1, bots: true, scoreLimit: 10 } }))!;
    await sleep(300);
    for (const p of room('snipe').players.values()) expect(p.loadout.primary).toBe('longbow');
    const sp = A.events.find((e) => e.t === 'respawn');
    expect(sp && sp.t === 'respawn' && sp.loadout.primary).toBe('longbow');
    A.ws.close();
  });
});

describe('navigation', () => {
  it('finds walkable routes from both S&D spawns into both sites of Old Town', () => {
    const m = MAPS.oldtown;
    for (const sp of [...m.snd!.attack, ...m.snd!.defend]) {
      for (const site of m.snd!.sites) {
        const path = findPath(m, sp.x, sp.z, site.x, site.z);
        expect(path, `${sp.x},${sp.z} -> ${site.name}`).not.toBeNull();
        let px = sp.x, pz = sp.z;
        for (const q of path!) {
          // every leg is a straight walk with no wall in between
          const d = Math.hypot(q.x - px, q.z - pz);
          if (d > 0.01) expect(castMap(m, px, 1.0, pz, (q.x - px) / d, 0, (q.z - pz) / d, d)).toBeGreaterThanOrEqual(d - 0.01);
          px = q.x; pz = q.z;
        }
        expect(Math.hypot(px - site.x, pz - site.z)).toBeLessThan(1.5);
      }
    }
  });
});
