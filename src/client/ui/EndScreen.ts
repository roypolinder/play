import type { ServerMsgOf } from '@shared/protocol';
import { TEAMS, type TeamId } from '@shared/teams';
import type { Roster } from '../core/Roster';
import { $, el, show } from './dom';

/** End-of-match screen: winner, awards and the full stats table (shown during the intermission). */
export class EndScreen {
  private readonly root = $('endscreen');

  constructor(private readonly roster: Roster) {}

  show(m: ServerMsgOf<'over'>, extra: string): void {
    const r = this.root;
    r.innerHTML = '';
    const head = el('div', 'es-head');
    const win = el('b', '', `${TEAMS[m.team].name} WIN`);
    win.style.color = TEAMS[m.team].css;
    head.append(win, el('span', '', m.team === this.roster.myTeam ? 'VICTORY' : 'DEFEAT'));
    if (extra) head.append(el('small', '', extra));
    r.appendChild(head);

    const awards = el('div', 'es-awards');
    for (const a of m.awards) {
      const card = el('div', 'es-award');
      card.append(el('i', '', a.title), el('b', '', a.name), el('small', '', a.value));
      awards.appendChild(card);
    }
    r.appendChild(awards);

    const table = el('table', 'es-table');
    const hr = el('tr');
    for (const h of ['Player', 'K', 'D', 'K/D', 'Acc', 'Dmg', 'HS', 'Streak']) hr.appendChild(el('th', '', h));
    table.appendChild(hr);
    const rows = [...m.stats].sort((a, b) => b[1] - a[1] || a[2] - b[2]);
    for (const team of [0, 1] as TeamId[]) {
      for (const [id, k, d, acc, dmg, hs, best] of rows.filter((s) => this.roster.teamOf(s[0]) === team)) {
        const tr = el('tr', id === this.roster.myId ? 'me' : '');
        tr.style.borderLeft = `3px solid ${TEAMS[team].css}`;
        const pres = this.roster.players.get(id)?.prestige ?? 0;
        for (const v of [`${pres ? `[P${pres}] ` : ''}${this.roster.nameOf(id)}`, k, d, (k / Math.max(1, d)).toFixed(2), `${acc}%`, dmg, hs, best]) tr.appendChild(el('td', '', String(v)));
        table.appendChild(tr);
      }
    }
    r.appendChild(table);
    r.appendChild(el('p', 'es-next', 'Next round starting soon…'));
    show(r, true);
  }

  hide(): void { show(this.root, false); }
}
