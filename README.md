# Call of Jemoeder

Multiplayer arena FPS that runs in the browser (Three.js client, Node.js authoritative server over WebSockets).
All models, textures and sounds are generated in code, so there are no asset files.

- Free-for-all deathmatch, first to 20 kills, 8 players per room
- 3 weapons: rifle, shotgun, sniper (right mouse button = zoom)
- Rooms: share `https://play.polinderit.nl/?room=anything` with your friend

## Run locally
```bash
npm install
npm run dev        # http://localhost:3000  (open it in two tabs to test)
npm test           # server integration tests (bots, security checks)
```

## Deploy on the VPS
```bash
git clone https://github.com/roypolinder/play.git && cd play
./deploy.sh        # re-run after every `git pull`
```
The script writes `/etc/caddy/callofjemoeder.caddy` (from `Caddyfile.snippet`) and imports it from your
Caddyfile, the same layout as the learning-platform. Make sure a DNS **A record** for
`play.polinderit.nl` points at the VPS.

Settings live in `/etc/callofjemoeder.env` (port, allowed origin, room/player limits).

## Security model
- Server is authoritative: movement is re-simulated, fire rate / ammo / damage / hit detection are all server-side.
  Clients only send inputs, so speed/aim-assist-free cheating (teleport, infinite ammo, god mode) is not possible.
- Lag compensation for hitscan (rewinds targets by the shooter's measured latency, capped at 250 ms).
- TLS terminated by Caddy; Node listens on 127.0.0.1 only.
- WebSocket Origin check, 2 KB message cap, per-connection flood limit, per-IP connection limit, room/player caps,
  strict input validation, name/chat sanitising, strict CSP + security headers.
- systemd service runs as an unprivileged user with a read-only filesystem and no new privileges.
