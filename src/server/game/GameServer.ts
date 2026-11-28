/** Owns rooms; routes validated client messages to the game systems; drives the tick loop. */
import type { ClientMsg } from '@shared/protocol';
import { SNAPSHOT_MS } from '@shared/constants';
import { sanitizeLoadout, type Loadout } from '@shared/loadout';
import { applyUnlocks } from '@shared/unlocks';
import { sanitizeSettings, type LobbyEntry } from '@shared/lobby';
import { isMapChoice } from '@shared/maps';
import type { RoomInfo } from '@shared/api';
import type { Config } from '../config';
import type { AccountStore } from '../accounts/store';
import type { AntiCheat } from '../anticheat/AntiCheat';
import type { Session } from '../net/session';
import type { Room } from './Room';
import { Player } from './Player';
import { BotSession } from './bots/BotSession';
import { RoomManager } from './RoomManager';
import { applyCommands } from './systems/movement';
import { shoot, startReload, switchSlot } from './systems/combat';
import { simulateGrenades, throwGrenade } from './systems/grenades';
import { useStreak } from './systems/streaks';
import { boardMsg, pickTeam, spawnPlayer, tickMatch } from './systems/match';
import { sendSnapshots } from './systems/snapshot';
import { balanceBots, freeSlotFor, humans, tickBots } from './systems/bots';
import { forfeit } from './systems/ranked';
import { scoreTarget, tickFlags } from './systems/flags';

function cleanName(s: string): string {
  const out = s.replace(/[^\p{L}\p{N} _.\-]/gu, '').trim().slice(0, 16);
  return out || 'Player';
}

export class GameServer {
  readonly rooms: RoomManager;
  private timers: NodeJS.Timeout[] = [];

  constructor(private readonly cfg: Pick<Config, 'maxPerRoom' | 'maxRooms' | 'scoreLimit' | 'afkKickMs' | 'unlockAll' | 'rejoinGraceMs'>, readonly accounts: AccountStore | null = null, readonly ac: AntiCheat | null = null) {
    this.rooms = new RoomManager(cfg.maxRooms, cfg.maxPerRoom, accounts, ac);
  }

  start(): void {
    this.timers.push(setInterval(() => this.tick(Date.now()), SNAPSHOT_MS));
    this.timers.push(setInterval(() => {
      for (const room of this.rooms.rooms.values()) room.broadcast(boardMsg(room));
    }, 5000));
  }

  /** Read-only room summary for the menu (does not create the room). */
  /** Name of the room an account is playing in right now, if any. */
  whereIs(key: string): string | null {
    for (const r of this.rooms.rooms.values()) for (const p of r.players.values()) if (p.account === key && !p.detachedAt) return r.name;
    return null;
  }

  get unlockAll(): boolean { return this.cfg.unlockAll; }

  roomInfo(name: string): RoomInfo {
    const room = this.rooms.rooms.get(name);
    if (!room) return { exists: false, max: this.cfg.maxPerRoom };
    return {
      exists: true, map: room.map.id, rotating: room.rotating, players: humans(room).length, max: room.capacity,
      teamSize: room.settings.teamSize, bots: room.settings.bots, scoreLimit: room.settings.scoreLimit, state: room.state,
    };
  }

  /** Public games for the browser (joinable ones first). */
  listPublic(): LobbyEntry[] {
    return [...this.rooms.rooms.values()]
      .filter((r) => r.settings.isPublic && humans(r).length > 0)
      .map((r): LobbyEntry => ({
        name: r.name, map: r.map.id, mode: r.settings.mode, teamSize: r.settings.teamSize, bots: r.settings.bots, scoreLimit: r.settings.scoreLimit,
        humans: humans(r).length, capacity: r.capacity, state: r.state,
      }))
      .sort((a, b) => Number(b.humans < b.capacity) - Number(a.humans < a.capacity) || b.humans - a.humans)
      .slice(0, 30);
  }

  stop(): void { for (const t of this.timers) clearInterval(t); this.timers = []; }

  tick(now: number): void {
    for (const room of this.rooms.rooms.values()) {
      for (const p of [...room.players.values()]) {
        if (p.detachedAt && now - p.detachedAt > this.cfg.rejoinGraceMs) { this.leave(p); continue; }
        if (!p.isBot && !p.detachedAt && p.alive && now - p.lastActive > this.cfg.afkKickMs) { p.send({ t: 'err', m: 'You were kicked for being inactive.' }); p.session.close(); }
      }
      tickMatch(room, now);
      tickFlags(room, now);
      tickBots(room, now);
      room.runScheduled(now);
      simulateGrenades(room, now);
      sendSnapshots(room, now);
    }
  }

  onMessage(session: Session, msg: ClientMsg): void {
    const now = Date.now();
    const p = session.player;
    if (!p) {
      if (msg.t === 'join') this.join(session, msg);
      return;
    }
    switch (msg.t) {
      case 'c': applyCommands(p, msg.c, now); break;
      case 'f': p.lastActive = now; shoot(p.room, p, msg, now); break;
      case 'g': p.lastActive = now; throwGrenade(p.room, p, msg.yaw, msg.pitch, now); break;
      case 'use': p.lastActive = now; useStreak(p.room, p, msg.yaw, msg.pitch, now); break;
      case 'r': p.lastActive = now; if (p.alive) startReload(p, now); break;
      case 'w': p.lastActive = now; switchSlot(p, msg.i, now); break;
      case 'loadout': p.pending = this.allowed(p.account, msg.l); break; // applies on next spawn
      case 'pong':
        if (msg.n === p.pingN && p.pingSent) { p.rtt = p.rtt * 0.7 + (now - p.pingSent) * 0.3; p.pingSent = 0; }
        break;
      case 'chat': {
        if (now - p.lastChat < 800) break;
        p.lastChat = now;
        p.lastActive = now;
        // eslint-disable-next-line no-control-regex
        const m = msg.m.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 100);
        if (m) p.room.broadcast({ t: 'chat', id: p.id, m });
        break;
      }
      case 'join': break; // already joined
    }
  }

  /** Sanitise a class and drop everything this player has not unlocked yet. */
  private allowed(account: string | null, raw: unknown): Loadout {
    const l = sanitizeLoadout(raw);
    if (this.cfg.unlockAll) return l;
    return applyUnlocks(l, account ? (this.accounts?.levelOf(account) ?? 1) : 1);
  }

  /** Ranked matchmaking: a waiting ranked room with a similar rating, or a fresh code to open a new one. */
  findRanked(key: string): { room: string; isNew: boolean } {
    const mmr = this.accounts?.mmrOf(key) ?? 1000;
    let best: { name: string; gap: number } | null = null;
    for (const r of this.rooms.rooms.values()) {
      if (!r.settings.ranked || r.state !== 'wait' || humans(r).length >= r.capacity) continue;
      if (humans(r).some((p) => p.account === key)) continue;
      const rm = humans(r).map((p) => this.accounts?.mmrOf(p.account ?? '') ?? 1000);
      const gap = Math.abs(rm.reduce((a, b) => a + b, 0) / Math.max(1, rm.length) - mmr);
      if (gap <= 350 && (!best || gap < best.gap)) best = { name: r.name, gap };
    }
    if (best) return { room: best.name, isNew: false };
    return { room: 'r' + Math.random().toString(36).slice(2, 8), isNew: true };
  }

  /** Same client coming back after a dropped connection: take the held slot back. */
  private tryRejoin(session: Session, msg: Extract<ClientMsg, { t: 'join' }>): boolean {
    const room = this.rooms.rooms.get(msg.room);
    if (!room) return false;
    const key = this.accounts?.keyFor(msg.token) ?? null;
    const p = [...room.players.values()].find((q) => q.detachedAt > 0 && ((typeof msg.rejoin === 'string' && q.rejoin === msg.rejoin) || (key !== null && q.account === key)));
    if (!p) return false;
    p.session = session;
    session.player = p;
    p.detachedAt = 0;
    p.lastActive = Date.now();
    p.lastSeq = 0;
    p.tokens = 30;
    this.welcome(room, p);
    spawnPlayer(room, p);
    room.broadcast(boardMsg(room));
    room.broadcast({ t: 'sys', m: `${p.name} reconnected` });
    return true;
  }

  private welcome(room: Room, p: Player): void {
    p.send({
      t: 'welcome', id: p.id, team: p.team, room: room.name, map: room.map.id, killLimit: scoreTarget(room.settings), mode: room.settings.mode, flags: room.flags.map((f) => ({ x: f.x, z: f.z })), teamSize: room.settings.teamSize,
      bots: room.settings.bots, waiting: room.state === 'wait', rejoin: p.rejoin, loadout: p.loadout,
      players: [...room.players.values()].map((q) => ({ id: q.id, name: q.name, team: q.team })),
    });
  }

  private join(session: Session, msg: Extract<ClientMsg, { t: 'join' }>): void {
    if (this.tryRejoin(session, msg)) return;
    let settings = sanitizeSettings(msg.mode, this.cfg.maxPerRoom, this.cfg.scoreLimit);
    const key = this.accounts?.keyFor(msg.token) ?? null;
    const ban = this.ac?.banned(session.ip, key);
    if (ban) { session.send({ t: 'err', m: `You are banned until ${new Date(ban.until).toLocaleString('en-GB')} (${ban.reason}).` }); session.close(); return; }
    const wantsRanked = !!msg.mode && typeof msg.mode === 'object' && (msg.mode as { ranked?: unknown }).ranked === true;
    if (wantsRanked) {
      if (!key) { session.send({ t: 'err', m: 'Ranked needs an account. Sign in first.' }); session.close(); return; }
      settings = { mode: 'tdm', teamSize: 2, bots: false, scoreLimit: 20, difficulty: 'normal', isPublic: false, ranked: true };
    }
    const existing = this.rooms.rooms.get(msg.room);
    if (existing?.settings.ranked && !key) { session.send({ t: 'err', m: 'This is a ranked room. Sign in to join.' }); session.close(); return; }
    const room = this.rooms.getOrCreate(msg.room, settings, isMapChoice(msg.map) ? msg.map : 'rotate');
    if (!room) { session.send({ t: 'err', m: 'Server is full (too many rooms).' }); session.close(); return; }
    if (!freeSlotFor(room)) { session.send({ t: 'err', m: 'Room is full.' }); session.close(); return; }
    if (key && [...room.players.values()].some((q) => q.account === key)) { session.send({ t: 'err', m: 'This account is already in the room.' }); session.close(); return; }
    const name = key ? (this.accounts?.displayName(key) ?? cleanName(msg.name)) : cleanName(msg.name);
    const p = new Player(room.nextId++, session, room, name, pickTeam(room), this.allowed(key, msg.loadout));
    p.account = key;
    session.player = p;
    room.players.set(p.id, p);
    this.welcome(room, p);
    spawnPlayer(room, p);
    balanceBots(room);
    room.broadcast(boardMsg(room));
    room.broadcast({ t: 'sys', m: `${p.name} joined` });
  }

  onDisconnect(session: Session): void {
    const p = session.player;
    if (!p || p.session !== session) return;
    // keep the slot for a while so a WiFi hiccup doesn't cost you the match
    if (p.room.state !== 'wait' || humans(p.room).length > 1) {
      p.detachedAt = Date.now();
      p.session = new BotSession();
      p.alive = false; p.respawnAt = 0; p.hp = 0;
      p.room.broadcast(boardMsg(p.room));
      return;
    }
    this.leave(p);
  }

  private leave(p: Player): void {
    const room = p.room;
    forfeit(room, p);
    room.players.delete(p.id);
    if (humans(room).length === 0) { room.players.clear(); this.rooms.removeIfEmpty(room); return; }
    balanceBots(room);
    room.broadcast(boardMsg(room));
    room.broadcast({ t: 'sys', m: `${p.name} left` });
  }
}
