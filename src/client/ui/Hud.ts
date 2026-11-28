import { PERK_TIERS } from '@shared/perks';
import { STREAKS } from '@shared/streaks';
import { TEAMS } from '@shared/teams';
import type { LocalPlayer } from '../entities/LocalPlayer';
import type { Roster } from '../core/Roster';
import { $, show } from './dom';

/** In-game overlay. All DOM writes are cached so per-frame updates are nearly free. */
export class Hud {
  private readonly root = $('hud');
  private readonly hpBar = $('hpbar').firstElementChild as HTMLElement;
  private readonly weaponsEl = $('weapons');
  private readonly cache = new Map<string, string>();
  private perkKey = '';
  private streakKey = '';
  private flagKey = '';

  constructor() {
    $('ts0').style.borderBottomColor = TEAMS[0].css;
    $('ts1').style.borderBottomColor = TEAMS[1].css;
  }

  private set(id: string, value: string): void {
    if (this.cache.get(id) === value) return;
    this.cache.set(id, value);
    $(id).textContent = value;
  }

  visible(on: boolean): void { show(this.root, on); }

  update(local: LocalPlayer, roster: Roster, o: { reloading: boolean; stats: string }): void {
    const hp = Math.max(0, Math.ceil(local.hp));
    this.set('hpnum', String(hp));
    const bar = this.hpBar;
    bar.style.width = `${Math.max(0, Math.min(100, (hp / local.maxHp) * 100))}%`;
    bar.style.background = hp / local.maxHp > 0.4 ? '' : 'linear-gradient(90deg,#ff3b30,#ff7a1a)';

    const w = local.weapon;
    this.set('wname', w.name.toUpperCase());
    this.set('ammocur', o.reloading ? '···' : String(local.mag[local.slot]));
    this.set('ammomax', ` / ${local.res[local.slot]}`);
    this.set('gren', local.grenades > 0 ? `G  FRAG ×${local.grenades}` : '');
    this.set('ts0', String(roster.score[0]));
    this.set('ts1', String(roster.score[1]));
    this.set('tl', String(roster.scoreLimit));
    this.set('stats', o.stats);

    const wk = `${local.loadout.primary}|${local.loadout.secondary}|${local.slot}`;
    if (wk !== this.perkKey) {
      this.perkKey = wk;
      const wrap = this.weaponsEl;
      wrap.innerHTML = '';
      local.stats.forEach((s, i) => {
        const span = document.createElement('span');
        span.textContent = `${i + 1} ${s.name}`;
        span.className = i === local.slot ? 'on' : '';
        wrap.appendChild(span);
      });
      this.set('perkline', local.loadout.perks.map((p, i) => PERK_TIERS[i]?.find((x) => x.id === p)?.name ?? '').join('  ·  ').toUpperCase());
    }
  }

  /** Streak tray: the 3 selected streaks with their kill requirement; green when reached, orange when a manual one is ready. */
  updateStreaks(local: LocalPlayer): void {
    const key = `${local.loadout.streaks.join()}|${local.streakKills}|${local.ready.join()}`;
    if (key === this.streakKey) return;
    this.streakKey = key;
    const box = $('streaks');
    box.innerHTML = '';
    for (const id of local.loadout.streaks) {
      const def = STREAKS[id];
      const held = local.ready.includes(id);
      const span = document.createElement('span');
      span.className = held ? 'ready' : local.streakKills >= def.kills ? 'done' : '';
      span.textContent = held ? `${def.name} [X]` : `${def.name} ${def.kills}`;
      box.appendChild(span);
    }
  }

  /** Show weapon slot highlight when slot changes without rebuilding perks. */
  refreshSlots(): void { this.perkKey = ''; }

  banner(html: string): void { $('banner').innerHTML = html; }
  bannerSmall(text: string): void { const s = $('banner').querySelector('small'); if (s) s.textContent = text; }

  notice(text: string, ms = 3000): void {
    const n = $('notice');
    n.textContent = text;
    clearTimeout(Number(n.dataset.t));
    n.dataset.t = String(window.setTimeout(() => { n.textContent = ''; }, ms));
  }

  hitmarker(kind: 'hit' | 'head' | 'kill'): void {
    const hm = $('hitmarker');
    hm.className = kind === 'hit' ? '' : kind;
    hm.style.opacity = '1';
    clearTimeout(Number(hm.dataset.t));
    hm.dataset.t = String(window.setTimeout(() => { hm.style.opacity = '0'; }, 130));
  }

  damageFlash(): void {
    const v = $('vignette');
    v.style.boxShadow = 'inset 0 0 160px 40px rgba(220,0,0,.55)';
    window.setTimeout(() => { v.style.boxShadow = 'inset 0 0 160px 40px rgba(220,0,0,0)'; }, 120);
  }

  clearDamageFlash(): void { $('vignette').style.boxShadow = ''; }

  /** `angle`: clockwise radians from view-forward to the attacker. */
  damageDirection(angle: number): void {
    const i = document.createElement('i');
    i.style.transform = `rotate(${(angle * 180) / Math.PI}deg)`;
    i.style.transformOrigin = '60px 170px';
    $('dmgdir').appendChild(i);
    requestAnimationFrame(() => {
      i.style.opacity = '1';
      setTimeout(() => { i.style.opacity = '0'; setTimeout(() => i.remove(), 700); }, 250);
    });
  }

  /** What the player sees at screen centre: hip-fire crosshair, red-dot sight, iron-sight cross, a full scope, or nothing (sprinting). */
  setAim(mode: 'hip' | 'dot' | 'iron' | 'scope' | 'none'): void {
    const b = document.body.classList;
    b.toggle('scoped', mode === 'scope');
    b.toggle('ret-dot', mode === 'dot');
    b.toggle('ret-iron', mode === 'iron');
    $('crosshair').style.opacity = mode === 'hip' ? '1' : '0';
  }

  /** Low health: blurred, desaturated edges and a red pulse, stronger the closer to death (0 = healthy .. 1 = nearly dead). */
  setLowHealth(k: number): void {
    const v = k.toFixed(2);
    if (this.cache.get('lowhp') === v) return;
    this.cache.set('lowhp', v);
    const el = $('lowhp');
    el.style.opacity = v;
    el.style.setProperty('--blur', `${(k * 6).toFixed(1)}px`);
    document.body.classList.toggle('critical', k > 0.55);
  }

  /** Stamina bar (only while it is not full). */
  setStamina(st: number): void {
    const v = st >= 0.999 ? '' : `${Math.round(st * 100)}`;
    if (this.cache.get('stam') === v) return;
    this.cache.set('stam', v);
    const bar = $('stam');
    show(bar, v !== '');
    (bar.firstElementChild as HTMLElement).style.width = `${v || 100}%`;
    bar.classList.toggle('low', st < 0.2);
  }

  /** Big label during the kill cam / play of the game / spectating ('' hides it). */
  setReplayLabel(html: string): void {
    if (this.cache.get('replay') === html) return;
    this.cache.set('replay', html);
    const el = $('replaytag');
    el.innerHTML = html;
    show(el, html !== '');
    document.body.classList.toggle('replay', html !== '');
  }

  /** Connection quality hint (shown when the link is jittery or stalled). */
  netWarning(text: string): void {
    const n = $('netwarn');
    n.textContent = text;
    show(n, text !== '');
  }

  /** Domination bar: A B C coloured by owner (blue = yours). */
  updateFlags(flags: { owner: number; capTeam: number }[], myTeam: number): void {
    const bar = $('flagbar');
    show(bar, flags.length > 0);
    const key = flags.map((f) => `${f.owner}${f.capTeam}`).join() + myTeam;
    if (key === this.flagKey) return;
    this.flagKey = key;
    bar.replaceChildren(...flags.map((f, i) => {
      const s = document.createElement('span');
      s.textContent = 'ABC'[i] ?? '?';
      s.className = (f.owner < 0 ? '' : f.owner === myTeam ? 'mine' : 'theirs') + (f.capTeam >= 0 ? ' cap' : '');
      return s;
    }));
  }

  setUav(uav: boolean, jammed: boolean): void {
    const t = $('uavtag');
    show(t, uav || jammed);
    t.textContent = jammed ? 'RADAR JAMMED' : 'UAV ONLINE';
    t.classList.toggle('jam', jammed);
  }
}
