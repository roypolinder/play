import { GFX_PRESETS, type GfxPreset, type Settings } from '../core/Settings';
import { $, el } from './dom';

/** Binds the settings sliders and the graphics preset buttons to the persisted Settings object. */
export function bindSettingsPanel(settings: Settings): void {
  const range = (id: string, key: 'sens' | 'fov' | 'vol' | 'scale') => {
    const input = $<HTMLInputElement>(id);
    input.value = String(settings.data[key]);
    input.oninput = () => { settings.set(key, Number(input.value)); if (key === 'scale') settings.set('gfx', 'custom'); };
  };
  range('sens', 'sens'); range('fov', 'fov'); range('vol', 'vol'); range('scale', 'scale');
  const sh = $<HTMLInputElement>('shadows');
  sh.checked = settings.data.shadows;
  sh.onchange = () => { settings.set('shadows', sh.checked); settings.set('gfx', 'custom'); };

  const box = $('gfxpresets');
  const paint = () => {
    box.querySelectorAll<HTMLElement>('button').forEach((b) => b.classList.toggle('sel', b.dataset.p === settings.data.gfx));
    $('gfxnote').textContent = settings.data.gfx === 'custom' ? 'Custom settings' : GFX_PRESETS[settings.data.gfx].desc;
  };
  for (const p of Object.keys(GFX_PRESETS) as GfxPreset[]) {
    const b = el('button', 'gfxbtn', GFX_PRESETS[p].label);
    b.dataset.p = p;
    b.onclick = () => settings.preset(p);
    box.appendChild(b);
  }
  paint();
  // keep sliders in sync if a value is changed in code (presets, software-rendering defaults)
  settings.changes.on('scale', (v) => { $<HTMLInputElement>('scale').value = String(v); });
  settings.changes.on('shadows', (v) => { $<HTMLInputElement>('shadows').checked = v; });
  settings.changes.on('gfx', () => paint());
}
