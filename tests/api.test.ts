import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RoomInfo } from '@shared/api';
import { connectBot, sleep, startServer } from './helpers';

let ctx: Awaited<ReturnType<typeof startServer>>;
beforeAll(async () => { ctx = await startServer({ AFK_KICK_MS: '1200' }); });
afterAll(async () => { await ctx.server.close(); });
const get = async (path: string) => fetch(`http://127.0.0.1:${ctx.port}${path}`);

describe('room API', () => {
  it('reports a room that does not exist yet (and does not create it)', async () => {
    const info = (await (await get('/api/room/nobody')).json()) as RoomInfo;
    expect(info.exists).toBe(false);
    expect(ctx.server.game.rooms.rooms.has('nobody')).toBe(false);
  });

  it('reports the fixed map of an existing room', async () => {
    const bot = await connectBot(ctx.url, ctx.origin, { name: 'Owner', room: 'frozen', map: 'frostbite' });
    expect(bot).not.toBeNull();
    const info = (await (await get('/api/room/frozen')).json()) as RoomInfo;
    expect(info).toMatchObject({ exists: true, map: 'frostbite', rotating: false, players: 1 });
  });

  it('reports rotating rooms', async () => {
    await connectBot(ctx.url, ctx.origin, { name: 'Owner', room: 'spin', map: 'rotate' });
    const info = (await (await get('/api/room/spin')).json()) as RoomInfo;
    expect(info.rotating).toBe(true);
  });

  it('a joiner cannot change the map of an existing room', async () => {
    await connectBot(ctx.url, ctx.origin, { name: 'Owner', room: 'locked', map: 'neon' });
    const guest = await connectBot(ctx.url, ctx.origin, { name: 'Guest', room: 'locked', map: 'dustbowl' });
    const welcome = guest!.events.find((e) => e.t === 'welcome');
    expect(welcome && welcome.t === 'welcome' && welcome.map).toBe('neon');
  });

  it('rejects bad room names and unknown routes', async () => {
    expect((await get('/api/room/UPPER')).status).toBe(404);
    expect((await get('/api/room/a%2Fb')).status).toBe(404);
    expect((await get('/api/other')).status).toBe(404);
  });

  it('throttles scanning', async () => {
    let limited = false;
    for (let i = 0; i < 40; i++) if ((await get('/api/room/scan' + i)).status === 429) { limited = true; break; }
    expect(limited).toBe(true);
  });
});

describe('AFK kick', () => {
  it('kicks a player who sends no input', async () => {
    const idle = (await connectBot(ctx.url, ctx.origin, { name: 'Idle', room: 'afk' }))!;
    await sleep(2200);
    expect(idle.events.some((e) => e.t === 'err')).toBe(true);
    expect(idle.closed).toBe(true);
  });

  it('keeps a player who is moving', async () => {
    const active = (await connectBot(ctx.url, ctx.origin, { name: 'Active', room: 'afk2' }))!;
    for (let i = 0; i < 6; i++) { active.send({ t: 'c', c: [[++active.seq, 1, 0, 0, i * 0.1, 0]] }); await sleep(350); }
    expect(active.closed).toBe(false);
  });
});
