import { GAME_MODES, type Difficulty, type GameMode, type LobbyEntry, type RoomSettings } from '@shared/lobby';
import { MAPS } from '@shared/maps';
import { sndRounds } from '@shared/snd';
import { $, el } from './dom';

export type JoinMode = Partial<RoomSettings>;
const CODE_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789';
export const randomCode = (prefix = ''): string => prefix + Array.from({ length: 6 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');

export const modeLabel = (e: { teamSize: number }): string => (e.teamSize > 0 ? `${e.teamSize}v${e.teamSize}` : 'Open');

/** Custom-game form and the public game browser. */
export class Lobby {
  private timer = 0;

  constructor(private readonly join: (room: string, mode: JoinMode) => void) {
    // Search & Destroy is played in rounds: the score options become "rounds to win"
    const gm = $<HTMLSelectElement>('c-gmode'), sc = $<HTMLSelectElement>('c-score');
    const relabel = () => {
      for (const o of [...sc.options]) o.textContent = gm.value === 'snd' ? `${sndRounds(Number(o.value))} rounds` : o.value;
    };
    gm.addEventListener('change', relabel);
    relabel();
  }

  /** Settings currently chosen in the custom-game form. */
  formSettings(): JoinMode {
    return {
      mode: $<HTMLSelectElement>('c-gmode').value as GameMode,
      teamSize: Number($<HTMLSelectElement>('c-mode').value),
      scoreLimit: Number($<HTMLSelectElement>('c-score').value),
      bots: $<HTMLInputElement>('c-bots').checked,
      difficulty: $<HTMLSelectElement>('c-diff').value as Difficulty,
      isPublic: $<HTMLInputElement>('c-public').checked,
    };
  }

  /** Start polling the public list (call when the custom-game panel is shown). */
  start(): void {
    this.stop();
    void this.refresh();
    this.timer = window.setInterval(() => void this.refresh(), 4000);
  }
  stop(): void { clearInterval(this.timer); this.timer = 0; }

  async list(): Promise<LobbyEntry[]> {
    try {
      const r = await fetch('/api/rooms', { cache: 'no-store' });
      return r.ok ? ((await r.json()) as LobbyEntry[]) : [];
    } catch { return []; }
  }

  private async refresh(): Promise<void> {
    const rows = await this.list();
    const box = $('lobbylist');
    box.innerHTML = '';
    if (!rows.length) { box.appendChild(el('div', 'empty', 'No public games right now. Create one!')); return; }
    for (const e of rows) {
      const full = e.humans >= e.capacity;
      const row = el('div', 'lobrow');
      row.appendChild(el('b', '', e.name));
      row.appendChild(el('span', '', `${modeLabel(e)}${e.mode && e.mode !== 'tdm' ? ` · ${GAME_MODES[e.mode]}` : ''} · ${MAPS[e.map as keyof typeof MAPS]?.name ?? e.map} · ${e.mode === 'snd' ? `first to ${sndRounds(e.scoreLimit)} rounds` : `to ${e.scoreLimit}`}${e.bots ? ' · bots' : ''}`));
      row.appendChild(el('span', 'cnt', `${e.humans}/${e.capacity}${e.state === 'wait' ? ' waiting' : ''}`));
      const btn = el('button', '', full ? 'FULL' : 'JOIN') as HTMLButtonElement;
      btn.disabled = full;
      btn.onclick = () => this.join(e.name, {});
      row.appendChild(btn);
      box.appendChild(row);
    }
  }

  /** Quick match: join a public real-player lobby that still has room, else open a new 2v2 and wait for a full lobby. */
  async quickMatch(): Promise<{ room: string; mode: JoinMode }> {
    const open = (await this.list()).filter((e) => !e.bots && e.teamSize > 0 && e.humans < e.capacity && e.state === 'wait');
    open.sort((a, b) => b.humans - a.humans);
    const pick = open[0];
    if (pick) return { room: pick.name, mode: {} };
    return { room: randomCode('q'), mode: { teamSize: 2, bots: false, scoreLimit: 20, isPublic: true } };
  }
}
