/** Validates untrusted client JSON into typed messages. Anything malformed becomes `null`. */
import type { ClientMsg, CmdTuple } from '@shared/protocol';
import { MAX_ROOM_NAME } from '@shared/constants';

const ROOM_NAME = new RegExp(`^[a-z0-9_-]{1,${MAX_ROOM_NAME}}$`);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isBit = (v: unknown): v is 0 | 1 => v === 0 || v === 1 || v === true || v === false;
const bit = (v: unknown): 0 | 1 => (v === 1 || v === true ? 1 : 0);

export function parseClientMessage(raw: string): ClientMsg | null {
  let m: unknown;
  try { m = JSON.parse(raw); } catch { return null; }
  if (!m || typeof m !== 'object') return null;
  const o = m as Record<string, unknown>;
  switch (o.t) {
    case 'join': {
      const room = typeof o.room === 'string' && ROOM_NAME.test(o.room) ? o.room : 'main';
      return { t: 'join', name: typeof o.name === 'string' ? o.name : '', room, loadout: o.loadout, map: o.map, token: o.token, mode: o.mode, rejoin: typeof o.rejoin === 'string' ? o.rejoin.slice(0, 40) : undefined, cos: o.cos };
    }
    case 'c': {
      if (!Array.isArray(o.c)) return null;
      const c: CmdTuple[] = [];
      for (const x of o.c.slice(0, 16)) {
        if (!Array.isArray(x) || x.length < 6) continue;
        const [seq, f, s, j, yaw, pitch, cr, ln, sp] = x as unknown[];
        if (!Number.isInteger(seq) || !isNum(f) || !isNum(s) || !isBit(j) || !isNum(yaw) || !isNum(pitch)) continue;
        // analog stick input is allowed; magnitude is clamped (and the sim normalises diagonals)
        c.push([seq as number, Math.round(Math.max(-1, Math.min(1, f)) * 100) / 100, Math.round(Math.max(-1, Math.min(1, s)) * 100) / 100, bit(j), yaw, pitch, isBit(cr) ? bit(cr) : 0, ln === -1 || ln === 1 ? ln : 0, isBit(sp) ? bit(sp) : 0]);
      }
      return { t: 'c', c };
    }
    case 'f':
      if (!isNum(o.yaw) || !isNum(o.pitch)) return null;
      return { t: 'f', yaw: o.yaw, pitch: o.pitch, ads: bit(o.ads), d: isNum(o.d) ? o.d : 100 };
    case 'g':
      if (!isNum(o.yaw) || !isNum(o.pitch)) return null;
      return { t: 'g', yaw: o.yaw, pitch: o.pitch };
    case 'use':
      if (!isNum(o.yaw) || !isNum(o.pitch)) return null;
      return { t: 'use', yaw: o.yaw, pitch: o.pitch };
    case 'w':
      return o.i === 0 || o.i === 1 ? { t: 'w', i: o.i } : null;
    case 'r': return { t: 'r' };
    case 'loadout': return { t: 'loadout', l: o.l };
    case 'pong': return isNum(o.n) ? { t: 'pong', n: o.n } : null;
    case 'chat': return typeof o.m === 'string' ? { t: 'chat', m: o.m } : null;
    case 'act':
      return { t: 'act', on: o.on === 1 ? 1 : 0 };
    case 'mark':
      if (!isNum(o.yaw) || !isNum(o.pitch)) return null;
      return { t: 'mark', yaw: o.yaw, pitch: o.pitch };
    case 'report':
      if (!Number.isInteger(o.id) || (o.r !== 'cheat' && o.r !== 'abuse' && o.r !== 'grief')) return null;
      return { t: 'report', id: o.id as number, r: o.r };
    case 'dbg': return { t: 'dbg', on: bit(o.on) };
    default: return null;
  }
}
