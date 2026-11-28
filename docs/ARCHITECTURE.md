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
| `http.ts` | static files, security headers, `/healthz`, `/api/*` (accounts, servers, prestige, cosmetic) |
| `net/gateway.ts` | WebSocket upgrade, Origin/IP checks, flood limit, heartbeat |
| `net/parse.ts` | untrusted JSON -> typed `ClientMsg` (or null) |
| `game/GameServer.ts` | routes messages to systems, tick loop |
| `game/Room.ts`, `Player.ts`, `RoomManager.ts` | state |
| `game/systems/movement.ts` | rate-limited authoritative movement |
| `game/systems/combat.ts` | shooting, recoil patterns, hit zones, penetration (`traceShot`), falloff, reload, hit log |
| `game/systems/grenades.ts` | grenade physics + explosions |
| `game/systems/match.ts` | teams, spawns, kills, weapon XP, kill cam, awards, play of the game, rounds |
| `game/systems/replay.ts` | `Recorder`: 10 s ring buffer of positions/shots/kills/booms, cut into `ReplayClip`s |
| `game/bots/ai.ts` | bot brain: roam / engage / cover / investigate / flank, hearing via `Room.noises`, grenades, S&D objectives |
| `game/bots/nav.ts` | walkability grid + A* paths for bots |
| `game/systems/snd.ts` | Search & Destroy: rounds, bomb carrier/drop, plant, defuse, detonation, per-team state |
| `game/systems/snapshot.ts` | per-player snapshots |
| `game/systems/lagcomp.ts` | position history |

## Client (`src/client`)
| folder | job |
|---|---|
| `core/` | `Emitter`, `Settings`, `Roster`, fixed-step `Loop` |
| `net/` | typed `Connection`, `ClockSync` |
| `input/` | keyboard/mouse/pointer lock |
| `entities/` | `LocalPlayer` (prediction), `RemotePlayer(s)`, `Grenades` |
| `systems/` | `WeaponSystem` (fire/reload/ADS/recoil pattern/sprint-out), `Feedback` (network events -> sound/effects/HUD) |
| `render/` | three.js: `Renderer`, `World` (props, lamps, soft zones, shadow quality), `Effects` (tracers, smoke, casings, decals), `Replay` (kill cam / POTG), `CameraRig`, `Viewmodel`, `Minimap`, `models/` |
| `audio/` | synthesized `Sound`, `spatial` |
| `ui/` | `Screens` (menu/pause), `ClassEditor`, `Hud`, `KillFeed`, `Chat`, `Scoreboard`, `EndScreen`, `Markers`, `HitLog`, `PlayersPanel`, `Loading`, `ServerPicker` |

## Maps
A map is data (`MapDef`: boxes + spawns + half-size). Physics functions take the map as a parameter (`stepMove(s, cmd, map)`,
`castMap(map, ...)`), so different rooms can play different maps at the same time. Each room either fixes one map or rotates
through all of them, one per round (`Room.advanceMap`). The client swaps the 3D world with `World.load(map, theme)`.

Maps also carry `zones` (soft ground that muffles footsteps) and `lights` (lamps). Boxes can have a `prop` kind (barrel, sandbags,
jersey, lamp, tires, fence, pallets): physics uses the box, the client draws a detailed model. Material `thin` is cover that bullets pass through.

## Shooting
Shared code decides where a bullet goes: `recoilOffset(w, n)` (fixed pattern, burst index `n` recovers over time), `inaccuracy()`
(hip/movement cone) and `pelletPattern()`. The client shows the camera at the recoil offset but sends its true view, so the server
adds the same offset itself (and anti-cheat aim checks still compare real view directions). `traceShot` walks the ray through every box
and multiplies damage by `penMultAt` for each layer of cover passed, according to `MAT_RESIST` and the weapon's `pen`.

Furniture is a box with `prop: 'furniture'` and a `model`; its size comes from `maps/furniture.ts` (measured from the .glb),
and the client (`render/models/furniture.ts`) loads the model with GLTFLoader and scales it into the box. `decor` entries are
models without collision. To add a model: copy the .glb to `client/public/models/furniture/` and add its size to `FURNITURE`.

## Input
Actions are rebindable (`input/bindings.ts`, stored in localStorage). `input/Input.ts` exposes the same polled state for keyboard/mouse and touch. `ui/TouchControls.ts` (floating stick, look zone,
buttons) just writes into it, so gameplay code does not know which device is used.

## Connection quality
Everything runs over one WebSocket (TCP). To cope with jittery WiFi: the server never queues stale snapshots
(`sendLossy`), the client sends input at ~30 Hz, the interpolation buffer adapts to measured jitter (`ClockSync`),
small server corrections are smoothed visually (`LocalPlayer.visual`), and the HUD shows ping/jitter. A UDP-style transport
(WebRTC data channels) would be the next step if TCP head-of-line blocking is still a problem.

## Recipes
**Add a weapon**: add its id to `WeaponId` and an entry in `shared/weapons.ts`; add a builder in
`client/render/models/guns.ts` (and a sound case in `audio/Sound.ts` if you want a custom one). It appears in the class editor automatically.

**Add an attachment / perk**: one entry in `shared/attachments.ts` / `shared/perks.ts` (+ apply it in `effectiveStats` for perks).

**Add a message**: extend `ClientMsg`/`ServerMsg` in `shared/protocol.ts`, validate it in `server/net/parse.ts`, handle it in
`GameServer.onMessage` (server) and `net.on(...)` (client).

**Add a map**: write a builder in `shared/maps/` (see `warehouse.ts`; `MapBuilder` has `block`, `building`, `spawn`...), add its id to `MapId`
(`maps/types.ts`), register it in `maps/index.ts`, and add a visual theme in `client/render/themes.ts` (palette, sky, fog, lights, texture styles).
The tests then check automatically that its spawns are clear and reachable. Collision, rendering, minimap and bullets all read the map.

**Add a game mode / system**: add a module under `server/game/systems/` that operates on a `Room`, and call it from `GameServer.tick`.
