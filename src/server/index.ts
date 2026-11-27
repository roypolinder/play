import { fileURLToPath } from 'node:url';
import { loadConfig, type Config } from './config';
import { createHttpServer } from './http';
import { GameServer } from './game/GameServer';
import { attachGateway } from './net/gateway';

/** Build a runnable server (not yet listening). Exposed for integration tests. */
export function createServer(cfg: Config) {
  const game = new GameServer(cfg);
  const http = createHttpServer(cfg.distDir, game);
  const gateway = attachGateway(http, game, cfg);
  game.start();
  return {
    http, game,
    listen: (port = cfg.port, host = cfg.host) => new Promise<void>((resolve) => http.listen(port, host, resolve)),
    close: () => new Promise<void>((resolve) => { game.stop(); gateway.close(); http.closeAllConnections?.(); http.close(() => resolve()); }),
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
