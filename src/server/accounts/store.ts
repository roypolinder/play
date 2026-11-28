/**
 * Accounts, persisted as one JSON file (atomic writes). Passwords are hashed with scrypt; session tokens are
 * random 256-bit values stored only as SHA-256 hashes. In-memory only when `file` is null (tests).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { AuthResult, LeaderRow, Profile } from '@shared/api';
import { DEFAULT_CLASSES, sanitizeLoadout } from '@shared/loadout';
import { levelFor } from '@shared/progression';
import { START_MMR } from '@shared/ranks';
import { normaliseEmail } from './mailer';

const scrypt = promisify(crypto.scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
const NAME_RE = /^[A-Za-z0-9_.-]{3,16}$/;
const SESSION_MS = 30 * 24 * 3600 * 1000;
const MAX_ACCOUNTS = 5000;
export const MAX_SAVED_CLASSES = 5;

interface Account {
  name: string; salt: string; hash: string; created: number;
  xp: number; kills: number; deaths: number; wins: number; losses: number;
  mmr?: number; rGames?: number; rWins?: number;
  friends?: string[];
  /** Normalised email (one account per mailbox). Accounts from before email confirmation have none. */
  email?: string;
  /** false = waiting for the confirmation link. Missing = confirmed (older accounts). */
  verified?: boolean;
  vHash?: string; vExp?: number; vSent?: number[];
  classes: unknown[] | null;
}
interface Db { accounts: Record<string, Account>; sessions: Record<string, { key: string; exp: number }> }

const sha = (s: string): string => crypto.createHash('sha256').update(s).digest('hex');
export type AuthError = 'name' | 'password' | 'taken' | 'credentials' | 'full' | 'email' | 'emailtaken' | 'unverified' | 'cooldown';
export interface Pending { pending: true; email: string; token: string }
const VERIFY_MS = 24 * 3600 * 1000;

export class AccountStore {
  private db: Db = { accounts: {}, sessions: {} };
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly file: string | null) {
    if (file) {
      try { this.db = { accounts: {}, sessions: {}, ...(JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<Db>) }; } catch { /* first run */ }
    }
  }

  private save(): void {
    if (!this.file || this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; this.flush(); }, 500);
    this.timer.unref();
  }

  flush(): void {
    if (!this.file) return;
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    const tmp = this.file + '.tmp';
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(this.db), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }

  private profile(a: Account): Profile {
    return { name: a.name, xp: a.xp, level: levelFor(a.xp), kills: a.kills, deaths: a.deaths, wins: a.wins, losses: a.losses, mmr: a.mmr ?? START_MMR, rankedGames: a.rGames ?? 0, classes: a.classes };
  }

  private issue(key: string): string {
    const now = Date.now();
    for (const [h, s] of Object.entries(this.db.sessions)) if (s.exp < now) delete this.db.sessions[h];
    const token = crypto.randomBytes(32).toString('hex');
    this.db.sessions[sha(token)] = { key, exp: now + SESSION_MS };
    this.save();
    return token;
  }

  /** Remove accounts that never confirmed their email (frees the name and the address). */
  private purgeUnverified(now: number): void {
    for (const [k, a] of Object.entries(this.db.accounts)) if (a.verified === false && (a.vExp ?? 0) < now) delete this.db.accounts[k];
  }

  /**
   * `verify`: require email confirmation. Returns a pending result (with the token to mail) instead of a session.
   * One account per (normalised) email address.
   */
  async register(name: string, pass: string, rawEmail = '', verify = false): Promise<AuthResult | Pending | AuthError> {
    if (!NAME_RE.test(name)) return 'name';
    if (typeof pass !== 'string' || pass.length < 6 || pass.length > 100) return 'password';
    this.purgeUnverified(Date.now());
    const email = normaliseEmail(String(rawEmail));
    if (verify && !email) return 'email';
    if (email && Object.values(this.db.accounts).some((a) => a.email === email)) return 'emailtaken';
    const key = name.toLowerCase();
    if (this.db.accounts[key]) return 'taken';
    if (Object.keys(this.db.accounts).length >= MAX_ACCOUNTS) return 'full';
    const salt = crypto.randomBytes(16);
    const hash = (await scrypt(pass, salt, 32)).toString('hex');
    if (this.db.accounts[key]) return 'taken'; // lost a race while hashing
    const a: Account = { name, salt: salt.toString('hex'), hash, created: Date.now(), xp: 0, kills: 0, deaths: 0, wins: 0, losses: 0, classes: null };
    if (email) a.email = email;
    this.db.accounts[key] = a;
    if (verify && email) {
      a.verified = false;
      const token = this.newVerifyToken(a);
      this.save();
      return { pending: true, email, token };
    }
    return { token: this.issue(key), profile: this.profile(a) };
  }

  private newVerifyToken(a: Account): string {
    const token = crypto.randomBytes(24).toString('hex');
    a.vHash = sha(token);
    a.vExp = Date.now() + VERIFY_MS;
    a.vSent = [...(a.vSent ?? []).filter((t) => Date.now() - t < VERIFY_MS), Date.now()];
    return token;
  }

  /** Confirm an email from the link. Returns true on success. */
  verifyEmail(token: unknown): boolean {
    if (typeof token !== 'string' || token.length !== 48) return false;
    const h = sha(token), now = Date.now();
    const a = Object.values(this.db.accounts).find((x) => x.vHash === h && (x.vExp ?? 0) > now);
    if (!a) return false;
    a.verified = true; delete a.vHash; delete a.vExp;
    this.save();
    return true;
  }

  /** New confirmation mail for an unconfirmed account (needs the password; 60 s cooldown, 5 per day). */
  async resend(name: string, pass: string): Promise<{ email: string; token: string } | AuthError> {
    const a = this.db.accounts[String(name).toLowerCase()];
    const salt = a ? Buffer.from(a.salt, 'hex') : Buffer.alloc(16);
    const hash = await scrypt(String(pass).slice(0, 100), salt, 32);
    if (!a || !crypto.timingSafeEqual(hash, Buffer.from(a.hash, 'hex'))) return 'credentials';
    if (a.verified !== false || !a.email) return 'credentials';
    const sent = a.vSent ?? [];
    if (Date.now() - (sent[sent.length - 1] ?? 0) < 60_000 || sent.length >= 5) return 'cooldown';
    const token = this.newVerifyToken(a);
    this.save();
    return { email: a.email, token };
  }

  async login(name: string, pass: string): Promise<AuthResult | AuthError> {
    const key = String(name).toLowerCase();
    const a = this.db.accounts[key];
    // always do the hash work so timing doesn't reveal whether the name exists
    const salt = a ? Buffer.from(a.salt, 'hex') : Buffer.alloc(16);
    const hash = await scrypt(String(pass).slice(0, 100), salt, 32);
    if (!a || !crypto.timingSafeEqual(hash, Buffer.from(a.hash, 'hex'))) return 'credentials';
    if (a.verified === false) return 'unverified';
    return { token: this.issue(key), profile: this.profile(a) };
  }

  /** Account key for a session token, or null. */
  keyFor(token: unknown): string | null {
    if (typeof token !== 'string' || token.length !== 64) return null;
    const s = this.db.sessions[sha(token)];
    if (!s || s.exp < Date.now() || !this.db.accounts[s.key]) return null;
    return s.key;
  }

  friendKeys(key: string): string[] { return (this.db.accounts[key]?.friends ?? []).filter((k) => this.db.accounts[k]); }

  addFriend(key: string, name: string): 'ok' | 'unknown' | 'self' | 'limit' {
    const a = this.db.accounts[key], f = String(name).toLowerCase();
    if (!a) return 'unknown';
    if (f === key) return 'self';
    if (!this.db.accounts[f]) return 'unknown';
    a.friends ??= [];
    if (a.friends.includes(f)) return 'ok';
    if (a.friends.length >= 50) return 'limit';
    a.friends.push(f);
    this.save();
    return 'ok';
  }

  removeFriend(key: string, name: string): void {
    const a = this.db.accounts[key];
    if (!a?.friends) return;
    a.friends = a.friends.filter((k) => k !== String(name).toLowerCase());
    this.save();
  }

  mmrOf(key: string): number { return this.db.accounts[key]?.mmr ?? START_MMR; }
  levelOf(key: string): number { const a = this.db.accounts[key]; return a ? levelFor(a.xp) : 1; }

  /** Apply a ranked result; returns the new rating. */
  applyRanked(key: string, delta: number, won: boolean): number {
    const a = this.db.accounts[key];
    if (!a) return START_MMR;
    a.mmr = Math.max(0, (a.mmr ?? START_MMR) + delta);
    a.rGames = (a.rGames ?? 0) + 1;
    if (won) a.rWins = (a.rWins ?? 0) + 1;
    this.save();
    return a.mmr;
  }

  /** Top players: by rating (ranked games only) and by XP. */
  leaderboard(limit = 20): { ranked: LeaderRow[]; xp: LeaderRow[] } {
    const all = Object.values(this.db.accounts);
    const row = (a: Account): LeaderRow => ({ name: a.name, mmr: a.mmr ?? START_MMR, level: levelFor(a.xp), xp: a.xp, wins: a.wins, kills: a.kills, rankedGames: a.rGames ?? 0 });
    return {
      ranked: all.filter((a) => (a.rGames ?? 0) > 0).sort((x, y) => (y.mmr ?? START_MMR) - (x.mmr ?? START_MMR)).slice(0, limit).map(row),
      xp: [...all].sort((x, y) => y.xp - x.xp).slice(0, limit).map(row),
    };
  }

  /** Drop an unconfirmed account (e.g. the email could not be sent). */
  cancelPending(name: string): void {
    const k = String(name).toLowerCase();
    if (this.db.accounts[k]?.verified === false) { delete this.db.accounts[k]; this.save(); }
  }

  logout(token: string): void { delete this.db.sessions[sha(token)]; this.save(); }
  get(key: string): Profile | null { const a = this.db.accounts[key]; return a ? this.profile(a) : null; }
  displayName(key: string): string | null { return this.db.accounts[key]?.name ?? null; }

  saveClasses(key: string, classes: unknown): boolean {
    const a = this.db.accounts[key];
    if (!a || !Array.isArray(classes)) return false;
    const base = classes.slice(0, MAX_SAVED_CLASSES);
    a.classes = Array.from({ length: MAX_SAVED_CLASSES }, (_, i) => sanitizeLoadout(base[i] ?? DEFAULT_CLASSES[i]));
    this.save();
    return true;
  }

  /** Add match results; returns the new total XP. */
  addStats(key: string, d: { xp?: number; kills?: number; deaths?: number; wins?: number; losses?: number }): number {
    const a = this.db.accounts[key];
    if (!a) return 0;
    a.xp += d.xp ?? 0; a.kills += d.kills ?? 0; a.deaths += d.deaths ?? 0; a.wins += d.wins ?? 0; a.losses += d.losses ?? 0;
    this.save();
    return a.xp;
  }
}
