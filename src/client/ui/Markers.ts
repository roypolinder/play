import * as THREE from 'three';
import type { Roster } from '../core/Roster';
import { $, el } from './dom';

interface Mark { x: number; y: number; z: number; until: number; by: number; enemy: number; el: HTMLElement }
const LIFE_MS = 6000;

/** Team ping markers: a diamond in the world (with distance) and a dot on the minimap. */
export class Markers {
  private readonly box = $('markers');
  private list: Mark[] = [];
  private readonly v = new THREE.Vector3();

  constructor(private readonly roster: Roster) {}

  add(m: { by: number; x: number; y: number; z: number; e: number }): void {
    // one marker per player: a new ping replaces the old one
    for (const old of this.list.filter((k) => k.by === m.by)) old.el.remove();
    this.list = this.list.filter((k) => k.by !== m.by);
    const node = el('div', `mk${m.e ? ' enemy' : ''}`);
    node.append(el('i'), el('b', '', m.e ? 'ENEMY' : this.roster.nameOf(m.by)), el('small'));
    this.box.appendChild(node);
    this.list.push({ x: m.x, y: m.y, z: m.z, until: performance.now() + LIFE_MS, by: m.by, enemy: m.e, el: node });
  }

  /** Points for the minimap. */
  get points(): { x: number; z: number; enemy: boolean }[] { return this.list.map((m) => ({ x: m.x, z: m.z, enemy: m.enemy > 0 })); }

  clear(): void { for (const m of this.list) m.el.remove(); this.list = []; }

  /** Follow the marked enemy while we can see them; project everything to the screen. */
  update(camera: THREE.Camera, follow: (id: number) => { x: number; y: number; z: number } | null, eye: { x: number; z: number }): void {
    const now = performance.now();
    const w = window.innerWidth, h = window.innerHeight;
    this.list = this.list.filter((m) => {
      if (now > m.until) { m.el.remove(); return false; }
      if (m.enemy) { const p = follow(m.enemy); if (p) { m.x = p.x; m.y = p.y + 2.1; m.z = p.z; } }
      this.v.set(m.x, m.y + 0.4, m.z).project(camera);
      const behind = this.v.z > 1;
      let sx = (this.v.x * 0.5 + 0.5) * w, sy = (-this.v.y * 0.5 + 0.5) * h;
      if (behind) { sx = w - sx; sy = h - 40; }
      sx = Math.max(24, Math.min(w - 24, sx)); sy = Math.max(24, Math.min(h - 24, sy));
      m.el.style.transform = `translate(${sx | 0}px,${sy | 0}px)`;
      m.el.style.opacity = String(Math.min(1, (m.until - now) / 600));
      (m.el.lastElementChild as HTMLElement).textContent = `${Math.round(Math.hypot(m.x - eye.x, m.z - eye.z))} m`;
      return true;
    });
  }
}
