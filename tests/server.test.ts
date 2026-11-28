import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { MAPS } from '@shared/maps';
import { lookDir } from '@shared/sim';
import { DEFAULT_CLASSES } from '@shared/loadout';
import { stepMove } from '@shared/sim';
import type { CmdTuple } from '@shared/protocol';
import { connectBot, sleep, startServer } from './helpers';

let ctx: Awaited<ReturnType<typeof startServer>>;
beforeAll(async () => { ctx = await startServer(); });
afterAll(async () => { await ctx.server.close(); });
const bot = (name: string, room: string, extra = {}) => connectBot(ctx.url, ctx.origin, { name, room, ...extra });

describe('security', () => {
  it('rejects a foreign Origin', async () => { expect(await connectBot(ctx.url, 'http://evil.example', { name: 'x', room: 'sec' })).toBeNull(); });
  it('rejects a missing Origin', async () => { expect(await connectBot(ctx.url, null, { name: 'x', room: 'sec' })).toBeNull(); });
  it('closes oversized messages', async () => {
    const b = (await bot('big', 'sec'))!;
    b.ws.send('x'.repeat(5000));
    await sleep(200);
    expect(b.closed).toBe(true);
  });
  it('survives junk and malformed messages', async () => {
    const b = (await bot('junk', 'sec'))!;
    for (const m of ['not json', '{"t":"c","c":"nope"}', '{"t":"f"}', '{"t":"g","yaw":"x"}', '[]', 'null', '{"t":"w","i":7}', '{"t":"c","c":[[1,"a",0,0,0,0]]}']) b.send(m);
    await sleep(200);
    expect(b.closed).toBe(false);
  });
  it('limits players per room', async () => {
    const s = await startServer({ MAX_PER_ROOM: '2' });
    const a = await connectBot(s.url, s.origin, { name: 'a', room: 'r' });
    const b = await connectBot(s.url, s.origin, { name: 'b', room: 'r' });
    const c = await connectBot(s.url, s.origin, { name: 'c', room: 'r' });
    expect(a!.has('welcome') && b!.has('welcome')).toBe(true);
    expect(c!.has('err')).toBe(true);
    await s.server.close();
  });
  it('limits connections per IP', async () => {
    const s = await startServer({ MAX_PER_IP: '2' });
    const bots = [];
    for (let i = 0; i < 3; i++) bots.push(await connectBot(s.url, s.origin, { name: 'p' + i, room: 'ip' }));
    expect(bots.filter(Boolean)).toHaveLength(2);
    await s.server.close();
  });
  it('serves the health endpoint and blocks path traversal', async () => {
    expect((await fetch(`http://127.0.0.1:${ctx.port}/healthz`)).status).toBe(200);
    const raw = await new Promise<string>((res) => {
      const ws = new WebSocket(`ws://127.0.0.1:${ctx.port}/%2e%2e/etc/passwd`, { headers: { Origin: ctx.origin } });
      ws.on('error', () => res('rejected')); ws.on('open', () => res('open'));
    });
    expect(raw).toBe('rejected');
  });
});

describe('lobby', () => {
  it('sanitises hostile loadouts and balances teams', async () => {
    const evil = (await bot('Evil', 'lo', { loadout: { primary: '__proto__', att: ['reddot', 'reddot', 'foregrip', 'extmag'], secondary: 'raider', lethal: 'constructor', perks: ['x', 5, null] } }))!;
    const w = evil.events.find((e) => e.t === 'welcome');
    expect(w && w.t === 'welcome' && w.loadout.primary).toBe('raider');
    const other = (await bot('Other', 'lo'))!;
    expect(other.team).not.toBe(evil.team);
  });
});

describe('gameplay', () => {
  it('matches client prediction to server movement', async () => {
    const a = (await bot('Alice', 'move', { map: 'warehouse' }))!;
    await sleep(100);
    const pred = { ...a.me!, og: !!a.me!.og, spd: a.spd, cr: false };
    const map = a.map;
    const cmds: CmdTuple[] = [];
    for (let i = 0; i < 30; i++) { cmds.push([++a.seq, 1, 0, 0, 0.3, 0]); stepMove(pred, { f: 1, s: 0, j: false, yaw: 0.3 }, map); }
    a.send({ t: 'c', c: cmds.slice(0, 15) }); a.send({ t: 'c', c: cmds.slice(15) });
    await sleep(300);
    expect(a.me!.x).toBeCloseTo(pred.x, 1);
    expect(a.me!.z).toBeCloseTo(pred.z, 1);
  });

  it('hitscan kills an enemy, with team + kill events', async () => {
    const spawns = MAPS.warehouse.spawns;
    spawns.length = 0;
    spawns.push({ x: 0, z: 30, yaw: 0 }, { x: 0, z: 36, yaw: Math.PI }, { x: 10, z: 30, yaw: 0 });
    const A = (await bot('Alice', 'duel', { map: 'warehouse' }))!, B = (await bot('Bob', 'duel'))!;
    await sleep(2300); // spawn protection
    const bp = A.players.find((p) => p[0] === B.id)!;
    const dx = bp[1] - A.me!.x, dy = bp[2] + 1.6 - (A.me!.y + 1.62), dz = bp[3] - A.me!.z;
    const yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(dy, Math.hypot(dx, dz));
    for (let i = 0; i < 14; i++) { A.send({ t: 'f', yaw, pitch, ads: 1, d: 100 }); await sleep(110); }
    await sleep(200);
    expect(A.has('hit')).toBe(true);
    expect(B.has('shot') && B.has('dmg')).toBe(true);
    expect(A.has('kill')).toBe(true);
    const board = A.events.filter((e) => e.t === 'board').pop();
    expect(board && board.t === 'board' && board.s[A.team]).toBeGreaterThanOrEqual(1);
  });

  it('a standing sniper hits exactly where the crosshair points (no hidden offset)', async () => {
    const spawns = MAPS.warehouse.spawns;
    spawns.length = 0;
    spawns.push({ x: 0, z: 30, yaw: 0 }, { x: 0, z: 36, yaw: Math.PI });
    const sniper = { ...DEFAULT_CLASSES[2] };
    const A = (await bot('Sniper', 'snipe', { map: 'warehouse', loadout: sniper }))!, B = (await bot('Target', 'snipe'))!;
    await sleep(2300);
    const bp = A.players.find((p) => p[0] === B.id)!;
    const eye = [A.me!.x, A.me!.y + 1.62, A.me!.z];
    const dx = bp[1] - eye[0]!, dy = bp[2] + 1.6 - eye[1]!, dz = bp[3] - eye[2]!; // aim at the head
    const yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(dy, Math.hypot(dx, dz));
    expect(lookDir(yaw, pitch)[1]).toBeCloseTo(dy / Math.hypot(dx, dy, dz), 3);
    A.send({ t: 'f', yaw, pitch, ads: 1, d: 100 });
    await sleep(300);
    const hit = A.events.find((e) => e.t === 'hit');
    expect(hit && hit.t === 'hit' && hit.h).toBe(1); // headshot, first shot, no offset
  });

  it('accepts analog (touch stick) movement', async () => {
    const a = (await bot('Touch', 'analog', { map: 'warehouse' }))!;
    await sleep(100);
    const x0 = a.me!.x, z0 = a.me!.z;
    const cmds = [] as import('@shared/protocol').CmdTuple[];
    for (let i = 0; i < 30; i++) cmds.push([++a.seq, 0.5, 0, 0, 0, 0]);
    a.send({ t: 'c', c: cmds.slice(0, 15) }); a.send({ t: 'c', c: cmds.slice(15) });
    await sleep(300);
    const half = Math.hypot(a.me!.x - x0, a.me!.z - z0);
    const b = (await bot('Touch2', 'analog2', { map: 'warehouse' }))!;
    await sleep(100);
    const bx = b.me!.x, bz = b.me!.z;
    const full = [] as import('@shared/protocol').CmdTuple[];
    for (let i = 0; i < 30; i++) full.push([++b.seq, 1, 0, 0, 0, 0]);
    b.send({ t: 'c', c: full.slice(0, 15) }); b.send({ t: 'c', c: full.slice(15) });
    await sleep(300);
    expect(half).toBeGreaterThan(0.2);
    expect(half).toBeLessThan(Math.hypot(b.me!.x - bx, b.me!.z - bz));
  });

  it('does not damage teammates', async () => {
    const room = 'ff';
    const a = (await bot('A', room))!, b = (await bot('B', room))!, c = (await bot('C', room))!, d = (await bot('D', room))!;
    const all = [a, b, c, d];
    const mate = all.find((x) => x !== a && x.team === a.team)!;
    await sleep(2300);
    for (let i = 0; i < 6; i++) a.send({ t: 'f', yaw: 0, pitch: 0, ads: 0, d: 100 });
    await sleep(200);
    expect(mate.has('dmg')).toBe(false);
  });

  it('throws grenades that explode after the fuse', async () => {
    const A = (await bot('G1', 'gr'))!, B = (await bot('G2', 'gr'))!;
    await sleep(2300);
    A.send({ t: 'g', yaw: 0, pitch: 0.3 });
    await sleep(300);
    expect(A.has('gren') && B.has('gren')).toBe(true);
    await sleep(2600);
    expect(B.has('boom')).toBe(true);
    expect(A.me!.g).toBe(1);
  });

  it('enforces ammo and reload', async () => {
    const A = (await bot('Ammo', 'ammo'))!;
    await sleep(2300);
    for (let i = 0; i < 40; i++) { A.send({ t: 'f', yaw: 0, pitch: 0, ads: 0, d: 100 }); await sleep(95); }
    await sleep(2200); // let the reload finish
    expect(A.me!.a + A.me!.rs).toBeGreaterThan(0);
    expect(A.me!.rs).toBeLessThan(120); // a reload happened (reserve consumed)
  });
});
