/**
 * Anti-cheat. Movement, damage and fire rate are already server-authoritative, and enemy positions are only sent to
 * players who can see them. This module catches what remains: aim assistance (aimbot / silent aim / through-wall aim),
 * rapid fire and tampered input. Every detector adds weighted suspicion to the player; suspicion decays slowly.
 * Crossing the threshold kicks; repeated kicks lead to bans (see BanStore). Everything is logged as JSON lines.
 */
import fs from 'node:fs';
import path from 'node:path';
import { wrapAngle } from '@shared/math';
import { castMap, eyePos, lookDir } from '@shared/sim';
import type { Player } from '../game/Player';
import type { Room } from '../game/Room';
import { BanStore } from './bans';

export interface AcConfig { enabled: boolean; /** log only, never kick */ dryRun: boolean; dir: string }

const KICK_SCORE = 60;
const DECAY_PER_S = 0.1;          // suspicion lost per second
const FLICK_RATE = 60;            // rad/s (3400 deg/s) and more than FLICK_MIN rad: faster than any hand
const FLICK_MIN = 0.5;
const SILENT_AIM_LIMIT = 0.5;     // rad between the shot's aim and the view
const WALL_AIM_RAD = 0.02;        // ~1.1 degrees
const WINDOW = 40;                // shots remembered for the statistics

export interface AcState {
  score: number;
  lastDecay: number;
  shots: { hit: boolean; head: boolean; dist: number; wall: boolean; mism: number }[];
  fireTimes: number[];
  hard: number;       // hard violations (impossible input)
  droppedCmds: number;
  windowStart: number;
  lastFlagAt: Record<string, number>;
  /** After a (re)spawn the client may still be sending commands with its old view: don't judge those. */
  ignoreUntil: number;
  /** Last time the view was actually moving (an honest client's shot aim only differs from its view while it is turning). */
  lastTurnAt: number;
  /** Arrival time of the current and the previous command batch (turn speed is judged over real elapsed time). */
  batchAt: number;
  prevBatchAt: number;
}
export const newAcState = (): AcState => ({ score: 0, lastDecay: Date.now(), shots: [], fireTimes: [], hard: 0, droppedCmds: 0, windowStart: Date.now(), lastFlagAt: {}, ignoreUntil: 0, lastTurnAt: 0, batchAt: 0, prevBatchAt: 0 });

export class AntiCheat {
  readonly bans: BanStore;
  private readonly logFile: string | null;
  /** Recent events, newest last (for tests and for a quick look without opening the log). */
  readonly recent: { at: number; player: string; reason: string; weight: number; score: number }[] = [];

  constructor(readonly cfg: AcConfig) {
    this.bans = new BanStore(cfg.dir ? path.join(cfg.dir, 'bans.json') : null);
    this.logFile = cfg.dir ? path.join(cfg.dir, 'anticheat.log') : null;
  }

  /** Called when someone tries to join: banned by IP or account? */
  banned(ip: string, account: string | null): { until: number; reason: string } | null {
    return this.cfg.enabled ? this.bans.check([`ip:${ip}`, account ? `acct:${account}` : null]) : null;
  }

  // ---------------------------------------------------------------- detectors

  /** Every accepted movement command: impossible view changes. */
  onCommand(p: Player, yaw: number, pitch: number, now: number): void {
    if (!this.cfg.enabled || p.isBot || now < p.ac.ignoreUntil) return;
    const dy = Math.abs(wrapAngle(yaw - p.yaw)), dp = Math.abs(pitch - p.pitch);
    if (dy > 0.005 || dp > 0.005) p.ac.lastTurnAt = now;
    const ac = p.ac;
    if (ac.batchAt !== now) { ac.prevBatchAt = ac.batchAt; ac.batchAt = now; }
    const turn = Math.max(dy, dp);
    const secs = Math.max(0.004, (now - ac.prevBatchAt) / 1000);
    if (p.alive && ac.prevBatchAt > 0 && turn > FLICK_MIN && turn / secs > FLICK_RATE) {
      ac.hard++;
      this.flag(p, 'impossible-turn', 4, `${turn.toFixed(2)} rad in ${(secs * 1000) | 0} ms`, now, 150);
    }
  }

  /** Commands the rate limiter had to drop: a client sending far more input than a 60 Hz game can produce. */
  onDroppedCommands(p: Player, n: number, now: number): void {
    if (!this.cfg.enabled || p.isBot || n <= 0) return;
    p.ac.droppedCmds += n;
    if (now - p.ac.windowStart > 5000) {
      if (p.ac.droppedCmds > 150) this.flag(p, 'command-flood', 6, `${p.ac.droppedCmds} commands dropped in 5 s`, now, 5000);
      p.ac.droppedCmds = 0; p.ac.windowStart = now;
    }
  }

  /** Every fire request, accepted or not: far more attempts per second than the weapon can ever fire. */
  onFireAttempt(p: Player, now: number): void {
    if (!this.cfg.enabled || p.isBot) return;
    const t = p.ac.fireTimes;
    t.push(now);
    while (t.length && (t[0] as number) < now - 1000) t.shift();
    const maxPerSec = 1 / p.weapon.rate;
    if (t.length > maxPerSec * 1.6 + 4) this.flag(p, 'rapid-fire', 3, `${t.length} fire requests/s with a ${maxPerSec.toFixed(1)}/s weapon`, now, 2000);
  }

  /** A shot was fired. `hit`/`head`/`dist` come from the authoritative result. */
  onShot(room: Room, p: Player, msg: { yaw: number; pitch: number }, res: { hit: boolean; head: boolean; dist: number }, now: number): void {
    if (!this.cfg.enabled || p.isBot) return;
    const ac = p.ac;
    const settled = now >= ac.ignoreUntil;

    // 1) silent aim: the aim sent with the shot differs from the view. One mismatch proves nothing (a flick and a shot can
    //    land in the same frame, ahead of that frame's movement command), but cheats do it on nearly every shot: see below.
    const mism = Math.max(Math.abs(wrapAngle(msg.yaw - p.yaw)), Math.abs(msg.pitch - p.pitch));

    // 2) (rapid fire is judged on every attempt, see onFireAttempt)

    // 3) aiming through walls: shot lands within ~1 degree of an enemy that has not been visible for a while
    let wall = false;
    const [dx, dy, dz] = lookDir(msg.yaw, msg.pitch);
    const [ox, oy, oz] = eyePos(p, p.yaw, room.map);
    for (const q of room.players.values()) {
      if (q === p || q.team === p.team || !q.alive) continue;
      const tx = q.x - ox, ty = q.y + 1.2 - oy, tz = q.z - oz, d = Math.hypot(tx, ty, tz);
      if (d < 8 || d > 70) continue;
      const cosA = (dx * tx + dy * ty + dz * tz) / d;
      if (cosA < Math.cos(WALL_AIM_RAD * 2.5)) continue;
      const ang = Math.acos(Math.min(1, cosA));
      if (ang > WALL_AIM_RAD) continue;
      const blocked = castMap(room.map, ox, oy, oz, tx / d, ty / d, tz / d, d) < d - 0.5;
      if (blocked && now - (p.seen.get(q.id) ?? -1e9) > 1500) wall = true;
    }

    ac.shots.push({ hit: res.hit, head: res.head, dist: res.dist, wall, mism: settled ? mism : 0 });
    if (ac.shots.length > WINDOW) ac.shots.shift();
    const n = ac.shots.length;
    if (wall) {
      const walls = ac.shots.filter((s) => s.wall).length;
      if (walls >= 5) this.flag(p, 'wall-aim', 8, `${walls} of last ${n} shots aimed precisely at enemies behind walls`, now, 4000);
    }

    const last = ac.shots.slice(-15);
    if (last.length >= 15 && last.filter((s) => s.mism > SILENT_AIM_LIMIT).length >= 11) this.flag(p, 'silent-aim', 10, `${last.filter((s) => s.mism > SILENT_AIM_LIMIT).length} of the last 15 shots aimed away from the view`, now, 5000);

    // 4) inhuman accuracy: sustained near-perfect hit rate and headshot rate over a decent sample
    if (n >= 30 && n % 10 === 0) {
      const hits = ac.shots.filter((s) => s.hit);
      const acc = hits.length / n;
      const longHits = ac.shots.filter((s) => s.dist > 20);
      const headRate = hits.length ? hits.filter((s) => s.head).length / hits.length : 0;
      if (acc > 0.96 && longHits.length >= 12) this.flag(p, 'accuracy', 12, `${(acc * 100) | 0}% accuracy over ${n} shots`, now, 20000);
      if (hits.length >= 20 && headRate > 0.8) this.flag(p, 'headshots', 12, `${(headRate * 100) | 0}% headshots over ${hits.length} hits`, now, 20000);
    }
  }

  // ---------------------------------------------------------------- scoring

  /** Add suspicion. `cooldown`: ignore the same reason again within this many ms (so one event isn't counted 60 times). */
  flag(p: Player, reason: string, weight: number, detail: string, now: number, cooldown = 0): void {
    const ac = p.ac;
    if ((ac.lastFlagAt[reason] ?? 0) + cooldown > now) return;
    ac.lastFlagAt[reason] = now;
    ac.score = Math.max(0, ac.score - ((now - ac.lastDecay) / 1000) * DECAY_PER_S) + weight;
    ac.lastDecay = now;
    this.log({ at: now, player: p.name, account: p.account, ip: p.session.ip, room: p.room.name, reason, weight, score: Math.round(ac.score * 10) / 10, detail });
    this.recent.push({ at: now, player: p.name, reason, weight, score: ac.score });
    if (this.recent.length > 200) this.recent.shift();
    if (ac.score >= KICK_SCORE) this.punish(p, reason, now);
  }

  private punish(p: Player, reason: string, now: number): void {
    p.ac.score = 0;
    if (this.cfg.dryRun) { this.log({ at: now, player: p.name, action: 'would-kick', reason }); return; }
    const ban = this.bans.strike([`ip:${p.session.ip}`, p.account ? `acct:${p.account}` : null], reason, now);
    this.log({ at: now, player: p.name, account: p.account, ip: p.session.ip, action: ban ? 'ban' : 'kick', reason, until: ban?.until });
    p.send({ t: 'err', m: ban ? `Banned by anti-cheat (${reason}).` : 'Removed by anti-cheat for suspicious play.' });
    p.session.close();
  }

  private log(entry: Record<string, unknown>): void {
    if (!this.logFile) return;
    try {
      fs.mkdirSync(path.dirname(this.logFile), { recursive: true });
      fs.appendFileSync(this.logFile, JSON.stringify(entry) + '\n', { mode: 0o600 });
    } catch { /* ignore */ }
  }
}

