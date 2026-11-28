import type { FriendRow } from '@shared/api';
import { tierFor } from '@shared/ranks';
import type { Account } from '../net/Account';
import { $, el } from './dom';

/** Friends list: add by username, see who is online and in which room, join them in one click. */
export class Friends {
  private timer = 0;

  constructor(private readonly account: Account, private readonly joinRoom: (room: string) => void) {
    const input = $<HTMLInputElement>('fr-name');
    const add = async () => {
      const name = input.value.trim();
      if (!name) return;
      const r = await this.call('POST', '/api/friends', { name });
      if (r.ok) { input.value = ''; this.msg(''); void this.refresh(); } else this.msg(((await r.json()) as { error?: string }).error ?? 'Failed.');
    };
    $('fr-add').onclick = () => void add();
    input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') void add(); });
    document.addEventListener('coj-panel', (e) => {
      const p = (e as CustomEvent<string>).detail;
      clearInterval(this.timer);
      if (p === 'friends') { void this.refresh(); this.timer = window.setInterval(() => void this.refresh(), 5000); }
    });
  }

  private call(method: string, url: string, body?: unknown): Promise<Response> {
    return fetch(url, { method, headers: { Authorization: `Bearer ${this.account.token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
  }

  private msg(t: string): void { $('fr-msg').textContent = t; }

  async refresh(): Promise<void> {
    const box = $('fr-list');
    if (!this.account.profile) { box.replaceChildren(el('div', 'empty', 'Sign in to use friends.')); return; }
    let rows: FriendRow[] = [];
    try { const r = await this.call('GET', '/api/friends'); if (r.ok) rows = (await r.json()) as FriendRow[]; } catch { /* offline */ }
    box.replaceChildren();
    if (!rows.length) { box.appendChild(el('div', 'empty', 'No friends yet. Add someone by username.')); return; }
    for (const f of rows) {
      const row = el('div', 'lobrow');
      row.appendChild(el('b', '', f.name));
      row.appendChild(el('span', '', `${f.online ? '● in ' + f.room : '○ offline'} · Lv ${f.level} · ${tierFor(f.mmr).name}`));
      row.appendChild(el('span', ''));
      const join = el('button', '', f.online ? 'JOIN' : '—') as HTMLButtonElement;
      join.disabled = !f.online;
      join.onclick = () => f.room && this.joinRoom(f.room);
      const rm = el('button', '', '✕') as HTMLButtonElement;
      rm.title = 'Remove';
      rm.onclick = async () => { await this.call('POST', '/api/friends/remove', { name: f.name }); void this.refresh(); };
      const cell = el('span', 'btns');
      cell.append(join, rm);
      row.replaceChild(cell, row.children[2] as Element);
      box.appendChild(row);
    }
  }
}
