import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import type { RoomInfo } from '@shared/api';
import { MAX_ROOM_NAME } from '@shared/constants';
import { clientIp } from './net/ip';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.json': 'application/json', '.map': 'application/json', '.woff2': 'font/woff2',
};

const SECURITY_HEADERS: Record<string, string> = {
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; " +
    "connect-src 'self' ws: wss:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; " +
    "frame-ancestors 'none'; form-action 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

export interface HttpApi { roomInfo(name: string): RoomInfo }

const ROOM_ROUTE = new RegExp(`^/api/room/([a-z0-9_-]{1,${MAX_ROOM_NAME}})$`);
const API_LIMIT = { windowMs: 10_000, max: 20 };

/** Static file server for the built client, plus /healthz and the small read-only room API. */
export function createHttpServer(distDir: string, api: HttpApi): http.Server {
  const root = path.resolve(distDir);
  const hits = new Map<string, { start: number; n: number }>();
  const server = http.createServer((req, res) => {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
    let urlPath: string;
    try { urlPath = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname); } catch { res.writeHead(400).end(); return; }
    if (urlPath === '/healthz') { res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok'); return; }
    if (urlPath.startsWith('/api/')) {
      // throttle per IP so room codes can't be scanned
      const ip = clientIp(req), now = Date.now();
      const h = hits.get(ip);
      if (!h || now - h.start > API_LIMIT.windowMs) hits.set(ip, { start: now, n: 1 });
      else if (++h.n > API_LIMIT.max) { res.writeHead(429, { 'Retry-After': '10' }).end(); return; }
      if (hits.size > 5000) hits.clear();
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
