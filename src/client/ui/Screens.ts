import type { ClassEditor } from './ClassEditor';
import { $, show } from './dom';
import type { Difficulty } from '@shared/lobby';
import { Leaderboard } from './Leaderboard';
import { store } from '../core/storage';
import { Lobby, randomCode, type JoinMode } from './Lobby';

const DIFF_KEY = 'coj-bot-diff';
type Panel = 'home' | 'play' | 'class' | 'friends' | 'board' | 'settings' | 'players';

export interface ScreenCallbacks {
  onJoin(name: string, room: string, mode?: JoinMode): void;
  onResume(): void;
  onRanked(): void;
  onLeave(): void;
}

/** Main menu / pause menu navigation. The same screen serves both: nav buttons differ when in a match. */
export class Screens {
  private readonly root = $('screens');
  private readonly panels: Record<Panel, HTMLElement> = { home: $('p-home'), play: $('p-play'), class: $('p-class'), friends: $('p-friends'), board: $('p-board'), settings: $('p-settings'), players: $('p-players') };
  private readonly navs: Record<Panel, HTMLElement> = { home: $('nav-home'), play: $('nav-play'), class: $('nav-class'), friends: $('nav-friends'), board: $('nav-board'), settings: $('nav-settings'), players: $('nav-players') };
  private inGame = false;
  /** `?panel=class` etc. opens that panel once on load (handy for links and screenshots). */
  private deepUsed = false;
  private readonly lobby: Lobby;
  private readonly board = new Leaderboard();

  constructor(private readonly classes: ClassEditor, cb: ScreenCallbacks, defaults: { name: string; room: string }) {
    for (const p of Object.keys(this.navs) as Panel[]) this.navs[p].onclick = () => this.panel(p);
    $('nav-resume').onclick = () => cb.onResume();
    $('nav-leave').onclick = () => cb.onLeave();

    const name = $<HTMLInputElement>('name'), room = $<HTMLInputElement>('room');
    name.value = defaults.name || `Player${Math.floor(1000 + Math.random() * 9000)}`;
    room.value = defaults.room;
    this.lobby = new Lobby((r, mode) => cb.onJoin(name.value, r, mode));
    const join = () => cb.onJoin(name.value, room.value, this.lobby.formSettings());
    $('play').onclick = join;
    for (const i of [name, room]) i.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' && i === room) join(); });
    // Bot difficulty is only asked when the player actually picks something with bots.
    let diff: Difficulty = (['easy', 'normal', 'hard'] as const).find((d) => d === store.get(DIFF_KEY)) ?? 'normal';
    const dlg = $('dlg-bots');
    const paintDiff = () => dlg.querySelectorAll<HTMLElement>('.diff').forEach((b) => b.classList.toggle('sel', b.dataset.d === diff));
    dlg.querySelectorAll<HTMLElement>('.diff').forEach((b) => { b.onclick = () => { diff = b.dataset.d as Difficulty; paintDiff(); }; b.ondblclick = () => $('bots-start').click(); });
    const closeDlg = () => show(dlg, false);
    $('bots-cancel').onclick = closeDlg;
    dlg.addEventListener('mousedown', (e) => { if (e.target === dlg) closeDlg(); });
    $('go-bots').onclick = () => { paintDiff(); show(dlg, true); $('bots-start').focus(); };
    $('bots-start').onclick = () => {
      closeDlg();
      store.set(DIFF_KEY, diff);
      const code = randomCode('b');
      room.value = code;
      cb.onJoin(name.value, code, { teamSize: 3, bots: true, scoreLimit: 30, difficulty: diff, isPublic: false });
    };
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !dlg.classList.contains('hidden')) closeDlg(); });
    $('c-bots').onchange = () => show($('c-diff-row'), $<HTMLInputElement>('c-bots').checked);
    $('edit-class').onclick = () => this.panel('class');
    $('go-quick').onclick = async () => {
      this.error('Searching for a match…', false);
      const q = await this.lobby.quickMatch();
      room.value = q.room;
      cb.onJoin(name.value, q.room, q.mode);
    };
    $('go-ranked').onclick = () => cb.onRanked();
    $('go-custom').onclick = () => this.panel('play');
    $('private').onclick = () => { room.value = randomCode(); };
    $('copy').onclick = async () => {
      const link = `${location.origin}/?room=${cleanRoom(room.value)}`;
      try { await navigator.clipboard.writeText(link); this.error(`Invite link copied: ${link}`, false); } catch { this.error(link, false); }
    };
    classes.onChange(() => this.refreshSummary());
    this.refreshSummary();
  }

  private refreshSummary(): void { this.classes.summary($('clssum')); }

  panel(p: Panel): void {
    for (const k of Object.keys(this.panels) as Panel[]) { show(this.panels[k], k === p); this.navs[k].classList.toggle('on', k === p); }
    if (p === 'home') this.refreshSummary();
    if (p === 'play') this.lobby.start(); else this.lobby.stop();
    if (p === 'board') void this.board.refresh();
    document.dispatchEvent(new CustomEvent('coj-panel', { detail: p }));
  }

  /** Show the menu. `inGame` swaps PLAY for RESUME/LEAVE and dims the live game behind it. */
  open(inGame: boolean, message = ''): void {
    this.inGame = inGame;
    show(this.root, true);
    document.body.classList.toggle('ingame', inGame);
    show($('nav-resume'), inGame); show($('nav-leave'), inGame); show(this.navs.home, !inGame); show(this.navs.play, !inGame); show(this.navs.players, inGame);
    $('brandsub').textContent = inGame ? 'PAUSED' : 'ARENA WARFARE';
    show($('dlg-bots'), false);
    const deep = new URLSearchParams(location.search).get('panel');
    this.panel(inGame ? 'class' : (deep && deep in this.panels && !this.deepUsed ? (deep as Panel) : 'home'));
    this.deepUsed = true;
    if (message) this.error(message);
  }

  close(): void { show(this.root, false); }
  get isInGame(): boolean { return this.inGame; }

  error(text: string, isError = true): void {
    for (const id of ['err', 'err2']) {
      const e = $(id);
      e.textContent = text;
      e.style.color = isError ? '' : '#6be08a';
    }
  }

  showGpuWarning(on: boolean): void { show($('gpuwarn'), on); }
}

export const cleanRoom = (s: string): string => s.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 16) || 'main';
