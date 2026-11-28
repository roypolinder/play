import { tierFor } from '@shared/ranks';
import { levelFor, levelProgress, xpForLevel, MAX_LEVEL, MAX_PRESTIGE } from '@shared/progression';
import type { Account } from '../net/Account';
import { $, show } from './dom';

/** Guest card, inline sign-in / create-account form, and the level + XP bar on the main menu. */
export class AccountPanel {
  private mode: 'login' | 'register' = 'login';

  constructor(private readonly account: Account, private readonly onSignedIn: () => void) {
    const name = $<HTMLInputElement>('acct-name'), pass = $<HTMLInputElement>('acct-pass');
    const email = $<HTMLInputElement>('acct-email');
    const go = async (kind: 'login' | 'register' | 'resend') => {
      this.msg('Please wait…', false);
      const r = await account.auth(kind, name.value.trim(), pass.value, email.value.trim());
      if (r.pending) { this.msg(`We sent a confirmation link to ${email.value.trim() || 'your email'}. Open it, then sign in. (Check spam.)`, false); show($('acct-resend'), true); this.setMode('login'); return; }
      show($('acct-resend'), !!r.error?.includes('Confirm your email'));
      if (r.error) this.msg(r.error, true); else { pass.value = ''; this.msg('', false); this.closeForm(); this.onSignedIn(); }
    };
    const open = (m: 'login' | 'register') => { show($('acct-form'), true); show($('acct-guest').querySelector('.guestcard') as HTMLElement, false); this.setMode(m); name.focus(); };
    $('acct-open-login').onclick = () => open('login');
    $('acct-open-register').onclick = () => open('register');
    $('acct-tab-login').onclick = () => this.setMode('login');
    $('acct-tab-register').onclick = () => this.setMode('register');
    $('acct-cancel').onclick = () => this.closeForm();
    $('acct-submit').onclick = () => void go(this.mode);
    $('acct-resend').onclick = () => void go('resend');
    const verified = new URLSearchParams(location.search).get('verified');
    if (verified) { open('login'); this.msg(verified === '1' ? 'Email confirmed! You can sign in now.' : 'That confirmation link is invalid or expired. Register again or press "Resend confirmation email".', verified !== '1'); history.replaceState(null, '', location.pathname); }
    $('acct-logout').onclick = () => void account.logout();
    $('prestige-btn').onclick = async () => {
      if (!confirm('Prestige: your level goes back to 1 (gear relocks) and you get a prestige badge, the Elite Operator outfit and Diamond camo progress. Weapon levels and camos are kept. Continue?')) return;
      const err = await account.prestige();
      if (err) this.msg(err, true);
    };
    for (const i of [name, pass, email]) i.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') void go(this.mode); });
    account.events.on('change', () => this.render());
    this.render();
  }

  private setMode(m: 'login' | 'register'): void {
    this.mode = m;
    $('acct-tab-login').classList.toggle('on', m === 'login');
    $('acct-tab-register').classList.toggle('on', m === 'register');
    show($('acct-email'), m === 'register');
    $('acct-submit').textContent = m === 'login' ? 'SIGN IN' : 'CREATE ACCOUNT';
    $<HTMLInputElement>('acct-pass').autocomplete = m === 'login' ? 'current-password' : 'new-password';
    this.msg(m === 'register' ? 'Choose a username (3–16 letters, numbers, _ . -). We email you a confirmation link.' : 'Sign in to load your XP, rank and classes.', false);
  }

  private closeForm(): void {
    show($('acct-form'), false);
    show($('acct-guest').querySelector('.guestcard') as HTMLElement, true);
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
    show($('ranked-tag'), !p);
    $('name-hint').textContent = p ? 'Signed in: your account name is used in matches.' : 'Guests can pick any name. Signed-in players use their account name.';
    if (!p) return;
    nameInput.value = p.name;
    const lvl = levelFor(p.xp);
    $('lvl').textContent = String(lvl);
    $('acct-who').textContent = p.name;
    if (p.prestige) $('acct-who').appendChild(Object.assign(document.createElement('span'), { className: 'pbadge', textContent: `P${p.prestige}` }));
    show($('prestige-btn'), lvl >= MAX_LEVEL && p.prestige < MAX_PRESTIGE);
    $('xpnum').textContent = lvl >= MAX_LEVEL ? `${p.xp} XP · MAX` : `${p.xp - xpForLevel(lvl)} / ${xpForLevel(lvl + 1) - xpForLevel(lvl)} XP to level ${lvl + 1}  ·  ${p.wins}W ${p.losses}L  ·  ${p.kills}K ${p.deaths}D`;
    const tier = tierFor(p.mmr), badge = $('rankbadge');
    badge.textContent = p.rankedGames > 0 ? `${tier.name.toUpperCase()} ${p.mmr}` : 'UNRANKED';
    badge.style.color = p.rankedGames > 0 ? tier.color : '#8fa0b3';
    $('xpfill').style.width = `${Math.round(levelProgress(p.xp) * 100)}%`;
  }
}
