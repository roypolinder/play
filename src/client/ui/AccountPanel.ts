import { tierFor } from '@shared/ranks';
import { levelFor, levelProgress, xpForLevel, MAX_LEVEL } from '@shared/progression';
import type { Account } from '../net/Account';
import { $, show } from './dom';

/** Sign-in / register form and the level + XP bar on the main menu. */
export class AccountPanel {
  constructor(private readonly account: Account, private readonly onSignedIn: () => void) {
    const name = $<HTMLInputElement>('acct-name'), pass = $<HTMLInputElement>('acct-pass');
    const go = async (kind: 'login' | 'register') => {
      this.msg('…', false);
      const err = await account.auth(kind, name.value.trim(), pass.value);
      if (err) this.msg(err, true); else { pass.value = ''; this.onSignedIn(); }
    };
    $('acct-login').onclick = () => void go('login');
    $('acct-register').onclick = () => void go('register');
    $('acct-logout').onclick = () => void account.logout();
    for (const i of [name, pass]) i.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') void go('login'); });
    account.events.on('change', () => this.render());
    this.render();
  }

  private msg(text: string, bad: boolean): void {
    const m = $('acct-msg');
    m.textContent = text;
    m.classList.toggle('bad', bad);
  }

  render(): void {
    const p = this.account.profile;
    show($('acct-guest'), !p);
    show($('acct-user'), !!p);
    const nameInput = $<HTMLInputElement>('name');
    nameInput.disabled = !!p;
    if (!p) { this.msg('Sign in to save your XP and classes.', false); return; }
    nameInput.value = p.name;
    const lvl = levelFor(p.xp);
    $('lvl').textContent = String(lvl);
    $('acct-who').textContent = p.name;
    $('xpnum').textContent = lvl >= MAX_LEVEL ? `${p.xp} XP · MAX` : `${p.xp - xpForLevel(lvl)} / ${xpForLevel(lvl + 1) - xpForLevel(lvl)} XP to level ${lvl + 1} · ${p.wins}W ${p.losses}L · ${p.kills}K ${p.deaths}D`;
    const tier = tierFor(p.mmr), badge = $('rankbadge');
    badge.textContent = p.rankedGames > 0 ? `${tier.name.toUpperCase()} ${p.mmr}` : 'UNRANKED';
    badge.style.color = p.rankedGames > 0 ? tier.color : '#8fa0b3';
    $('xpfill').style.width = `${Math.round(levelProgress(p.xp) * 100)}%`;
  }
}
