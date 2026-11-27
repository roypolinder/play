// Dev: game server (auto-restart) on :3000 + Vite dev server with hot reload on :5173.
import { spawn } from 'node:child_process';
const run = (cmd, args, env = {}) => spawn(cmd, args, { stdio: 'inherit', env: { ...process.env, ...env } });
const server = run('npx', ['tsx', 'watch', 'src/server/index.ts'], { PORT: '3000', DIST_DIR: 'dist/client' });
const vite = run('npx', ['vite']);
const stop = () => { server.kill(); vite.kill(); process.exit(0); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
console.log('\n  Open http://localhost:5173 (two tabs to test multiplayer)\n');
