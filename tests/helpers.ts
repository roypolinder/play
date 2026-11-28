import WebSocket from 'ws';
import type { ClientMsg, ServerMsg, MeState, PlayerSnap } from '@shared/protocol';
import { MAPS, type MapDef } from '@shared/maps';
import { createServer } from '../src/server/index';
import { loadConfig } from '../src/server/config';

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function startServer(extra: Record<string, string> = {}, deps: Parameters<typeof createServer>[1] = {}) {
  const cfg = loadConfig({ PORT: '0', HOST: '127.0.0.1', MAX_PER_IP: '20', DATA_DIR: '', UNLOCK_ALL: '1', REGISTER_PER_HOUR: '1000', REJOIN_GRACE_MS: '800', ...extra } as NodeJS.ProcessEnv);
  const server = createServer(cfg, deps);
  await server.listen(0, '127.0.0.1');
  const addr = server.http.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return { server, port, url: `ws://127.0.0.1:${port}/ws`, origin: `http://127.0.0.1:${port}` };
}

export interface Bot {
  ws: WebSocket;
  events: ServerMsg[];
  id: number;
  team: number;
  map: MapDef;
  spd: number;
  seq: number;
  me: MeState | null;
  players: PlayerSnap[];
  closed: boolean;
  send(m: ClientMsg | string): void;
  has(t: ServerMsg['t']): boolean;
  count(t: ServerMsg['t']): number;
}

export function connectBot(url: string, origin: string | null, join: Partial<Extract<ClientMsg, { t: 'join' }>> & { name: string; room: string }): Promise<Bot | null> {
  return new Promise((resolve) => {
    const ws = new WebSocket(url, origin ? { headers: { Origin: origin } } : undefined);
    const bot: Bot = {
      ws, events: [], id: 0, team: -1, map: MAPS.warehouse, spd: 1, seq: 0, me: null, players: [], closed: false,
      send: (m) => ws.send(typeof m === 'string' ? m : JSON.stringify(m)),
      has: (t) => bot.events.some((e) => e.t === t),
      count: (t) => bot.events.filter((e) => e.t === t).length,
    };
    ws.on('open', () => bot.send({ t: 'join', ...join }));
    ws.on('message', (d) => {
      const m = JSON.parse(d.toString()) as ServerMsg;
      if (m.t === 'welcome') { bot.id = m.id; bot.team = m.team; bot.map = MAPS[m.map]; }
      if (m.t === 'respawn') bot.spd = m.spd;
      if (m.t === 's') { bot.me = m.me; bot.players = m.p; }
      if (m.t === 'ping') bot.send({ t: 'pong', n: m.n });
      bot.events.push(m);
    });
    ws.on('error', () => resolve(null));
    ws.on('unexpected-response', () => resolve(null));
    ws.on('close', () => { bot.closed = true; });
    setTimeout(() => resolve(bot), 350);
  });
}
