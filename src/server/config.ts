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
  /** Where accounts.json lives; empty = keep accounts in memory only. */
  dataDir: string;
  /** Everything is unlocked for everybody (testing, or a private server of friends). */
  unlockAll: boolean;
  /** How long a dropped player's slot is held for a reconnect (ms). */
  rejoinGraceMs: number;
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
  };
}
