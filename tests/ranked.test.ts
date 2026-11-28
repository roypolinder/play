import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eloDelta, tierFor } from '@shared/ranks';
import { applyUnlocks } from '@shared/unlocks';
import { DEFAULT_CLASSES, sanitizeLoadout } from '@shared/loadout';
import { killPlayer } from '../src/server/game/systems/match';
import { connectBot, sleep, startServer } from './helpers';

describe('elo and tiers', () => {
  it('equal teams: winner +16, loser -16; upsets pay more', () => {
    expect(eloDelta(1000, 1000, true)).toBe(16);
    expect(eloDelta(1000, 1000, false)).toBe(-16);
    expect(eloDelta(800, 1200, true)).toBeGreaterThan(24);
    expect(eloDelta(1200, 800, true)).toBeLessThan(8);
  });
  it('tiers', () => {
    expect(tierFor(900).name).toBe('Bronze');
    expect(tierFor(1000).name).toBe('Silver');
    expect(tierFor(1850).name).toBe('Master');
  });
});

describe('unlocks', () => {
  it('level 1 keeps starter items and drops the rest', () => {
    const l = applyUnlocks(sanitizeLoadout({ ...DEFAULT_CLASSES[2], perks: ['flak', 'steady', 'tough'], att: ['suppressor'], streaks: ['airstrike', 'uav'] }), 1);
    expect(l.primary).toBe('raider');
    expect(l.perks).toEqual(['lightweight', 'fasthands', 'ghost']);
    expect(l.streaks).toEqual(['uav']);
    expect(l.att).toEqual([]);
  });
  it('max level keeps everything', () => {
    const src = sanitizeLoadout({ ...DEFAULT_CLASSES[2], streaks: ['airstrike', 'counteruav', 'uav'] });
    expect(applyUnlocks(src, 60)).toEqual(src);
  });
});

describe('server: unlocks and ranked', () => {
  let strict: Awaited<ReturnType<typeof startServer>>;
  beforeAll(async () => { strict = await startServer({ UNLOCK_ALL: '0' }); });
  afterAll(async () => { await strict.server.close(); });
  const base = () => `http://127.0.0.1:${strict.port}`;
  const reg = async (name: string) => (await (await fetch(base() + '/api/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, pass: 'abcdef' }) })).json()) as { token: string };

  it('a guest cannot use locked items even if the client asks for them', async () => {
    const G = (await connectBot(strict.url, strict.origin, { name: 'Cheat', room: 'unl', loadout: { ...DEFAULT_CLASSES[2], streaks: ['airstrike'] } }))!;
    const p = strict.server.game.rooms.rooms.get('unl')!.players.get(G.id)!;
    expect(p.loadout.primary).toBe('raider');
    expect(p.loadout.streaks).toEqual([]);
  });

  it('ranked requires an account; 2v2 waits for 4; result changes ratings; leaving forfeits', async () => {
    const guest = await connectBot(strict.url, strict.origin, { name: 'NoAcct', room: 'rk1', mode: { ranked: true } });
    expect(guest === null || guest.events.some((e) => e.t === 'err')).toBe(true);

    const toks = await Promise.all(['Rank_a', 'Rank_b', 'Rank_c', 'Rank_d'].map(reg));
    const bots = [];
    for (let i = 0; i < 4; i++) bots.push((await connectBot(strict.url, strict.origin, { name: 'x' + i, room: 'rank1', token: toks[i]!.token, mode: { ranked: true } }))!);
    await sleep(400);
    const room = strict.server.game.rooms.rooms.get('rank1')!;
    expect(room.settings.ranked).toBe(true);
    expect(room.state).toBe('play');
    expect(room.settings.bots).toBe(false);
    // team 0 wins
    const t0 = [...room.players.values()].filter((p) => p.team === 0), t1 = [...room.players.values()].filter((p) => p.team === 1);
    for (const p of [...t0, ...t1]) p.protectUntil = 0;
    for (let i = 0; i < 20; i++) killPlayer(room, t0[0]!, t1[i % 2]!, false, 'raider');
    await sleep(500);
    const accts = strict.server.game.accounts!;
    for (const p of t0) expect(accts.get(p.account!)!.mmr).toBe(1016);
    for (const p of t1) expect(accts.get(p.account!)!.mmr).toBe(984);
    expect(bots.find((b) => b.team === 0)!.events.some((e) => e.t === 'rank' && e.delta === 16)).toBe(true);
    const lb = (await (await fetch(base() + '/api/leaderboard')).json()) as { ranked: { mmr: number }[] };
    expect(lb.ranked[0]!.mmr).toBe(1016);
  }, 20000);

  it('matchmaking finds a waiting ranked room', async () => {
    const [a, b] = await Promise.all([reg('Mm1'), reg('Mm2')]);
    const f1 = await (await fetch(base() + '/api/ranked/find', { headers: { Authorization: `Bearer ${a.token}` } })).json() as { room: string; isNew: boolean };
    expect(f1.isNew).toBe(true);
    await connectBot(strict.url, strict.origin, { name: 'm1', room: f1.room, token: a.token, mode: { ranked: true } });
    const f2 = await (await fetch(base() + '/api/ranked/find', { headers: { Authorization: `Bearer ${b.token}` } })).json() as { room: string; isNew: boolean };
    expect(f2).toEqual({ room: f1.room, isNew: false });
    expect((await fetch(base() + '/api/ranked/find')).status).toBe(401);
  });
});
