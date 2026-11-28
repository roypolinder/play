import { GFX_PRESETS, type GfxPreset, type Settings } from '../core/Settings';
import { $, el } from './dom';
import { ACTIONS, DEFAULT_BINDINGS, actionsFor, codeLabel, type Bindings } from '../input/bindings';
import type { Input } from '../input/Input';

/** Settings > Controls: click a binding, then press a key / mouse button / scroll (Esc clears it). */
export function bindControlsPanel(input: Input): void {
  const box = $('bindlist');
  const render = () => {
    box.innerHTML = '';
    let group = '';
    for (const a of ACTIONS) {
      if (a.group !== group) { group = a.group; box.appendChild(el('div', 'bindgroup', group.toUpperCase())); }
      const row = el('div', 'bindrow');
      row.appendChild(el('span', '', a.label));
      for (const slot of [0, 1] as const) {
        const code = input.binds[a.id][slot];
        const clash = actionsFor(input.binds, code).filter((x) => x !== a.id);
        const b = el('button', `bindbtn${clash.length ? ' clash' : ''}`, codeLabel(code));
        if (clash.length) b.title = `Also bound to: ${clash.map((c) => ACTIONS.find((x) => x.id === c)?.label).join(', ')}`;
        b.onclick = (e) => {
          e.preventDefault();
          b.textContent = 'Press a key…';
          b.classList.add('wait');
          // ignore this very click as the new binding
          setTimeout(() => input.captureNext((c) => {
            const next: Bindings = structuredClone(input.binds);
            next[a.id][slot] = c;
            input.setBindings(next);
            render();
          }), 0);
        };
        row.appendChild(b);
      }
      box.appendChild(row);
    }
  };
  $('bind-reset').onclick = () => { input.setBindings(structuredClone(DEFAULT_BINDINGS)); render(); };
  render();
}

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

  const fs = $<HTMLInputElement>('fullscreen');
  fs.checked = settings.data.fullscreen;
  fs.onchange = () => settings.set('fullscreen', fs.checked);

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
