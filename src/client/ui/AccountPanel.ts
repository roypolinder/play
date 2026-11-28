import { tierFor } from '@shared/ranks';
import { levelFor, levelProgress, xpForLevel, MAX_LEVEL } from '@shared/progression';
import type { Account } from '../net/Account';
import { $, show } from './dom';

/** Sign-in / register form and the level + XP bar on the main menu. */
export class AccountPanel {
  constructor(private readonly account: Account, private readonly onSignedIn: () => void) {
    const name = $<HTMLInputElement>('acct-name'), pass = $<HTMLInputElement>('acct-pass');
    const email = $<HTMLInputElement>('acct-email');
    const go = async (kind: 'login' | 'register' | 'resend') => {
      this.msg('…', false);
      const r = await account.auth(kind, name.value.trim(), pass.value, email.value.trim());
      if (r.pending) { this.msg(`We sent a confirmation link to ${email.value.trim() || 'your email'}. Open it, then sign in. (Check spam.)`, false); show($('acct-resend'), true); return; }
      show($('acct-resend'), !!r.error?.includes('Confirm your email'));
      if (r.error) this.msg(r.error, true); else { pass.value = ''; this.onSignedIn(); }
    };
    $('acct-login').onclick = () => void go('login');
    $('acct-register').onclick = () => {
      if (email.classList.contains('hidden')) { show(email, true); this.msg('Enter your email address, then press Register again. We send a confirmation link.', false); return; }
      void go('register');
    };
    $('acct-resend').onclick = () => void go('resend');
    const verified = new URLSearchParams(location.search).get('verified');
    if (verified) { this.msg(verified === '1' ? 'Email confirmed! You can sign in now.' : 'That confirmation link is invalid or expired. Register again or press "Resend email".', verified !== '1'); history.replaceState(null, '', location.pathname); }
    $('acct-logout').onclick = () => void account.logout();
    for (const i of [name, pass, email]) i.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') void go('login'); });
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
    if (!p) { if (!$('acct-msg').textContent) this.msg('Sign in to save your XP and classes.', false); return; }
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
