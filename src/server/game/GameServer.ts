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
import { sendSnd, tickSnd } from './systems/snd';
import { sendSnapshots } from './systems/snapshot';
import { balanceBots, freeSlotFor, humans, tickBots } from './systems/bots';
import { forfeit } from './systems/ranked';
import { scoreTarget, tickFlags } from './systems/flags';
import { cosmeticUnlocked, isCosmeticId } from '@shared/cosmetics';
import { castMap, eyePos, lookDir } from '@shared/sim';
import { clamp, r2 } from '@shared/math';
import { hitZones } from './systems/combat';

/** Where reports go (set by the server; null = only the console). */
export type ReportSink = (line: Record<string, unknown>) => void;
const MARK_MS = 1200;
const MARK_RANGE = 120;

function cleanName(s: string): string {
  const out = s.replace(/[^\p{L}\p{N} _.\-]/gu, '').trim().slice(0, 16);
  return out || 'Player';
}

export class GameServer {
  readonly rooms: RoomManager;
  private timers: NodeJS.Timeout[] = [];

  /** Player reports are written here. */
  reportSink: ReportSink | null = null;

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
      tickSnd(room, now);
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
        if (m) {
          p.room.broadcast({ t: 'chat', id: p.id, m });
          p.chatLog.push(m);
          if (p.chatLog.length > 8) p.chatLog.shift();
        }
        break;
      }
      case 'mark': this.mark(p, msg.yaw, msg.pitch, now); break;
      case 'report': this.report(p, msg.id, msg.r, now); break;
      case 'dbg': p.dbg = msg.on === 1; break;
      case 'act': p.using = msg.on === 1; break;
      case 'join': break; // already joined
    }
  }

  /** Sanitise a class and drop everything this player has not unlocked yet (level, weapon level, camo challenges). */
  private allowed(account: string | null, raw: unknown): Loadout {
    const l = sanitizeLoadout(raw);
    if (this.cfg.unlockAll) return l;
    if (!account || !this.accounts) return applyUnlocks(l, 1);
    return applyUnlocks(l, this.accounts.levelOf(account), this.accounts.weaponProgress(account), this.accounts.prestigeOf(account));
  }

  /**
   * Ping marker: the server casts the ray itself (so nobody can mark a spot they can't see) and tells the team.
   * If an enemy is right under the crosshair, the marker sticks to them.
   */
  private mark(p: Player, yaw: number, pitch: number, now: number): void {
    if (!p.alive || now - p.lastMark < MARK_MS || !Number.isFinite(yaw) || !Number.isFinite(pitch)) return;
    p.lastMark = now;
    p.lastActive = now;
    const room = p.room;
    const [ox, oy, oz] = eyePos(p, p.yaw, room.map);
    const [dx, dy, dz] = lookDir(yaw, clamp(pitch, -1.55, 1.55));
    let t = castMap(room.map, ox, oy, oz, dx, dy, dz, MARK_RANGE);
    let enemy = 0;
    for (const q of room.players.values()) {
      if (!q.alive || q.team === p.team) continue;
      const h = hitZones(q, q, ox, oy, oz, dx, dy, dz);
      if (h && h.t < t) { t = h.t; enemy = q.id; }
    }
    if (t >= MARK_RANGE && !enemy) return;
    const msg = JSON.stringify({ t: 'mark', by: p.id, x: r2(ox + dx * t), y: r2(oy + dy * t), z: r2(oz + dz * t), e: enemy });
    for (const q of room.players.values()) if (q.team === p.team) q.send(msg);
  }

  /** Report a player: written to the reports log (with their recent chat), one report per target, rate limited. */
  private report(p: Player, id: number, reason: 'cheat' | 'abuse' | 'grief', now: number): void {
    const target = p.room.players.get(id);
    if (!target || target === p || target.isBot) return;
    const key = target.account ?? target.name;
    if (p.reported.has(key) || now - p.lastReport < 10_000) { p.send({ t: 'sys', m: 'You already reported that player (or are reporting too fast).' }); return; }
    p.reported.add(key);
    p.lastReport = now;
    const line = {
      at: new Date(now).toISOString(), room: p.room.name, reason,
      reporter: p.name, reporterAccount: p.account, target: target.name, targetAccount: target.account, targetIp: target.session.ip,
      targetKills: target.kills, targetDeaths: target.deaths, anticheatScore: Math.round(target.ac.score * 10) / 10, recentChat: target.chatLog.slice(-5),
    };
    if (this.reportSink) this.reportSink(line); else console.log('[callofjemoeder] report', JSON.stringify(line));
    p.send({ t: 'sys', m: `Thanks, your report about ${target.name} was sent.` });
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

  /** Cosmetic (must be unlocked; signed-in players also save their choice), prestige and weapon progress. */
  private applyAppearance(p: Player, cos: unknown): void {
    const acc = this.accounts, key = p.account;
    if (key && acc) {
      if (isCosmeticId(cos)) acc.setCosmetic(key, cos);
      p.cos = acc.cosmeticOf(key);
      p.prestige = acc.prestigeOf(key);
      p.wprog = acc.weaponProgress(key);
    } else p.cos = isCosmeticId(cos) && (this.cfg.unlockAll || cosmeticUnlocked(cos, 1, 0)) ? cos : 'standard';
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
    sendSnd(room, Date.now(), true);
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
    let existing = this.rooms.rooms.get(msg.room);
    // A room nobody is connected to any more (only players inside their reconnect grace) is stale: whoever opens the code
    // now with their own settings gets a fresh room. Otherwise "create custom game" would silently reuse the old settings.
    if (existing && !existing.settings.ranked && msg.mode && typeof msg.mode === 'object' && Object.keys(msg.mode).length && humans(existing).every((q) => q.detachedAt)) {
      for (const q of [...existing.players.values()]) existing.players.delete(q.id);
      this.rooms.rooms.delete(msg.room);
      existing = undefined;
    }
    if (existing?.settings.ranked && !key) { session.send({ t: 'err', m: 'This is a ranked room. Sign in to join.' }); session.close(); return; }
    const room = this.rooms.getOrCreate(msg.room, settings, isMapChoice(msg.map) ? msg.map : 'rotate');
    if (!room) { session.send({ t: 'err', m: 'Server is full (too many rooms).' }); session.close(); return; }
    if (!freeSlotFor(room)) { session.send({ t: 'err', m: 'Room is full.' }); session.close(); return; }
    if (key && [...room.players.values()].some((q) => q.account === key)) { session.send({ t: 'err', m: 'This account is already in the room.' }); session.close(); return; }
    const name = key ? (this.accounts?.displayName(key) ?? cleanName(msg.name)) : cleanName(msg.name);
    const p = new Player(room.nextId++, session, room, name, pickTeam(room), this.allowed(key, msg.loadout));
    p.account = key;
    this.applyAppearance(p, msg.cos);
    session.player = p;
    room.players.set(p.id, p);
    this.welcome(room, p);
    spawnPlayer(room, p);
    balanceBots(room);
    sendSnd(room, Date.now(), true);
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
