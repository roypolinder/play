/** Composition root: builds every module once and wires them together. Contains no gameplay logic itself. */
import type { ClientMsg } from '@shared/protocol';
import { DT } from '@shared/constants';
import { lookDir } from '@shared/sim';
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
import { bindControlsPanel, bindSettingsPanel } from './ui/SettingsPanel';
import { $ } from './ui/dom';
import { Effects, EFFECTS_QUALITY } from './render/Effects';
import { ReplayPlayer } from './render/Replay';
import { Markers } from './ui/Markers';
import { HitLog } from './ui/HitLog';
import { EndScreen } from './ui/EndScreen';
import { PlayersPanel } from './ui/PlayersPanel';
import { Loading } from './ui/Loading';
import { ServerPicker } from './ui/ServerPicker';
import { SndView } from './ui/SndView';
import { preloadGunModels } from './render/models/gunModels';
import { GAME_MODES, type GameMode } from '@shared/lobby';
import { isSoft } from '@shared/sim';
import type { ReplayClip, ServerMsgOf } from '@shared/protocol';
import { CAMO_IDS, CAMOS, camoUnlocked, wlevelFor } from '@shared/weaponxp';
import { WEAPONS, WEAPON_IDS } from '@shared/weapons';
import { MAX_PRESTIGE } from '@shared/progression';
import { isCosmeticId } from '@shared/cosmetics';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

export class Game {
  private readonly settings = new Settings();
  private readonly roster = new Roster();
  private readonly net = new Connection();
  private readonly clock = new ClockSync();
  private readonly sound = new Sound();
  private readonly renderer = new GameRenderer($<HTMLCanvasElement>('game'));
  private readonly world = new World({ shadows: this.settings.data.shadows, shadowRes: this.settings.data.shadowRes, lights: this.settings.data.lights });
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
  private readonly replay = new ReplayPlayer(this.world.scene, this.fx, this.sound, () => this.arena.map);
  private readonly markers = new Markers(this.roster);
  private readonly hitlog = new HitLog(this.net);
  private readonly endScreen = new EndScreen(this.roster);
  private readonly players = new PlayersPanel(this.roster, this.net);
  private readonly loading = new Loading();
  private readonly snd = new SndView(this.world.scene, this.roster, this.net, this.input, this.sound);
  private mode: GameMode = 'tdm';
  private joinedAt = 0;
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
  /** Kill cam clip for the current death (null when none / already shown), and who we spectate after it. */
  private killcam: ReplayClip | null = null;
  private killcamDone = false;
  private spectating = 0;
  private heartbeatT = 0;
  private sprintFov = 0;
  private wasOutOfBreath = false;
  private waitingFirstSnap = false;
  private lastOver: { m: ServerMsgOf<'over'>; sum: string } | null = null;

  constructor() {
    void preloadGunModels(WEAPON_IDS); // detailed gun models (the procedural guns show until they arrive)
    const s = this.settings;
    const urlRoom = new URLSearchParams(location.search).get('room');
    this.screens = new Screens(this.classes, {
      onJoin: (name, room, mode) => this.join(name, room, mode),
      onResume: () => this.input.requestLock(),
      onRanked: () => void this.playRanked(),
      onLeave: () => { this.net.close(); this.endSession(); this.screens.open(false); this.scheduleRoomCheck(); },
    }, { name: s.data.name, room: cleanRoom(urlRoom ?? 'main') });
    bindSettingsPanel(s);
    this.input.fullscreen = s.data.fullscreen;
    s.changes.on('fullscreen', (v) => { this.input.fullscreen = v; if (!v && document.fullscreenElement) void document.exitFullscreen(); });
    // last line of defence (any browser): closing the tab mid-match asks first
    window.addEventListener('beforeunload', (e) => { if (this.net.connected) { e.preventDefault(); e.returnValue = ''; } });
    if (!this.input.touchMode) bindControlsPanel(this.input);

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
    s.changes.on('gfx', () => this.applySettings());
    new ServerPicker();
    this.chat.isMuted = (id) => this.players.isMuted(id);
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
    this.input.events.on('mark', () => { if (this.local.alive && this.net.connected) this.net.send({ t: 'mark', yaw: this.local.yaw, pitch: this.local.pitch }); });
    this.input.events.on('debug', () => { if (this.net.connected) this.hitlog.toggle(); });
    this.input.events.on('next', () => this.nextSpectate());

    new Friends(this.account, (room) => this.join($<HTMLInputElement>('name').value, room));
    new AccountPanel(this.account, () => this.pullAccountClasses());
    this.account.events.on('change', () => this.syncLevel());
    void fetch('/api/info').then((r) => r.json()).then((i: { unlockAll: boolean }) => { this.unlockAll = i.unlockAll; this.syncLevel(); }).catch(() => {});
    this.syncLevel();
    void this.account.restore().then(() => this.pullAccountClasses());
    this.classes.onCosmetic = (id) => { this.settings.set('cos', id); void this.account.saveCosmetic(id); };
    this.classes.onChange((l) => {
      if (this.account.profile) void this.account.saveClasses(this.classes.all);
      if (!this.net.connected) return;
      this.net.send({ t: 'loadout', l });
      this.hud.notice('CLASS CHANGES ON NEXT SPAWN', 2500);
    });

    this.registerNetwork();
    registerFeedback({
      net: this.net, roster: this.roster, local: this.local, remotes: this.remotes, grenades: this.grenades, fx: this.fx, sound: this.sound, hud: this.hud, camera: this.camera, arena: this.arena,
      onMark: (m) => {
        if (this.players.isMuted(m.by)) return;
        this.markers.add(m);
        this.sound.ping(m.e > 0);
      },
    });
    this.screens.open(false);
    this.loop.start();
    requestAnimationFrame(() => requestAnimationFrame(() => this.loading.hide(250)));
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
    this.loading.show('CONNECTING');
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
      this.lastJoin = { t: 'join', name, room, loadout: this.classes.active, token: this.account.token || undefined, mode, map: info?.exists ? info.map ?? this.mapPicker.value : this.mapPicker.value, cos: this.settings.data.cos };
      this.net.open(this.lastJoin);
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
    this.replay.stop();
    this.endScreen.hide();
    this.markers.clear();
    this.fx.clearWorld();
    this.hud.setReplayLabel('');
    this.hud.setLowHealth(0);
    this.killcam = null;
    this.spectating = 0;
    this.lastOver = null;
    this.snd.reset();
  }

  private registerNetwork(): void {
    const net = this.net;
    net.on('welcome', (m) => {
      this.rejoinToken = m.rejoin;
      this.reconnecting = false; this.reconnectTries = 0;
      this.endSession();
      this.roster.myId = m.id; this.roster.myTeam = m.team; this.roster.scoreLimit = m.killLimit;
      this.mode = m.mode;
      this.joinedAt = performance.now();
      for (const p of m.players) this.roster.players.set(p.id, { ...p, cos: 'standard', camo: 'none', prestige: 0 });
      this.loading.show('DEPLOYING', m.map);
      this.waitingFirstSnap = true;
      this.loadMap(m.map);
      this.setFlags(m.flags);
      if (m.waiting) this.hud.banner('WAITING FOR PLAYERS<small>Share the room code or invite link</small>');
      this.hud.notice(`ROOM ${m.room.toUpperCase()} · ${GAME_MODES[m.mode].toUpperCase()}${m.teamSize ? ` · ${m.teamSize}v${m.teamSize}` : ' · OPEN'}${m.bots ? ' · BOTS' : ''}`, 4500);
      this.screens.error('');
      history.replaceState(null, '', `?room=${m.room}`);
      this.hud.visible(true);
      if (!this.input.locked) this.screens.open(true);
    });
    net.on('respawn', (m) => {
      this.local.applyRespawn(m);
      this.weapons.onRespawn();
      this.replay.stop();
      this.killcam = null;
      this.killcamDone = false;
      this.spectating = 0;
      this.hud.setReplayLabel('');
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
      if (this.waitingFirstSnap) { this.waitingFirstSnap = false; this.loading.hide(400); }
    });
    net.on('cam', (m) => { if (!this.local.alive) { this.killcam = m.clip; this.killcamDone = false; } });
    net.on('potg', (m) => {
      if (!this.roundOver) return;
      this.endScreen.hide();
      this.replay.start(m.clip, `<b>PLAY OF THE GAME</b><small>${esc(m.title)} · ${esc(m.name)}</small>`, {
        onEnd: () => { if (this.lastOver && this.roundOver) this.endScreen.show(this.lastOver.m, this.lastOver.sum); },
      });
    });
    net.on('wprog', (m) => this.onWeaponProgress(m));
    net.on('board', () => this.remotes.prune());
    net.on('dead', (m) => {
      this.killerId = m.by;
      this.local.alive = false;
      this.killcam = null;
      this.killcamDone = false;
      this.spectating = 0;
      this.deathAt = performance.now();
      this.respawnMs = m.ms;
      this.input.clearHeld();
      this.touch?.syncAds();
      const next = this.mode === 'snd' ? 'Waiting for the next round' : 'Respawning…';
      this.hud.banner(`${m.by ? `Killed by ${esc(this.roster.nameOf(m.by))}` : this.mode === 'snd' && performance.now() - this.joinedAt < 3000 ? 'Round in progress' : 'You died'}<small>${next}</small>`);
    });
    net.on('over', (m) => {
      this.roundOver = true;
      this.input.clearHeld();
      const sum = [m.mvp ? `MVP ${esc(m.mvp)} · ${m.mvpKills} kills` : '', this.matchXp ? `+${this.matchXp} XP` : ''].filter(Boolean).join('  ·  ');
      this.hud.banner('');
      this.matchXp = 0;
      this.replay.stop();
      this.lastOver = { m, sum };
      this.endScreen.show(m, sum);
      setTimeout(() => {
        if (this.rankDelta === null || !this.lastOver) return;
        this.lastOver.sum += `  ·  RANK ${this.rankDelta >= 0 ? '+' : ''}${this.rankDelta}`;
        this.rankDelta = null;
        if (!this.replay.active) this.endScreen.show(this.lastOver.m, this.lastOver.sum);
      }, 400);
    });
    net.on('newround', (m) => {
      this.roundOver = false; this.hud.banner(''); this.scoreboard.pin(false); this.grenades.clear();
      this.replay.stop(); this.endScreen.hide(); this.hud.setReplayLabel(''); this.lastOver = null; this.markers.clear();
      this.setFlags(m.flags);
      if (m.map !== this.arena.map.id) {
        this.loading.show('NEXT MAP', m.map);
        this.waitingFirstSnap = true;
        this.loadMap(m.map);
        this.hud.notice(`MAP: ${MAPS[m.map].name.toUpperCase()}`, 3500);
      }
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
      this.loading.hide();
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
    const p = this.account.profile;
    const lvl = this.unlockAll ? MAX_LEVEL : (p?.level ?? 1);
    if (this.lastLevel && lvl > this.lastLevel && this.net.connected) this.hud.notice(`LEVEL UP! ${lvl}: new gear unlocked`, 4000);
    this.lastLevel = lvl;
    const all = Object.fromEntries(WEAPON_IDS.map((w) => [w, { xp: 1e9, kills: 1e6, heads: 1e6, longs: 1e6 }]));
    this.classes.setLevel(lvl, this.unlockAll ? all : (p?.weapons ?? {}), this.unlockAll ? MAX_PRESTIGE : (p?.prestige ?? 0));
    if (p && isCosmeticId(p.cosmetic) && p.cosmetic !== this.settings.data.cos) this.settings.set('cos', p.cosmetic);
    this.classes.setCosmetic(isCosmeticId(this.settings.data.cos) ? this.settings.data.cos : 'standard');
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

  /** Weapon XP from a kill: announce weapon level-ups and newly unlocked camos. */
  private onWeaponProgress(m: ServerMsgOf<'wprog'>): void {
    const p = this.account.profile;
    const before = p?.weapons[m.w] ?? { xp: 0, kills: 0, heads: 0, longs: 0 };
    const after = { xp: m.xp, kills: m.kills, heads: m.heads, longs: m.longs };
    this.account.setWeapon(m.w, after);
    const prestige = p?.prestige ?? 0;
    const name = WEAPONS[m.w].name.toUpperCase();
    const lv0 = wlevelFor(before.xp), lv1 = wlevelFor(after.xp);
    const camos = CAMO_IDS.filter((c) => !camoUnlocked(c, before, prestige) && camoUnlocked(c, after, prestige));
    if (camos.length) this.hud.notice(`${name}: ${CAMOS[camos[0]!].name.toUpperCase()} CAMO UNLOCKED`, 4000);
    else if (lv1 > lv0) this.hud.notice(`${name} LEVEL ${lv1}`, 3000);
  }

  /** While dead: skip the kill cam, or switch to the next teammate to spectate. */
  private nextSpectate(): void {
    if (this.local.alive || !this.net.connected || this.roundOver) return;
    if (this.replay.active) { this.killcamDone = true; this.replay.stop(); return; }
    const mates = [...this.remotes].filter((r) => r.team === this.roster.myTeam && r.alive && !r.culled).sort((a, b) => a.id - b.id);
    if (!mates.length) { this.spectating = 0; return; }
    const i = mates.findIndex((r) => r.id === this.spectating);
    this.spectating = (mates[(i + 1) % mates.length] as { id: number }).id;
  }

  private applySettings(): void {
    const d = this.settings.data;
    this.renderer.setScale(d.scale, d.fx === 'ultra' ? 2 : 1.5);
    this.world.setQuality({ shadows: d.shadows, shadowRes: d.shadowRes, lights: d.lights });
    this.fx.q = EFFECTS_QUALITY[d.fx];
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
    this.fx.clearWorld();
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
    // sprint: Shift while moving forward; aiming or firing cancels it (the gun has to come up first)
    const sprint = this.input.sprint && !this.input.adsHeld && !this.input.fireHeld;
    const { cmd, jumped, slid, mantled } = this.local.stepFixed(this.input.forward, this.input.strafe, this.input.jump, this.input.crouch, this.input.lean, sprint);
    if (jumped) this.sound.jump();
    if (slid) this.sound.slide();
    if (mantled) this.sound.mantle();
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
      if (local.alive && this.input.locked) { local.look(dx, dy, this.settings.data.sens, this.weapons.zoom > 0.5 ? 1 / local.weapon.zoom : 1); this.view.look(dx, dy); }
      this.weapons.update(dt, this.input.active && !this.roundOver);

      // footsteps (muffled on soft ground, faster when sprinting, none while sliding) + viewmodel bob
      if (local.alive && local.move.og && local.speed > 2.5 && !local.sliding) {
        this.stepSoundTimer -= dt;
        if (this.stepSoundTimer <= 0) { this.stepSoundTimer = local.sprinting ? 0.29 : 0.38; this.sound.step(0.3, 0, isSoft(this.arena.map, local.move.x, local.move.z)); }
      }
      this.view.setMotion(local.speed / 6, local.move.og, dt, local.speed);
      // out of breath after emptying the stamina bar
      if (local.move.st <= 0.01 && !this.wasOutOfBreath) { this.wasOutOfBreath = true; this.sound.breath(); }
      if (local.move.st > 0.4) this.wasOutOfBreath = false;

      const renderT = this.clock.renderTime(now);
      const dir = lookDir(local.yaw, local.pitch);
      this.remotes.update(dt, renderT, { x: local.move.x, y: local.move.y + 1.62, z: local.move.z, dir }, (x, z, _d, sprint) => {
        const s = spatial(x, z, { x: local.move.x, z: local.move.z, yaw: local.yaw });
        this.sound.step((sprint ? 0.65 : 0.5) * s.gain, s.pan, isSoft(this.arena.map, x, z));
      });
      if (this.replay.active) for (const r of this.remotes) { r.model.root.visible = false; r.tag.sprite.visible = false; }
      this.grenades.update(dt);
    }
    this.fx.update(dt);
    this.flagsView.update(dt);
    this.view.update(dt);

    // camera
    const w = local.weapon;
    let replayLabel = '';
    if (connected) {
      let roll = 0, ey = local.move.y;
      if (!local.alive) { const k = Math.min(1, (now - this.deathAt) / 600); ey -= k * 1.2; roll = k * 0.6; }
      local.smooth(dt);
      // kill cam: a server recording of the last seconds, over your killer's shoulder; then spectate a teammate
      if (!local.alive && !this.roundOver && this.killcam && !this.killcamDone && !this.replay.active && now - this.deathAt > 450) {
        const clip = this.killcam;
        // no respawn timer in Search & Destroy: show the whole clip
        const left = this.respawnMs ? this.respawnMs - (now - this.deathAt) - 150 : clip.len / 1.15;
        const speed = 1.15;
        this.killcamDone = true;
        if (left > 800) this.replay.start(clip, '', { speed, from: Math.max(0, clip.len - left * speed) });
      }
      const listener = { x: local.move.x, z: local.move.z, yaw: local.yaw };
      const mate = !local.alive && !this.roundOver && !this.replay.active && now - this.deathAt > 900 ? this.spectateTarget() : undefined;
      if (this.replay.active && this.replay.update(dt, this.camera.camera, listener)) {
        if (!this.roundOver) replayLabel = `<b>KILL CAM</b><small>${esc(this.roster.nameOf(this.killerId))} · SPACE to skip</small>`;
      } else if (mate) {
        mate.model.root.visible = false;
        mate.tag.sprite.visible = false;
        this.camera.firstPerson(mate.x, mate.y + (mate.crouched ? STANCE.crouch.eye : STANCE.stand.eye), mate.z, mate.yaw, mate.pitch, 0, dt);
        replayLabel = `<b>SPECTATING</b><small>${esc(mate.name)} · SPACE for next</small>`;
      } else {
        // lean: slide the eye sideways (never into a wall) and tilt the view; recoil and flinch move the view too
        const full = eyePos({ ...local.move, ln: local.leanAmt >= 0 ? 1 : -1 }, local.yaw, this.arena.map);
        const k = Math.abs(local.leanAmt);
        const lx = (full[0] - local.move.x) * k, lz = (full[2] - local.move.z) * k;
        const rv = this.weapons.recoilView, fl = local.flinch;
        const slideRoll = local.sliding ? 0.06 : 0;
        this.camera.firstPerson(local.move.x + local.visual.x + lx, ey + local.visual.y + local.eyeH, local.move.z + local.visual.z + lz,
          local.yaw + rv.yaw + fl.yaw, local.pitch + rv.pitch + fl.pitch, roll + local.leanAmt * LEAN.roll + slideRoll, dt);
      }
      this.sprintFov += ((local.alive && (local.sprinting || local.sliding) ? 1 : 0) - this.sprintFov) * Math.min(1, dt * 6);
      this.camera.setFov((this.settings.data.fov * (1 + this.sprintFov * 0.07)) / (1 + (w.zoom - 1) * this.weapons.zoom));
    } else this.camera.orbitMenu(dt, this.arena.map.half);
    this.world.sky.position.copy(this.camera.camera.position);

    // HUD
    const scoped = connected && w.scope && this.weapons.zoom > 0.85;
    if (connected) {
      this.hud.update(local, this.roster, { reloading: this.weapons.reloading, stats: `${this.fps} fps · ${this.ping} ms · buf ${this.clock.delay | 0}` });
      const z = this.weapons.zoom;
      this.hud.setAim(this.weapons.lowered || this.replay.active || !local.alive ? 'none' : z < 0.5 ? 'hip' : scoped ? 'scope' : local.slot === 0 && local.loadout.att.includes('reddot') ? 'dot' : 'iron');
      this.hud.setReplayLabel(this.roundOver && this.replay.active ? this.replay.label : replayLabel);
      this.hud.setStamina(local.alive ? local.move.st : 1);
      // low health: blur, desaturation and a heartbeat
      const frac = local.alive ? local.hp / local.maxHp : 1;
      const low = frac < 0.4 ? (0.4 - frac) / 0.4 : 0;
      this.hud.setLowHealth(low);
      if (low > 0) {
        this.heartbeatT -= dt;
        if (this.heartbeatT <= 0) { this.heartbeatT = 0.95 - low * 0.4; this.sound.heartbeat(low); }
      } else this.heartbeatT = 0;
      this.snd.update(dt, { id: this.roster.myId, alive: local.alive, x: local.move.x, y: local.move.y, z: local.move.z, yaw: local.yaw }, this.camera.camera);
      this.markers.update(this.camera.camera, (id) => { const r = this.remotes.get(id); return r && !r.culled && r.alive ? r : null; }, { x: local.move.x, z: local.move.z });
      const gap = now - this.lastSnapAt;
      this.hud.netWarning(gap > 600 ? 'CONNECTION LOST…' : gap > 250 || this.clock.jitter > 70 ? `UNSTABLE CONNECTION (${Math.round(this.clock.jitter)} ms jitter)` : '');
      const uav = now < this.uavUntil, jammed = now < this.jamUntil;
      this.hud.setUav(uav, jammed);
      this.hud.updateStreaks(local);
      this.minimap.draw({ x: local.move.x, z: local.move.z, yaw: local.yaw }, this.roster.myTeam,
        this.remotes, { uav, jammed, time: now / 1000, flags: this.mode === 'snd' ? this.snd.sites : this.flagsView.positions.map((p, i) => ({ ...p, owner: this.flagsView.state[i]?.owner ?? -1 })), marks: this.markers.points });
      this.hud.updateFlags(this.flagsView.state, this.roster.myTeam);
      if (!local.alive && !this.roundOver && this.respawnMs) {
        this.hud.bannerSmall(`Respawning in ${(Math.max(0, this.respawnMs - (now - this.deathAt)) / 1000).toFixed(1)}s`);
      }
    }

    this.renderer.render(this.world.scene, this.camera.camera, connected && local.alive && !scoped && !this.replay.active ? { scene: this.view.scene, camera: this.view.camera } : undefined);
  }

  /** The teammate we are watching while dead (keeps the choice while they live, else the first one alive). */
  private spectateTarget(): ReturnType<RemotePlayers['get']> {
    const cur = this.remotes.get(this.spectating);
    if (cur && cur.alive && !cur.culled && cur.team === this.roster.myTeam) return cur;
    const mate = [...this.remotes].filter((r) => r.team === this.roster.myTeam && r.alive && !r.culled).sort((a, b) => a.id - b.id)[0];
    this.spectating = mate?.id ?? 0;
    return mate;
  }
}
