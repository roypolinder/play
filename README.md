# Call of Jemoeder

Multiplayer arena FPS in the browser (desktop and phone): Team Deathmatch on 4 themed maps, create-a-class,
9 weapons with attachments, perks, frag grenades and a UAV killstreak. TypeScript, Three.js client, authoritative Node.js server over WebSockets.
Almost everything (soldiers, guns, textures, sounds) is generated in code. The only asset files are the house furniture
models in `src/client/public/models/furniture` (Kenney Furniture Kit, CC0, see the licence file there). Weapon models in `src/client/public/models/guns` are by Pichuliru (Poly Pizza, CC0, see the licence file there); the procedural guns in `render/models/guns.ts` show until they load, and stay as the fallback.

## Develop
```bash
npm install
npm run dev        # http://localhost:5173  (add ?touch=1 to test the mobile controls on desktop) (Vite hot reload + auto-restarting server). Open two tabs to test.
npm test           # unit + integration tests (real WebSocket bots)
npm run typecheck
npm run build      # -> dist/client (static) + dist/server/index.js (single-file server)
```

## Deploy (VPS with Caddy + systemd, Node 22.13+)
```bash
git clone https://github.com/roypolinder/play.git && cd play
./deploy.sh        # re-run after every `git pull`; SKIP_TESTS=1 to skip the test run
```
Builds, installs a new release under `/opt/callofjemoeder/releases/` (last 3 kept), switches `current` to it and restarts the
unprivileged sandboxed systemd service on `127.0.0.1:3000`. If the new version fails its health check, the script **rolls back
automatically**. It also writes `/etc/caddy/callofjemoeder.caddy` (imported by your Caddyfile). Add a DNS **A record**
for `play.polinderit.nl`. Config lives in `/etc/callofjemoeder.env`.
Invite a friend: `https://play.polinderit.nl/?room=anything`.

## Server settings (`/etc/callofjemoeder.env`)
`PORT`, `HOST`, `ALLOWED_ORIGINS`, `MAX_PER_ROOM` (8), `MAX_ROOMS` (20), `MAX_PER_IP` (4), `KILL_LIMIT` (30 = team score to win),
`AFK_KICK_MS` (120000 = kick players who do nothing for 2 minutes),
`HIT_LOG` (`1` = append every shot's server verdict to `hits.log` in `DATA_DIR`),
`SERVERS` (region list for the in-game server picker, JSON: `[{"name":"EU","region":"Amsterdam","url":"https://eu.example.com"}, ...]`;
each entry is a full deployment with its own accounts; other origins are added to the CSP `connect-src` so their `/healthz` can be pinged).
Player reports are appended to `reports.log` in `DATA_DIR` (one JSON line each, with the target's recent chat and anti-cheat score).

## Layout
See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

```
src/shared   protocol types, map, physics, weapon/perk/loadout data  (used by client AND server)
src/server   config, http, net/ (ws gateway + validation), game/ (rooms, players, systems/)
src/client   core/ net/ input/ entities/ systems/ render/ audio/ ui/  + Game.ts (composition root)
tests        vitest: shared logic + server integration
```

## Security model
- Server is authoritative: movement is re-simulated, and fire rate / ammo / damage / hit detection / loadouts are server-side.
  Clients only send inputs, so teleporting, infinite ammo, god mode and fake stats are not possible.
- Players who go inactive are kicked (so a backgrounded tab doesn't leave a sitting duck in the match).
- Every client message is validated (`server/net/parse.ts`); loadouts are re-sanitised (`shared/loadout.ts`).
- Lag compensation for hitscan, capped at 250 ms.
- TLS by Caddy; Node listens on 127.0.0.1 only. WebSocket Origin check, 2 KB message cap, flood limit,
  per-IP and per-room limits, strict CSP + security headers.
- systemd service: unprivileged user, read-only filesystem, no new privileges.
- Known limitation: snapshots contain every player's position (needed to render them), so a modified client could
  draw enemies through walls. Server-side visibility culling is the fix if this ever matters.

## Accounts

Players can register and sign in from the menu. XP, level, win/loss stats and saved classes are kept per account in
a SQLite database, `$DATA_DIR/accounts.db` (`/var/lib/callofjemoeder` on the VPS, created by `deploy.sh`). It runs in WAL mode, so a crash
or power loss never corrupts it, and an old `accounts.json` is imported automatically on first start (renamed `.migrated`).
The server writes a consistent backup to `$DATA_DIR/backups/` every 24 h (newest 14 kept). Needs Node 22.13+ (`node:sqlite` is built in, no native modules).
Passwords are hashed with scrypt, session tokens are stored only as hashes, and sign-in is rate limited per IP.
Guests can still play without an account.

## Game modes

- **Play vs Bots**: instant 3v3 with bots filling the teams. Friends can join with the room code (party).
- **Quick Match**: joins a public real-player lobby, or opens a 2v2 and waits until it is full. No bots.
- **Custom Game**: choose 1v1 / 2v2 / 3v3 / 4v4 (or an open room), score limit, map, bots on/off, public or private.
  Without bots a match only starts when every slot is a real player. Public games appear in the browser.

## Progression, ranked, leaderboard

- Weapons, perks, streaks and soldier outfits unlock with account level (`src/shared/unlocks.ts`, `cosmetics.ts`). Guests are level 1.
- Every weapon has its own XP (100 per kill, +50 headshot, +50 longshot over 30 m; max weapon level 20, `src/shared/weaponxp.ts`).
  Attachments unlock by weapon level; camos by weapon level or challenges (kills, headshots, longshots). Gold needs 150 kills, Diamond needs 300 kills and prestige.
- **Prestige**: at max level you can reset to level 1 for a prestige badge (up to 10), the Elite outfit and access to Diamond camo. Weapon progress is kept. The server enforces this
  (it strips locked items from any class a client sends). Set `UNLOCK_ALL=1` in `/etc/callofjemoeder.env` to unlock everything for everyone
  (handy for a private server with friends).
- **Ranked 2v2**: accounts only, real players only, Elo rating (K=32) with tiers Bronze to Master, rating-based matchmaking
  (`/api/ranked/find`), leaving a ranked match early counts as a loss.
- **Leaderboard**: top ranked players and top XP.
- Health regenerates slowly (10 HP/s) after 7 s without damage. Enemy positions are only sent to players who can see them (or a UAV shows them).

## Gameplay

- **Recoil** follows a fixed, learnable pattern per weapon (`src/shared/recoil.ts`); client and server run the same code. ADS and crouching tame it. Hip fire adds a random cone; aimed shots standing still have none. Shotgun pellets use a fixed ring.
- **Movement**: Shift sprints (gun lowered, stamina bar), C while sprinting slides, jumping into a ledge up to 2.45 m mantles onto it.
- **Damage zones**: head (weapon multiplier), chest ×1, legs ×0.75. Bullets go through thin cover (fences, holo panels, crates) with reduced damage. Concrete and metal stop them.
- Getting hit makes your aim flinch. Below 40% HP the screen blurs and desaturates and you hear a heartbeat.
- **Sound**: gunshots get quieter, duller and delayed with distance, and they echo indoors. Carpet, snow and sand patches muffle footsteps.
- **Bots** take cover, flank, throw grenades, investigate gunfire and sprinting, fire in bursts, react with a delay and miss more at first.
- **Match**: a kill cam (a server recording, over your killer's shoulder; Space skips it), then you spectate teammates (Space cycles). At the end there is a Play of the Game, awards and a stats table.
- **Ping** (Z or middle mouse) marks a spot or an enemy for your team. The pause menu has a Players tab to mute (chat and pings) or report someone.
- **F9** shows the server's hit log: for every shot, hit, miss (and by how much), or blocked by what.
- Settings has graphics presets (Low to Ultra: render scale, shadows and their resolution, effects detail, lamp lights) and the server/region picker.

## Modes and maps

- **Team Deathmatch**, **Domination**, **Search & Destroy** and **Sniper Only** (TDM where everyone's primary is the Longbow).
  Custom games can use every mode on every map.
- **Search & Destroy**: rounds without respawns, first to 3/4/5/6 rounds (the "score to win" setting). Attackers plant the bomb
  at site A or B (hold F for 3 s), defenders defuse it (hold F for 6 s) or run out the 2 minute clock. Sides swap at half time.
  Someone who joins more than 15 s into a round spectates until the next one. Bots play the objective.
- **Old Town** is built for S&D: furnished houses with rooms, windows and narrow alleys. On the other maps the outer
  Domination points become the bomb sites.
- Bots find their way with A* on a 0.5 m grid (`src/server/game/bots/nav.ts`), so they can move through doors and rooms.
- Bot difficulty: easy bots react slowly, wobble when aiming and hardly control recoil; hard bots are quick and accurate.

## Controls

Every action can be rebound in Settings > Controls (keys, all five mouse buttons, scroll up/down; two bindings per action).
Bindings are stored in the browser.

## Reconnect, friends, backups

- A dropped connection keeps your slot for 25 s; the client reconnects automatically and you respawn in the same match.
- Friends: add by username, see who is online and in which room, join with one click.
- The server backs up `accounts.db` daily (14 copies in `$DATA_DIR/backups`). Copy that folder off the machine now and then.

## Domination

Pick *Domination* in Custom Game. Three capture points per map (placed automatically on open ground, `src/shared/flags.ts`).
Stand on a point alone to capture it (5 s); each point you hold scores 1 point per second for your team. Kills don't score;
the target is the score limit × 4. Bots go for the flags.

## Email confirmation

Registering asks for an email address and sends a confirmation link; the account can only sign in after it is opened.
One account per mailbox (Gmail dots and `+tags` count as the same mailbox), unconfirmed accounts are deleted after 24 h,
and each IP may create 4 accounts per hour. Configure SMTP in `/etc/callofjemoeder.env`:

    SMTP_URL=smtps://USER:PASSWORD@smtp.yourprovider.com:465
    MAIL_FROM="Call of Jemoeder <no-reply@play.polinderit.nl>"
    PUBLIC_URL=https://play.polinderit.nl     # optional, defaults to the first ALLOWED_ORIGINS entry

Without `SMTP_URL` email confirmation is off (the server logs a warning). Any SMTP provider works (your mail host, Brevo, Mailgun, ...).

## Anti-cheat

The server is authoritative (movement, damage, fire rate) and only sends enemies a player can see. On top of that
`src/server/anticheat/` scores suspicious behaviour: impossible turn speeds, silent aim (shot aim differs from the view),
aiming precisely at enemies behind walls, rapid fire, command floods and inhuman accuracy / headshot rates.
Suspicion decays over time; crossing the threshold kicks the player, a second kick within a day is a 24 h ban and a third a 7 day
ban (by IP and by account). Everything is logged to `$DATA_DIR/anticheat.log` (JSON lines); bans are in `$DATA_DIR/bans.json`
(delete an entry to unban). `AC_MODE=dry` only logs (use this first to check for false positives), `AC_MODE=off` disables it.
No client-side check can be trusted, so none are relied on.
