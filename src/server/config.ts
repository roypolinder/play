const num = (v: string | undefined, d: number): number => {
  const n = Number(v);
  return Number.isFinite(n) && v !== undefined && v !== '' ? n : d;
};

export interface Config {
  port: number;
  host: string;
  distDir: string;
  allowedOrigins: string[];
  maxPerRoom: number;
  maxRooms: number;
  maxPerIp: number;
  /** Team score that ends the round. */
  scoreLimit: number;
  /** Kick players who send no real input for this long (ms). */
  afkKickMs: number;
  /** Where the accounts database (accounts.db) lives; empty = keep accounts in memory only. */
  dataDir: string;
  /** Everything is unlocked for everybody (testing, or a private server of friends). */
  unlockAll: boolean;
  /** How long a dropped player's slot is held for a reconnect (ms). */
  rejoinGraceMs: number;
  /** Anti-cheat: AC_MODE=enforce (default) kicks/bans, dry = only logs, off = disabled. */
  acMode: 'enforce' | 'dry' | 'off';
  /** SMTP connection URL for confirmation emails; empty = email confirmation disabled. */
  smtpUrl: string;
  mailFrom: string;
  /** Public base URL used in email links. */
  publicUrl: string;
  /** New accounts allowed per IP per hour. */
  registerPerHour: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: num(env.PORT, 3000),
    host: env.HOST || '127.0.0.1',
    distDir: env.DIST_DIR || 'dist/client',
    allowedOrigins: (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
    maxPerRoom: num(env.MAX_PER_ROOM, 8),
    maxRooms: num(env.MAX_ROOMS, 20),
    maxPerIp: num(env.MAX_PER_IP, 4),
    scoreLimit: num(env.KILL_LIMIT, 30),
    afkKickMs: num(env.AFK_KICK_MS, 120_000),
    dataDir: env.DATA_DIR ?? 'data',
    unlockAll: env.UNLOCK_ALL === '1',
    rejoinGraceMs: num(env.REJOIN_GRACE_MS, 25_000),
    smtpUrl: env.SMTP_URL ?? '',
    mailFrom: env.MAIL_FROM || 'Call of Jemoeder <no-reply@localhost>',
    publicUrl: (env.PUBLIC_URL || (env.ALLOWED_ORIGINS || '').split(',')[0] || 'http://localhost:3000').trim().replace(/\/$/, ''),
    registerPerHour: num(env.REGISTER_PER_HOUR, 4),
    acMode: env.AC_MODE === 'dry' ? 'dry' : env.AC_MODE === 'off' ? 'off' : 'enforce',
  };
}
