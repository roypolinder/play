import type { RoomInfo } from '@shared/api';
import { store } from '../core/storage';
import { MAPS, MAP_IDS, isMapChoice, type MapChoice } from '@shared/maps';
import { THEMES } from '../render/themes';
import { $, el } from './dom';

const KEY = 'coj-map-choice';

/** Map cards in the play panel. Selecting a map previews it behind the menu. */
export class MapPicker {
  private choice: MapChoice;
  /** Set when the typed room already exists: its map is fixed and cannot be changed here. */
  private locked: RoomInfo | null = null;
  private listeners: ((c: MapChoice) => void)[] = [];

  constructor() {
    const saved = store.get(KEY);
    this.choice = isMapChoice(saved) ? saved : 'rotate';
    this.render();
  }

  /** The map choice to send when joining (the room's own map if it already exists). */
  get value(): MapChoice { return this.locked?.exists ? (this.locked.rotating ? 'rotate' : (this.locked.map as MapChoice)) : this.choice; }

  /** Lock the cards to an existing room's map (or unlock with null / a room that doesn't exist yet). */
  setRoom(info: RoomInfo | null, room: string): void {
    this.locked = info?.exists ? info : null;
    this.render();
    const note = $('mapnote');
    if (!this.locked) { note.textContent = ''; return; }
    const i = this.locked;
    note.textContent = i.rotating
      ? `Room “${room}” is already running with rotating maps (${i.players}/${i.max} players). The map can't be changed.`
      : `Room “${room}” is already running on ${MAPS[i.map as keyof typeof MAPS].name} (${i.players}/${i.max} players). The map can't be changed.`;
  }
  onChange(fn: (c: MapChoice) => void): void { this.listeners.push(fn); }

  private select(c: MapChoice): void {
    if (this.locked) return;
    this.choice = c;
    store.set(KEY, c);
    this.render();
    for (const fn of this.listeners) fn(c);
  }

  private render(): void {
    const root = $('mapcards');
    root.innerHTML = '';
    const shown = this.value;
    const card = (id: MapChoice, title: string, sub: string, color: string) => {
      const b = el('button', `mapcard${shown === id ? ' sel' : ''}${this.locked ? ' dis' : ''}`);
      b.style.setProperty('--c', color);
      b.append(el('b', '', title), el('small', '', sub));
      b.onclick = () => this.select(id);
      root.appendChild(b);
    };
    card('rotate', 'All maps', 'Rotates every round', '#ff7a1a');
    for (const id of MAP_IDS) card(id, MAPS[id].name, MAPS[id].blurb.split('.')[0] ?? '', THEMES[id].css);
  }
}
