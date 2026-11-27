/** WebSocket front door: origin/IP checks, flood limits, heartbeat. Hands validated messages to the game. */
import type http from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import type { ServerMsg } from '@shared/protocol';
import type { Config } from '../config';
import type { GameServer } from '../game/GameServer';
import type { Player } from '../game/Player';
import { parseClientMessage } from './parse';
import type { Session } from './session';

const MAX_PAYLOAD = 2048;
const MAX_MSGS_PER_SEC = 400;
const MAX_BUFFERED = 256 * 1024;
const LOSSY_BUFFER_LIMIT = 6 * 1024;
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

class WsSession implements Session {
  player: Player | null = null;
  alive = true;
  winStart = Date.now();
  winCount = 0;
  joinTimer: NodeJS.Timeout | null = null;
  constructor(readonly ws: WebSocket, readonly ip: string) {}
  send(msg: ServerMsg | string): void {
    if (this.ws.readyState !== 1 || this.ws.bufferedAmount > MAX_BUFFERED) return;
    this.ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg));
  }
  sendLossy(msg: string): void {
    if (this.ws.readyState !== 1 || this.ws.bufferedAmount > LOSSY_BUFFER_LIMIT) return;
    this.ws.send(msg);
  }
  close(): void { this.ws.close(); }
}

export function clientIp(req: http.IncomingMessage): string {
  const xff = req.headers['x-forwarded-for'];
  const fromProxy = LOOPBACK.has(req.socket.remoteAddress ?? '');
  if (fromProxy && typeof xff === 'string') return (xff.split(',')[0] ?? '').trim();
  return req.socket.remoteAddress ?? 'unknown';
}

export function originAllowed(req: http.IncomingMessage, allowed: string[]): boolean {
  const origin = req.headers.origin;
  if (!origin) return false;
  if (allowed.length) return allowed.includes(origin);
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}

export function attachGateway(server: http.Server, game: GameServer, cfg: Pick<Config, 'allowedOrigins' | 'maxPerIp'>): { close(): void } {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD, perMessageDeflate: false });
  const ipCounts = new Map<string, number>();
  const sessions = new Set<WsSession>();

  server.on('upgrade', (req: http.IncomingMessage, socket: Duplex, head: Buffer) => {
    let pathname = '';
    try { pathname = new URL(req.url ?? '', 'http://x').pathname; } catch { /* rejected below */ }
    const ip = clientIp(req);
    if (pathname !== '/ws' || !originAllowed(req, cfg.allowedOrigins) || (ipCounts.get(ip) ?? 0) >= cfg.maxPerIp) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      ipCounts.set(ip, (ipCounts.get(ip) ?? 0) + 1);
      const session = new WsSession(ws, ip);
      sessions.add(session);
      session.joinTimer = setTimeout(() => { if (!session.player) ws.terminate(); }, 5000);
      ws.on('pong', () => { session.alive = true; });
      ws.on('error', () => {});
      ws.on('message', (raw) => {
        const now = Date.now();
        if (now - session.winStart > 1000) { session.winStart = now; session.winCount = 0; }
        if (++session.winCount > MAX_MSGS_PER_SEC) { ws.terminate(); return; }
        const msg = parseClientMessage(raw.toString());
        if (!msg) return;
        game.onMessage(session, msg);
        if (session.player && session.joinTimer) { clearTimeout(session.joinTimer); session.joinTimer = null; }
      });
      ws.on('close', () => {
        sessions.delete(session);
        if (session.joinTimer) clearTimeout(session.joinTimer);
        const n = (ipCounts.get(ip) ?? 1) - 1;
        if (n <= 0) ipCounts.delete(ip); else ipCounts.set(ip, n);
        game.onDisconnect(session);
      });
    });
  });

  const heartbeat = setInterval(() => {
    for (const s of sessions) {
      if (!s.alive) { s.ws.terminate(); continue; }
      s.alive = false;
      s.ws.ping();
    }
  }, 5000);

  return {
    close() {
      clearInterval(heartbeat);
      for (const c of wss.clients) c.terminate();
      wss.close();
    },
  };
}
