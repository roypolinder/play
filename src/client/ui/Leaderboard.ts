import type { LeaderRow } from '@shared/api';
import { levelFor } from '@shared/progression';
import { tierFor } from '@shared/ranks';
import { $, el } from './dom';

type Data = { ranked: LeaderRow[]; xp: LeaderRow[] };
async function load(): Promise<Data | null> {
  try { const r = await fetch('/api/leaderboard', { cache: 'no-store' }); return r.ok ? ((await r.json()) as Data) : null; } catch { return null; }
}

/** Top players by ranked rating and by XP. */
export class Leaderboard {
  async refresh(): Promise<void> {
    const box = $('lbbox');
    box.innerHTML = '';
    const data = await load();
    if (!data) { box.appendChild(el('div', 'empty', 'Could not load the leaderboard.')); return; }
    box.appendChild(el('h3', '', 'RANKED'));
    if (!data.ranked.length) box.appendChild(el('div', 'empty', 'No ranked games played yet.'));
    data.ranked.forEach((r, i) => {
      const t = tierFor(r.mmr);
      const row = el('div', 'lbrow');
      row.append(el('span', 'pos', `#${i + 1}`), el('b', '', r.name));
      const tier = el('span', 'tier', `${t.name} · ${r.mmr}`);
      tier.classList.add(`t-${t.name.toLowerCase()}`);
      row.append(tier, el('span', '', `${r.rankedGames} games`));
      box.appendChild(row);
    });
    box.appendChild(el('h3', 'spaced', 'MOST XP'));
    data.xp.forEach((r, i) => {
      const row = el('div', 'lbrow');
      row.append(el('span', 'pos', `#${i + 1}`), el('b', '', r.name), el('span', '', `Level ${levelFor(r.xp)}`), el('span', '', `${r.xp} XP · ${r.kills} kills`));
      box.appendChild(row);
    });
  }
}
