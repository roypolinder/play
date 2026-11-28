import type { ServerEntry } from '@shared/api';
import { $, el } from './dom';

/** Round-trip time to a server's /healthz (best of three), or null when unreachable. */
async function measure(url: string): Promise<number | null> {
  let best: number | null = null;
  for (let i = 0; i < 3; i++) {
    const t0 = performance.now();
    try {
      const r = await fetch(`${url}/healthz?_=${Math.random()}`, { cache: 'no-store', mode: url ? 'cors' : 'same-origin' });
      if (!r.ok) continue;
      const ms = performance.now() - t0;
      best = best === null ? ms : Math.min(best, ms);
    } catch { /* unreachable */ }
  }
  return best === null ? null : Math.round(best);
}

/**
 * Region / server picker. The list comes from the server (SERVERS in its config); each entry is a complete deployment,
 * so switching region opens that server's site (accounts live per server).
 */
export class ServerPicker {
  private servers: ServerEntry[] = [];
  private pings = new Map<string, number | null>();

  constructor() {
    void this.load();
    document.addEventListener('coj-panel', (e) => { if ((e as CustomEvent).detail === 'settings') void this.refresh(); });
  }

  private async load(): Promise<void> {
    try { this.servers = (await (await fetch('/api/servers', { cache: 'no-store' })).json()) as ServerEntry[]; } catch { this.servers = []; }
    if (!this.servers.length) this.servers = [{ name: 'This server', region: '', url: '' }];
    await this.refresh();
  }

  private isHere(s: ServerEntry): boolean { return s.url === '' || s.url === location.origin; }

  private async refresh(): Promise<void> {
    this.render();
    await Promise.all(this.servers.map(async (s) => { this.pings.set(s.url, await measure(s.url === location.origin ? '' : s.url)); }));
    this.render();
  }

  private render(): void {
    const box = $('srvlist');
    box.innerHTML = '';
    const here = this.servers.find((s) => this.isHere(s));
    const hp = here ? this.pings.get(here.url) : undefined;
    $('srvcur').textContent = here ? `${here.name}${here.region ? ` (${here.region})` : ''}${typeof hp === 'number' ? ` · ${hp} ms` : ''}` : location.host;
    let bestUrl = '', bestMs = Infinity;
    for (const s of this.servers) { const p = this.pings.get(s.url); if (typeof p === 'number' && p < bestMs) { bestMs = p; bestUrl = s.url; } }
    for (const s of this.servers) {
      const p = this.pings.get(s.url);
      const row = el('div', `srvrow${this.isHere(s) ? ' on' : ''}`);
      row.append(el('b', '', s.name), el('span', '', s.region || '—'));
      const ms = el('span', `ping ${typeof p === 'number' ? (p < 60 ? 'good' : p < 120 ? 'ok' : 'bad') : ''}`, p === undefined ? '…' : p === null ? 'offline' : `${p} ms${s.url === bestUrl && this.servers.length > 1 ? ' · best' : ''}`);
      row.appendChild(ms);
      const btn = el('button', '', this.isHere(s) ? 'CONNECTED' : 'SWITCH') as HTMLButtonElement;
      btn.disabled = this.isHere(s) || p === null;
      btn.onclick = () => { location.href = `${s.url}/${location.search}`; };
      row.appendChild(btn);
      box.appendChild(row);
    }
  }
}
