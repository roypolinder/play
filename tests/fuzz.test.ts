import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Bot } from './helpers';
import { connectBot, sleep, startServer } from './helpers';

/** Throws random valid and invalid traffic at the server and checks it neither crashes nor leaks rooms. */
let ctx: Awaited<ReturnType<typeof startServer>>;
const errors: unknown[] = [];
const onError = (e: unknown) => errors.push(e);
beforeAll(async () => {
  process.on('uncaughtException', onError);
  process.on('unhandledRejection', onError);
  ctx = await startServer({ MAX_PER_ROOM: '8', AC_MODE: 'off' });
});
afterAll(async () => {
  process.off('uncaughtException', onError);
  process.off('unhandledRejection', onError);
  await ctx.server.close();
});

const rnd = (n: number) => Math.random() * n;
const pick = <T>(a: T[]): T => a[Math.floor(Math.random() * a.length)] as T;
const junk: unknown[] = [null, undefined, NaN, Infinity, -1, 1e308, 'x', '', [], {}, [[]], { t: 'c' }, true];

function randomMessage(b: Bot): string {
  const yaw = rnd(12) - 6, pitch = rnd(3) - 1.5;
  switch (Math.floor(rnd(14))) {
    case 0: case 1: case 2: return JSON.stringify({ t: 'c', c: Array.from({ length: 1 + Math.floor(rnd(4)) }, () => [++b.seq, Math.round(rnd(2) - 1), rnd(2) - 1, Math.round(rnd(1)), yaw, pitch]) });
    case 3: case 4: return JSON.stringify({ t: 'f', yaw, pitch, ads: Math.round(rnd(1)), d: rnd(400) });
    case 5: return JSON.stringify({ t: 'g', yaw, pitch });
    case 6: return JSON.stringify({ t: 'r' });
    case 7: return JSON.stringify({ t: 'w', i: Math.round(rnd(1)) });
    case 8: return JSON.stringify({ t: 'use', yaw, pitch });
    case 9: return JSON.stringify({ t: 'loadout', l: pick(junk) ?? { primary: 'hornet', att: ['reddot'], streaks: ['airstrike', 'x'] } });
    case 10: return JSON.stringify({ t: 'chat', m: pick(['hello', '<script>alert(1)</script>', 'x'.repeat(300), '\u0000\u001f']) });
    case 11: return JSON.stringify({ t: pick(['c', 'f', 'g', 'w', 'use', 'pong', 'join', 'nope']), yaw: pick(junk), pitch: pick(junk), i: pick(junk), c: pick(junk), n: pick(junk), m: pick(junk) });
    case 12: return pick(['', '{', '[1,2', 'null', '{"t":', '\u0000', '{"t":"c","c":[[1,2,3]]}']);
    default: return JSON.stringify({ t: 'pong', n: b.seq });
  }
}

describe('fuzz', () => {
  it('survives 12 s of random traffic from 8 clients that also disconnect and rejoin', async () => {
    const room = 'fuzz';
    let bots: Bot[] = [];
    for (let i = 0; i < 8; i++) { const b = await connectBot(ctx.url, ctx.origin, { name: 'Fuzz' + i, room }); if (b) bots.push(b); }
    expect(bots.length).toBe(8);

    const end = Date.now() + 12_000;
    while (Date.now() < end) {
      for (const b of bots) if (!b.closed && b.ws.readyState === 1) for (let k = 0; k < 3; k++) b.ws.send(randomMessage(b));
      // occasionally drop and replace a client
      if (Math.random() < 0.06) {
        const i = Math.floor(rnd(bots.length));
        bots[i]!.ws.close();
        const fresh = await connectBot(ctx.url, ctx.origin, { name: 'Re' + Math.floor(rnd(99)), room });
        if (fresh) bots[i] = fresh;
      }
      await sleep(25);
    }

    expect(errors).toEqual([]);
    expect((await fetch(`http://127.0.0.1:${ctx.port}/healthz`)).status).toBe(200);
    expect(ctx.server.game.rooms.rooms.get(room)!.players.size).toBeLessThanOrEqual(8);

    for (const b of bots) b.ws.close();
    await sleep(1600);
    expect(ctx.server.game.rooms.rooms.size).toBe(0); // all rooms cleaned up
  }, 60000);
});

describe('hostile input regressions', () => {
  it('NUL byte in URL gets 400, server stays up', async () => {
    const r = await fetch(`http://127.0.0.1:${ctx.port}/%00`);
    expect(r.status).toBe(400);
    expect((await fetch(`http://127.0.0.1:${ctx.port}/healthz`)).status).toBe(200);
  });
});
