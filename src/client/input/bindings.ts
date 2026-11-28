import { store } from '../core/storage';

/**
 * Rebindable controls. An input code is a KeyboardEvent.code ('KeyW', 'ShiftLeft', ...), 'Mouse0'..'Mouse4'
 * (left, middle, right, back, forward) or 'WheelUp' / 'WheelDown'. Every action has up to two bindings.
 */
export type Action =
  | 'forward' | 'back' | 'left' | 'right' | 'jump' | 'crouch' | 'sprint' | 'leanLeft' | 'leanRight'
  | 'fire' | 'ads' | 'reload' | 'use' | 'grenade' | 'streak' | 'primary' | 'secondary' | 'nextWeapon' | 'prevWeapon'
  | 'mark' | 'scoreboard' | 'chat';

export const ACTIONS: { id: Action; label: string; group: string }[] = [
  { id: 'forward', label: 'Move forward', group: 'Movement' },
  { id: 'back', label: 'Move back', group: 'Movement' },
  { id: 'left', label: 'Strafe left', group: 'Movement' },
  { id: 'right', label: 'Strafe right', group: 'Movement' },
  { id: 'jump', label: 'Jump / mantle', group: 'Movement' },
  { id: 'crouch', label: 'Crouch / slide', group: 'Movement' },
  { id: 'sprint', label: 'Sprint', group: 'Movement' },
  { id: 'leanLeft', label: 'Lean left', group: 'Movement' },
  { id: 'leanRight', label: 'Lean right', group: 'Movement' },
  { id: 'fire', label: 'Fire', group: 'Combat' },
  { id: 'ads', label: 'Aim down sights', group: 'Combat' },
  { id: 'reload', label: 'Reload', group: 'Combat' },
  { id: 'use', label: 'Use (plant / defuse bomb)', group: 'Combat' },
  { id: 'grenade', label: 'Throw grenade', group: 'Combat' },
  { id: 'streak', label: 'Use scorestreak', group: 'Combat' },
  { id: 'primary', label: 'Primary weapon', group: 'Combat' },
  { id: 'secondary', label: 'Secondary weapon', group: 'Combat' },
  { id: 'nextWeapon', label: 'Next weapon', group: 'Combat' },
  { id: 'prevWeapon', label: 'Previous weapon', group: 'Combat' },
  { id: 'mark', label: 'Ping marker', group: 'Other' },
  { id: 'scoreboard', label: 'Scoreboard', group: 'Other' },
  { id: 'chat', label: 'Chat', group: 'Other' },
];

export type Bindings = Record<Action, [string, string]>;

export const DEFAULT_BINDINGS: Bindings = {
  forward: ['KeyW', 'ArrowUp'], back: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
  jump: ['Space', ''], crouch: ['KeyC', 'ControlLeft'], sprint: ['ShiftLeft', ''], leanLeft: ['KeyQ', ''], leanRight: ['KeyE', ''],
  fire: ['Mouse0', ''], ads: ['Mouse2', ''], reload: ['KeyR', ''], use: ['KeyF', ''], grenade: ['KeyG', ''], streak: ['KeyX', ''],
  primary: ['Digit1', ''], secondary: ['Digit2', ''], nextWeapon: ['WheelDown', ''], prevWeapon: ['WheelUp', ''],
  mark: ['KeyZ', 'Mouse1'], scoreboard: ['Tab', ''], chat: ['Enter', ''],
};

/** Keys that can't be bound (they belong to the browser / pause menu). */
export const RESERVED = new Set(['Escape', 'F9', 'F11', 'F12', 'MetaLeft', 'MetaRight']);

const KEY = 'coj-binds';

export function loadBindings(): Bindings {
  const out = structuredClone(DEFAULT_BINDINGS);
  try {
    const raw = JSON.parse(store.get(KEY) ?? 'null') as Record<string, unknown> | null;
    if (raw && typeof raw === 'object') {
      for (const a of ACTIONS) {
        const v = raw[a.id];
        if (Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === 'string' && x.length < 32 && !RESERVED.has(x))) out[a.id] = [v[0] as string, v[1] as string];
      }
    }
  } catch { /* defaults */ }
  return out;
}

export function saveBindings(b: Bindings): void { store.set(KEY, JSON.stringify(b)); }

/** Human-readable name of an input code. */
export function codeLabel(code: string): string {
  if (!code) return '—';
  const mouse: Record<string, string> = { Mouse0: 'Left mouse', Mouse1: 'Middle mouse', Mouse2: 'Right mouse', Mouse3: 'Mouse 4 (back)', Mouse4: 'Mouse 5 (forward)', WheelUp: 'Wheel up', WheelDown: 'Wheel down' };
  if (mouse[code]) return mouse[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return `Num ${code.slice(6)}`;
  const named: Record<string, string> = { ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift', ControlLeft: 'Left Ctrl', ControlRight: 'Right Ctrl', AltLeft: 'Left Alt', AltRight: 'Right Alt', Space: 'Space', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', CapsLock: 'Caps Lock', Backquote: '`' };
  return named[code] ?? code;
}

/** Which actions use this code (for conflict warnings). */
export function actionsFor(b: Bindings, code: string): Action[] {
  return code ? ACTIONS.filter((a) => b[a.id].includes(code)).map((a) => a.id) : [];
}
