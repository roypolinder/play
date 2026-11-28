import { Emitter } from '../core/Emitter';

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
  readonly keys = new Set<string>();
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

  private bindDesktop(): void {
    document.addEventListener('mousemove', (e) => this.onMouseMove(e));
    document.addEventListener('mousedown', (e) => {
      if (!this.locked || this.typing) return;
      if (e.button === 0) { this.fireHeld = true; this.fireEdge = true; this.events.emit('next', undefined); }
      if (e.button === 1) { e.preventDefault(); this.events.emit('mark', undefined); }
      if (e.button === 2) this.adsHeld = true;
    });
    document.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.fireHeld = false;
      if (e.button === 2) this.adsHeld = false;
    });
    document.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('wheel', (e) => {
      if (this.locked && !this.typing) this.events.emit('cycle', e.deltaY > 0 ? 1 : -1);
    }, { passive: true });
    document.addEventListener('keydown', (e) => this.onKeyDown(e));
    document.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === 'Tab') { e.preventDefault(); this.events.emit('scoreboard', false); }
    });
  }

  private onKeyDown(e: KeyboardEvent): void {
    if (!this.locked || this.typing) return;
    if (e.code === 'Tab') { e.preventDefault(); this.events.emit('scoreboard', true); return; }
    if (e.code === 'Enter') { e.preventDefault(); this.events.emit('chat', undefined); return; }
    if (e.repeat) return;
    this.keys.add(e.code);
    if (e.code === 'Space') e.preventDefault();
    if (e.code === 'KeyR') this.events.emit('reload', undefined);
    if (e.code === 'KeyG') this.events.emit('grenade', undefined);
    if (e.code === 'KeyX') this.events.emit('streak', undefined);
    if (e.code === 'KeyZ') this.events.emit('mark', undefined);
    if (e.code === 'F9') { e.preventDefault(); this.events.emit('debug', undefined); }
    if (e.code === 'Space') this.events.emit('next', undefined);
    if (e.code === 'Digit1') this.events.emit('slot', 0);
    if (e.code === 'Digit2') this.events.emit('slot', 1);
  }

  private releaseAll(): void {
    this.keys.clear(); this.fireHeld = false; this.adsHeld = false;
    this.touchMove.f = this.touchMove.s = 0; this.touchJump = false; this.touchCrouch = false; this.touchSprint = false;
  }

  /** Desktop: capture the mouse. Touch: start "playing" (shows the on-screen controls). */
  requestLock(): void {
    if (this.touchMode) { this.locked = true; this.events.emit('lock', true); return; }
    void this.canvas.requestPointerLock?.();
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
    return this.touchMode ? this.touchMove.f : (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0);
  }
  get strafe(): number {
    if (!this.active) return 0;
    return this.touchMode ? this.touchMove.s : (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);
  }
  /** Crouch: hold C (or the touch toggle). */
  get crouch(): boolean { return this.active && (this.touchMode ? this.touchCrouch : this.keys.has('KeyC')); }
  /** Sprint: hold Shift (touch: push the stick far forward, or the sprint toggle). */
  get sprint(): boolean {
    if (!this.active) return false;
    return this.touchMode ? this.touchSprint || this.touchMove.f > 0.95 : this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
  }
  /** Lean: hold Q (left) / E (right). */
  get lean(): -1 | 0 | 1 { return !this.active ? 0 : ((this.keys.has('KeyE') ? 1 : 0) - (this.keys.has('KeyQ') ? 1 : 0)) as -1 | 0 | 1; }
  get jump(): boolean { return this.active && (this.touchMode ? this.touchJump : this.keys.has('Space')); }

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
