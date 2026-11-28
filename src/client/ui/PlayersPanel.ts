import { TEAMS } from '@shared/teams';
import type { Roster } from '../core/Roster';
import type { Connection } from '../net/Connection';
import { store } from '../core/storage';
import { $, el } from './dom';

const MUTE_KEY = 'coj-muted';

/** Pause-menu list of everyone in the match, with Mute (local: hides their chat and pings) and Report. */
export class PlayersPanel {
  private readonly box = $('pl-list');
  private muted: Set<string>;

  constructor(private readonly roster: Roster, private readonly net: Connection) {
    let saved: string[] = [];
    try { saved = JSON.parse(store.get(MUTE_KEY) ?? '[]') as string[]; } catch { /* ignore */ }
    this.muted = new Set(Array.isArray(saved) ? saved : []);
    document.addEventListener('coj-panel', (e) => { if ((e as CustomEvent).detail === 'players') this.render(); });
    net.on('board', () => { if (!$('p-players').classList.contains('hidden')) this.render(); });
  }

  isMuted(id: number): boolean { return this.muted.has(this.roster.nameOf(id)); }

  private toggleMute(name: string): void {
    if (this.muted.has(name)) this.muted.delete(name); else this.muted.add(name);
    store.set(MUTE_KEY, JSON.stringify([...this.muted].slice(-200)));
    this.render();
  }

  render(): void {
    const box = this.box;
    box.innerHTML = '';
    const others = [...this.roster.players.values()].filter((p) => p.id !== this.roster.myId);
    if (!others.length) { box.appendChild(el('div', 'empty', 'Nobody else is here yet.')); return; }
    for (const p of others.sort((a, b) => a.team - b.team || a.name.localeCompare(b.name))) {
      const bot = p.name.startsWith('[BOT]');
      const row = el('div', 'lobrow plrow');
      const name = el('b', '', p.name);
      name.style.color = TEAMS[p.team].css;
      row.append(name, el('span', '', p.team === this.roster.myTeam ? 'Teammate' : 'Enemy'));
      const btns = el('div', 'btns');
      if (!bot) {
        const mute = el('button', '', this.muted.has(p.name) ? 'Unmute' : 'Mute') as HTMLButtonElement;
        mute.onclick = () => this.toggleMute(p.name);
        const sel = el('select') as HTMLSelectElement;
        for (const [v, t] of [['cheat', 'Cheating'], ['abuse', 'Abusive chat'], ['grief', 'Griefing / AFK']]) { const o = el('option', '', t) as HTMLOptionElement; o.value = v as string; sel.appendChild(o); }
        const rep = el('button', '', 'Report') as HTMLButtonElement;
        rep.onclick = () => {
          this.net.send({ t: 'report', id: p.id, r: sel.value as 'cheat' | 'abuse' | 'grief' });
          rep.disabled = true; rep.textContent = 'Reported';
        };
        btns.append(mute, sel, rep);
      }
      row.appendChild(btns);
      box.appendChild(row);
    }
  }
}
