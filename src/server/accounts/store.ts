/**
 * Accounts, stored in a SQLite database (WAL mode, crash safe, transactional) instead of a JSON file.
 * Passwords are hashed with scrypt; session tokens are random 256-bit values stored only as SHA-256 hashes.
 * In-memory only when `file` is null (tests). An old accounts.json next to the database is imported once.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { promisify } from 'node:util';
import type { AuthResult, LeaderRow, Profile } from '@shared/api';
import { DEFAULT_CLASSES, sanitizeLoadout } from '@shared/loadout';
import { levelFor, MAX_LEVEL, MAX_PRESTIGE } from '@shared/progression';
import { isWeaponId, type WeaponId } from '@shared/weapons';
import type { ProgressMap, WeaponProgress } from '@shared/weaponxp';
import { cosmeticUnlocked, isCosmeticId, type CosmeticId } from '@shared/cosmetics';
import { START_MMR } from '@shared/ranks';
import { normaliseEmail } from './mailer';

const scrypt = promisify(crypto.scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
const NAME_RE = /^[A-Za-z0-9_.-]{3,16}$/;
const SESSION_MS = 30 * 24 * 3600 * 1000;
const MAX_ACCOUNTS = 5000;
export const MAX_SAVED_CLASSES = 5;

/** One row of the `accounts` table (`k` = lower-case username, the primary key). */
interface Row {
  k: string; name: string; salt: string; hash: string; created: number;
  xp: number; kills: number; deaths: number; wins: number; losses: number;
  mmr: number | null; rgames: number | null; rwins: number | null;
  email: string | null;
  /** 0 = waiting for the confirmation link. null/1 = confirmed (older accounts have no verification at all). */
  verified: number | null;
  vhash: string | null; vexp: number | null; vsent: string | null;
  classes: string | null;
  prestige: number | null;
  cosmetic: string | null;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS accounts (
  k TEXT PRIMARY KEY, name TEXT NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL, created INTEGER NOT NULL,
  xp INTEGER NOT NULL DEFAULT 0, kills INTEGER NOT NULL DEFAULT 0, deaths INTEGER NOT NULL DEFAULT 0,
  wins INTEGER NOT NULL DEFAULT 0, losses INTEGER NOT NULL DEFAULT 0,
  mmr INTEGER, rgames INTEGER, rwins INTEGER,
  email TEXT, verified INTEGER, vhash TEXT, vexp INTEGER, vsent TEXT,
  classes TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS accounts_email ON accounts(email) WHERE email IS NOT NULL;
CREATE INDEX IF NOT EXISTS accounts_vhash ON accounts(vhash) WHERE vhash IS NOT NULL;
CREATE TABLE IF NOT EXISTS sessions (h TEXT PRIMARY KEY, k TEXT NOT NULL REFERENCES accounts(k) ON DELETE CASCADE, exp INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS friends (
  k TEXT NOT NULL REFERENCES accounts(k) ON DELETE CASCADE,
  f TEXT NOT NULL REFERENCES accounts(k) ON DELETE CASCADE,
  PRIMARY KEY (k, f)
);
CREATE TABLE IF NOT EXISTS weapons (
  k TEXT NOT NULL REFERENCES accounts(k) ON DELETE CASCADE,
  w TEXT NOT NULL,
  xp INTEGER NOT NULL DEFAULT 0, kills INTEGER NOT NULL DEFAULT 0, heads INTEGER NOT NULL DEFAULT 0, longs INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (k, w)
);
`;
/** Columns added after the first release (ALTER TABLE ADD COLUMN when an older database is opened). */
const ADDED_COLUMNS: [string, string][] = [['prestige', 'INTEGER'], ['cosmetic', 'TEXT']];

const sha = (s: string): string => crypto.createHash('sha256').update(s).digest('hex');
export type AuthError = 'name' | 'password' | 'taken' | 'credentials' | 'full' | 'email' | 'emailtaken' | 'unverified' | 'cooldown';
export interface Pending { pending: true; email: string; token: string }
const VERIFY_MS = 24 * 3600 * 1000;

export class AccountStore {
  private readonly db: DatabaseSync;
  private readonly q = new Map<string, StatementSync>();
  /** Where the daily backups go (null = none). */
  private backupDir: string | null = null;

  /** @param file path of the SQLite database, or null for an in-memory database (tests). */
  constructor(private readonly file: string | null) {
    if (file) fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file ?? ':memory:');
    if (file) { this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;'); try { fs.chmodSync(file, 0o600); } catch { /* best effort */ } }
    this.db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    this.db.exec(SCHEMA);
    const cols = new Set((this.db.prepare('PRAGMA table_info(accounts)').all() as { name: string }[]).map((c) => c.name));
    for (const [c, type] of ADDED_COLUMNS) if (!cols.has(c)) this.db.exec(`ALTER TABLE accounts ADD COLUMN ${c} ${type}`);
    this.db.exec('PRAGMA user_version = 2');
    if (file) this.importLegacyJson(path.join(path.dirname(file), 'accounts.json'));
  }

  /** Prepared statements, created on first use. */
  private st(sql: string): StatementSync {
    let s = this.q.get(sql);
    if (!s) { s = this.db.prepare(sql); this.q.set(sql, s); }
    return s;
  }
  private row(k: string): Row | undefined { return this.st('SELECT * FROM accounts WHERE k = ?').get(k) as Row | undefined; }
  private tx<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try { const r = fn(); this.db.exec('COMMIT'); return r; } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }

  /** One-time import of the old accounts.json (renamed to accounts.json.migrated afterwards, never deleted). */
  private importLegacyJson(jsonFile: string): void {
    if (!fs.existsSync(jsonFile)) return;
    interface Old { name: string; salt: string; hash: string; created: number; xp: number; kills: number; deaths: number; wins: number; losses: number; mmr?: number; rGames?: number; rWins?: number; friends?: string[]; email?: string; verified?: boolean; vHash?: string; vExp?: number; vSent?: number[]; classes: unknown[] | null }
    let old: { accounts?: Record<string, Old>; sessions?: Record<string, { key: string; exp: number }> };
    try { old = JSON.parse(fs.readFileSync(jsonFile, 'utf8')); } catch (e) { console.error('[callofjemoeder] cannot read accounts.json, not importing it:', e); return; }
    const accounts = old.accounts ?? {};
    this.tx(() => {
      const ins = this.st('INSERT OR IGNORE INTO accounts (k,name,salt,hash,created,xp,kills,deaths,wins,losses,mmr,rgames,rwins,email,verified,vhash,vexp,vsent,classes) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
      for (const [k, a] of Object.entries(accounts)) {
        ins.run(k, a.name, a.salt, a.hash, a.created ?? Date.now(), a.xp ?? 0, a.kills ?? 0, a.deaths ?? 0, a.wins ?? 0, a.losses ?? 0, a.mmr ?? null, a.rGames ?? null, a.rWins ?? null, a.email ?? null, a.verified === false ? 0 : null, a.vHash ?? null, a.vExp ?? null, a.vSent ? JSON.stringify(a.vSent) : null, a.classes ? JSON.stringify(a.classes) : null);
      }
      const fr = this.st('INSERT OR IGNORE INTO friends (k,f) SELECT ?,? WHERE EXISTS (SELECT 1 FROM accounts WHERE k = ?) AND EXISTS (SELECT 1 FROM accounts WHERE k = ?)');
      for (const [k, a] of Object.entries(accounts)) for (const f of a.friends ?? []) fr.run(k, f, k, f);
      const se = this.st('INSERT OR IGNORE INTO sessions (h,k,exp) SELECT ?,?,? WHERE EXISTS (SELECT 1 FROM accounts WHERE k = ?)');
      for (const [h, s] of Object.entries(old.sessions ?? {})) se.run(h, s.key, s.exp, s.key);
    });
    fs.renameSync(jsonFile, jsonFile + '.migrated');
    console.log(`[callofjemoeder] imported ${Object.keys(accounts).length} account(s) from accounts.json into the database`);
  }

  /** Persist everything now (WAL checkpoint). Cheap; call before shutdown. */
  flush(): void { if (this.file) this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); }
  close(): void { this.flush(); this.q.clear(); this.db.close(); }

  /** Write a consistent copy of the database to `dir` now and then every 24 h; keeps the newest 14. */
  startBackups(dir: string): void {
    if (!this.file) return;
    this.backupDir = dir;
    const run = () => { try { this.backupNow(); } catch (e) { console.error('[callofjemoeder] backup failed:', e); } };
    setTimeout(run, 30_000).unref();
    setInterval(run, 24 * 3600 * 1000).unref();
  }
  backupNow(): string | null {
    if (!this.file || !this.backupDir) return null;
    fs.mkdirSync(this.backupDir, { recursive: true, mode: 0o700 });
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
    const out = path.join(this.backupDir, `accounts-${stamp}.db`);
    if (fs.existsSync(out)) return out;
    this.db.exec(`VACUUM INTO '${out.replace(/'/g, "''")}'`);
    const old = fs.readdirSync(this.backupDir).filter((f) => /^accounts-.*\.db$/.test(f)).sort().reverse().slice(14);
    for (const f of old) fs.rmSync(path.join(this.backupDir, f), { force: true });
    return out;
  }

  private profile(a: Row): Profile {
    return {
      name: a.name, xp: a.xp, level: levelFor(a.xp), kills: a.kills, deaths: a.deaths, wins: a.wins, losses: a.losses, mmr: a.mmr ?? START_MMR,
      rankedGames: a.rgames ?? 0, classes: a.classes ? (JSON.parse(a.classes) as unknown[]) : null,
      prestige: a.prestige ?? 0, weapons: this.weaponProgress(a.k), cosmetic: isCosmeticId(a.cosmetic) ? a.cosmetic : 'standard',
    };
  }

  /** Per-weapon XP and challenge counters. */
  weaponProgress(key: string): ProgressMap {
    const out: ProgressMap = {};
    for (const r of this.st('SELECT w, xp, kills, heads, longs FROM weapons WHERE k = ?').all(key) as unknown as ({ w: string } & WeaponProgress)[]) {
      if (isWeaponId(r.w)) out[r.w] = { xp: r.xp, kills: r.kills, heads: r.heads, longs: r.longs };
    }
    return out;
  }

  /** Add weapon XP/kills; returns the new totals for that weapon. */
  addWeaponStats(key: string, w: WeaponId, d: Partial<WeaponProgress>): WeaponProgress {
    const r = this.st(`INSERT INTO weapons (k, w, xp, kills, heads, longs) SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM accounts WHERE k = ?)
      ON CONFLICT (k, w) DO UPDATE SET xp = xp + excluded.xp, kills = kills + excluded.kills, heads = heads + excluded.heads, longs = longs + excluded.longs
      RETURNING xp, kills, heads, longs`).get(key, w, Math.floor(d.xp ?? 0), Math.floor(d.kills ?? 0), Math.floor(d.heads ?? 0), Math.floor(d.longs ?? 0), key) as WeaponProgress | undefined;
    return r ? { xp: r.xp, kills: r.kills, heads: r.heads, longs: r.longs } : { xp: 0, kills: 0, heads: 0, longs: 0 };
  }

  prestigeOf(key: string): number { return this.row(key)?.prestige ?? 0; }

  /** Prestige: only at max level. Level (and the level unlocks) start over; weapon progress stays. */
  prestige(key: string): Profile | 'level' | 'max' | null {
    const a = this.row(key);
    if (!a) return null;
    if (levelFor(a.xp) < MAX_LEVEL) return 'level';
    if ((a.prestige ?? 0) >= MAX_PRESTIGE) return 'max';
    this.st('UPDATE accounts SET prestige = COALESCE(prestige, 0) + 1, xp = 0 WHERE k = ?').run(key);
    return this.profile(this.row(key) as Row);
  }

  /** Pick a soldier cosmetic (must be unlocked). */
  setCosmetic(key: string, id: unknown): boolean {
    const a = this.row(key);
    if (!a || !isCosmeticId(id) || !cosmeticUnlocked(id, levelFor(a.xp), a.prestige ?? 0)) return false;
    this.st('UPDATE accounts SET cosmetic = ? WHERE k = ?').run(id, key);
    return true;
  }

  cosmeticOf(key: string): CosmeticId { const c = this.row(key)?.cosmetic; return isCosmeticId(c) ? c : 'standard'; }

  private issue(key: string): string {
    const now = Date.now();
    this.st('DELETE FROM sessions WHERE exp < ?').run(now);
    const token = crypto.randomBytes(32).toString('hex');
    this.st('INSERT INTO sessions (h,k,exp) VALUES (?,?,?)').run(sha(token), key, now + SESSION_MS);
    return token;
  }

  /** Remove accounts that never confirmed their email (frees the name and the address). */
  private purgeUnverified(now: number): void {
    this.st('DELETE FROM accounts WHERE verified = 0 AND COALESCE(vexp, 0) < ?').run(now);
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
    if (email && this.st('SELECT 1 FROM accounts WHERE email = ?').get(email)) return 'emailtaken';
    const key = name.toLowerCase();
    if (this.row(key)) return 'taken';
    if ((this.st('SELECT COUNT(*) AS n FROM accounts').get() as { n: number }).n >= MAX_ACCOUNTS) return 'full';
    const salt = crypto.randomBytes(16);
    const hash = (await scrypt(pass, salt, 32)).toString('hex');
    if (this.row(key)) return 'taken'; // lost a race while hashing
    if (email && this.st('SELECT 1 FROM accounts WHERE email = ?').get(email)) return 'emailtaken';
    const token = verify && email ? crypto.randomBytes(24).toString('hex') : null;
    const now = Date.now();
    this.st('INSERT INTO accounts (k,name,salt,hash,created,email,verified,vhash,vexp,vsent) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(key, name, salt.toString('hex'), hash, now, email || null, token ? 0 : null, token ? sha(token) : null, token ? now + VERIFY_MS : null, token ? JSON.stringify([now]) : null);
    if (token) return { pending: true, email: email as string, token };
    return { token: this.issue(key), profile: this.profile(this.row(key) as Row) };
  }

  /** Confirm an email from the link. Returns true on success. */
  verifyEmail(token: unknown): boolean {
    if (typeof token !== 'string' || token.length !== 48) return false;
    const r = this.st('UPDATE accounts SET verified = 1, vhash = NULL, vexp = NULL WHERE vhash = ? AND COALESCE(vexp, 0) > ?').run(sha(token), Date.now());
    return Number(r.changes) > 0;
  }

  /** New confirmation mail for an unconfirmed account (needs the password; 60 s cooldown, 5 per day). */
  async resend(name: string, pass: string): Promise<{ email: string; token: string } | AuthError> {
    const a = this.row(String(name).toLowerCase());
    const salt = a ? Buffer.from(a.salt, 'hex') : Buffer.alloc(16);
    const hash = await scrypt(String(pass).slice(0, 100), salt, 32);
    if (!a || !crypto.timingSafeEqual(hash, Buffer.from(a.hash, 'hex'))) return 'credentials';
    if (a.verified !== 0 || !a.email) return 'credentials';
    const now = Date.now();
    const sent = (a.vsent ? (JSON.parse(a.vsent) as number[]) : []).filter((t) => now - t < VERIFY_MS);
    if (now - (sent[sent.length - 1] ?? 0) < 60_000 || sent.length >= 5) return 'cooldown';
    const token = crypto.randomBytes(24).toString('hex');
    this.st('UPDATE accounts SET vhash = ?, vexp = ?, vsent = ? WHERE k = ?').run(sha(token), now + VERIFY_MS, JSON.stringify([...sent, now]), a.k);
    return { email: a.email, token };
  }

  async login(name: string, pass: string): Promise<AuthResult | AuthError> {
    const key = String(name).toLowerCase();
    const a = this.row(key);
    // always do the hash work so timing doesn't reveal whether the name exists
    const salt = a ? Buffer.from(a.salt, 'hex') : Buffer.alloc(16);
    const hash = await scrypt(String(pass).slice(0, 100), salt, 32);
    if (!a || !crypto.timingSafeEqual(hash, Buffer.from(a.hash, 'hex'))) return 'credentials';
    if (a.verified === 0) return 'unverified';
    return { token: this.issue(key), profile: this.profile(a) };
  }

  /** Account key for a session token, or null. */
  keyFor(token: unknown): string | null {
    if (typeof token !== 'string' || token.length !== 64) return null;
    const s = this.st('SELECT k FROM sessions WHERE h = ? AND exp >= ?').get(sha(token), Date.now()) as { k: string } | undefined;
    return s?.k ?? null;
  }

  friendKeys(key: string): string[] { return (this.st('SELECT f FROM friends WHERE k = ?').all(key) as { f: string }[]).map((r) => r.f); }

  addFriend(key: string, name: string): 'ok' | 'unknown' | 'self' | 'limit' {
    const f = String(name).toLowerCase();
    if (!this.row(key)) return 'unknown';
    if (f === key) return 'self';
    if (!this.row(f)) return 'unknown';
    if (this.st('SELECT 1 FROM friends WHERE k = ? AND f = ?').get(key, f)) return 'ok';
    if ((this.st('SELECT COUNT(*) AS n FROM friends WHERE k = ?').get(key) as { n: number }).n >= 50) return 'limit';
    this.st('INSERT INTO friends (k,f) VALUES (?,?)').run(key, f);
    return 'ok';
  }

  removeFriend(key: string, name: string): void { this.st('DELETE FROM friends WHERE k = ? AND f = ?').run(key, String(name).toLowerCase()); }

  mmrOf(key: string): number { return this.row(key)?.mmr ?? START_MMR; }
  levelOf(key: string): number { const a = this.row(key); return a ? levelFor(a.xp) : 1; }

  /** Apply a ranked result; returns the new rating. */
  applyRanked(key: string, delta: number, won: boolean): number {
    const a = this.row(key);
    if (!a) return START_MMR;
    const mmr = Math.max(0, (a.mmr ?? START_MMR) + delta);
    this.st('UPDATE accounts SET mmr = ?, rgames = COALESCE(rgames, 0) + 1, rwins = COALESCE(rwins, 0) + ? WHERE k = ?').run(mmr, won ? 1 : 0, key);
    return mmr;
  }

  /** Top players: by rating (ranked games only) and by XP. */
  leaderboard(limit = 20): { ranked: LeaderRow[]; xp: LeaderRow[] } {
    const row = (a: Row): LeaderRow => ({ name: a.name, mmr: a.mmr ?? START_MMR, level: levelFor(a.xp), xp: a.xp, wins: a.wins, kills: a.kills, rankedGames: a.rgames ?? 0, prestige: a.prestige ?? 0 });
    const lim = Math.max(1, Math.min(100, Math.floor(limit)));
    return {
      ranked: (this.st('SELECT * FROM accounts WHERE COALESCE(rgames, 0) > 0 ORDER BY COALESCE(mmr, ?) DESC LIMIT ?').all(START_MMR, lim) as unknown as Row[]).map(row),
      xp: (this.st('SELECT * FROM accounts ORDER BY COALESCE(prestige, 0) DESC, xp DESC LIMIT ?').all(lim) as unknown as Row[]).map(row),
    };
  }

  /** Drop an unconfirmed account (e.g. the email could not be sent). */
  cancelPending(name: string): void { this.st('DELETE FROM accounts WHERE k = ? AND verified = 0').run(String(name).toLowerCase()); }

  logout(token: string): void { this.st('DELETE FROM sessions WHERE h = ?').run(sha(token)); }
  get(key: string): Profile | null { const a = this.row(key); return a ? this.profile(a) : null; }
  displayName(key: string): string | null { return this.row(key)?.name ?? null; }

  saveClasses(key: string, classes: unknown): boolean {
    if (!this.row(key) || !Array.isArray(classes)) return false;
    const base = classes.slice(0, MAX_SAVED_CLASSES);
    const clean = Array.from({ length: MAX_SAVED_CLASSES }, (_, i) => sanitizeLoadout(base[i] ?? DEFAULT_CLASSES[i]));
    this.st('UPDATE accounts SET classes = ? WHERE k = ?').run(JSON.stringify(clean), key);
    return true;
  }

  /** Add match results; returns the new total XP. */
  addStats(key: string, d: { xp?: number; kills?: number; deaths?: number; wins?: number; losses?: number }): number {
    const r = this.st('UPDATE accounts SET xp = xp + ?, kills = kills + ?, deaths = deaths + ?, wins = wins + ?, losses = losses + ? WHERE k = ? RETURNING xp')
      .get(Math.floor(d.xp ?? 0), Math.floor(d.kills ?? 0), Math.floor(d.deaths ?? 0), Math.floor(d.wins ?? 0), Math.floor(d.losses ?? 0), key) as { xp: number } | undefined;
    return r?.xp ?? 0;
  }
}
