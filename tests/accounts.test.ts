import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AccountStore } from '../src/server/accounts/store';
import { levelFor, xpForLevel } from '@shared/progression';
import { DEFAULT_CLASSES } from '@shared/loadout';
import { killPlayer } from '../src/server/game/systems/match';
import { connectBot, sleep, startServer } from './helpers';

describe('progression', () => {
  it('levels match the curve', () => {
    expect(levelFor(0)).toBe(1);
    expect(levelFor(99)).toBe(1);
    expect(levelFor(100)).toBe(2);
    expect(levelFor(xpForLevel(10))).toBe(10);
    expect(levelFor(1e12)).toBe(60);
  });
});

describe('AccountStore', () => {
  it('register, login, sessions, wrong password, duplicates', async () => {
    const s = new AccountStore(null);
    expect(await s.register('ab', 'password1')).toBe('name');
    expect(await s.register('Roy', 'short')).toBe('password');
    const r = await s.register('Roy', 'hunter22');
    expect(typeof r).toBe('object');
    if (typeof r === 'string') return;
    expect(await s.register('roy', 'other-pass')).toBe('taken'); // case-insensitive
    expect(s.keyFor(r.token)).toBe('roy');
    expect(s.keyFor('0'.repeat(64))).toBeNull();
    expect(await s.login('Roy', 'wrong-pass')).toBe('credentials');
    expect(await s.login('nobody', 'hunter22')).toBe('credentials');
    const l = await s.login('ROY', 'hunter22');
    expect(typeof l).toBe('object');
    s.logout(r.token);
    expect(s.keyFor(r.token)).toBeNull();
  });
  it('persists to disk and never stores the password or raw token', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coj-'));
    const f = path.join(dir, 'accounts.db');
    const s = new AccountStore(f);
    const r = await s.register('Saver', 'secret-pass');
    if (typeof r === 'string') throw new Error(r);
    s.addStats('saver', { xp: 450, kills: 3 });
    s.saveClasses('saver', [{ ...DEFAULT_CLASSES[2], name: 'Mine', streaks: ['uav', 'nope'] }]);
    s.flush();
    const raw = fs.readFileSync(f).toString('latin1');
    expect(raw).not.toContain('secret-pass');
    expect(raw).not.toContain(r.token);
    const s2 = new AccountStore(f);
    expect(s2.keyFor(r.token)).toBe('saver');
    const p = s2.get('saver')!;
    expect(p.xp).toBe(450);
    expect(p.level).toBe(3);
    expect(p.classes).toHaveLength(5);
    expect((p.classes![0] as { name: string; streaks: string[] }).streaks).toEqual(['uav']);
    fs.rmSync(dir, { recursive: true });
  });
});

describe('account API + game integration', () => {
  let ctx: Awaited<ReturnType<typeof startServer>>;
  beforeAll(async () => { ctx = await startServer(); });
  afterAll(async () => { await ctx.server.close(); });
  const base = () => `http://127.0.0.1:${ctx.port}`;
  const post = (p: string, body: unknown, token = '', method = 'POST') =>
    fetch(base() + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });

  it('register → me → classes → login', async () => {
    const r = await post('/api/register', { name: 'ApiUser', pass: 'abcdef' });
    expect(r.status).toBe(200);
    const { token, profile } = await r.json() as { token: string; profile: { level: number } };
    expect(profile.level).toBe(1);
    expect((await post('/api/register', { name: 'apiuser', pass: 'abcdef' })).status).toBe(409);
    expect((await post('/api/login', { name: 'ApiUser', pass: 'nope-nope' })).status).toBe(401);
    expect((await fetch(base() + '/api/me')).status).toBe(401);
    const me = await fetch(base() + '/api/me', { headers: { Authorization: `Bearer ${token}` } });
    expect(me.status).toBe(200);
    expect((await post('/api/classes', { classes: [DEFAULT_CLASSES[0]] }, token, 'PUT')).status).toBe(200);
    expect((await post('/api/classes', { classes: 'x' }, token, 'PUT')).status).toBe(400);
    expect((await post('/api/classes', { classes: [] }, '', 'PUT')).status).toBe(401);
    expect((await post('/api/login', 'not an object')).status).toBe(400);
  });

  it('oversized bodies are rejected and the server survives', async () => {
    await post('/api/login', { name: 'x', pass: 'y'.repeat(20000) }).catch(() => null);
    expect((await fetch(base() + '/healthz')).status).toBe(200);
  });

  it('logged-in players earn XP for kills; the account name is used; no double login', async () => {
    const reg = await (await post('/api/register', { name: 'Fragger', pass: 'abcdef' })).json() as { token: string };
    const A = (await connectBot(ctx.url, ctx.origin, { name: 'spoofed', room: 'xp', token: reg.token }))!;
    const B = (await connectBot(ctx.url, ctx.origin, { name: 'Dummy', room: 'xp' }))!;
    const room = ctx.server.game.rooms.rooms.get('xp')!;
    expect(room.players.get(A.id)!.name).toBe('Fragger');
    killPlayer(room, room.players.get(A.id)!, room.players.get(B.id)!, true, 'raider');
    await sleep(150);
    const prog = A.events.find((e) => e.t === 'prog');
    expect(prog && prog.t === 'prog' && prog.xp).toBe(150);
    expect(ctx.server.game.accounts!.get('fragger')!.kills).toBe(1);
    const dup = await connectBot(ctx.url, ctx.origin, { name: 'again', room: 'xp', token: reg.token });
    expect(dup === null || dup.events.some((e) => e.t === 'err')).toBe(true);
    // a forged token is just a guest
    const G = (await connectBot(ctx.url, ctx.origin, { name: 'Guest', room: 'xp', token: 'f'.repeat(64) }))!;
    expect(ctx.server.game.rooms.rooms.get('xp')!.players.get(G.id)!.account).toBeNull();
  });
});

describe('friends', () => {
  it('add, list, remove, validate', async () => {
    const s = new AccountStore(null);
    await s.register('Alice_1', 'password1'); await s.register('Bob_22', 'password1');
    expect(s.addFriend('alice_1', 'nobody')).toBe('unknown');
    expect(s.addFriend('alice_1', 'ALICE_1')).toBe('self');
    expect(s.addFriend('alice_1', 'bob_22')).toBe('ok');
    expect(s.addFriend('alice_1', 'Bob_22')).toBe('ok'); // idempotent
    expect(s.friendKeys('alice_1')).toEqual(['bob_22']);
    s.removeFriend('alice_1', 'BOB_22');
    expect(s.friendKeys('alice_1')).toEqual([]);
  });
  it('API: needs sign-in, shows online room', async () => {
    const ctx = await startServer();
    const base = `http://127.0.0.1:${ctx.port}`;
    const reg = async (name: string) => (await (await fetch(base + '/api/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, pass: 'abcdef' }) })).json()) as { token: string };
    const a = await reg('Frienda'), b = await reg('Friendb');
    expect((await fetch(base + '/api/friends')).status).toBe(401);
    const hdr = { Authorization: `Bearer ${a.token}`, 'Content-Type': 'application/json' };
    expect((await fetch(base + '/api/friends', { method: 'POST', headers: hdr, body: JSON.stringify({ name: 'Friendb' }) })).status).toBe(200);
    expect((await fetch(base + '/api/friends', { method: 'POST', headers: hdr, body: JSON.stringify({ name: 'ghost' }) })).status).toBe(400);
    let rows = (await (await fetch(base + '/api/friends', { headers: hdr })).json()) as { online: boolean; room: string | null }[];
    expect(rows[0]!.online).toBe(false);
    await connectBot(ctx.url, ctx.origin, { name: 'x', room: 'hangout', token: b.token });
    rows = (await (await fetch(base + '/api/friends', { headers: hdr })).json()) as typeof rows;
    expect(rows[0]).toMatchObject({ online: true, room: 'hangout' });
    await ctx.server.close();
  });
});

describe('AccountStore database', () => {
  it('imports an old accounts.json once and keeps the original', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coj-'));
    const salt = 'aa'.repeat(16), hash = 'bb'.repeat(32);
    const old = { accounts: { oldie: { name: 'Oldie', salt, hash, created: 1, xp: 900, kills: 5, deaths: 2, wins: 1, losses: 0, friends: ['pal'], classes: null }, pal: { name: 'Pal', salt, hash, created: 2, xp: 10, kills: 0, deaths: 0, wins: 0, losses: 0, classes: null } }, sessions: {} };
    fs.writeFileSync(path.join(dir, 'accounts.json'), JSON.stringify(old));
    const s = new AccountStore(path.join(dir, 'accounts.db'));
    expect(s.get('oldie')!.xp).toBe(900);
    expect(s.friendKeys('oldie')).toEqual(['pal']);
    expect(fs.existsSync(path.join(dir, 'accounts.json.migrated'))).toBe(true);
    s.close();
    expect(new AccountStore(path.join(dir, 'accounts.db')).get('pal')!.name).toBe('Pal');
    fs.rmSync(dir, { recursive: true });
  });
  it('writes a consistent backup', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coj-'));
    const s = new AccountStore(path.join(dir, 'accounts.db'));
    await s.register('Backed', 'secret-pass');
    s.startBackups(path.join(dir, 'backups'));
    const out = s.backupNow()!;
    s.close();
    expect(new AccountStore(out).get('backed')!.name).toBe('Backed');
    fs.rmSync(dir, { recursive: true });
  });
});
