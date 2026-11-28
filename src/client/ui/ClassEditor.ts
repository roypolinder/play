import { ATTACHMENTS, type AttachmentId } from '@shared/attachments';
import { store } from '../core/storage';
import { ATTACHMENT_LEVEL, STREAK_LEVEL, WEAPON_LEVEL, applyUnlocks, perkLevel } from '@shared/unlocks';
import { LETHALS, type LethalId } from '@shared/equipment';
import { cloneLoadout, DEFAULT_CLASSES, effectiveStats, sanitizeLoadout, type Loadout } from '@shared/loadout';
import { PERK_TIERS } from '@shared/perks';
import { MAX_STREAKS, STREAKS, STREAK_IDS, type StreakId } from '@shared/streaks';
import { WEAPONS, WEAPON_IDS, type WeaponId } from '@shared/weapons';
import { gunPicture } from '../render/GunPreview';
import { el } from './dom';
import { CAMOS, CAMO_IDS, CHALLENGES, MAX_WLEVEL, camoReqText, camoUnlocked, progressOf, wlevelFor, wlevelProgress, wxpForLevel, type CamoId, type ProgressMap } from '@shared/weaponxp';
import { COSMETICS, COSMETIC_IDS, cosmeticUnlocked, type CosmeticId } from '@shared/cosmetics';

const KEY = 'coj-classes-v2';
const SEL_KEY = 'coj-class-sel';
const SLOTS = 5;

/** Create-a-class editor. Classes are plain Loadout objects, validated again by the server. */
export class ClassEditor {
  private classes: Loadout[];
  private sel: number;
  /** Player level (or MAX when everything is unlocked): locked items are shown but can't be picked. */
  private level = 0; // unknown until the first setLevel()
  private weapons: ProgressMap = {};
  private prestige = 0;
  private cosmetic: CosmeticId = 'standard';
  /** Called when the player picks another soldier cosmetic. */
  onCosmetic: (id: CosmeticId) => void = () => {};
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
  /** Account level, per-weapon progress and prestige decide what can be picked. */
  setLevel(level: number, weapons: ProgressMap = {}, prestige = 0): void {
    const key = JSON.stringify([level, weapons, prestige]);
    if (key === this.unlockKey) return;
    this.unlockKey = key;
    this.level = level;
    this.weapons = weapons;
    this.prestige = prestige;
    this.classes = this.classes.map((c) => applyUnlocks(c, level, weapons, prestige));
    this.save();
    this.render();
    this.notify();
  }
  private unlockKey = '';
  setCosmetic(id: CosmeticId): void { if (id !== this.cosmetic) { this.cosmetic = id; this.render(); } }
  get all(): Loadout[] { return this.classes; }

  get active(): Loadout { return this.classes[this.sel] as Loadout; }
  onChange(fn: (l: Loadout, index: number) => void): void { this.listeners.push(fn); }

  private save(): void {
    store.set(KEY, JSON.stringify(this.classes));
    store.set(SEL_KEY, String(this.sel));
  }
  private notify(): void { for (const fn of this.listeners) fn(this.active, this.sel); }
  private commit(): void {
    this.classes[this.sel] = applyUnlocks(sanitizeLoadout(this.active), this.level, this.weapons, this.prestige);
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

  /** Weapon card with a picture of the actual in-game model. */
  private weaponCard(id: WeaponId, selected: boolean, l: Loadout, onClick: () => void): HTMLButtonElement {
    const w = WEAPONS[id], lv = WEAPON_LEVEL[id], locked = lv > this.level;
    const b = el('button', `wcard${selected ? ' sel' : ''}${locked ? ' dis' : ''}`);
    const pic = gunPicture(id, selected && w.slot === 'primary' ? l.att : [], 320, 140, selected && w.slot === 'primary' ? l.camo : 'none');
    if (pic) { const img = el('img'); img.src = pic; img.alt = w.name; img.draggable = false; b.append(img); }
    b.append(el('b', '', w.name), el('small', '', locked ? `Unlocks at level ${lv}` : `${w.cat} · ${w.dmg}${w.pellets > 1 ? `×${w.pellets}` : ''} dmg`));
    if (!locked) {
      const xp = progressOf(this.weapons, id).xp, wl = wlevelFor(xp);
      const row = el('div', 'wlv'), bar = el('div', 'bar'), fill = el('i');
      fill.style.width = `${Math.round((wl >= MAX_WLEVEL ? 1 : wlevelProgress(xp)) * 100)}%`;
      bar.appendChild(fill);
      row.append(el('span', '', `LV ${wl}`), bar);
      b.append(row);
    }
    if (locked) b.append(el('span', 'lock', `LVL ${lv}`));
    if (!locked) b.onclick = onClick;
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

    // left: weapon pickers with pictures
    const c1 = el('div', 'ce-col');
    c1.appendChild(el('h3', '', 'PRIMARY WEAPON'));
    const pg = el('div', 'wgrid');
    for (const id of WEAPON_IDS.filter((w) => WEAPONS[w].slot === 'primary')) pg.appendChild(this.weaponCard(id, l.primary === id, l, () => { l.primary = id as WeaponId; l.att = []; this.commit(); }));
    c1.appendChild(pg);
    c1.appendChild(el('h3', '', 'SECONDARY'));
    const sg = el('div', 'wgrid');
    for (const id of WEAPON_IDS.filter((w) => WEAPONS[w].slot === 'secondary')) sg.appendChild(this.weaponCard(id, l.secondary === id, l, () => { l.secondary = id as WeaponId; this.commit(); }));
    c1.appendChild(sg);
    c1.appendChild(el('h3', '', 'LETHAL'));
    for (const e of Object.values(LETHALS)) {
      c1.appendChild(this.opt(e.name, e.desc, l.lethal === e.id, false, () => { l.lethal = e.id as LethalId; this.commit(); }));
    }
    grid.appendChild(c1);

    // middle: big picture of the build, stats, attachments
    const c2 = el('div', 'ce-col');
    const wdef = WEAPONS[l.primary];
    const hero = el('div', 'hero');
    const big = gunPicture(l.primary, l.att, 640, 260, l.camo);
    if (big) { const img = el('img'); img.src = big; img.alt = wdef.name; img.draggable = false; hero.append(img); }
    const prog = progressOf(this.weapons, l.primary), wl = wlevelFor(prog.xp);
    hero.append(el('b', '', wdef.name.toUpperCase()), el('small', '', `${wdef.cat} · Weapon level ${wl}${wl >= MAX_WLEVEL ? ' (max)' : ` · ${prog.xp - wxpForLevel(wl)} / ${wxpForLevel(wl + 1) - wxpForLevel(wl)} XP`}`));
    c2.appendChild(hero);
    c2.appendChild(el('h3', '', 'STATS'));
    c2.appendChild(this.statBars(l));
    c2.appendChild(el('h3', '', `ATTACHMENTS (${l.att.length}/2)`));
    const cat = wdef.cat;
    const avail = Object.values(ATTACHMENTS).filter((a) => a.cats.includes(cat));
    if (!avail.length) c2.appendChild(el('p', 'hint', 'No attachments for this weapon.'));
    for (const a of avail) {
      const on = l.att.includes(a.id);
      const lv = ATTACHMENT_LEVEL[a.id], locked = lv > wl;
      c2.appendChild(this.opt(a.name, locked ? `Unlocks at weapon level ${lv}` : a.desc, on, locked || (!on && l.att.length >= 2), () => {
        l.att = on ? l.att.filter((x) => x !== a.id) : [...l.att, a.id as AttachmentId];
        this.commit();
      }, locked ? `WPN LV ${lv}` : undefined));
    }
    c2.appendChild(el('h3', '', 'CAMO'));
    const cg = el('div', 'camogrid');
    for (const id of CAMO_IDS) {
      const ok = camoUnlocked(id, prog, this.prestige), def = CAMOS[id];
      const b = el('button', `camo${l.camo === id ? ' sel' : ''}${ok ? '' : ' dis'}`);
      const [a, c, d] = def.colors;
      b.style.background = def.style === 'stripes' ? `repeating-linear-gradient(60deg,${a} 0 7px,${c} 7px 11px,${d} 11px 15px)`
        : def.style === 'metal' ? `linear-gradient(135deg,${c},${d} 45%,${a} 60%,${c})`
        : def.style === 'solid' ? a : `radial-gradient(circle at 30% 30%,${c} 0 22%,transparent 23%),radial-gradient(circle at 72% 64%,${d} 0 20%,transparent 21%),${a}`;
      b.title = ok ? def.name : `${def.name}: ${camoReqText(id)}`;
      b.append(el('span', '', ok ? def.name : '🔒'));
      if (ok) b.onclick = () => { l.camo = id as CamoId; this.commit(); };
      cg.appendChild(b);
    }
    c2.appendChild(cg);
    c2.appendChild(el('h3', '', 'WEAPON CHALLENGES'));
    for (const ch of CHALLENGES) {
      const have = Math.min(ch.goal, prog[ch.stat]);
      const row = el('div', `chal${have >= ch.goal ? ' done' : ''}`);
      row.append(el('span', '', `${ch.name}${ch.reward ? ` → ${CAMOS[ch.reward].name}` : ''}`), el('small', '', `${have}/${ch.goal}`));
      c2.appendChild(row);
    }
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
    c3.appendChild(el('h3', '', 'SOLDIER (all classes)'));
    for (const id of COSMETIC_IDS) {
      const c = COSMETICS[id], ok = cosmeticUnlocked(id, this.level, this.prestige);
      const req = c.prestige ? `Prestige ${c.prestige}` : `Level ${c.level}`;
      c3.appendChild(this.opt(c.name, ok ? c.desc : `Unlocks at ${req.toLowerCase()}`, this.cosmetic === id, !ok, () => { this.cosmetic = id; this.onCosmetic(id); this.render(); }, ok ? undefined : req.toUpperCase()));
    }
    grid.appendChild(c3);

    root.appendChild(grid);
  }
}
