import { TEAMS, type TeamId } from '@shared/teams';
import type { Roster } from '../core/Roster';
import type { Connection } from '../net/Connection';
import { $, el, show } from './dom';

export class Scoreboard {
  private readonly root = $('scoreboard');
  private readonly body = $('sbteams');
  private pinned = false;

  constructor(net: Connection, private readonly roster: Roster) {
    net.on('board', (m) => { roster.applyBoard(m.s, m.p); this.render(); });
  }

  show(on: boolean): void { show(this.root, on || this.pinned); }
  /** Keep it open (end of round). */
  pin(on: boolean): void { this.pinned = on; show(this.root, on); }

  private render(): void {
    this.body.innerHTML = '';
    for (const team of [0, 1] as TeamId[]) {
      const head = el('h3');
      head.style.color = TEAMS[team].css;
      head.append(el('span', '', TEAMS[team].name), el('span', '', String(this.roster.score[team])));
      const table = el('table');
      const thead = el('thead');
      const hr = el('tr');
      for (const h of ['Player', 'Kills', 'Deaths', 'Ping']) hr.appendChild(el('th', '', h));
      thead.appendChild(hr);
      const tbody = el('tbody');
      const rows = this.roster.rows.filter((r) => r[5] === team).sort((a, b) => b[2] - a[2] || a[3] - b[3]);
      for (const [id, name, k, d, ping] of rows) {
        const tr = el('tr', id === this.roster.myId ? 'me' : '');
        for (const v of [name, k, d, ping]) tr.appendChild(el('td', '', String(v)));
        tbody.appendChild(tr);
      }
      table.append(thead, tbody);
      this.body.append(head, table);
    }
  }
}
