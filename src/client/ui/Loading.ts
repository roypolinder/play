import { MAPS, type MapId } from '@shared/maps';
import { $, show } from './dom';

const TIPS = [
  'Recoil has a fixed pattern per weapon: learn it on the range and pull against it.',
  'Hold Shift to sprint. Press C while sprinting to slide.',
  'Jump into a ledge to mantle onto it, even 2.4 m crates.',
  'Thin wooden fences and holo panels do not stop bullets. Concrete does.',
  'Carpet, deep snow and soft sand muffle your footsteps.',
  'Headshots hurt the most, legs the least.',
  'Press Z (or the middle mouse button) to ping a spot for your team.',
  'Every weapon levels up on its own: attachments and camos unlock per gun.',
  'Bots hear gunfire and sprinting. Walk when you want to sneak.',
  'Press F9 to see the server\'s verdict on every shot you fire.',
];

/** Full-screen loading overlay: on start-up, while connecting, and while a new map is built. */
export class Loading {
  private readonly root = $('loading');
  private hideAt = 0;

  show(title: string, map?: MapId): void {
    $('ld-title').textContent = title;
    $('ld-map').textContent = map ? MAPS[map].name.toUpperCase() : '';
    $('ld-blurb').textContent = map ? MAPS[map].blurb : '';
    $('ld-tip').textContent = `TIP: ${TIPS[Math.floor(Math.random() * TIPS.length)]}`;
    this.root.classList.remove('fade');
    show(this.root, true);
    this.hideAt = 0;
  }

  /** Fade out (after at least `minMs` on screen, so it doesn't flash). */
  hide(minMs = 0): void {
    if (this.root.classList.contains('hidden')) return;
    const at = performance.now() + minMs;
    this.hideAt = at;
    window.setTimeout(() => {
      if (this.hideAt !== at) return;
      this.root.classList.add('fade');
      window.setTimeout(() => { if (this.hideAt === at) show(this.root, false); }, 350);
    }, minMs);
  }

  get visible(): boolean { return !this.root.classList.contains('hidden'); }
}
