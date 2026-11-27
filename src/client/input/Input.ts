import { Emitter } from '../core/Emitter';

export interface InputEvents {
  lock: boolean; // pointer lock gained/lost
  reload: undefined;
  slot: 0 | 1;
  cycle: 1 | -1;
  grenade: undefined;
  chat: undefined;
  scoreboard: boolean;
}

/** Keyboard + mouse + pointer lock. Polled state for continuous input, events for one-shot actions. */
export class Input {
  readonly events = new Emitter<InputEvents>();
  readonly keys = new Set<string>();
  fireHeld = false;
  fireEdge = false;
  adsHeld = false;
  locked = false;
  /** Set false while typing in chat: gameplay keys are ignored. */
  typing = false;
  private dx = 0;
  private dy = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.canvas;
      if (!this.locked) this.releaseAll();
      this.events.emit('lock', this.locked);
    });
    document.addEventListener('mousemove', (e) => { if (this.locked) { this.dx += e.movementX; this.dy += e.movementY; } });
    document.addEventListener('mousedown', (e) => {
      if (!this.locked || this.typing) return;
      if (e.button === 0) { this.fireHeld = true; this.fireEdge = true; }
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
    window.addEventListener('blur', () => this.releaseAll());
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
    if (e.code === 'Digit1') this.events.emit('slot', 0);
    if (e.code === 'Digit2') this.events.emit('slot', 1);
  }

  private releaseAll(): void { this.keys.clear(); this.fireHeld = false; this.adsHeld = false; }

  requestLock(): void { void this.canvas.requestPointerLock?.(); }
  exitLock(): void { document.exitPointerLock?.(); }

  /** Gameplay axes (zero while paused/typing). */
  get active(): boolean { return this.locked && !this.typing; }
  get forward(): number { return this.active ? (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0) : 0; }
  get strafe(): number { return this.active ? (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0) : 0; }
  get jump(): boolean { return this.active && this.keys.has('Space'); }

  consumeLook(): [number, number] {
    const out: [number, number] = [this.dx, this.dy];
    this.dx = this.dy = 0;
    return out;
  }
  consumeFireEdge(): boolean { const e = this.fireEdge; this.fireEdge = false; return e; }
  clearHeld(): void { this.releaseAll(); }
}
