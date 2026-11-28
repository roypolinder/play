import { TEAMS } from '@shared/teams';
import type { Roster } from '../core/Roster';
import type { Connection } from '../net/Connection';
import type { Input } from '../input/Input';
import { $, el, show } from './dom';

export class Chat {
  private readonly log = $('chatlog');
  private readonly box = $<HTMLInputElement>('chatinput');

  /** Muted players' messages are hidden (set by the players panel). */
  isMuted: (id: number) => boolean = () => false;

  constructor(private readonly net: Connection, roster: Roster, private readonly input: Input) {
    net.on('chat', (m) => { if (!this.isMuted(m.id)) this.add(`${roster.nameOf(m.id)}: ${m.m}`, TEAMS[roster.teamOf(m.id)].css); });
    net.on('sys', (m) => this.add(m.m, '#9fb3c8'));
    input.events.on('chat', () => this.open());
    this.box.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        const v = this.box.value.trim();
        if (v) this.net.send({ t: 'chat', m: v });
        this.close();
      } else if (e.key === 'Escape') this.close();
    });
  }

  private add(text: string, color: string): void {
    const d = el('div', '', text);
    d.style.color = color;
    this.log.appendChild(d);
    setTimeout(() => d.remove(), 12000);
    while (this.log.children.length > 7) this.log.firstElementChild?.remove();
  }

  /** Shoot-proof the pistol-whip: close the box when the session ends so `typing` can't stay stuck. */
  private open(): void {
    this.input.typing = true;
    this.input.clearHeld();
    show(this.box, true);
    this.box.value = '';
    this.box.focus();
  }

  private close(): void {
    this.input.typing = false;
    show(this.box, false);
    this.box.blur();
  }

  clear(): void { this.log.innerHTML = ''; this.close(); }
}
