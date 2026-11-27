import { MAPS, MAP_IDS, isMapChoice, type MapChoice } from '@shared/maps';
import { THEMES } from '../render/themes';
import { $, el } from './dom';

const KEY = 'coj-map-choice';

/** Map cards in the play panel. Selecting a map previews it behind the menu. */
export class MapPicker {
  private choice: MapChoice;
  private listeners: ((c: MapChoice) => void)[] = [];

  constructor() {
    const saved = localStorage.getItem(KEY);
    this.choice = isMapChoice(saved) ? saved : 'rotate';
    this.render();
  }

  get value(): MapChoice { return this.choice; }
  onChange(fn: (c: MapChoice) => void): void { this.listeners.push(fn); }

  private select(c: MapChoice): void {
    this.choice = c;
    localStorage.setItem(KEY, c);
    this.render();
    for (const fn of this.listeners) fn(c);
  }

  private render(): void {
    const root = $('mapcards');
    root.innerHTML = '';
    const card = (id: MapChoice, title: string, sub: string, color: string) => {
      const b = el('button', `mapcard${this.choice === id ? ' sel' : ''}`);
      b.style.setProperty('--c', color);
      b.append(el('b', '', title), el('small', '', sub));
      b.onclick = () => this.select(id);
      root.appendChild(b);
    };
    card('rotate', 'All maps', 'Rotates every round', '#ff7a1a');
    for (const id of MAP_IDS) card(id, MAPS[id].name, MAPS[id].blurb.split('.')[0] ?? '', THEMES[id].css);
  }
}
