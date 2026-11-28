import { ATTACHMENTS, type AttachmentId } from '@shared/attachments';
import { store } from '../core/storage';
import { ATTACHMENT_LEVEL, STREAK_LEVEL, WEAPON_LEVEL, applyUnlocks, perkLevel } from '@shared/unlocks';
import { LETHALS, type LethalId } from '@shared/equipment';
import { cloneLoadout, DEFAULT_CLASSES, effectiveStats, sanitizeLoadout, type Loadout } from '@shared/loadout';
import { PERK_TIERS } from '@shared/perks';
import { MAX_STREAKS, STREAKS, STREAK_IDS, type StreakId } from '@shared/streaks';
import { WEAPONS, WEAPON_IDS, type WeaponId } from '@shared/weapons';
import { el } from './dom';

const KEY = 'coj-classes-v2';
const SEL_KEY = 'coj-class-sel';
const SLOTS = 5;

/** Create-a-class editor. Classes are plain Loadout objects, validated again by the server. */
export class ClassEditor {
  private classes: Loadout[];
  private sel: number;
  /** Player level (or MAX when everything is unlocked): locked items are shown but can't be picked. */
  private level = 0; // unknown until the first setLevel()
  private listeners: ((l: Loadout, index: number) => void)[] = [];

  constructor(private readonly root: HTMLElement) {
    let loaded: Loadout[] | null = null;
    try {
      const raw = JSON.parse(store.get(KEY) ?? 'null') as unknown;
      if (Array.isArray(raw) && raw.length === SLOTS) loaded = raw.map(sanitizeLoadout);
    } catch { /* fall back to defaults */ }
    this.classes = loaded ?? DEFAULT_CLASSES.map(cloneLoadout);
    this.sel = Math.min(SLOTS - 1, Math.max(0, Number(store.get(SEL_KEY)) || 0));
    this.render();
  }

  /** Replace all classes (e.g. loaded from the account). */
  load(raw: unknown[]): void {
    if (raw.length !== SLOTS) return;
    this.classes = raw.map(sanitizeLoadout);
    this.save();
    this.render();
    this.notify();
  }
  setLevel(level: number): void {
    if (level === this.level) return;
    this.level = level;
    this.classes = this.classes.map((c) => applyUnlocks(c, level));
    this.save();
    this.render();
    this.notify();
  }
  get all(): Loadout[] { return this.classes; }

  get active(): Loadout { return this.classes[this.sel] as Loadout; }
  onChange(fn: (l: Loadout, index: number) => void): void { this.listeners.push(fn); }

  private save(): void {
    store.set(KEY, JSON.stringify(this.classes));
    store.set(SEL_KEY, String(this.sel));
  }
  private notify(): void { for (const fn of this.listeners) fn(this.active, this.sel); }
  private commit(): void {
    this.classes[this.sel] = applyUnlocks(sanitizeLoadout(this.active), this.level);
    this.save();
    this.render();
    this.notify();
  }

  /** One line per aspect of the active class, for the play panel. */
  summary(target: HTMLElement): void {
    const l = this.active;
    const atts = l.att.length ? ` (${l.att.map((a) => ATTACHMENTS[a].name).join(', ')})` : '';
    target.innerHTML = '';
    const lines = [
      `${l.name} — ${WEAPONS[l.primary].name}${atts}`,
      `${WEAPONS[l.secondary].name} · ${LETHALS[l.lethal].name}`,
      l.perks.map((p, i) => PERK_TIERS[i]?.find((x) => x.id === p)?.name).join(' · '),
      `Streaks: ${[...l.streaks].sort((a, b) => STREAKS[a].kills - STREAKS[b].kills).map((s) => `${STREAKS[s].name} (${STREAKS[s].kills})`).join(', ') || 'none'}`,
    ];
    for (const t of lines) { target.append(document.createTextNode(t), document.createElement('br')); }
  }

  private opt(title: string, sub: string | null, selected: boolean, disabled: boolean, onClick: () => void, cat?: string): HTMLButtonElement {
    const b = el('button', `opt${selected ? ' sel' : ''}${disabled ? ' dis' : ''}`);
    b.append(document.createTextNode(title));
    if (cat) b.append(el('span', 'cat', cat));
    if (sub) b.append(el('small', '', sub));
    if (!disabled) b.onclick = onClick;
    return b;
  }

  private statBars(l: Loadout): HTMLElement {
    const s = effectiveStats(l.primary, l.att, l.perks);
    const c = (v: number) => Math.max(0.04, Math.min(1, v));
    const rows: [string, number][] = [
      ['Damage', c((s.dmg * (s.pellets > 1 ? s.pellets * 0.6 : 1)) / 95)],
      ['Fire rate', c(1 / s.rate / 14)],
      ['Range', c(s.falloff[1] / 150)],
      ['Accuracy', c(1 - s.adsSpread / 0.02)],
      ['Mobility', c((s.move - 0.8) / 0.3)],
      ['Magazine', c(s.mag / 40)],
    ];
    const box = el('div');
    for (const [name, v] of rows) {
      const bar = el('div', 'bar');
      const fill = el('i');
      fill.style.width = `${Math.round(v * 100)}%`;
      bar.appendChild(fill);
      const row = el('div', 'statrow');
      row.append(el('span', '', name), bar);
      box.appendChild(row);
    }
    return box;
  }

  private render(): void {
    const root = this.root;
    root.innerHTML = '';
    root.appendChild(el('h2', '', 'CREATE A CLASS'));

    const tabs = el('div', 'ce-tabs');
    this.classes.forEach((c, i) => {
      const b = el('button', i === this.sel ? 'on' : '', `${i + 1}  ${c.name}`);
      b.onclick = () => { this.sel = i; this.save(); this.render(); this.notify(); };
      tabs.appendChild(b);
    });
    root.appendChild(tabs);

    const l = this.active;
    const nameRow = el('div', 'ce-name');
    nameRow.appendChild(el('span', 'lbl', 'CLASS NAME'));
    const ni = el('input');
    ni.maxLength = 14; ni.value = l.name; ni.spellcheck = false;
    ni.onchange = () => { l.name = ni.value; this.commit(); };
    ni.addEventListener('keydown', (e) => e.stopPropagation());
    nameRow.appendChild(ni);
    root.appendChild(nameRow);

    const grid = el('div', 'ce-grid');

    const c1 = el('div', 'ce-col');
    c1.appendChild(el('h3', '', 'PRIMARY WEAPON'));
    for (const id of WEAPON_IDS.filter((w) => WEAPONS[w].slot === 'primary')) {
      const w = WEAPONS[id];
      const lv = WEAPON_LEVEL[id];
      c1.appendChild(this.opt(w.name, lv > this.level ? `Unlocks at level ${lv}` : null, l.primary === id, lv > this.level, () => { l.primary = id as WeaponId; l.att = []; this.commit(); }, lv > this.level ? `LVL ${lv}` : w.cat));
    }
    c1.appendChild(el('h3', '', `ATTACHMENTS (${l.att.length}/2)`));
    const cat = WEAPONS[l.primary].cat;
    const avail = Object.values(ATTACHMENTS).filter((a) => a.cats.includes(cat));
    if (!avail.length) c1.appendChild(el('p', 'hint', 'No attachments for this weapon.'));
    for (const a of avail) {
      const on = l.att.includes(a.id);
      const lv = ATTACHMENT_LEVEL[a.id];
      c1.appendChild(this.opt(a.name, lv > this.level ? `Unlocks at level ${lv}` : a.desc, on, lv > this.level || (!on && l.att.length >= 2), () => {
        l.att = on ? l.att.filter((x) => x !== a.id) : [...l.att, a.id as AttachmentId];
        this.commit();
      }, lv > this.level ? `LVL ${lv}` : undefined));
    }
    grid.appendChild(c1);

    const c2 = el('div', 'ce-col');
    c2.appendChild(el('h3', '', 'SECONDARY'));
    for (const id of WEAPON_IDS.filter((w) => WEAPONS[w].slot === 'secondary')) {
      const w = WEAPONS[id];
      const lv = WEAPON_LEVEL[id];
      c2.appendChild(this.opt(w.name, lv > this.level ? `Unlocks at level ${lv}` : `${w.dmg} dmg · ${w.mag} rounds`, l.secondary === id, lv > this.level, () => { l.secondary = id as WeaponId; this.commit(); }, lv > this.level ? `LVL ${lv}` : w.cat));
    }
    c2.appendChild(el('h3', '', 'LETHAL'));
    for (const e of Object.values(LETHALS)) {
      c2.appendChild(this.opt(e.name, e.desc, l.lethal === e.id, false, () => { l.lethal = e.id as LethalId; this.commit(); }));
    }
    c2.appendChild(el('h3', '', `${WEAPONS[l.primary].name.toUpperCase()} STATS`));
    c2.appendChild(this.statBars(l));
    grid.appendChild(c2);

    const c3 = el('div', 'ce-col');
    PERK_TIERS.forEach((tier, ti) => {
      c3.appendChild(el('h3', '', `PERK ${ti + 1}`));
      for (const p of tier) {
        const lv = perkLevel(ti, p.id);
        c3.appendChild(this.opt(p.name, lv > this.level ? `Unlocks at level ${lv}` : p.desc, l.perks[ti] === p.id, lv > this.level, () => { l.perks[ti] = p.id; this.commit(); }, lv > this.level ? `LVL ${lv}` : undefined));
      }
    });
    c3.appendChild(el('h3', '', `SCORESTREAKS (${l.streaks.length}/${MAX_STREAKS})`));
    for (const id of [...STREAK_IDS].sort((a, b) => STREAKS[a].kills - STREAKS[b].kills)) {
      const s = STREAKS[id];
      const on = l.streaks.includes(id);
      const lv = STREAK_LEVEL[id];
      c3.appendChild(this.opt(`${s.name}`, lv > this.level ? `Unlocks at level ${lv}` : s.desc, on, lv > this.level || (!on && l.streaks.length >= MAX_STREAKS), () => {
        l.streaks = on ? l.streaks.filter((x) => x !== id) : [...l.streaks, id as StreakId];
        this.commit();
      }, lv > this.level ? `LVL ${lv}` : `${s.kills} kills`));
    }
    c3.appendChild(el('p', 'hint', 'Streaks are earned by kills without dying. Class changes apply the next time you spawn.'));
    grid.appendChild(c3);

    root.appendChild(grid);
  }
}
