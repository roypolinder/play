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
    await sleep(400);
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
