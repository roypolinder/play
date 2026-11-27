import type { Settings } from '../core/Settings';
import { $ } from './dom';

/** Binds the settings sliders to the persisted Settings object. */
export function bindSettingsPanel(settings: Settings): void {
  const range = (id: string, key: 'sens' | 'fov' | 'vol' | 'scale') => {
    const input = $<HTMLInputElement>(id);
    input.value = String(settings.data[key]);
    input.oninput = () => settings.set(key, Number(input.value));
  };
  range('sens', 'sens'); range('fov', 'fov'); range('vol', 'vol'); range('scale', 'scale');
  const sh = $<HTMLInputElement>('shadows');
  sh.checked = settings.data.shadows;
  sh.onchange = () => settings.set('shadows', sh.checked);
  // keep sliders in sync if a value is changed in code (e.g. software-rendering defaults)
  settings.changes.on('scale', (v) => { $<HTMLInputElement>('scale').value = String(v); });
  settings.changes.on('shadows', (v) => { $<HTMLInputElement>('shadows').checked = v; });
}
