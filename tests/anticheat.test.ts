import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BanStore } from '../src/server/anticheat/bans';
import { connectBot, sleep, startServer } from './helpers';

describe('ban escalation', () => {
  it('kick -> 24 h ban on the 2nd strike -> 7 d ban on the 3rd; unban works; persists', () => {
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'coj-ban-')), 'bans.json');
    const b = new BanStore(f);
    const t0 = 1_000_000_000_000;
    expect(b.strike(['ip:1.2.3.4'], 'aim', t0)).toBeNull();
    expect(b.check(['ip:1.2.3.4'], t0 + 1)).toBeNull();
    const s2 = b.strike(['ip:1.2.3.4'], 'aim', t0 + 3600_000);
    expect(s2!.until - (t0 + 3600_000)).toBe(24 * 3600_000);
    expect(b.check(['ip:1.2.3.4'], t0 + 7200_000)).not.toBeNull();
    expect(b.check(['ip:1.2.3.4'], t0 + 26 * 3600_000)).toBeNull(); // expired
    const s3 = b.strike(['ip:1.2.3.4'], 'aim', t0 + 27 * 3600_000);
    expect(s3!.until - (t0 + 27 * 3600_000)).toBe(7 * 24 * 3600_000);
    expect(new BanStore(f).check(['ip:1.2.3.4'], t0 + 28 * 3600_000)).not.toBeNull();
    b.unban('ip:1.2.3.4');
    expect(b.check(['ip:1.2.3.4'], t0 + 28 * 3600_000)).toBeNull();
  });
});

describe('anti-cheat detectors', () => {
  let ctx: Awaited<ReturnType<typeof startServer>>;
  beforeAll(async () => { ctx = await startServer(); });
  afterAll(async () => { await ctx.server.close(); });
  const ac = () => ctx.server.game.ac!;
  const reasons = (name: string) => ac().recent.filter((e) => e.player === name).map((e) => e.reason);

  it('normal play is never flagged', async () => {
    const A = (await connectBot(ctx.url, ctx.origin, { name: 'Honest', room: 'ac1', mode: { teamSize: 1, bots: true } }))!;
    await sleep(1700); // let the spawn settle (the first commands after a spawn are not judged)
    const base = ctx.server.game.rooms.rooms.get('ac1')!.players.get(A.id)!.yaw; // a real client starts from the spawn yaw it was told
    for (let i = 0; i < 120; i++) { A.send({ t: 'c', c: [[++A.seq, 1, 0, 0, base + 0.002 * i, 0.001 * i]] }); if (i % 20 === 0) A.send({ t: 'f', yaw: base + 0.002 * i, pitch: 0.001 * i, ads: 0, d: 100 }); await sleep(16); }
    expect(reasons('Honest')).toEqual([]);
  }, 15000);

  it('flags impossible view snaps and shots whose aim differs from the view (silent aim)', async () => {
    const A = (await connectBot(ctx.url, ctx.origin, { name: 'Snapper', room: 'ac2', mode: { teamSize: 1, bots: true } }))!;
    await sleep(1700);
    A.send({ t: 'c', c: [[++A.seq, 0, 0, 0, 0, 0]] });
    await sleep(12);
    A.send({ t: 'c', c: [[++A.seq, 0, 0, 0, 3, 0]] }); // ~172 degrees in ~12 ms
    await sleep(300);
    const p = ctx.server.game.rooms.rooms.get('ac2')!.players.get(A.id)!;
    for (let i = 0; i < 16; i++) { p.nextFire = 0; p.mag = [30, 6]; p.protectUntil = 0; A.send({ t: 'f', yaw: -2, pitch: 0, ads: 0, d: 100 }); await sleep(40); } // aim far from the view, every shot
    await sleep(300);
    const r = reasons('Snapper');
    expect(r).toContain('impossible-turn');
    expect(r).toContain('silent-aim');
  }, 15000);

  it('flags rapid fire', async () => {
    const A = (await connectBot(ctx.url, ctx.origin, { name: 'Spammer', room: 'ac3', mode: { teamSize: 1, bots: true } }))!;
    await sleep(2300);
    A.send({ t: 'c', c: [[++A.seq, 0, 0, 0, 0, 0]] });
    await sleep(100);
    const p = ctx.server.game.rooms.rooms.get('ac3')!.players.get(A.id)!;
    p.protectUntil = 0;
    for (let i = 0; i < 60; i++) A.send({ t: 'f', yaw: 0, pitch: 0, ads: 0, d: 100 });
    await sleep(400);
    expect(reasons('Spammer')).toContain('rapid-fire');
  }, 15000);

  it('repeated offences kick, then the next join is refused (ban)', async () => {
    const A = (await connectBot(ctx.url, ctx.origin, { name: 'Cheater', room: 'ac4', mode: { teamSize: 1, bots: true } }))!;
    await sleep(300);
    const p = ctx.server.game.rooms.rooms.get('ac4')!.players.get(A.id)!;
    // one timestamp for the whole burst: otherwise score decay between calls can leave it a hair under the kick threshold
    const t1 = Date.now();
    for (let i = 0; i < 6; i++) ctx.server.game.ac!.flag(p, 'test-' + i, 10, 'synthetic', t1);
    await sleep(300);
    expect(A.closed).toBe(true);
    expect(A.events.some((e) => e.t === 'err')).toBe(true);
    // the second kick from the same address within a day is a 24 h ban
    const B = (await connectBot(ctx.url, ctx.origin, { name: 'Cheater2', room: 'ac4' }))!;
    await sleep(300);
    const p2 = ctx.server.game.rooms.rooms.get('ac4')!.players.get(B.id)!;
    const t2 = Date.now();
    for (let i = 0; i < 6; i++) ctx.server.game.ac!.flag(p2, 'test-b' + i, 10, 'synthetic', t2);
    await sleep(300);
    const C = await connectBot(ctx.url, ctx.origin, { name: 'Again', room: 'ac4' });
    expect(C === null || C.events.some((e) => e.t === 'err' && e.m.includes('banned'))).toBe(true);
  }, 20000);

  it('dry-run mode logs but never kicks', async () => {
    const dry = await startServer({ AC_MODE: 'dry' });
    const A = (await connectBot(dry.url, dry.origin, { name: 'Watched', room: 'acd', mode: { teamSize: 1, bots: true } }))!;
    await sleep(300);
    const p = dry.server.game.rooms.rooms.get('acd')!.players.get(A.id)!;
    for (let i = 0; i < 20; i++) dry.server.game.ac!.flag(p, 'x' + i, 10, 'synthetic', Date.now());
    await sleep(200);
    expect(A.closed).toBe(false);
    await dry.server.close();
  }, 15000);
});
