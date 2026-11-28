import { Emitter } from '../core/Emitter';
import { RESERVED, loadBindings, saveBindings, type Action, type Bindings } from './bindings';

export interface InputEvents {
  lock: boolean; // pointer lock (desktop) or "playing" (touch) gained/lost
  reload: undefined;
  slot: 0 | 1;
  cycle: 1 | -1;
  grenade: undefined;
  streak: undefined;
  chat: undefined;
  scoreboard: boolean;
  /** Ping marker (Z / middle mouse). */
  mark: undefined;
  /** Toggle the server hit-confirmation overlay (F9). */
  debug: undefined;
  /** Next spectator target / skip kill cam (Space or click while dead). */
  next: undefined;
}

/** Largest mouse movement (px) accepted in one event; anything bigger is a driver/browser glitch. */
const MAX_LOOK_STEP = 400;

export const detectTouch = (): boolean =>
  new URLSearchParams(location.search).has('touch') || window.matchMedia('(pointer: coarse)').matches;

/**
 * Keyboard + mouse + pointer lock, or on-screen touch controls. Polled state for continuous input,
 * events for one-shot actions. TouchControls drives the same fields, so gameplay code is input-agnostic.
 */
export class Input {
  readonly events = new Emitter<InputEvents>();
  readonly touchMode = detectTouch();
  fireHeld = false;
  fireEdge = false;
  adsHeld = false;
  locked = false;
  /** Set true while typing in chat: gameplay keys are ignored. */
  typing = false;
  /** Analog stick (touch): forward/back and strafe, -1..1. */
  touchMove = { f: 0, s: 0 };
  touchJump = false;
  /** Touch crouch button (toggle). */
  touchCrouch = false;
  /** Touch sprint toggle. */
  touchSprint = false;
  /** Touch "use" button (hold). */
  touchUse = false;
  private dx = 0;
  private dy = 0;
  private lookIgnoreUntil = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    document.addEventListener('pointerlockchange', () => {
      if (this.touchMode) return;
      this.locked = document.pointerLockElement === this.canvas;
      this.dx = this.dy = 0;
      this.lookIgnoreUntil = performance.now() + 120;
      if (!this.locked) this.releaseAll();
      this.events.emit('lock', this.locked);
    });
    if (!this.touchMode) this.bindDesktop();
    window.addEventListener('blur', () => this.releaseAll());
    window.addEventListener('focus', () => { this.dx = this.dy = 0; this.lookIgnoreUntil = performance.now() + 120; });
  }

  /**
   * Mouse look. Chromium on Windows occasionally reports a single huge, bogus `movementX/Y` (a cursor jump when pointer lock
   * starts, the window regains focus, a high-DPI/high-polling mouse hiccups, ...). Unfiltered it spins the camera by a random
   * angle while the player is doing nothing. No real mouse moves hundreds of pixels in one event, so those events are
   * dropped, and movement right after (re)locking is ignored.
   */
  private onMouseMove(e: MouseEvent): void {
    if (!this.locked) return;
    const mx = e.movementX, my = e.movementY;
    if (!Number.isFinite(mx) || !Number.isFinite(my)) return;
    if (performance.now() < this.lookIgnoreUntil) return;
    if (Math.abs(mx) > MAX_LOOK_STEP || Math.abs(my) > MAX_LOOK_STEP) return;
    this.dx += mx; this.dy += my;
  }

  /** Current bindings (Settings > Controls edits them through `setBindings`). */
  binds: Bindings = loadBindings();
  /** Held input codes: keys and mouse buttons ('Mouse0'..'Mouse4'). */
  private readonly held = new Set<string>();
  /** While the controls screen waits for a new binding, the next input goes here instead of the game. */
  private capture: ((code: string) => void) | null = null;
  /** Hold to plant / defuse (Search & Destroy). */
  useHeld = false;

  setBindings(b: Bindings): void { this.binds = b; saveBindings(b); this.releaseAll(); }

  /** Wait for the next key / mouse button / wheel and pass its code (Escape cancels with ''). */
  captureNext(fn: (code: string) => void): void { this.capture = fn; }
  get capturing(): boolean { return this.capture !== null; }
  private captured(code: string): boolean {
    if (!this.capture) return false;
    const fn = this.capture;
    this.capture = null;
    fn(code === 'Escape' ? '' : code);
    return true;
  }

  private is(action: Action, code: string): boolean { return this.binds[action].includes(code); }
  private down(action: Action): boolean { const [a, b] = this.binds[action]; return (!!a && this.held.has(a)) || (!!b && this.held.has(b)); }

  /** A bound input was pressed: held state plus one-shot actions. */
  private press(code: string): void {
    if (code !== 'WheelUp' && code !== 'WheelDown') this.held.add(code);
    if (this.is('fire', code)) { this.fireHeld = true; this.fireEdge = true; this.events.emit('next', undefined); }
    if (this.is('ads', code)) this.adsHeld = true;
    if (this.is('use', code)) this.useHeld = true;
    if (this.is('jump', code)) this.events.emit('next', undefined);
    if (this.is('reload', code)) this.events.emit('reload', undefined);
    if (this.is('grenade', code)) this.events.emit('grenade', undefined);
    if (this.is('streak', code)) this.events.emit('streak', undefined);
    if (this.is('mark', code)) this.events.emit('mark', undefined);
    if (this.is('primary', code)) this.events.emit('slot', 0);
    if (this.is('secondary', code)) this.events.emit('slot', 1);
    if (this.is('nextWeapon', code)) this.events.emit('cycle', 1);
    if (this.is('prevWeapon', code)) this.events.emit('cycle', -1);
    if (this.is('scoreboard', code)) this.events.emit('scoreboard', true);
    if (this.is('chat', code)) this.events.emit('chat', undefined);
  }

  private release(code: string): void {
    this.held.delete(code);
    if (this.is('fire', code) && !this.down('fire')) this.fireHeld = false;
    if (this.is('ads', code) && !this.down('ads')) this.adsHeld = false;
    if (this.is('use', code) && !this.down('use')) this.useHeld = false;
    if (this.is('scoreboard', code)) this.events.emit('scoreboard', false);
  }

  private bindDesktop(): void {
    document.addEventListener('mousemove', (e) => this.onMouseMove(e));
    document.addEventListener('mousedown', (e) => {
      const code = `Mouse${e.button}`;
      if (this.capture) { e.preventDefault(); this.captured(code); return; }
      if (!this.locked || this.typing) return;
      if (e.button !== 0) e.preventDefault(); // stops autoscroll and back/forward navigation
      this.press(code);
    });
    document.addEventListener('mouseup', (e) => {
      if (e.button === 3 || e.button === 4) e.preventDefault();
      this.release(`Mouse${e.button}`);
    });
    // mouse 4/5 would otherwise go back/forward in the browser history
    window.addEventListener('auxclick', (e) => { if (this.locked) e.preventDefault(); });
    document.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('wheel', (e) => {
      if (e.deltaY === 0) return;
      const code = e.deltaY > 0 ? 'WheelDown' : 'WheelUp';
      if (this.capture) { this.captured(code); return; }
      if (this.locked && !this.typing) this.press(code);
    }, { passive: true });
    document.addEventListener('keydown', (e) => this.onKeyDown(e));
    document.addEventListener('keyup', (e) => {
      if (e.code === 'Tab' && this.locked) e.preventDefault();
      this.release(e.code);
    });
  }

  private onKeyDown(e: KeyboardEvent): void {
    if (this.capture) {
      e.preventDefault(); e.stopPropagation();
      if (!RESERVED.has(e.code) || e.code === 'Escape') this.captured(e.code);
      return;
    }
    if (!this.locked || this.typing) return;
    if (e.code === 'Tab' || e.code === 'Space' || e.code === 'Enter' || this.is('scoreboard', e.code) || this.is('chat', e.code)) e.preventDefault();
    if (e.code === 'F9') { e.preventDefault(); this.events.emit('debug', undefined); return; }
    // Ctrl is a movement key for many players: don't let Ctrl+D / Ctrl+S / Ctrl+F ... trigger browser actions mid-fight
    if (e.ctrlKey || e.metaKey || e.altKey) e.preventDefault();
    if (e.repeat) return;
    this.press(e.code);
  }

  private releaseAll(): void {
    this.held.clear(); this.fireHeld = false; this.adsHeld = false; this.useHeld = false; this.touchUse = false;
    this.touchMove.f = this.touchMove.s = 0; this.touchJump = false; this.touchCrouch = false; this.touchSprint = false;
  }

  /** Desktop: capture the mouse. Touch: start "playing" (shows the on-screen controls). */
  requestLock(): void {
    if (this.touchMode) { this.locked = true; this.events.emit('lock', true); return; }
    if (this.fullscreen && !document.fullscreenElement) {
      // fullscreen first (same click), then keyboard lock so Ctrl+W / Ctrl+Q etc. reach the game instead of closing the tab
      void document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).then(() => this.lockKeys()).catch(() => {});
    } else if (document.fullscreenElement) void this.lockKeys();
    void this.canvas.requestPointerLock?.();
  }

  /** Play in fullscreen with keyboard lock (Chrome / Edge): browser shortcuts like Ctrl+W can't close the game. */
  fullscreen = true;

  private async lockKeys(): Promise<void> {
    const kb = (navigator as unknown as { keyboard?: { lock?: (codes?: string[]) => Promise<void> } }).keyboard;
    if (!kb?.lock) return;
    // every key except Escape (Escape still leaves the game and fullscreen normally)
    const codes: string[] = [];
    for (let c = 65; c <= 90; c++) codes.push(`Key${String.fromCharCode(c)}`);
    for (let d = 0; d <= 9; d++) codes.push(`Digit${d}`);
    codes.push('Tab', 'Space', 'Enter', 'Backquote', 'Minus', 'Equal', 'BracketLeft', 'BracketRight', 'Semicolon', 'Quote', 'Comma', 'Period', 'Slash', 'Backslash', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'F1', 'F3', 'F5', 'F6');
    try { await kb.lock(codes); } catch { /* not allowed here */ }
  }
  exitLock(): void {
    if (this.touchMode) {
      if (!this.locked) return;
      this.locked = false; this.releaseAll(); this.events.emit('lock', false);
      return;
    }
    document.exitPointerLock?.();
  }

  /** Gameplay axes (zero while paused/typing). */
  get active(): boolean { return this.locked && !this.typing; }
  get forward(): number {
    if (!this.active) return 0;
    return this.touchMode ? this.touchMove.f : (this.down('forward') ? 1 : 0) - (this.down('back') ? 1 : 0);
  }
  get strafe(): number {
    if (!this.active) return 0;
    return this.touchMode ? this.touchMove.s : (this.down('right') ? 1 : 0) - (this.down('left') ? 1 : 0);
  }
  /** Crouch: hold the crouch binding (or the touch toggle). */
  get crouch(): boolean { return this.active && (this.touchMode ? this.touchCrouch : this.down('crouch')); }
  /** Sprint: hold Shift (touch: push the stick far forward, or the sprint toggle). */
  get sprint(): boolean {
    if (!this.active) return false;
    return this.touchMode ? this.touchSprint || this.touchMove.f > 0.95 : this.down('sprint');
  }
  /** Lean: hold Q (left) / E (right). */
  get lean(): -1 | 0 | 1 { return !this.active ? 0 : ((this.down('leanRight') ? 1 : 0) - (this.down('leanLeft') ? 1 : 0)) as -1 | 0 | 1; }
  get jump(): boolean { return this.active && (this.touchMode ? this.touchJump : this.down('jump')); }
  /** Holding "use" (plant / defuse). */
  get use(): boolean { return this.active && (this.touchMode ? this.touchUse : this.useHeld); }

  /** Look input in pixels (mouse movement or touch drag). */
  addLook(dx: number, dy: number): void { this.dx += dx; this.dy += dy; }
  consumeLook(): [number, number] {
    const out: [number, number] = [this.dx, this.dy];
    this.dx = this.dy = 0;
    return out;
  }
  consumeFireEdge(): boolean { const e = this.fireEdge; this.fireEdge = false; return e; }
  clearHeld(): void { this.releaseAll(); }
}
