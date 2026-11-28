import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import type { RoomInfo, ServerEntry } from '@shared/api';
import type { LobbyEntry } from '@shared/lobby';
import type { AccountStore } from './accounts/store';
import type { Mailer } from './accounts/mailer';
import { MAX_ROOM_NAME } from '@shared/constants';
import { clientIp } from './net/ip';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary', '.png': 'image/png', '.ico': 'image/x-icon',
  '.json': 'application/json', '.map': 'application/json', '.woff2': 'font/woff2',
};

/** CSP; `extra` are the other game servers of the region picker (the client measures their ping). */
const csp = (extra: string[]): string =>
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; " +
  `connect-src 'self' ws: wss:${extra.map((u) => ' ' + u).join('')}; media-src 'self' blob:; object-src 'none'; base-uri 'none'; ` +
  "frame-ancestors 'none'; form-action 'none'";

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

export interface HttpApi { roomInfo(name: string): RoomInfo; listPublic(): LobbyEntry[]; findRanked(key: string): { room: string; isNew: boolean }; whereIs(key: string): string | null; unlockAll: boolean }

const ROOM_ROUTE = new RegExp(`^/api/room/([a-z0-9_-]{1,${MAX_ROOM_NAME}})$`);
const API_LIMIT = { windowMs: 10_000, max: 20 };

/** Static file server for the built client, plus /healthz and the small read-only room API. */
const AUTH_LIMIT = { windowMs: 60_000, max: 12 };
const REGISTER_LIMIT = { windowMs: 3600_000, max: 4 }; // new accounts per IP per hour
export interface MailCtx { mailer: Mailer | null; publicUrl: string; /** new accounts per IP per hour */ registerPerHour?: number }
const ERR_TEXT: Record<string, string> = {
  name: 'Name must be 3-16 letters, numbers, _ . -', password: 'Password must be 6-100 characters.',
  taken: 'That name is taken.', credentials: 'Wrong name or password.', full: 'Registration is closed.',
  email: 'Enter a valid email address.', emailtaken: 'That email address already has an account.',
  unverified: 'Confirm your email first: open the link we sent you (check spam).', cooldown: 'Please wait a minute before asking for another email.',
};

function readJson(req: http.IncomingMessage, cb: (body: Record<string, unknown> | null) => void): void {
  let size = 0;
  const chunks: Buffer[] = [];
  req.on('data', (c: Buffer) => { size += c.length; if (size > 8192) { req.destroy(); return; } chunks.push(c); });
  req.on('end', () => {
    try { const v: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8')); cb(v && typeof v === 'object' ? (v as Record<string, unknown>) : null); } catch { cb(null); }
  });
  req.on('error', () => cb(null));
}

export function createHttpServer(distDir: string, api: HttpApi, accounts: AccountStore | null = null, mail: MailCtx = { mailer: null, publicUrl: '' }, servers: ServerEntry[] = []): http.Server {
  const root = path.resolve(distDir);
  const hits = new Map<string, { start: number; n: number }>();
  const authHits = new Map<string, { start: number; n: number }>();
  const regHits = new Map<string, { start: number; n: number }>();
  const policy = csp(servers.map((e) => e.url).filter(Boolean));
  const serverList: ServerEntry[] = servers.length ? servers : [{ name: 'This server', region: '', url: '' }];
  const server = http.createServer((req, res) => {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
    res.setHeader('Content-Security-Policy', policy);
    let urlPath: string;
    try { urlPath = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname); } catch { res.writeHead(400).end(); return; }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      if (accounts && urlPath.startsWith('/api/')) { handleAccountApi(req, res, urlPath, accounts, authHits, api.whereIs.bind(api), mail, regHits); return; }
      res.writeHead(405).end(); return;
    }
    if (accounts && urlPath === '/api/verify') {
      const token = new URL(req.url ?? '/', 'http://x').searchParams.get('token');
      res.writeHead(302, { Location: accounts.verifyEmail(token) ? '/?verified=1' : '/?verified=0', 'Cache-Control': 'no-store' }).end();
      return;
    }
    if (accounts && (urlPath === '/api/me' || urlPath === '/api/friends')) { handleAccountApi(req, res, urlPath, accounts, authHits, api.whereIs.bind(api), mail, regHits); return; }
    // other regions' clients time this request to show a ping in the server picker
    if (urlPath === '/healthz') { res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' }).end('ok'); return; }
    if (urlPath.startsWith('/api/')) {
      // throttle per IP so room codes can't be scanned
      const ip = clientIp(req), now = Date.now();
      const h = hits.get(ip);
      if (!h || now - h.start > API_LIMIT.windowMs) hits.set(ip, { start: now, n: 1 });
      else if (++h.n > API_LIMIT.max) { res.writeHead(429, { 'Retry-After': '10' }).end(); return; }
      if (hits.size > 5000) hits.clear();
      if (urlPath === '/api/info') { json(res, 200, { unlockAll: api.unlockAll }); return; }
      if (urlPath === '/api/servers') { json(res, 200, serverList); return; }
      if (urlPath === '/api/leaderboard' && accounts) { json(res, 200, accounts.leaderboard()); return; }
      if (urlPath === '/api/ranked/find' && accounts) {
        const key = accounts.keyFor(bearer(req));
        if (!key) { json(res, 401, { error: 'Sign in to play ranked.' }); return; }
        json(res, 200, api.findRanked(key));
        return;
      }
      if (urlPath === '/api/rooms') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(api.listPublic())); return; }
      const m = ROOM_ROUTE.exec(urlPath);
      if (!m) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(api.roomInfo(m[1] as string)));
      return;
    }
    if (urlPath.includes('\0')) { res.writeHead(400).end(); return; }
    if (urlPath === '/') urlPath = '/index.html';
    const file = path.resolve(root, '.' + urlPath);
    if (file !== root && !file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found'); return; }
      const ext = path.extname(file).toLowerCase();
      // Vite emits content-hashed files under /assets: safe to cache forever.
      const cache = urlPath.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
      res.writeHead(200, { 'Content-Type': MIME[ext] ?? 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': cache });
      if (req.method === 'HEAD') { res.end(); return; }
      const stream = fs.createReadStream(file);
      stream.on('error', () => { if (!res.headersSent) res.writeHead(500); res.end(); });
      stream.pipe(res);
    });
  });
  server.headersTimeout = 10000;
  server.requestTimeout = 15000;
  return server;
}

const json = (res: http.ServerResponse, code: number, body: unknown): void => {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(body));
};
const bearer = (req: http.IncomingMessage): string => /^Bearer ([0-9a-f]{64})$/.exec(req.headers.authorization ?? '')?.[1] ?? '';

function handleAccountApi(req: http.IncomingMessage, res: http.ServerResponse, urlPath: string, accounts: AccountStore, authHits: Map<string, { start: number; n: number }>, whereIs: (key: string) => string | null, mail: MailCtx, regHits: Map<string, { start: number; n: number }>): void {
  if (urlPath === '/api/friends' && req.method === 'GET') {
    const key = accounts.keyFor(bearer(req));
    if (!key) { json(res, 401, { error: 'Not signed in.' }); return; }
    const rows = accounts.friendKeys(key).map((k) => {
      const p = accounts.get(k)!;
      const room = whereIs(k);
      return { name: p.name, online: room !== null, room, level: p.level, mmr: p.mmr };
    }).sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name));
    json(res, 200, rows);
    return;
  }
  if (urlPath === '/api/me' && req.method === 'GET') {
    const key = accounts.keyFor(bearer(req));
    const p = key ? accounts.get(key) : null;
    if (!p) { json(res, 401, { error: 'Not signed in.' }); return; }
    json(res, 200, p);
    return;
  }
  if (req.method !== 'POST' && req.method !== 'PUT') { res.writeHead(405).end(); return; }
  if (urlPath === '/api/register' || urlPath === '/api/login' || urlPath === '/api/resend') {
    const ip = clientIp(req), now = Date.now();
    const h = authHits.get(ip);
    if (!h || now - h.start > AUTH_LIMIT.windowMs) authHits.set(ip, { start: now, n: 1 });
    else if (++h.n > AUTH_LIMIT.max) { res.writeHead(429, { 'Retry-After': '60' }).end(); return; }
    if (authHits.size > 5000) authHits.clear();
    if (urlPath === '/api/register') { // accounts are cheap to make: allow only a few per address per hour
      const r = regHits.get(ip);
      if (!r || now - r.start > REGISTER_LIMIT.windowMs) regHits.set(ip, { start: now, n: 1 });
      else if (++r.n > (mail.registerPerHour ?? REGISTER_LIMIT.max)) { json(res, 429, { error: 'Too many new accounts from your network. Try again later.' }); return; }
      if (regHits.size > 5000) regHits.clear();
    }
    readJson(req, (b) => {
      if (!b || typeof b.name !== 'string' || typeof b.pass !== 'string') { json(res, 400, { error: 'Bad request.' }); return; }
      const fail = (r: string) => json(res, r === 'credentials' || r === 'unverified' ? 401 : r === 'taken' || r === 'emailtaken' ? 409 : r === 'cooldown' ? 429 : 400, { error: ERR_TEXT[r] });
      const mailTo = async (name: string, email: string, token: string): Promise<boolean> => {
        try {
          await mail.mailer!.send(email, 'Confirm your Call of Jemoeder account', `Hi ${name},\n\nConfirm your account by opening this link (valid for 24 hours):\n${mail.publicUrl}/api/verify?token=${token}\n\nIf you did not sign up, ignore this email.`);
          return true;
        } catch { return false; }
      };
      if (urlPath === '/api/register') {
        void accounts.register(b.name, b.pass, typeof b.email === 'string' ? b.email : '', mail.mailer !== null).then(async (r) => {
          if (typeof r === 'string') { fail(r); return; }
          if ('pending' in r) {
            if (await mailTo(b.name as string, r.email, r.token)) json(res, 200, { pending: true });
            else { accounts.cancelPending(b.name as string); json(res, 502, { error: 'Could not send the confirmation email. Try again later.' }); }
            return;
          }
          json(res, 200, r);
        }).catch(() => json(res, 500, { error: 'Server error.' }));
      } else if (urlPath === '/api/resend') {
        void accounts.resend(b.name, b.pass).then(async (r) => {
          if (typeof r === 'string') { fail(r); return; }
          if (await mailTo(b.name as string, r.email, r.token)) json(res, 200, { pending: true }); else json(res, 502, { error: 'Could not send the email.' });
        }).catch(() => json(res, 500, { error: 'Server error.' }));
      } else {
        void accounts.login(b.name, b.pass).then((r) => { if (typeof r === 'string') fail(r); else json(res, 200, r); }).catch(() => json(res, 500, { error: 'Server error.' }));
      }
    });
    return;
  }
  const token = bearer(req);
  const key = accounts.keyFor(token);
  if (!key) { json(res, 401, { error: 'Not signed in.' }); return; }
  if (urlPath === '/api/friends' && req.method === 'POST') {
    readJson(req, (b) => {
      const r = b && typeof b.name === 'string' ? accounts.addFriend(key, b.name) : 'unknown';
      if (r === 'ok') json(res, 200, {}); else json(res, 400, { error: r === 'self' ? "That's you." : r === 'limit' ? 'Friend list is full.' : 'No player with that name.' });
    });
    return;
  }
  if (urlPath === '/api/friends/remove' && req.method === 'POST') {
    readJson(req, (b) => { if (b && typeof b.name === 'string') accounts.removeFriend(key, b.name); json(res, 200, {}); });
    return;
  }
  if (urlPath === '/api/logout' && req.method === 'POST') { accounts.logout(token); json(res, 200, {}); return; }
  if (urlPath === '/api/prestige' && req.method === 'POST') {
    const r = accounts.prestige(key);
    if (r === 'level') json(res, 400, { error: 'Reach the maximum level first.' });
    else if (r === 'max') json(res, 400, { error: 'You are already at the highest prestige.' });
    else if (!r) json(res, 401, { error: 'Not signed in.' });
    else json(res, 200, r);
    return;
  }
  if (urlPath === '/api/cosmetic' && req.method === 'PUT') {
    readJson(req, (b) => { if (b && accounts.setCosmetic(key, b.id)) json(res, 200, {}); else json(res, 400, { error: 'Not unlocked.' }); });
    return;
  }
  if (urlPath === '/api/classes' && req.method === 'PUT') {
    readJson(req, (b) => {
      if (!b || !accounts.saveClasses(key, b.classes)) { json(res, 400, { error: 'Bad request.' }); return; }
      json(res, 200, {});
    });
    return;
  }
  res.writeHead(404).end();
}
