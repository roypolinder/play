/** Persistent bans (by IP and by account), with escalation: repeat offenders are banned for longer. */
import fs from 'node:fs';
import path from 'node:path';

interface Db { bans: Record<string, { until: number; reason: string }>; strikes: Record<string, number[]> }
const DAY = 24 * 3600 * 1000;

export class BanStore {
  private db: Db = { bans: {}, strikes: {} };

  constructor(private readonly file: string | null) {
    if (file) { try { this.db = { bans: {}, strikes: {}, ...(JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<Db>) }; } catch { /* first run */ } }
  }

  private save(): void {
    if (!this.file) return;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.db), { mode: 0o600 });
      fs.renameSync(this.file + '.tmp', this.file);
    } catch { /* never let disk problems break the game */ }
  }

  /** Returns the ban end time if any of the keys is banned. */
  check(keys: (string | null)[], now = Date.now()): { until: number; reason: string } | null {
    for (const k of keys) {
      if (!k) continue;
      const b = this.db.bans[k];
      if (b && b.until > now) return b;
      if (b) delete this.db.bans[k];
    }
    return null;
  }

  /**
   * Record a kick. 1st strike: just the kick. 2nd within 24 h: 24 h ban. 3rd within 7 days: 7 day ban.
   * Returns the ban applied (or null).
   */
  strike(keys: (string | null)[], reason: string, now = Date.now()): { until: number } | null {
    let result: { until: number } | null = null;
    for (const k of keys) {
      if (!k) continue;
      const list = (this.db.strikes[k] ?? []).filter((t) => now - t < 7 * DAY);
      list.push(now);
      this.db.strikes[k] = list;
      const recent = list.filter((t) => now - t < DAY).length;
      const dur = list.length >= 3 ? 7 * DAY : recent >= 2 ? DAY : 0;
      if (dur) { this.db.bans[k] = { until: now + dur, reason }; result = { until: now + dur }; }
    }
    this.save();
    return result;
  }

  ban(key: string, ms: number, reason: string): void { this.db.bans[key] = { until: Date.now() + ms, reason }; this.save(); }
  unban(key: string): void { delete this.db.bans[key]; delete this.db.strikes[key]; this.save(); }
}
