import { fileURLToPath } from 'node:url';
import { loadConfig, type Config } from './config';
import path from 'node:path';
import fs from 'node:fs';
import { hitLog } from './game/systems/combat';
import { AccountStore } from './accounts/store';
import { AntiCheat } from './anticheat/AntiCheat';
import { createMailer, type Mailer } from './accounts/mailer';
import { createHttpServer } from './http';
import { GameServer } from './game/GameServer';
import { attachGateway } from './net/gateway';

/** Build a runnable server (not yet listening). Exposed for integration tests. */
export function createServer(cfg: Config, deps: { mailer?: Mailer | null } = {}) {
  const accounts = new AccountStore(cfg.dataDir ? path.join(cfg.dataDir, 'accounts.db') : null);
  if (cfg.dataDir) accounts.startBackups(path.join(cfg.dataDir, 'backups'));
  const ac = new AntiCheat({ enabled: cfg.acMode !== 'off', dryRun: cfg.acMode === 'dry', dir: cfg.dataDir });
  const game = new GameServer(cfg, accounts, ac);
  const appendLine = (file: string) => (line: Record<string, unknown>) => {
    try { fs.mkdirSync(cfg.dataDir, { recursive: true }); fs.appendFileSync(path.join(cfg.dataDir, file), JSON.stringify(line) + '\n', { mode: 0o600 }); } catch { /* ignore */ }
  };
  if (cfg.dataDir) game.reportSink = appendLine('reports.log');
  hitLog.sink = cfg.hitLog && cfg.dataDir ? appendLine('hits.log') : null;
  const mailer = deps.mailer !== undefined ? deps.mailer : createMailer(cfg.smtpUrl, cfg.mailFrom);
  if (!mailer) console.warn('[callofjemoeder] SMTP_URL not set: email confirmation is OFF (anyone can register without confirming an address)');
  const http = createHttpServer(cfg.distDir, game, accounts, { mailer, publicUrl: cfg.publicUrl, registerPerHour: cfg.registerPerHour }, cfg.servers);
  const gateway = attachGateway(http, game, cfg);
  game.start();
  return {
    http, game,
    listen: (port = cfg.port, host = cfg.host) => new Promise<void>((resolve) => http.listen(port, host, resolve)),
    close: () => new Promise<void>((resolve) => { game.stop(); gateway.close(); http.closeAllConnections?.(); http.close(() => { accounts.close(); resolve(); }); }),
  };
}

const isMain = process.argv[1] !== undefined && (process.argv[1] === fileURLToPath(import.meta.url) || /server[\\/]index\.(js|ts)$/.test(process.argv[1]));
if (isMain) {
  const cfg = loadConfig();
  const server = createServer(cfg);
  void server.listen().then(() => console.log(`[callofjemoeder] listening on http://${cfg.host}:${cfg.port} (static: ${cfg.distDir})`));
  const shutdown = () => { void server.close().then(() => process.exit(0)); setTimeout(() => process.exit(0), 2000).unref(); };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
