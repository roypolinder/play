import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sanitizeLoadout, DEFAULT_CLASSES } from '@shared/loadout';
import { STREAKS, STREAK_IDS } from '@shared/streaks';
import { killPlayer } from '../src/server/game/systems/match';
import type { Bot } from './helpers';
import { connectBot, sleep, startServer } from './helpers';

let ctx: Awaited<ReturnType<typeof startServer>>;
beforeAll(async () => { ctx = await startServer(); });
afterAll(async () => { await ctx.server.close(); });

const player = (room: string, bot: Bot) => ctx.server.game.rooms.rooms.get(room)!.players.get(bot.id)!;
const kills = (room: string, killer: Bot, victim: Bot, n: number) => {
  const r = ctx.server.game.rooms.rooms.get(room)!;
  for (let i = 0; i < n; i++) killPlayer(r, player(room, killer), player(room, victim), false, 'raider');
};

describe('streak loadouts', () => {
  it('sanitises: distinct, valid, max 3', () => {
    const l = sanitizeLoadout({ ...DEFAULT_CLASSES[0], streaks: ['uav', 'uav', 'nope', 'resupply', 'counteruav', 'airstrike'] });
    expect(l.streaks).toEqual(['uav', 'resupply', 'counteruav']);
  });
  it('allows fewer than 3 (a deselected streak stays deselected)', () => {
    expect(sanitizeLoadout({ ...DEFAULT_CLASSES[0], streaks: ['uav'] }).streaks).toEqual(['uav']);
    expect(sanitizeLoadout({ ...DEFAULT_CLASSES[0], streaks: [] }).streaks).toEqual([]);
  });
  it('old classes without streaks get the default set', () => {
    const { streaks: _drop, ...old } = DEFAULT_CLASSES[0]!;
    expect(sanitizeLoadout(old).streaks.length).toBe(3);
  });
  it('every default class is valid and uses real streaks', () => {
    for (const c of DEFAULT_CLASSES) for (const s of c.streaks) expect(STREAK_IDS).toContain(s);
  });
});

describe('streak rewards', () => {
  it('UAV at 3, Counter-UAV at 4, Airstrike ready at 5 (and it then bombs the target)', async () => {
    const A = (await connectBot(ctx.url, ctx.origin, { name: 'Streaker', room: 'streaks', map: 'warehouse' }))!;
    const B = (await connectBot(ctx.url, ctx.origin, { name: 'Victim', room: 'streaks' }))!;
    expect(A.team).not.toBe(B.team);
    kills('streaks', A, B, 2);
    await sleep(150);
    expect(A.has('uav')).toBe(false);

    kills('streaks', A, B, 1);
    await sleep(150);
    expect(A.has('uav')).toBe(true);
    expect(A.me!.uav).toBeGreaterThan(0);
    expect(B.me!.uav).toBe(0); // the enemy team does not get our radar

    kills('streaks', A, B, 1);
    await sleep(150);
    const cuav = A.events.find((e) => e.t === 'cuav');
    expect(cuav && cuav.t === 'cuav' && cuav.team).toBe(B.team);
    expect(B.me!.jam).toBeGreaterThan(0);
    expect(A.me!.jam).toBe(0);

    kills('streaks', A, B, 1);
    await sleep(150);
    expect(A.events.some((e) => e.t === 'streak' && e.id === 'airstrike' && e.ready)).toBe(true);
    expect(A.me!.rd).toContain('airstrike');

    // use it; then put the victim at the target and expect damage from the bombing run
    A.send({ t: 'use', yaw: 0, pitch: -0.2 });
    await sleep(200);
    const strike = A.events.find((e) => e.t === 'strike');
    expect(strike).toBeDefined();
    expect(A.me!.rd).not.toContain('airstrike');
    if (strike && strike.t === 'strike') {
      const v = player('streaks', B);
      Object.assign(v, { alive: true, hp: 100, protectUntil: 0, x: strike.x, y: 0, z: strike.z });
    }
    await sleep(3400);
    expect(B.count('boom')).toBeGreaterThanOrEqual(6);
    expect(B.has('dmg')).toBe(true);
    // a second press does nothing
    const strikes = A.count('strike');
    A.send({ t: 'use', yaw: 0, pitch: 0 });
    await sleep(200);
    expect(A.count('strike')).toBe(strikes);
  }, 30000);

  it('Resupply refills ammo and grenades', async () => {
    const A = (await connectBot(ctx.url, ctx.origin, { name: 'Sup', room: 'resup', loadout: { ...DEFAULT_CLASSES[1], streaks: ['resupply', 'uav', 'counteruav'] } }))!;
    const B = (await connectBot(ctx.url, ctx.origin, { name: 'Dummy', room: 'resup' }))!;
    const p = player('resup', A);
    p.mag = [1, 1]; p.res = [0, 0]; p.grenades = 0;
    kills('resup', A, B, 3);
    await sleep(150);
    expect(p.mag[0]).toBe(p.stats[0].mag);
    expect(p.res[0]).toBe(p.stats[0].reserve);
    expect(p.grenades).toBe(2);
    expect(A.events.some((e) => e.t === 'streak' && e.id === 'resupply')).toBe(true);
  });

  it('streaks are not awarded for classes that did not pick them', async () => {
    const A = (await connectBot(ctx.url, ctx.origin, { name: 'NoUav', room: 'nouav', loadout: { ...DEFAULT_CLASSES[0], streaks: ['resupply'] } }))!;
    const B = (await connectBot(ctx.url, ctx.origin, { name: 'D', room: 'nouav' }))!;
    kills('nouav', A, B, 5);
    await sleep(150);
    expect(A.has('uav') || A.has('cuav')).toBe(false);
    expect(A.me!.rd).toEqual([]);
  });

  it('a streak definition exists for every id and requirements are sane', () => {
    for (const id of STREAK_IDS) expect(STREAKS[id].kills).toBeGreaterThanOrEqual(3);
  });
});
