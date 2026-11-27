// Authoritative game server: static files + WebSocket game rooms.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { step, PLAYER, rayAABB, castMap, lookDir, HIT } from '../shared/sim.js';
import { SPAWNS } from '../shared/map.js';
import { WEAPONS, MAX_HP } from '../shared/weapons.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(process.env.DIST_DIR || path.join(__dirname, '..', 'dist'));

const CFG = {
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || '127.0.0.1',
  allowedOrigins: (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
  maxPerRoom: Number(process.env.MAX_PER_ROOM || 8),
  maxRooms: Number(process.env.MAX_ROOMS || 20),
  maxPerIp: Number(process.env.MAX_PER_IP || 4),
  killLimit: Number(process.env.KILL_LIMIT || 20),
};
const SNAP_MS = 33;
const RESPAWN_MS = 3000;
const PROTECT_MS = 2000;
const INTERP_MS = 100; // must match client interpolation delay

const now = () => Date.now();
const r2 = (n) => Math.round(n * 100) / 100;
const r4 = (n) => Math.round(n * 10000) / 10000;

// ---------------------------------------------------------------- static files
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.ico': 'image/x-icon', '.json': 'application/json', '.map': 'application/json',
};
const SEC_HEADERS = {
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

const httpServer = http.createServer((req, res) => {
  for (const [k, v] of Object.entries(SEC_HEADERS)) res.setHeader(k, v);
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
  let urlPath;
  try { urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400).end(); return; }
  if (urlPath === '/healthz') { res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok'); return; }
  if (urlPath === '/') urlPath = '/index.html';
  const file = path.resolve(DIST, '.' + urlPath);
  if (file !== DIST && !file.startsWith(DIST + path.sep)) { res.writeHead(403).end(); return; }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found'); return; }
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
    });
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(file).pipe(res);
  });
});
httpServer.headersTimeout = 10000;
httpServer.requestTimeout = 15000;

// ---------------------------------------------------------------- websocket
const wss = new WebSocketServer({ noServer: true, maxPayload: 2048, perMessageDeflate: false });
const rooms = new Map();
const ipCounts = new Map();

function clientIp(req) {
  const xff = req.headers['x-forwarded-for'];
  const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
  if (local && typeof xff === 'string') return xff.split(',')[0].trim();
  return req.socket.remoteAddress || 'unknown';
}

function originOk(req) {
  const origin = req.headers.origin;
  if (!origin) return false;
  if (CFG.allowedOrigins.length) return CFG.allowedOrigins.includes(origin);
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}

httpServer.on('upgrade', (req, socket, head) => {
  let pathname = '';
  try { pathname = new URL(req.url, 'http://x').pathname; } catch { /* ignore */ }
  const ip = clientIp(req);
  if (pathname !== '/ws' || !originOk(req) || (ipCounts.get(ip) || 0) >= CFG.maxPerIp) {
    socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    ws.ip = ip;
    ipCounts.set(ip, (ipCounts.get(ip) || 0) + 1);
    onConnection(ws);
  });
});

function send(ws, obj) {
  if (ws.readyState !== 1 || ws.bufferedAmount > 256 * 1024) return;
  ws.send(typeof obj === 'string' ? obj : JSON.stringify(obj));
}
function broadcast(room, obj, except = null) {
  const msg = JSON.stringify(obj);
  for (const p of room.players.values()) if (p !== except) send(p.ws, msg);
}

// ---------------------------------------------------------------- game logic
function getRoom(name) {
  let room = rooms.get(name);
  if (!room) {
    if (rooms.size >= CFG.maxRooms) return null;
    room = { name, players: new Map(), nextId: 1, state: 'play', nextAt: 0 };
    rooms.set(name, room);
  }
  return room;
}

function cleanName(s) {
  if (typeof s !== 'string') return 'Player';
  s = s.replace(/[^\p{L}\p{N} _.\-]/gu, '').trim().slice(0, 16);
  return s || 'Player';
}

function spawnPlayer(room, p) {
  const others = [...room.players.values()].filter((q) => q !== p && q.alive);
  const scored = SPAWNS.map(([x, z, yaw]) => {
    let d = Infinity;
    for (const q of others) d = Math.min(d, Math.hypot(q.x - x, q.z - z));
    return { x, z, yaw, d: d + Math.random() * 6 };
  }).sort((a, b) => b.d - a.d);
  const s = scored[0];
  Object.assign(p, { x: s.x, y: 0, z: s.z, vx: 0, vy: 0, vz: 0, og: true, yaw: s.yaw, pitch: 0 });
  p.hp = MAX_HP;
  p.alive = true;
  p.weapon = 0;
  p.ammo = WEAPONS.map((w) => w.mag);
  p.reloadEnd = 0;
  p.reloading = false;
  p.nextFire = now() + 300;
  p.protectUntil = now() + PROTECT_MS;
  p.hist = [];
  send(p.ws, { t: 'respawn', x: r4(p.x), y: 0, z: r4(p.z), yaw: r2(p.yaw) });
}

function boardMsg(room) {
  return {
    t: 'board',
    p: [...room.players.values()].map((p) => [p.id, p.name, p.kills, p.deaths, Math.round(p.rtt)]),
  };
}

function tickWeapon(p, t) {
  if (p.reloading && t >= p.reloadEnd) {
    p.ammo[p.weapon] = WEAPONS[p.weapon].mag;
    p.reloading = false;
  }
}

function startReload(p, t) {
  const w = WEAPONS[p.weapon];
  if (p.reloading || p.ammo[p.weapon] >= w.mag) return;
  p.reloading = true;
  p.reloadEnd = t + w.reload * 1000;
}

function posAt(q, T) {
  const h = q.hist;
  if (!h.length || T >= h[h.length - 1].t) return q;
  if (T <= h[0].t) return h[0];
  for (let i = h.length - 1; i > 0; i--) {
    if (h[i - 1].t <= T) {
      const a = h[i - 1], b = h[i];
      const k = (T - a.t) / (b.t - a.t || 1);
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k };
    }
  }
  return h[0];
}

function handleShoot(room, p, msg) {
  const t = now();
  if (!p.alive || room.state !== 'play') return;
  tickWeapon(p, t);
  const w = WEAPONS[p.weapon];
  if (t < p.nextFire || p.reloading) return;
  if (p.ammo[p.weapon] <= 0) { startReload(p, t); return; }
  if (!Number.isFinite(msg.yaw) || !Number.isFinite(msg.pitch)) return;
  const yaw = msg.yaw, pitch = Math.max(-1.55, Math.min(1.55, msg.pitch));
  p.ammo[p.weapon]--;
  p.nextFire = t + w.rate * 1000 - 5;
  if (p.ammo[p.weapon] <= 0) startReload(p, t);

  const speed = Math.hypot(p.vx, p.vz);
  let spread = w.spread;
  if (p.weapon === 2 && (speed > 2 || !p.og)) spread = 0.04; // unscoped / moving sniper
  else if (p.weapon === 0) spread += Math.min(speed, 6) * 0.0015;

  const ox = p.x, oy = p.y + PLAYER.eye, oz = p.z;
  const rewind = t - Math.min(250, p.rtt / 2) - INTERP_MS;
  const targets = [];
  for (const q of room.players.values()) {
    if (q === p || !q.alive || t < q.protectUntil) continue;
    targets.push({ q, pos: posAt(q, rewind) });
  }

  const ends = [];
  const dmgBy = new Map();
  for (let i = 0; i < w.pellets; i++) {
    const [dx, dy, dz] = lookDir(
      yaw + (Math.random() - 0.5) * 2 * spread,
      pitch + (Math.random() - 0.5) * 2 * spread,
    );
    let best = castMap(ox, oy, oz, dx, dy, dz, w.range);
    let hit = null, head = false;
    for (const { q, pos } of targets) {
      const tb = rayAABB(ox, oy, oz, dx, dy, dz,
        pos.x - HIT.bodyHW, pos.y, pos.z - HIT.bodyHW, pos.x + HIT.bodyHW, pos.y + HIT.bodyH, pos.z + HIT.bodyHW);
      const th = rayAABB(ox, oy, oz, dx, dy, dz,
        pos.x - HIT.headHW, pos.y + HIT.bodyH, pos.z - HIT.headHW, pos.x + HIT.headHW, pos.y + HIT.headTop, pos.z + HIT.headHW);
      let tq = -1, isHead = false;
      if (tb >= 0 && (th < 0 || tb <= th)) tq = tb;
      else if (th >= 0) { tq = th; isHead = true; }
      if (tq >= 0 && tq < best) { best = tq; hit = q; head = isHead; }
    }
    ends.push([r2(ox + dx * best), r2(oy + dy * best), r2(oz + dz * best)]);
    if (hit) {
      let d = w.dmg * (head ? w.head : 1);
      if (w.falloff) d *= Math.max(0.3, 1 - (best / w.falloff) * 0.7);
      const e = dmgBy.get(hit) || { d: 0, head: false };
      e.d += d; e.head = e.head || head;
      dmgBy.set(hit, e);
    }
  }
  broadcast(room, { t: 'shot', id: p.id, w: p.weapon, o: [r2(ox), r2(oy), r2(oz)], e: ends }, p);

  for (const [q, { d, head }] of dmgBy) {
    q.hp -= d;
    const killed = q.hp <= 0;
    send(p.ws, { t: 'hit', d: Math.round(d), h: head ? 1 : 0, k: killed ? 1 : 0 });
    send(q.ws, { t: 'dmg', a: p.id, hp: Math.max(0, Math.ceil(q.hp)), d: Math.round(d) });
    if (killed) killPlayer(room, p, q, head);
  }
}

function killPlayer(room, killer, victim, head) {
  victim.alive = false;
  victim.hp = 0;
  victim.deaths++;
  victim.respawnAt = now() + RESPAWN_MS;
  killer.kills++;
  broadcast(room, { t: 'kill', k: killer.id, v: victim.id, w: killer.weapon, h: head ? 1 : 0 });
  send(victim.ws, { t: 'dead', by: killer.id, ms: RESPAWN_MS });
  broadcast(room, boardMsg(room));
  if (killer.kills >= CFG.killLimit && room.state === 'play') {
    room.state = 'over';
    room.nextAt = now() + 8000;
    broadcast(room, { t: 'over', w: killer.id, ms: 8000 });
  }
}

function handleCmds(p, arr) {
  if (!Array.isArray(arr)) return;
  const t = now();
  p.tokens = Math.min(30, p.tokens + ((t - p.lastRefill) / 1000) * 62);
  p.lastRefill = t;
  const n = Math.min(arr.length, 16);
  for (let i = 0; i < n; i++) {
    const c = arr[i];
    if (!Array.isArray(c) || c.length < 6) continue;
    const [seq, f, s, j, yaw, pitch] = c;
    if (!Number.isInteger(seq) || seq <= p.lastSeq) continue;
    p.lastSeq = seq;
    if (p.tokens < 1 || !p.alive) continue;
    if (!Number.isFinite(yaw) || !Number.isFinite(pitch) || !Number.isFinite(f) || !Number.isFinite(s)) continue;
    p.tokens--;
    step(p, { f: Math.sign(f), s: Math.sign(s), j: j === 1 || j === true, yaw });
    p.yaw = yaw;
    p.pitch = Math.max(-1.55, Math.min(1.55, pitch));
  }
}

function onMessage(ws, raw) {
  const t = now();
  if (t - ws.winStart > 1000) { ws.winStart = t; ws.winCount = 0; }
  if (++ws.winCount > 400) { ws.terminate(); return; }
  let msg;
  try { msg = JSON.parse(raw.toString()); } catch { return; }
  if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return;

  if (!ws.player) {
    if (msg.t !== 'join') return;
    const roomName = typeof msg.room === 'string' && /^[a-z0-9_-]{1,16}$/.test(msg.room) ? msg.room : 'main';
    const room = getRoom(roomName);
    if (!room) { send(ws, { t: 'err', m: 'Server is full (too many rooms).' }); ws.close(); return; }
    if (room.players.size >= CFG.maxPerRoom) { send(ws, { t: 'err', m: 'Room is full.' }); ws.close(); return; }
    const p = {
      ws, room, id: room.nextId++, name: cleanName(msg.name),
      x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, og: true, yaw: 0, pitch: 0,
      hp: MAX_HP, alive: false, weapon: 0, ammo: [], reloadEnd: 0, reloading: false, nextFire: 0,
      lastSeq: 0, tokens: 30, lastRefill: t, kills: 0, deaths: 0, respawnAt: 0, protectUntil: 0,
      hist: [], rtt: 100, pingN: 0, pingSent: 0, lastPing: 0, lastChat: 0,
    };
    ws.player = p;
    clearTimeout(ws.joinTimer);
    room.players.set(p.id, p);
    send(ws, {
      t: 'welcome', id: p.id, room: room.name, killLimit: CFG.killLimit,
      players: [...room.players.values()].map((q) => ({ id: q.id, name: q.name })),
    });
    spawnPlayer(room, p);
    broadcast(room, boardMsg(room));
    broadcast(room, { t: 'sys', m: `${p.name} joined` });
    return;
  }

  const p = ws.player, room = p.room;
  switch (msg.t) {
    case 'c': handleCmds(p, msg.c); break;
    case 'f': handleShoot(room, p, msg); break;
    case 'r':
      if (p.alive) startReload(p, t);
      break;
    case 'w': {
      const i = msg.i;
      if (!p.alive || !Number.isInteger(i) || i < 0 || i >= WEAPONS.length || i === p.weapon) break;
      tickWeapon(p, t);
      p.weapon = i;
      p.reloading = false;
      p.nextFire = Math.max(p.nextFire, t + 350);
      break;
    }
    case 'pong':
      if (msg.n === p.pingN && p.pingSent) {
        p.rtt = p.rtt * 0.7 + (t - p.pingSent) * 0.3;
        p.pingSent = 0;
      }
      break;
    case 'chat': {
      if (t - p.lastChat < 800 || typeof msg.m !== 'string') break;
      p.lastChat = t;
      // eslint-disable-next-line no-control-regex
      const m = msg.m.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 100);
      if (m) broadcast(room, { t: 'chat', id: p.id, m });
      break;
    }
    default: break;
  }
}

function onConnection(ws) {
  ws.winStart = now();
  ws.winCount = 0;
  ws.isAlive = true;
  ws.player = null;
  ws.joinTimer = setTimeout(() => { if (!ws.player) ws.terminate(); }, 5000);
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', (raw) => onMessage(ws, raw));
  ws.on('error', () => {});
  ws.on('close', () => {
    clearTimeout(ws.joinTimer);
    const n = (ipCounts.get(ws.ip) || 1) - 1;
    if (n <= 0) ipCounts.delete(ws.ip); else ipCounts.set(ws.ip, n);
    const p = ws.player;
    if (!p) return;
    const room = p.room;
    room.players.delete(p.id);
    if (room.players.size === 0) { rooms.delete(room.name); return; }
    broadcast(room, boardMsg(room));
    broadcast(room, { t: 'sys', m: `${p.name} left` });
  });
}

// ---------------------------------------------------------------- main loop
function tickRoom(room, t) {
  if (room.state === 'over' && t >= room.nextAt) {
    room.state = 'play';
    for (const p of room.players.values()) { p.kills = 0; p.deaths = 0; spawnPlayer(room, p); }
    broadcast(room, { t: 'newround' });
    broadcast(room, boardMsg(room));
  }
  const list = [];
  for (const p of room.players.values()) {
    if (!p.alive && room.state === 'play' && t >= p.respawnAt && p.respawnAt) { p.respawnAt = 0; spawnPlayer(room, p); }
    tickWeapon(p, t);
    if (p.alive) {
      p.hist.push({ t, x: p.x, y: p.y, z: p.z });
      while (p.hist.length && p.hist[0].t < t - 1000) p.hist.shift();
    }
    if (t - p.lastPing > 2000) {
      p.lastPing = t; p.pingN++; p.pingSent = t;
      send(p.ws, { t: 'ping', n: p.pingN });
    }
    list.push([p.id, r2(p.x), r2(p.y), r2(p.z), r2(p.yaw), r2(p.pitch),
      p.alive ? Math.max(1, Math.ceil(p.hp)) : 0, p.weapon, p.og ? 1 : 0, t < p.protectUntil ? 1 : 0]);
  }
  const shared = JSON.stringify(list);
  for (const p of room.players.values()) {
    const me = {
      x: r4(p.x), y: r4(p.y), z: r4(p.z), vx: r4(p.vx), vy: r4(p.vy), vz: r4(p.vz), og: p.og ? 1 : 0,
      a: p.ammo[p.weapon], rl: p.reloading ? 1 : 0,
    };
    send(p.ws, `{"t":"s","n":${t},"ack":${p.lastSeq},"me":${JSON.stringify(me)},"p":${shared}}`);
  }
}

setInterval(() => {
  const t = now();
  for (const room of rooms.values()) tickRoom(room, t);
}, SNAP_MS);

setInterval(() => {
  for (const room of rooms.values()) broadcast(room, boardMsg(room));
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 5000);

export { httpServer };

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  httpServer.listen(CFG.port, CFG.host, () => {
    console.log(`[callofjemoeder] listening on http://${CFG.host}:${CFG.port} (dist: ${DIST})`);
  });
  const shutdown = () => { wss.close(); httpServer.close(() => process.exit(0)); setTimeout(() => process.exit(0), 2000); };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
