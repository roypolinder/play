import { clamp } from '@shared/math';
import { SNAPSHOT_MS } from '@shared/constants';

/**
 * Maps local time to server time and picks an adaptive interpolation delay.
 * - offset = the *fastest* recent packet (so spikes don't shift the clock)
 * - jitter = peak-held extra latency, decaying slowly
 * - delay  = how far in the past remote players are rendered; grows with jitter so a late
 *            snapshot doesn't freeze enemies, and shrinks again when the connection is calm.
 */
export class ClockSync {
  private samples: number[] = [];
  offset = 0;
  jitter = 0;
  delay = 100;
  private ready = false;

  update(serverTime: number, localNow: number): void {
    const sample = serverTime - localNow;
    this.samples.push(sample);
    if (this.samples.length > 120) this.samples.shift();
    let best = -Infinity;
    for (const s of this.samples) if (s > best) best = s;
    this.offset = best;
    this.jitter = Math.max(best - sample, this.jitter * 0.985);
    const target = clamp(SNAPSHOT_MS * 2.1 + this.jitter * 1.2, 75, 300);
    this.delay = this.ready ? this.delay + (target - this.delay) * (target > this.delay ? 0.4 : 0.02) : target;
    this.ready = true;
  }

  serverTime(localNow: number): number { return localNow + this.offset; }
  renderTime(localNow: number): number { return localNow + this.offset - this.delay; }
}
