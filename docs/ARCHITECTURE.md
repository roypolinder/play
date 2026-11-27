# Architecture

## Principles
- **One source of truth for rules**: `src/shared` holds the map, physics, weapon data and wire protocol. The client uses it
  for prediction and UI; the server uses it to decide what actually happens.
- **Data-driven content**: weapons, attachments, perks and equipment are plain data. Gameplay code never switches on weapon names.
- **Small modules with one job**, wired together in one place (`client/Game.ts`, `server/index.ts`).
- **The compiler keeps both sides in sync**: `ClientMsg` / `ServerMsg` unions in `shared/protocol.ts`.

## Networking model
```
client                                   server (30 Hz snapshots)
 60 Hz fixed step: predict + send cmds -> validate, re-simulate (movement.ts)
 shoot/grenade/reload/switch msgs      -> combat.ts / grenades.ts (lag-compensated hitscan)
 interpolate remote players  <-------- snapshot (positions, ack, own ammo/state)
 reconcile own state with `ack`
```
- **Prediction + reconciliation**: `LocalPlayer.stepFixed` / `reconcile`.
- **Interpolation**: `RemotePlayer` renders slightly in the past; `ClockSync` adapts that delay to measured jitter and
  extrapolates briefly if a snapshot is late (this removes "hanging" enemies on real networks).
- **Lag compensation**: server keeps ~1 s of position history per player (`lagcomp.ts`) and rewinds targets by
  the shooter's latency + interpolation delay (capped).

## Server (`src/server`)
| module | job |
|---|---|
| `config.ts` | env -> typed config |
| `http.ts` | static files, security headers, `/healthz` |
| `net/gateway.ts` | WebSocket upgrade, Origin/IP checks, flood limit, heartbeat |
| `net/parse.ts` | untrusted JSON -> typed `ClientMsg` (or null) |
| `game/GameServer.ts` | routes messages to systems, tick loop |
| `game/Room.ts`, `Player.ts`, `RoomManager.ts` | state |
| `game/systems/movement.ts` | rate-limited authoritative movement |
| `game/systems/combat.ts` | shooting, spread/bloom, falloff, reload, weapon switch |
| `game/systems/grenades.ts` | grenade physics + explosions |
| `game/systems/match.ts` | teams, spawns, kills, UAV streak, rounds |
| `game/systems/snapshot.ts` | per-player snapshots |
| `game/systems/lagcomp.ts` | position history |

## Client (`src/client`)
| folder | job |
|---|---|
| `core/` | `Emitter`, `Settings`, `Roster`, fixed-step `Loop` |
| `net/` | typed `Connection`, `ClockSync` |
| `input/` | keyboard/mouse/pointer lock |
| `entities/` | `LocalPlayer` (prediction), `RemotePlayer(s)`, `Grenades` |
| `systems/` | `WeaponSystem` (fire/reload/ADS/recoil), `Feedback` (network events -> sound/effects/HUD) |
| `render/` | three.js: `Renderer`, `World`, `Effects`, `CameraRig`, `Viewmodel`, `Minimap`, `models/` |
| `audio/` | synthesized `Sound`, `spatial` |
| `ui/` | `Screens` (menu/pause), `ClassEditor`, `Hud`, `KillFeed`, `Chat`, `Scoreboard` |

## Recipes
**Add a weapon**: add its id to `WeaponId` and an entry in `shared/weapons.ts`; add a builder in
`client/render/models/guns.ts` (and a sound case in `audio/Sound.ts` if you want a custom one). It appears in the class editor automatically.

**Add an attachment / perk**: one entry in `shared/attachments.ts` / `shared/perks.ts` (+ apply it in `effectiveStats` for perks).

**Add a message**: extend `ClientMsg`/`ServerMsg` in `shared/protocol.ts`, validate it in `server/net/parse.ts`, handle it in
`GameServer.onMessage` (server) and `net.on(...)` (client).

**Add a map**: edit `shared/map.ts` (boxes + spawns). Rendering, collision, minimap and bullets all read from it.

**Add a game mode / system**: add a module under `server/game/systems/` that operates on a `Room`, and call it from `GameServer.tick`.
