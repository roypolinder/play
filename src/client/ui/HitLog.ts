import type { HitLogEntry } from '@shared/protocol';
import { WEAPONS } from '@shared/weapons';
import type { Connection } from '../net/Connection';
import { $, el, show } from './dom';

/**
 * Server hit-confirmation overlay (F9): for each of your shots, what the server decided and why
 * ("MISS Bob by 34 cm", "BLOCKED by crate", "HIT Bob head 54"). Settles "I shot him!" arguments.
 */
export class HitLog {
  private readonly box = $('hitlog');
  on = false;

  constructor(private readonly net: Connection) {
    net.on('hlog', (m) => this.add(m.h));
    net.on('welcome', () => { if (this.on) this.net.send({ t: 'dbg', on: 1 }); });
  }

  toggle(): void {
    this.on = !this.on;
    this.net.send({ t: 'dbg', on: this.on ? 1 : 0 });
    show(this.box, this.on);
    this.box.innerHTML = '';
    if (this.on) this.box.appendChild(el('div', 'hl-title', 'SERVER HIT LOG (F9 to close)'));
  }

  private add(h: HitLogEntry): void {
    if (!this.on) return;
    const w = WEAPONS[h.w]?.name ?? h.w;
    const text =
      h.r === 'hit' ? `HIT ${h.n} · ${h.z} · ${h.dmg ?? '?'} dmg · ${h.d} m` :
      h.r === 'miss' ? `MISS ${h.n} by ${h.by} cm · ${h.d} m` :
      h.r === 'blocked' ? `BLOCKED by ${h.bl} at ${h.d} m (aimed at ${h.n})` :
      h.r === 'protected' ? `${h.n} has spawn protection` : 'no enemy near the shot';
    const row = el('div', `hl-${h.r}`, `${w} · rewind ${h.rw} ms · ${text}`);
    this.box.appendChild(row);
    while (this.box.children.length > 11) this.box.children[1]?.remove();
  }
}
