import type { ClassEditor } from './ClassEditor';
import { $, show } from './dom';

type Panel = 'play' | 'class' | 'settings';

export interface ScreenCallbacks {
  onJoin(name: string, room: string): void;
  onResume(): void;
  onLeave(): void;
}

/** Main menu / pause menu navigation. The same screen serves both: nav buttons differ when in a match. */
export class Screens {
  private readonly root = $('screens');
  private readonly panels: Record<Panel, HTMLElement> = { play: $('p-play'), class: $('p-class'), settings: $('p-settings') };
  private readonly navs: Record<Panel, HTMLElement> = { play: $('nav-play'), class: $('nav-class'), settings: $('nav-settings') };
  private inGame = false;

  constructor(private readonly classes: ClassEditor, cb: ScreenCallbacks, defaults: { name: string; room: string }) {
    for (const p of Object.keys(this.navs) as Panel[]) this.navs[p].onclick = () => this.panel(p);
    $('nav-resume').onclick = () => cb.onResume();
    $('nav-leave').onclick = () => cb.onLeave();

    const name = $<HTMLInputElement>('name'), room = $<HTMLInputElement>('room');
    name.value = defaults.name;
    room.value = defaults.room;
    const join = () => cb.onJoin(name.value, room.value);
    $('play').onclick = join;
    for (const i of [name, room]) i.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') join(); });
    $('private').onclick = () => {
      const a = 'abcdefghjkmnpqrstuvwxyz23456789';
      room.value = Array.from({ length: 6 }, () => a[Math.floor(Math.random() * a.length)]).join('');
    };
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
    if (p === 'play') this.refreshSummary();
  }

  /** Show the menu. `inGame` swaps PLAY for RESUME/LEAVE and dims the live game behind it. */
  open(inGame: boolean, message = ''): void {
    this.inGame = inGame;
    show(this.root, true);
    document.body.classList.toggle('ingame', inGame);
    show($('nav-resume'), inGame); show($('nav-leave'), inGame); show(this.navs.play, !inGame);
    $('brandsub').textContent = inGame ? 'PAUSED' : 'ARENA WARFARE';
    this.panel(inGame ? 'class' : 'play');
    if (message) this.error(message);
  }

  close(): void { show(this.root, false); }
  get isInGame(): boolean { return this.inGame; }

  error(text: string, isError = true): void {
    const e = $('err');
    e.textContent = text;
    e.style.color = isError ? '' : '#6be08a';
  }

  showGpuWarning(on: boolean): void { show($('gpuwarn'), on); }
  setLimit(n: number): void { $('limit').textContent = String(n); }
}

export const cleanRoom = (s: string): string => s.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 16) || 'main';
