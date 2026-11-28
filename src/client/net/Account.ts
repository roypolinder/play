import type { AuthResult, Profile } from '@shared/api';
import type { WeaponId } from '@shared/weapons';
import type { WeaponProgress } from '@shared/weaponxp';
import { Emitter } from '../core/Emitter';
import { store } from '../core/storage';

const KEY = 'coj-token';

/** The signed-in account (if any): token kept in localStorage, profile fetched from the server. */
export class Account {
  readonly events = new Emitter<{ change: Profile | null }>();
  profile: Profile | null = null;
  token = store.get(KEY) ?? '';

  /** Restore a previous session. Resolves with the profile or null. */
  async restore(): Promise<Profile | null> {
    if (!this.token) return null;
    try {
      const r = await fetch('/api/me', { headers: { Authorization: `Bearer ${this.token}` }, cache: 'no-store' });
      if (r.status === 401) { this.clear(); return null; }
      if (r.ok) this.set((await r.json()) as Profile);
    } catch { /* offline: stay signed out for now */ }
    return this.profile;
  }

  /** Returns an error message, or '' on success. */
  async auth(kind: 'login' | 'register' | 'resend', name: string, pass: string, email = ''): Promise<{ error?: string; pending?: boolean }> {
    try {
      const r = await fetch(`/api/${kind}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, pass, email }) });
      if (r.status === 429 && kind === 'login') return { error: 'Too many attempts. Wait a minute.' };
      const body = (await r.json()) as AuthResult & { error?: string; pending?: boolean };
      if (!r.ok) return { error: body.error ?? 'Failed.' };
      if (body.pending) return { pending: true };
      this.token = body.token;
      store.set(KEY, body.token);
      this.set(body.profile);
      return {};
    } catch { return { error: 'Could not reach the server.' }; }
  }

  async logout(): Promise<void> {
    const t = this.token;
    this.clear();
    try { await fetch('/api/logout', { method: 'POST', headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' }, body: '{}' }); } catch { /* ignore */ }
  }

  /** Server-confirmed XP total after a kill or match. */
  setXp(xp: number): void {
    if (!this.profile) return;
    this.profile = { ...this.profile, xp };
    this.events.emit('change', this.profile);
  }

  /** Server-confirmed weapon progress after a kill. */
  setWeapon(w: WeaponId, p: WeaponProgress): void {
    if (!this.profile) return;
    this.profile = { ...this.profile, weapons: { ...this.profile.weapons, [w]: p } };
    this.events.emit('change', this.profile);
  }

  /** Prestige (only at max level). Returns an error message or ''. */
  async prestige(): Promise<string> {
    try {
      const r = await fetch('/api/prestige', { method: 'POST', headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' }, body: '{}' });
      const body = (await r.json()) as Profile & { error?: string };
      if (!r.ok) return body.error ?? 'Failed.';
      this.set(body);
      return '';
    } catch { return 'Could not reach the server.'; }
  }

  async saveCosmetic(id: string): Promise<void> {
    if (!this.token) return;
    try { await fetch('/api/cosmetic', { method: 'PUT', headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) }); } catch { /* ignore */ }
  }

  setRank(mmr: number): void {
    if (!this.profile) return;
    this.profile = { ...this.profile, mmr, rankedGames: this.profile.rankedGames + 1 };
    this.events.emit('change', this.profile);
  }

  async saveClasses(classes: unknown[]): Promise<void> {
    if (!this.token) return;
    try { await fetch('/api/classes', { method: 'PUT', headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ classes }) }); } catch { /* retried on next change */ }
  }

  private set(p: Profile): void { this.profile = p; this.events.emit('change', p); }
  private clear(): void { this.token = ''; store.set(KEY, ''); this.profile = null; this.events.emit('change', null); }
}
