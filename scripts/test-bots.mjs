// Integration test: boots the server, connects bots, checks join/move/shoot/security.
import WebSocket from 'ws';
import { step } from '../shared/sim.js';
import { SPAWNS } from '../shared/map.js';

const PORT = 3999;
process.env.MAX_PER_IP = '10';
const { httpServer } = await import('../server/index.js');
httpServer.listen(PORT, '127.0.0.1');
// Two spawn points with clear line of sight, so hit tests are deterministic.
SPAWNS.length = 0;
SPAWNS.push([0, 30, 0], [0, 36, 3.14], [10, 30, 0]);
const server = { kill: () => {} };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fails = [];
const check = (name, ok) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); if (!ok) fails.push(name); };

function bot(name, room, origin = `http://127.0.0.1:${PORT}`) {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`, { headers: { Origin: origin } });
    const b = { ws, id: 0, me: null, players: [], events: [], seq: 0 };
    ws.on('open', () => ws.send(JSON.stringify({ t: 'join', name, room })));
    ws.on('message', (d) => {
      const m = JSON.parse(d);
      if (m.t === 'welcome') b.id = m.id;
      if (m.t === 's') { b.me = m.me; b.players = m.p; b.ack = m.ack; }
      if (m.t === 'ping') ws.send(JSON.stringify({ t: 'pong', n: m.n }));
      b.events.push(m);
    });
    ws.on('error', () => resolve({ failed: true }));
    ws.on('unexpected-response', () => resolve({ failed: true }));
    ws.on('close', () => { b.closed = true; });
    setTimeout(() => resolve(b), 400);
  });
}

await sleep(600);

// --- security
check('rejects wrong Origin', (await bot('x', 'sec', 'http://evil.example')).failed === true);
const noOrigin = await new Promise((res) => {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
  ws.on('error', () => res(true)); ws.on('open', () => res(false));
});
check('rejects missing Origin', noOrigin);
const big = await bot('big', 'sec');
big.ws.send('x'.repeat(5000));
await sleep(200);
check('closes on oversized message', big.closed === true);
const junk = await bot('junk', 'sec');
junk.ws.send('not json'); junk.ws.send('{"t":"c","c":"nope"}'); junk.ws.send('{"t":"f"}');
await sleep(200);
check('survives junk messages', !junk.closed);

// --- gameplay: A shoots B (retry a few rooms since random spawns can be walled off)
let hit = false, moved = false, kill = false;
for (let attempt = 0; attempt < 3 && !hit; attempt++) {
  const room = 'g' + attempt;
  const A = await bot('Alice', room), B = await bot('Bob', room);
  await sleep(2300); // spawn protection
  const a0 = { ...A.me };
  // movement: A walks forward a bit with client-side prediction to compare
  const pred = { ...A.me };
  const cmds = [];
  for (let i = 0; i < 30; i++) { const c = [++A.seq, 1, 0, 0, 0.3, 0]; cmds.push(c); step(pred, { f: 1, s: 0, j: false, yaw: 0.3 }); }
  A.ws.send(JSON.stringify({ t: 'c', c: cmds.slice(0, 15) }));
  A.ws.send(JSON.stringify({ t: 'c', c: cmds.slice(15) }));
  await sleep(300);
  moved = Math.abs(A.me.x - pred.x) < 0.01 && Math.abs(A.me.z - pred.z) < 0.01 && Math.hypot(A.me.x - a0.x, A.me.z - a0.z) > 0.5;
  // Aim at B's head and fire
  const bp = A.players.find((p) => p[0] === B.id);
  const dx = bp[1] - A.me.x, dy = bp[2] + 1.6 - (A.me.y + 1.62), dz = bp[3] - A.me.z;
  const yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(dy, Math.hypot(dx, dz));
  for (let i = 0; i < 12; i++) { A.ws.send(JSON.stringify({ t: 'f', yaw, pitch })); await sleep(110); }
  await sleep(200);
  hit = A.events.some((e) => e.t === 'hit');
  kill = A.events.some((e) => e.t === 'kill');
  const seenShot = B.events.some((e) => e.t === 'shot');
  if (hit) check('B receives shot event', seenShot);
  if (hit) check('B receives damage event', B.events.some((e) => e.t === 'dmg'));
  A.ws.close(); B.ws.close();
}
check('prediction matches server movement', moved);
check('hitscan registers a hit', hit);
check('kill registered after sustained fire', kill);

server.kill();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall passed');
process.exit(fails.length ? 1 : 0);
