import type { Input } from '../input/Input';
import { $, el } from './dom';

const STICK_RADIUS = 60;
const LOOK_SCALE = 2.6; // pixels of finger drag -> equivalent mouse pixels

/** On-screen controls for phones/tablets. Drives the same Input fields the keyboard/mouse does. */
export class TouchControls {
  private readonly root = $('touch');
  private stickBase!: HTMLElement;
  private stickKnob!: HTMLElement;
  private adsBtn!: HTMLElement;

  constructor(private readonly input: Input, actions: { menu(): void; chat(): void }) {
    this.buildMoveZone();
    this.buildLookZone();
    this.buildButtons(actions);
  }

  show(on: boolean): void {
    this.root.classList.toggle('hidden', !on);
    document.body.classList.toggle('playing', on);
    if (!on) this.resetStick();
  }

  // ---- left thumb: floating analog stick
  private buildMoveZone(): void {
    const zone = el('div', 'tz tz-move');
    this.stickBase = el('div', 'stick-base');
    this.stickKnob = el('div', 'stick-knob');
    this.stickBase.appendChild(this.stickKnob);
    this.stickBase.style.display = 'none';
    zone.appendChild(this.stickBase);
    let id = -1, ox = 0, oy = 0;

    const update = (t: Touch) => {
      let dx = t.clientX - ox, dy = t.clientY - oy;
      const len = Math.hypot(dx, dy);
      if (len > STICK_RADIUS) { dx = (dx / len) * STICK_RADIUS; dy = (dy / len) * STICK_RADIUS; }
      this.stickKnob.style.transform = `translate(${dx}px, ${dy}px)`;
      const nx = dx / STICK_RADIUS, ny = dy / STICK_RADIUS;
      const dead = (v: number) => (Math.abs(v) < 0.15 ? 0 : v);
      this.input.touchMove.s = dead(nx);
      this.input.touchMove.f = dead(-ny);
    };
    zone.addEventListener('touchstart', (e) => {
      e.preventDefault();
      if (id !== -1) return;
      const t = e.changedTouches[0] as Touch;
      id = t.identifier; ox = t.clientX; oy = t.clientY;
      this.stickBase.style.display = 'block';
      this.stickBase.style.left = `${ox - STICK_RADIUS}px`;
      this.stickBase.style.top = `${oy - STICK_RADIUS}px`;
      update(t);
    }, { passive: false });
    zone.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of Array.from(e.changedTouches)) if (t.identifier === id) update(t);
    }, { passive: false });
    const end = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) if (t.identifier === id) { id = -1; this.resetStick(); }
    };
    zone.addEventListener('touchend', end); zone.addEventListener('touchcancel', end);
    this.root.appendChild(zone);
  }

  private resetStick(): void {
    this.input.touchMove.f = this.input.touchMove.s = 0;
    if (this.stickBase) this.stickBase.style.display = 'none';
  }

  // ---- right side: drag anywhere to look
  private buildLookZone(): void {
    const zone = el('div', 'tz tz-look');
    this.attachLook(zone);
    this.root.appendChild(zone);
  }

  /** Make an element also steer the camera when dragged (used by the look zone and the fire button). */
  private attachLook(target: HTMLElement): void {
    let id = -1, lx = 0, ly = 0;
    target.addEventListener('touchstart', (e) => {
      if (id !== -1) return;
      const t = e.changedTouches[0] as Touch;
      id = t.identifier; lx = t.clientX; ly = t.clientY;
    }, { passive: true });
    target.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier !== id) continue;
        this.input.addLook((t.clientX - lx) * LOOK_SCALE, (t.clientY - ly) * LOOK_SCALE);
        lx = t.clientX; ly = t.clientY;
      }
    }, { passive: false });
    const end = (e: TouchEvent) => { for (const t of Array.from(e.changedTouches)) if (t.identifier === id) id = -1; };
    target.addEventListener('touchend', end); target.addEventListener('touchcancel', end);
  }

  private button(cls: string, label: string, onDown: () => void, onUp?: () => void): HTMLElement {
    const b = el('div', `tbtn ${cls}`, label);
    b.addEventListener('touchstart', (e) => { e.preventDefault(); b.classList.add('down'); onDown(); }, { passive: false });
    const up = (e: TouchEvent) => { e.preventDefault(); b.classList.remove('down'); onUp?.(); };
    b.addEventListener('touchend', up, { passive: false });
    b.addEventListener('touchcancel', up, { passive: false });
    this.root.appendChild(b);
    return b;
  }

  private buildButtons(actions: { menu(): void; chat(): void }): void {
    const i = this.input;
    const fire = this.button('fire', 'FIRE', () => { i.fireHeld = true; i.fireEdge = true; }, () => { i.fireHeld = false; });
    this.attachLook(fire); // keep aiming while holding fire
    this.adsBtn = this.button('ads', 'AIM', () => {
      i.adsHeld = !i.adsHeld;
      this.adsBtn.classList.toggle('on', i.adsHeld);
    });
    this.button('crouch', 'CRCH', () => { i.touchCrouch = !i.touchCrouch; });
    this.button('jump', 'JUMP', () => { i.touchJump = true; }, () => { i.touchJump = false; });
    this.button('reload', 'R', () => i.events.emit('reload', undefined));
    this.button('gren', 'G', () => i.events.emit('grenade', undefined));
    this.button('strike', '★', () => i.events.emit('streak', undefined));
    this.button('swap', '⇄', () => i.events.emit('cycle', 1));
    this.button('use', 'USE', () => { i.touchUse = true; }, () => { i.touchUse = false; });
    this.button('menu', '☰', () => actions.menu());
    this.button('chat', 'CHAT', () => actions.chat());
    this.button('score', 'TAB', () => i.events.emit('scoreboard', true), () => i.events.emit('scoreboard', false));
  }

  /** Reflect the ADS toggle if it was cleared elsewhere (e.g. on death). */
  syncAds(): void { this.adsBtn.classList.toggle('on', this.input.adsHeld); }
}
