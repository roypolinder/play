import { Emitter } from './Emitter';

export interface SettingsData {
  sens: number;
  fov: number;
  vol: number;
  shadows: boolean;
  scale: number; // render scale, percent
  name: string;
}

const KEY = 'coj-settings';
const DEFAULTS: SettingsData = { sens: 6, fov: 90, vol: 60, shadows: true, scale: 100, name: '' };

/** Persisted user settings. Subscribe to `changes` to react live. */
export class Settings {
  readonly changes = new Emitter<{ [K in keyof SettingsData]: SettingsData[K] }>();
  readonly data: SettingsData;
  /** True when the user had no saved settings yet (so we may pick lighter defaults). */
  readonly firstRun: boolean;

  constructor() {
    let raw: string | null = null;
    try { raw = localStorage.getItem(KEY); } catch { /* storage blocked */ }
    this.firstRun = raw === null;
    let saved: Partial<SettingsData> = {};
    try { saved = raw ? (JSON.parse(raw) as Partial<SettingsData>) : {}; } catch { /* ignore corrupt data */ }
    this.data = { ...DEFAULTS, ...saved };
  }

  set<K extends keyof SettingsData>(key: K, value: SettingsData[K]): void {
    this.data[key] = value;
    try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch { /* storage blocked */ }
    this.changes.emit(key, value);
  }
}
