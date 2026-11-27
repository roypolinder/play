/** Composition root: builds every module once and wires them together. Contains no gameplay logic itself. */
import { DT } from '@shared/constants';
import { lookDir } from '@shared/sim';
import { TEAMS } from '@shared/teams';
import { Settings } from './core/Settings';
import { Roster } from './core/Roster';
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
import { Minimap } from './render/Minimap';
import { WeaponSystem } from './systems/WeaponSystem';
import { registerFeedback } from './systems/Feedback';
import { Hud } from './ui/Hud';
import { KillFeed } from './ui/KillFeed';
import { Chat } from './ui/Chat';
import { Scoreboard } from './ui/Scoreboard';
import { ClassEditor } from './ui/ClassEditor';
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
  private readonly local = new LocalPlayer();
  private readonly remotes = new RemotePlayers(this.world.scene, this.roster);
  private readonly grenades = new Grenades(this.world.scene);
  private readonly minimap = new Minimap($<HTMLCanvasElement>('minimap'));
  private readonly weapons = new WeaponSystem(this.local, this.net, this.input, this.view, this.fx, this.sound, this.clock);
  private readonly hud = new Hud();
  private readonly killfeed = new KillFeed(this.net, this.roster);
  private readonly chat = new Chat(this.net, this.roster, this.input);
  private readonly scoreboard = new Scoreboard(this.net, this.roster);
  private readonly classes = new ClassEditor($('p-class'));
  private readonly screens: Screens;
  private readonly loop = new Loop(DT, { fixed: () => this.fixed(), frame: (dt) => this.frame(dt) });

  private uavUntil = 0;
  private stepSoundTimer = 0;
  private roundOver = false;
  private deathAt = 0;
  private respawnMs = 0;
  private lastError = '';
  private fps = 0; private fpsFrames = 0; private fpsAt = performance.now();
  private cmdBatch: ReturnType<LocalPlayer['stepFixed']>['cmd'][] = [];

  constructor() {
    const s = this.settings;
    const urlRoom = new URLSearchParams(location.search).get('room');
    this.screens = new Screens(this.classes, {
      onJoin: (name, room) => this.join(name, room),
      onResume: () => this.input.requestLock(),
      onLeave: () => { this.net.close(); this.endSession(); this.screens.open(false); },
    }, { name: s.data.name, room: cleanRoom(urlRoom ?? 'main') });
    bindSettingsPanel(s);

    this.applySettings();
    if (this.renderer.software) {
      this.screens.showGpuWarning(true);
      if (s.firstRun) { s.set('scale', 60); s.set('shadows', false); }
    }
    s.changes.on('scale', () => this.applySettings());
    s.changes.on('shadows', () => this.applySettings());
    s.changes.on('vol', (v) => this.sound.setVolume(v / 100));
    window.addEventListener('resize', () => this.applySettings());

    this.input.events.on('lock', (locked) => {
      if (locked) this.screens.close();
      else this.screens.open(this.net.connected);
    });
    this.input.events.on('reload', () => this.weapons.reload());
    this.input.events.on('slot', (i) => this.weapons.switchSlot(i));
    this.input.events.on('cycle', (d) => this.weapons.cycle(d));
    this.input.events.on('grenade', () => this.weapons.throwGrenade());
    this.input.events.on('scoreboard', (down) => this.scoreboard.show(down));

    this.classes.onChange((l) => {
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
  private join(rawName: string, rawRoom: string): void {
    const name = rawName.trim().slice(0, 16) || 'Player';
    this.settings.set('name', name);
    this.lastError = '';
    this.screens.error('Connecting…', false);
    this.sound.init();
    this.input.requestLock();
    this.net.open({ t: 'join', name, room: cleanRoom(rawRoom), loadout: this.classes.active });
  }

  private endSession(): void {
    this.roster.reset();
    this.remotes.clear();
    this.grenades.clear();
    this.killfeed.clear();
    this.chat.clear();
    this.local.alive = false;
    this.roundOver = false;
    this.uavUntil = 0;
    this.scoreboard.pin(false);
    this.hud.banner('');
    this.hud.visible(false);
  }

  private registerNetwork(): void {
    const net = this.net;
    net.on('welcome', (m) => {
      this.endSession();
      this.roster.myId = m.id; this.roster.myTeam = m.team; this.roster.scoreLimit = m.killLimit;
      for (const p of m.players) this.roster.players.set(p.id, p);
      this.screens.setLimit(m.killLimit);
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
    });
    net.on('board', () => this.remotes.prune());
    net.on('dead', (m) => {
      this.local.alive = false;
      this.deathAt = performance.now();
      this.respawnMs = m.ms;
      this.input.clearHeld();
      this.hud.banner(`${m.by ? `Killed by ${esc(this.roster.nameOf(m.by))}` : 'You died'}<small>Respawning…</small>`);
    });
    net.on('over', (m) => {
      this.roundOver = true;
      this.input.clearHeld();
      this.hud.banner(`<span style="color:${TEAMS[m.team].css}">${TEAMS[m.team].name} WIN!</span><small>Next round starting…</small>`);
      this.scoreboard.pin(true);
    });
    net.on('newround', () => { this.roundOver = false; this.hud.banner(''); this.scoreboard.pin(false); this.grenades.clear(); });
    net.on('err', (m) => { this.lastError = m.m; });
    net.on('ping', (m) => net.send({ t: 'pong', n: m.n }));
    net.onClose((wasOpen) => {
      this.endSession();
      this.input.exitLock();
      this.screens.open(false, this.lastError || (wasOpen ? 'Disconnected from server.' : 'Could not connect to the server.'));
    });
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

  // ------------------------------------------------------------ simulation
  /** Fixed 60 Hz: client-side prediction. Commands are batched and sent once per rendered frame. */
  private fixed(): void {
    if (!this.net.connected || !this.local.alive) return;
    const { cmd, jumped } = this.local.stepFixed(this.input.forward, this.input.strafe, this.input.jump);
    if (jumped) this.sound.jump();
    this.cmdBatch.push(cmd);
  }

  private frame(dt: number): void {
    const now = performance.now();
    this.fpsFrames++;
    if (now - this.fpsAt > 500) { this.fps = Math.round((this.fpsFrames * 1000) / (now - this.fpsAt)); this.fpsFrames = 0; this.fpsAt = now; }

    const connected = this.net.connected;
    const local = this.local;
    if (this.cmdBatch.length) { this.net.send({ t: 'c', c: this.cmdBatch }); this.cmdBatch = []; }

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
    this.view.update(dt);

    // camera
    const w = local.weapon;
    if (connected) {
      let roll = 0, ey = local.move.y;
      if (!local.alive) { const k = Math.min(1, (now - this.deathAt) / 600); ey -= k * 1.2; roll = k * 0.6; }
      this.camera.firstPerson(local.move.x, ey, local.move.z, local.yaw, local.pitch, roll, dt);
      this.camera.setFov(this.settings.data.fov / (1 + (w.zoom - 1) * this.weapons.zoom));
    } else this.camera.orbitMenu(dt);
    this.world.sky.position.copy(this.camera.camera.position);

    // HUD
    const scoped = connected && w.scope && this.weapons.zoom > 0.85;
    if (connected) {
      this.hud.update(local, this.roster, { reloading: this.weapons.reloading, stats: `${this.fps} fps · ${this.clock.delay | 0} ms buf` });
      this.hud.setAim(this.weapons.zoom, scoped);
      const uav = now < this.uavUntil;
      this.hud.setUav(uav);
      this.minimap.draw({ x: local.move.x, z: local.move.z, yaw: local.yaw }, this.roster.myTeam,
        [...this.remotes].map((r) => ({ x: r.x, z: r.z, yaw: r.yaw, team: r.team, ghost: r.ghost, alive: r.alive })), uav);
      if (!local.alive && !this.roundOver && this.respawnMs) {
        this.hud.bannerSmall(`Respawning in ${(Math.max(0, this.respawnMs - (now - this.deathAt)) / 1000).toFixed(1)}s`);
      }
    }

    this.renderer.render(this.world.scene, this.camera.camera, connected && local.alive && !scoped ? { scene: this.view.scene, camera: this.view.camera } : undefined);
  }
}
