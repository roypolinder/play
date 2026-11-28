import { Emitter } from './Emitter';

export type GfxPreset = 'low' | 'medium' | 'high' | 'ultra';
export interface SettingsData {
  sens: number;
  fov: number;
  vol: number;
  shadows: boolean;
  scale: number; // render scale, percent
  name: string;
  /** Graphics preset; 'custom' once a single option was changed by hand. */
  gfx: GfxPreset | 'custom';
  /** Detail of effects (casings, smoke, bullet holes), shadow map resolution and real lamp lights. */
  fx: GfxPreset;
  shadowRes: number;
  lights: number;
  /** Soldier cosmetic. */
  cos: string;
  /** Play in fullscreen with keyboard lock (Ctrl+W can't close the tab). */
  fullscreen: boolean;
}

/** What each graphics preset sets. */
export const GFX_PRESETS: Record<GfxPreset, Pick<SettingsData, 'scale' | 'shadows' | 'fx' | 'shadowRes' | 'lights'> & { label: string; desc: string }> = {
  low: { label: 'Low', desc: 'For old laptops and phones', scale: 70, shadows: false, fx: 'low', shadowRes: 512, lights: 0 },
  medium: { label: 'Medium', desc: 'Balanced', scale: 85, shadows: true, fx: 'medium', shadowRes: 1024, lights: 2 },
  high: { label: 'High', desc: 'Recommended for desktops', scale: 100, shadows: true, fx: 'high', shadowRes: 2048, lights: 4 },
  ultra: { label: 'Ultra', desc: 'Sharpest shadows, all lights', scale: 100, shadows: true, fx: 'ultra', shadowRes: 4096, lights: 8 },
};

const KEY = 'coj-settings';
const DEFAULTS: SettingsData = { sens: 6, fov: 90, vol: 60, shadows: true, scale: 100, name: '', gfx: 'high', fx: 'high', shadowRes: 2048, lights: 4, cos: 'standard', fullscreen: true };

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

  /** Apply a graphics preset (all its options at once, one change event). */
  preset(p: GfxPreset): void {
    const v = GFX_PRESETS[p];
    Object.assign(this.data, { scale: v.scale, shadows: v.shadows, fx: v.fx, shadowRes: v.shadowRes, lights: v.lights, gfx: p });
    try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch { /* storage blocked */ }
    this.changes.emit('gfx', p);
    this.changes.emit('scale', v.scale);
    this.changes.emit('shadows', v.shadows);
  }
}
