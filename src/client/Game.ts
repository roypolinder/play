/** Composition root: builds every module once and wires them together. Contains no gameplay logic itself. */
import type { ClientMsg } from '@shared/protocol';
import { DT } from '@shared/constants';
import { lookDir } from '@shared/sim';
import { TEAMS } from '@shared/teams';
import { DEFAULT_MAP, MAPS, type MapId } from '@shared/maps';
import { Settings } from './core/Settings';
import { Roster } from './core/Roster';
import { Arena } from './core/Arena';
import { Loop } from './core/Loop';
import { Sound } from './audio/Sound';
import { spatial } from './audio/spatial';
import { Connection } from './net/Connection';
import { ClockSync } from './net/ClockSync';
import { Input } from './input/Input';
import { LocalPlayer } from './entities/LocalPlayer';
import { RemotePlayers } from './entities/RemotePlayers';
import { Grenades } from './entities/Grenades';
import { GameRenderer } from './render/Renderer';
import { World } from './render/World';
import { Effects } from './render/Effects';
import { CameraRig } from './render/CameraRig';
import { Viewmodel } from './render/Viewmodel';
import { THEMES } from './render/themes';
import { Minimap } from './render/Minimap';
import { WeaponSystem } from './systems/WeaponSystem';
import { registerFeedback } from './systems/Feedback';
import { Hud } from './ui/Hud';
import { KillFeed } from './ui/KillFeed';
import { Chat } from './ui/Chat';
import { Scoreboard } from './ui/Scoreboard';
import { ClassEditor } from './ui/ClassEditor';
import { MapPicker } from './ui/MapPicker';
import { fetchRoomInfo } from './net/roomInfo';
import { Account } from './net/Account';
import { STANCE, LEAN } from '@shared/constants';
import { eyePos } from '@shared/sim';
import { MAX_LEVEL } from '@shared/progression';
import type { JoinMode } from './ui/Lobby';
import { AccountPanel } from './ui/AccountPanel';
import { Friends } from './ui/Friends';
import { FlagsView } from './render/FlagsView';
import { TouchControls } from './ui/TouchControls';
import { Screens, cleanRoom } from './ui/Screens';
import { bindSettingsPanel } from './ui/SettingsPanel';
import { $ } from './ui/dom';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

export class Game {
  private readonly settings = new Settings();
  private readonly roster = new Roster();
  private readonly net = new Connection();
  private readonly clock = new ClockSync();
  private readonly sound = new Sound();
  private readonly renderer = new GameRenderer($<HTMLCanvasElement>('game'));
  private readonly world = new World(this.settings.data.shadows);
  private readonly camera = new CameraRig();
  private readonly fx = new Effects(this.world.scene);
  private readonly view = new Viewmodel();
  private readonly input = new Input(this.renderer.canvas);
  private readonly arena = new Arena();
  private readonly local = new LocalPlayer(this.arena);
  private readonly remotes = new RemotePlayers(this.world.scene, this.roster, this.arena);
  private readonly grenades = new Grenades(this.world.scene, this.arena);
  private readonly flagsView = new FlagsView(this.world.scene);
  private readonly minimap = new Minimap($<HTMLCanvasElement>('minimap'));
  private readonly weapons = new WeaponSystem(this.local, this.net, this.input, this.view, this.fx, this.sound, this.clock, this.arena);
  private readonly hud = new Hud();
  private readonly killfeed = new KillFeed(this.net, this.roster);
  private readonly chat = new Chat(this.net, this.roster, this.input);
  private readonly scoreboard = new Scoreboard(this.net, this.roster);
  private readonly classes = new ClassEditor($('p-class'));
  private readonly account = new Account();
  private readonly mapPicker = new MapPicker();
  private touch: TouchControls | null = null;
  private readonly screens: Screens;
  private readonly loop = new Loop(DT, { fixed: () => this.fixed(), frame: (dt) => this.frame(dt) });

  private uavUntil = 0;
  private jamUntil = 0;
  private killerId = 0;
  private lastJoin: Extract<ClientMsg, { t: 'join' }> | null = null;
  private rejoinToken = '';
  private reconnectTries = 0;
  private reconnecting = false;
  private matchXp = 0;
  private rankDelta: number | null = null;
  private stepSoundTimer = 0;
  private roundOver = false;
  private deathAt = 0;
  private respawnMs = 0;
  private lastError = '';
  private fps = 0; private fpsFrames = 0; private fpsAt = performance.now();
  private cmdBatch: ReturnType<LocalPlayer['stepFixed']>['cmd'][] = [];
  private roomCheck: AbortController | null = null;
  private roomTimer = 0;
  private lastFlush = 0;
  private mapLoaded = false;
  private lastSnapAt = 0;
  private ping = 0;

  constructor() {
    const s = this.settings;
    const urlRoom = new URLSearchParams(location.search).get('room');
    this.screens = new Screens(this.classes, {
      onJoin: (name, room, mode) => this.join(name, room, mode),
      onResume: () => this.input.requestLock(),
      onRanked: () => void this.playRanked(),
      onLeave: () => { this.net.close(); this.endSession(); this.screens.open(false); this.scheduleRoomCheck(); },
    }, { name: s.data.name, room: cleanRoom(urlRoom ?? 'main') });
    bindSettingsPanel(s);

    this.applySettings();
    if (this.input.touchMode) {
      document.body.classList.add('touch');
      this.touch = new TouchControls(this.input, { menu: () => this.input.exitLock(), chat: () => this.input.events.emit('chat', undefined) });
      if (s.firstRun) { s.set('scale', 70); s.set('shadows', false); }
    }
    if (this.renderer.software) {
      this.screens.showGpuWarning(true);
      if (s.firstRun) { s.set('scale', 60); s.set('shadows', false); }
    }
    // map: preview the chosen map behind the menu
    this.loadMap(this.mapPicker.value === 'rotate' ? DEFAULT_MAP : this.mapPicker.value);
    this.mapPicker.onChange((c) => { if (!this.net.connected && c !== 'rotate') this.loadMap(c); });
    // typing a room code that already exists locks the map picker to that room's map
    $('room').addEventListener('input', () => this.scheduleRoomCheck());
    $('private').addEventListener('click', () => this.scheduleRoomCheck());
    this.scheduleRoomCheck();
    s.changes.on('scale', () => this.applySettings());
    s.changes.on('shadows', () => this.applySettings());
    s.changes.on('vol', (v) => this.sound.setVolume(v / 100));
    window.addEventListener('resize', () => this.applySettings());

    this.input.events.on('lock', (locked) => {
      if (locked) this.screens.close(); else this.screens.open(this.net.connected);
      this.touch?.show(locked);
    });
    this.input.events.on('reload', () => this.weapons.reload());
    this.input.events.on('slot', (i) => this.weapons.switchSlot(i));
    this.input.events.on('cycle', (d) => this.weapons.cycle(d));
    this.input.events.on('grenade', () => this.weapons.throwGrenade());
    this.input.events.on('streak', () => {
      if (this.local.alive && this.local.ready.includes('airstrike')) this.net.send({ t: 'use', yaw: this.local.yaw, pitch: this.local.pitch });
    });
    this.input.events.on('scoreboard', (down) => this.scoreboard.show(down));

    new Friends(this.account, (room) => this.join($<HTMLInputElement>('name').value, room));
    new AccountPanel(this.account, () => this.pullAccountClasses());
    this.account.events.on('change', () => this.syncLevel());
    void fetch('/api/info').then((r) => r.json()).then((i: { unlockAll: boolean }) => { this.unlockAll = i.unlockAll; this.syncLevel(); }).catch(() => {});
    this.syncLevel();
    void this.account.restore().then(() => this.pullAccountClasses());
    this.classes.onChange((l) => {
      if (this.account.profile) void this.account.saveClasses(this.classes.all);
      if (!this.net.connected) return;
      this.net.send({ t: 'loadout', l });
      this.hud.notice('CLASS CHANGES ON NEXT SPAWN', 2500);
    });

    this.registerNetwork();
    registerFeedback({ net: this.net, roster: this.roster, local: this.local, remotes: this.remotes, grenades: this.grenades, fx: this.fx, sound: this.sound, hud: this.hud, camera: this.camera });
    this.screens.open(false);
    this.loop.start();
    // read-only hook for automated browser smoke tests
    (window as unknown as { __coj: unknown }).__coj = {
      state: () => ({
        connected: this.net.connected, alive: this.local.alive, hp: this.local.hp, x: this.local.move.x, z: this.local.move.z,
        mag: this.local.mag[this.local.slot], res: this.local.res[this.local.slot], grenades: this.local.grenades,
        weapon: this.local.weapon.id, remotes: this.remotes.byId.size, score: this.roster.score, team: this.roster.myTeam, bufDelay: this.clock.delay,
      }),
    };
  }

  // ------------------------------------------------------------ session lifecycle
  private join(rawName: string, rawRoom: string, mode?: JoinMode): void {
    if (this.net.active) return; // already connecting/connected
    const name = rawName.trim().slice(0, 16) || 'Player';
    this.settings.set('name', name);
    this.lastError = '';
    this.screens.error('Connecting…', false);
    this.sound.init();
    if (this.input.touchMode) {
      void document.documentElement.requestFullscreen?.().catch(() => {});
      void (screen.orientation as unknown as { lock?: (o: string) => Promise<void> }).lock?.('landscape')?.catch(() => {});
    }
    this.input.requestLock(); // must stay inside the click gesture
    const room = cleanRoom(rawRoom);
    // Re-check the room right now: if it already exists its map is fixed, whatever the picker still shows.
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 800);
    void fetchRoomInfo(room, ctl.signal).then((info) => {
      clearTimeout(timer);
      if (info?.exists) this.mapPicker.setRoom(info, room);
      this.reconnectTries = 0; this.reconnecting = false; this.rejoinToken = '';
      this.lastJoin = { t: 'join', name, room, loadout: this.classes.active, token: this.account.token || undefined, mode, map: info?.exists ? info.map ?? this.mapPicker.value : this.mapPicker.value };
      this.net.open({ t: 'join', name, room, loadout: this.classes.active, token: this.account.token || undefined, mode, map: info?.exists ? info.map ?? this.mapPicker.value : this.mapPicker.value });
    });
  }

  private endSession(): void {
    this.roster.reset();
    this.remotes.clear();
    this.grenades.clear();
    this.flagsView.clear();
    this.killfeed.clear();
    this.chat.clear();
    this.local.alive = false;
    this.roundOver = false;
    this.uavUntil = 0;
    this.jamUntil = 0;
    this.local.ready = [];
    this.local.streakKills = 0;
    this.scoreboard.pin(false);
    this.hud.banner('');
    this.hud.visible(false);
  }

  private registerNetwork(): void {
    const net = this.net;
    net.on('welcome', (m) => {
      this.rejoinToken = m.rejoin;
      this.reconnecting = false; this.reconnectTries = 0;
      this.endSession();
      this.roster.myId = m.id; this.roster.myTeam = m.team; this.roster.scoreLimit = m.killLimit;
      for (const p of m.players) this.roster.players.set(p.id, p);
      this.loadMap(m.map);
      this.setFlags(m.flags);
      if (m.waiting) this.hud.banner('WAITING FOR PLAYERS<small>Share the room code or invite link</small>');
      this.hud.notice(`ROOM ${m.room.toUpperCase()}${m.teamSize ? ` · ${m.teamSize}v${m.teamSize}` : ''}`, 4000);
      this.screens.error('');
      history.replaceState(null, '', `?room=${m.room}`);
      this.hud.visible(true);
      if (!this.input.locked) this.screens.open(true);
    });
    net.on('respawn', (m) => {
      this.local.applyRespawn(m);
      this.weapons.onRespawn();
      this.hud.banner('');
      this.hud.clearDamageFlash();
      this.hud.refreshSlots();
    });
    net.on('s', (m) => {
      const now = performance.now();
      this.clock.update(m.n, now);
      this.remotes.applySnapshot(m.p, m.n, this.roster.myId);
      this.local.reconcile(m.me, m.ack);
      this.weapons.onServerState(m.me);
      this.uavUntil = now + m.me.uav;
      this.jamUntil = now + m.me.jam;
      this.local.streakKills = m.me.sk;
      if (this.local.alive && m.me.hp > this.local.hp) this.local.hp = m.me.hp; // regeneration (damage arrives as its own message)
      this.local.ready = m.me.rd;
      this.ping = m.me.rtt;
      this.lastSnapAt = now;
    });
    net.on('board', () => this.remotes.prune());
    net.on('dead', (m) => {
      this.killerId = m.by;
      this.local.alive = false;
      this.deathAt = performance.now();
      this.respawnMs = m.ms;
      this.input.clearHeld();
      this.touch?.syncAds();
      this.hud.banner(`${m.by ? `Killed by ${esc(this.roster.nameOf(m.by))}` : 'You died'}<small>Respawning…</small>`);
    });
    net.on('over', (m) => {
      this.roundOver = true;
      this.input.clearHeld();
      const sum = [m.mvp ? `MVP ${esc(m.mvp)} · ${m.mvpKills} kills` : '', this.matchXp ? `+${this.matchXp} XP` : ''].filter(Boolean).join('  ·  ');
      this.hud.banner(`<span style="color:${TEAMS[m.team].css}">${TEAMS[m.team].name} WIN!</span><small>Next round starting…</small><span class="sum" id="sum">${sum}</span>`);
      this.matchXp = 0;
      setTimeout(() => { if (this.rankDelta !== null) { const s = document.getElementById('sum'); if (s) s.textContent += `  ·  RANK ${this.rankDelta >= 0 ? '+' : ''}${this.rankDelta}`; this.rankDelta = null; } }, 400);
      this.scoreboard.pin(true);
    });
    net.on('newround', (m) => {
      this.roundOver = false; this.hud.banner(''); this.scoreboard.pin(false); this.grenades.clear();
      this.setFlags(m.flags);
      if (m.map !== this.arena.map.id) { this.loadMap(m.map); this.hud.notice(`MAP: ${MAPS[m.map].name.toUpperCase()}`, 3500); }
    });
    net.on('err', (m) => { this.lastError = m.m; });
    net.on('flags', (m) => this.flagsView.apply(m.f));
    net.on('wait', (m) => this.hud.banner(`WAITING FOR PLAYERS ${m.have}/${m.need}<small>The match starts when the lobby is full</small>`));
    net.on('prog', (m) => { this.matchXp += m.gained; this.account.setXp(m.xp); this.hud.notice(`+${m.gained} XP`, 1500); });
    net.on('rank', (m) => { this.rankDelta = m.delta; if (this.account.profile) this.account.setRank(m.mmr); });
    net.on('ping', (m) => net.send({ t: 'pong', n: m.n }));
    net.onClose((wasOpen) => {
      // unexpected drop (not a kick or a deliberate leave): try to take our slot back for a few seconds
      if ((wasOpen || this.reconnecting) && !this.lastError && this.rejoinToken && this.lastJoin && this.reconnectTries < 8) {
        this.reconnecting = true;
        this.reconnectTries++;
        this.input.clearHeld();
        this.hud.banner(`CONNECTION LOST<small>Reconnecting… (${this.reconnectTries}/8)</small>`);
        window.setTimeout(() => {
          if (this.reconnecting && !this.net.active) this.net.open({ ...this.lastJoin as Extract<ClientMsg, { t: 'join' }>, rejoin: this.rejoinToken });
        }, 1500);
        return;
      }
      this.reconnecting = false;
      this.endSession();
      this.input.exitLock();
      this.screens.open(false, this.lastError || (wasOpen ? 'Disconnected from server.' : 'Could not connect to the server.'));
      this.scheduleRoomCheck();
    });
  }

  /** After signing in: use the saved classes from the account, or upload the local ones if it has none yet. */
  private unlockAll = false;
  private lastLevel = 0;

  /** Everything unlocked on this server, or the account's level (guests are level 1). */
  private syncLevel(): void {
    const lvl = this.unlockAll ? MAX_LEVEL : (this.account.profile?.level ?? 1);
    if (this.lastLevel && lvl > this.lastLevel && this.net.connected) this.hud.notice(`LEVEL UP! ${lvl}: new gear unlocked`, 4000);
    this.lastLevel = lvl;
    this.classes.setLevel(lvl);
  }

  private async playRanked(): Promise<void> {
    if (!this.account.profile) { this.screens.error('Ranked needs an account. Register or sign in first.'); return; }
    this.screens.error('Finding a ranked match…', false);
    try {
      const r = await fetch('/api/ranked/find', { headers: { Authorization: `Bearer ${this.account.token}` }, cache: 'no-store' });
      if (!r.ok) { this.screens.error('Could not start matchmaking.'); return; }
      const { room } = (await r.json()) as { room: string };
      $<HTMLInputElement>('room').value = room;
      this.join(this.account.profile.name, room, { ranked: true } as JoinMode);
    } catch { this.screens.error('Could not reach the server.'); }
  }

  private setFlags(points: { x: number; z: number }[]): void {
    if (points.length) this.flagsView.setup(points); else this.flagsView.clear();
    this.hud.updateFlags(this.flagsView.state, this.roster.myTeam);
  }

  private pullAccountClasses(): void {
    const p = this.account.profile;
    if (!p) return;
    if (p.classes) this.classes.load(p.classes);
    else void this.account.saveClasses(this.classes.all);
  }

  private applySettings(): void {
    const d = this.settings.data;
    this.renderer.setScale(d.scale);
    this.world.setShadows(d.shadows);
    this.remotes.setShadows(d.shadows);
    this.sound.setVolume(d.vol / 100);
    this.camera.setAspect(this.renderer.aspect);
    this.view.setAspect(this.renderer.aspect);
  }

  /** Swap the arena (geometry, theme, minimap). Used on join, on map rotation and for the menu preview. */
  private loadMap(id: MapId): void {
    if (this.arena.map.id === id && this.mapLoaded) return;
    this.mapLoaded = true;
    this.arena.map = MAPS[id];
    this.world.load(MAPS[id], THEMES[id]);
    this.minimap.setMap(MAPS[id]);
  }

  /** Debounced lookup of the typed room: lock the map cards and preview the room's real map if it exists. */
  private scheduleRoomCheck(): void {
    clearTimeout(this.roomTimer);
    this.roomTimer = window.setTimeout(() => void this.checkRoom(), 250);
  }

  private async checkRoom(): Promise<void> {
    if (this.net.connected) return;
    const room = cleanRoom($<HTMLInputElement>('room').value);
    this.roomCheck?.abort();
    const ctl = (this.roomCheck = new AbortController());
    const info = await fetchRoomInfo(room, ctl.signal);
    if (ctl.signal.aborted) return;
    this.mapPicker.setRoom(info, room);
    if (info?.exists && info.map) this.loadMap(info.map);
    else this.previewChosenMap();
  }

  private previewChosenMap(): void {
    this.loadMap(this.mapPicker.value === 'rotate' ? DEFAULT_MAP : this.mapPicker.value);
  }

  // ------------------------------------------------------------ simulation
  /** Fixed 60 Hz: client-side prediction. Commands are batched and sent once per rendered frame. */
  private fixed(): void {
    if (!this.net.connected || !this.local.alive) return;
    const { cmd, jumped } = this.local.stepFixed(this.input.forward, this.input.strafe, this.input.jump, this.input.crouch, this.input.lean);
    if (jumped) this.sound.jump();
    this.cmdBatch.push(cmd);
  }

  private frame(dt: number): void {
    const now = performance.now();
    this.fpsFrames++;
    if (now - this.fpsAt > 500) { this.fps = Math.round((this.fpsFrames * 1000) / (now - this.fpsAt)); this.fpsFrames = 0; this.fpsAt = now; }

    const connected = this.net.connected;
    const local = this.local;
    // Send input at ~30 Hz (2 commands per packet). Fewer, fuller packets are far kinder to WiFi than one per frame.
    if (this.cmdBatch.length && (now - this.lastFlush >= 33 || this.cmdBatch.length >= 4)) {
      this.net.send({ t: 'c', c: this.cmdBatch });
      this.cmdBatch = [];
      this.lastFlush = now;
    }

    if (connected) {
      const [dx, dy] = this.input.consumeLook();
      if (local.alive && this.input.locked) local.look(dx, dy, this.settings.data.sens, this.weapons.zoom > 0.5 ? 1 / local.weapon.zoom : 1);
      this.weapons.update(dt, this.input.active && !this.roundOver);

      // footsteps + viewmodel bob
      if (local.alive && local.move.og && local.speed > 2.5) {
        this.stepSoundTimer -= dt;
        if (this.stepSoundTimer <= 0) { this.stepSoundTimer = 0.38; this.sound.step(0.3, 0); }
      }
      this.view.setMotion(local.speed / 6, local.move.og, dt, local.speed);

      const renderT = this.clock.renderTime(now);
      const dir = lookDir(local.yaw, local.pitch);
      this.remotes.update(dt, renderT, { x: local.move.x, y: local.move.y + 1.62, z: local.move.z, dir }, (x, z) => {
        const s = spatial(x, z, { x: local.move.x, z: local.move.z, yaw: local.yaw });
        this.sound.step(0.5 * s.gain, s.pan);
      });
      this.grenades.update(dt);
    }
    this.fx.update(dt);
    this.flagsView.update(dt);
    this.view.update(dt);

    // camera
    const w = local.weapon;
    if (connected) {
      let roll = 0, ey = local.move.y;
      // kill cam: after the fall, watch the world through your killer's eyes until you respawn
      const killer = !local.alive && !this.roundOver && now - this.deathAt > 900 ? this.remotes.get(this.killerId) : undefined;
      if (!local.alive) { const k = Math.min(1, (now - this.deathAt) / 600); ey -= k * 1.2; roll = k * 0.6; }
      local.smooth(dt);
      if (killer && !killer.culled && killer.alive) {
        killer.model.root.visible = false;
        this.camera.firstPerson(killer.x, killer.y + (killer.crouched ? STANCE.crouch.eye : STANCE.stand.eye), killer.z, killer.yaw, killer.pitch, 0, dt);
      } else {
        // lean: slide the eye sideways (never into a wall) and tilt the view
        const full = eyePos({ ...local.move, ln: local.leanAmt >= 0 ? 1 : -1 }, local.yaw, this.arena.map);
        const k = Math.abs(local.leanAmt);
        const lx = (full[0] - local.move.x) * k, lz = (full[2] - local.move.z) * k;
        this.camera.firstPerson(local.move.x + local.visual.x + lx, ey + local.visual.y + local.eyeH, local.move.z + local.visual.z + lz, local.yaw, local.pitch, roll + local.leanAmt * LEAN.roll, dt);
      }
      this.camera.setFov(this.settings.data.fov / (1 + (w.zoom - 1) * this.weapons.zoom));
    } else this.camera.orbitMenu(dt, this.arena.map.half);
    this.world.sky.position.copy(this.camera.camera.position);

    // HUD
    const scoped = connected && w.scope && this.weapons.zoom > 0.85;
    if (connected) {
      this.hud.update(local, this.roster, { reloading: this.weapons.reloading, stats: `${this.fps} fps · ${this.ping} ms · buf ${this.clock.delay | 0}` });
      const z = this.weapons.zoom;
      this.hud.setAim(z < 0.5 ? 'hip' : scoped ? 'scope' : local.slot === 0 && local.loadout.att.includes('reddot') ? 'dot' : 'iron');
      const gap = now - this.lastSnapAt;
      this.hud.netWarning(gap > 600 ? 'CONNECTION LOST…' : gap > 250 || this.clock.jitter > 70 ? `UNSTABLE CONNECTION (${Math.round(this.clock.jitter)} ms jitter)` : '');
      const uav = now < this.uavUntil, jammed = now < this.jamUntil;
      this.hud.setUav(uav, jammed);
      this.hud.updateStreaks(local);
      this.minimap.draw({ x: local.move.x, z: local.move.z, yaw: local.yaw }, this.roster.myTeam,
        this.remotes, { uav, jammed, time: now / 1000, flags: this.flagsView.positions.map((p, i) => ({ ...p, owner: this.flagsView.state[i]?.owner ?? -1 })) });
      this.hud.updateFlags(this.flagsView.state, this.roster.myTeam);
      if (!local.alive && !this.roundOver && this.respawnMs) {
        this.hud.bannerSmall(`${now - this.deathAt > 900 && this.remotes.get(this.killerId) ? 'KILL CAM · ' : ''}Respawning in ${(Math.max(0, this.respawnMs - (now - this.deathAt)) / 1000).toFixed(1)}s`);
      }
    }

    this.renderer.render(this.world.scene, this.camera.camera, connected && local.alive && !scoped ? { scene: this.view.scene, camera: this.view.camera } : undefined);
  }
}
