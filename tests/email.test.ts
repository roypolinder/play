import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { normaliseEmail } from '../src/server/accounts/mailer';
import { AccountStore } from '../src/server/accounts/store';
import { startServer } from './helpers';

describe('email normalisation', () => {
  it('lowercases, strips +tags, and collapses gmail aliases', () => {
    expect(normaliseEmail(' Roy.Test+spam@Gmail.com ')).toBe('roytest@gmail.com');
    expect(normaliseEmail('a.b@googlemail.com')).toBe('ab@gmail.com');
    expect(normaliseEmail('Me+x@Example.org')).toBe('me@example.org');
    expect(normaliseEmail('nope')).toBeNull();
    expect(normaliseEmail('a@b')).toBeNull();
  });
});

describe('store: confirmation', () => {
  it('pending until confirmed; one account per mailbox; unconfirmed expire', async () => {
    const s = new AccountStore(null);
    const r = await s.register('Mailer1', 'password1', 'x.y+1@gmail.com', true);
    expect(typeof r === 'object' && 'pending' in r).toBe(true);
    if (typeof r === 'string' || !('pending' in r)) return;
    expect(await s.login('Mailer1', 'password1')).toBe('unverified');
    expect(await s.register('Mailer2', 'password1', 'xy@gmail.com', true)).toBe('emailtaken'); // alias of the same mailbox
    expect(await s.register('Mailer3', 'password1', 'not-an-email', true)).toBe('email');
    expect(s.verifyEmail('0'.repeat(48))).toBe(false);
    expect(s.verifyEmail(r.token)).toBe(true);
    expect(s.verifyEmail(r.token)).toBe(false); // single use
    expect(typeof (await s.login('Mailer1', 'password1'))).toBe('object');
  });
  it('resend needs the password and has a cooldown', async () => {
    const s = new AccountStore(null);
    await s.register('Resender', 'password1', 'r@example.org', true);
    expect(await s.resend('Resender', 'wrong-pass')).toBe('credentials');
    expect(await s.resend('Resender', 'password1')).toBe('cooldown'); // a mail was just sent at registration
  });
});

describe('API with email confirmation on', () => {
  let ctx: Awaited<ReturnType<typeof startServer>>;
  const sent: { to: string; subject: string; text: string }[] = [];
  let failMail = false;
  beforeAll(async () => {
    ctx = await startServer({}, { mailer: { send: async (to, subject, text) => { if (failMail) throw new Error('smtp down'); sent.push({ to, subject, text }); } } });
  });
  afterAll(async () => { await ctx.server.close(); });
  const base = () => `http://127.0.0.1:${ctx.port}`;
  const post = (p: string, body: unknown) => fetch(base() + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  it('register -> mail -> cannot sign in -> link confirms -> sign in', async () => {
    const r = await post('/api/register', { name: 'Confirmed', pass: 'abcdef', email: 'Real.Person@Example.org' });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ pending: true });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe('real@example.org'.replace('real', 'real.person'));
    const link = /http\S*\/api\/verify\?token=([0-9a-f]{48})/.exec(sent[0]!.text);
    expect(link).not.toBeNull();
    const login1 = await post('/api/login', { name: 'Confirmed', pass: 'abcdef' });
    expect(login1.status).toBe(401);
    expect(((await login1.json()) as { error: string }).error).toContain('Confirm your email');
    const v = await fetch(`${base()}/api/verify?token=${link![1]}`, { redirect: 'manual' });
    expect(v.status).toBe(302);
    expect(v.headers.get('location')).toBe('/?verified=1');
    expect((await post('/api/login', { name: 'Confirmed', pass: 'abcdef' })).status).toBe(200);
    expect((await fetch(`${base()}/api/verify?token=bad`, { redirect: 'manual' })).headers.get('location')).toBe('/?verified=0');
  });

  it('the same mailbox cannot make a second account (aliases included)', async () => {
    await post('/api/register', { name: 'First_1', pass: 'abcdef', email: 'dup@example.org' });
    const r2 = await post('/api/register', { name: 'Second_2', pass: 'abcdef', email: 'DUP+two@example.org' });
    expect(r2.status).toBe(409);
  });

  it('email is required and must look real', async () => {
    expect((await post('/api/register', { name: 'NoMail', pass: 'abcdef' })).status).toBe(400);
    expect((await post('/api/register', { name: 'BadMail', pass: 'abcdef', email: 'x@y' })).status).toBe(400);
  });

  it('if the mail cannot be sent, the account is not left behind', async () => {
    failMail = true;
    const r = await post('/api/register', { name: 'Unlucky', pass: 'abcdef', email: 'unlucky@example.org' });
    expect(r.status).toBe(502);
    failMail = false;
    expect((await post('/api/register', { name: 'Unlucky', pass: 'abcdef', email: 'unlucky@example.org' })).status).toBe(200); // name and mailbox are free again
  });

  it('limits new accounts per IP per hour', async () => {
    const lim = await startServer({ REGISTER_PER_HOUR: '4' }, { mailer: { send: async () => {} } });
    let limited = false;
    for (let i = 0; i < 8; i++) { const r = await fetch(`http://127.0.0.1:${lim.port}/api/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: `Spam_${i}`, pass: 'abcdef', email: `spam${i}@example.org` }) }); if (r.status === 429) limited = true; }
    await lim.server.close();
    expect(limited).toBe(true);
  });
});
