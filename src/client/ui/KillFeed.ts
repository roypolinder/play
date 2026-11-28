import { WEAPONS } from '@shared/weapons';
import { TEAMS } from '@shared/teams';
import type { Roster } from '../core/Roster';
import type { Connection } from '../net/Connection';
import { $, el } from './dom';

export class KillFeed {
  private readonly root = $('killfeed');

  constructor(net: Connection, roster: Roster) {
    net.on('kill', (m) => {
      const row = el('div');
      const killer = m.k ? roster.nameOf(m.k) : '';
      const victim = roster.nameOf(m.v);
      const weapon = m.w === 'frag' ? 'Frag' : m.w === 'airstrike' ? 'Airstrike' : WEAPONS[m.w].name;
      row.style.borderRightColor = TEAMS[roster.teamOf(m.k || m.v)].css;
      if (m.k === roster.myId || m.v === roster.myId) row.className = 'me';
      row.appendChild(document.createTextNode(killer ? `${killer} ` : ''));
      row.appendChild(el('small', '', `[${weapon}${m.h ? ' · HS' : ''}]`));
      row.appendChild(document.createTextNode(killer ? ` ${victim}` : `${victim} died`));
      this.root.appendChild(row);
      setTimeout(() => row.remove(), 6000);
      while (this.root.children.length > 6) this.root.firstElementChild?.remove();
    });
  }

  clear(): void { this.root.innerHTML = ''; }
}
