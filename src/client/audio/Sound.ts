import type { WeaponId } from '@shared/weapons';

/** All sounds are synthesized with WebAudio, so there are no audio assets to ship. */
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noiseBuf!: AudioBuffer;
  private volume = 0.6;

  init(): void {
    if (this.ctx) { void this.ctx.resume(); return; }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(ctx.destination);
    this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }

  setVolume(v: number): void { this.volume = v; if (this.master) this.master.gain.value = v; }

  private out(gain: number, pan = 0): GainNode {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.value = gain;
    if (pan && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      g.connect(p).connect(this.master);
    } else g.connect(this.master);
    return g;
  }

  private noise(out: AudioNode, o: { dur: number; lp: number; hp?: number; q?: number; attack?: number; start?: number; lpEnd?: number }): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + (o.start ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.setValueAtTime(o.lp, t); f.Q.value = o.q ?? 0.7;
    if (o.lpEnd) f.frequency.exponentialRampToValueAtTime(o.lpEnd, t + o.dur);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(1, t + (o.attack ?? 0.002));
    env.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    let chain: AudioNode = src.connect(f);
    if (o.hp) { const h = ctx.createBiquadFilter(); h.type = 'highpass'; h.frequency.value = o.hp; chain = chain.connect(h); }
    chain.connect(env).connect(out);
    src.start(t, Math.random()); src.stop(t + o.dur + 0.05);
  }

  private tone(out: AudioNode, o: { f0: number; f1: number; dur: number; type?: OscillatorType; vol?: number; start?: number }): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + (o.start ?? 0);
    const osc = ctx.createOscillator();
    osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(o.f0, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.f1), t + o.dur);
    const env = ctx.createGain();
    env.gain.setValueAtTime(o.vol ?? 1, t);
    env.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    osc.connect(env).connect(out);
    osc.start(t); osc.stop(t + o.dur + 0.02);
  }

  shot(weapon: WeaponId, gain = 1, pan = 0, silenced = false): void {
    if (!this.ctx) return;
    const out = this.out(gain * (silenced ? 0.35 : 1), pan);
    const lpScale = silenced ? 0.45 : 1;
    switch (weapon) {
      case 'hammer':
        this.noise(out, { dur: 0.45, lp: 3500, lpEnd: 400, hp: 80 });
        this.tone(out, { f0: 110, f1: 30, dur: 0.25, vol: 1.2 });
        this.noise(out, { dur: 0.25, lp: 1200, lpEnd: 200, start: 0.07 });
        break;
      case 'longbow':
        this.noise(out, { dur: 0.7, lp: 4500 * lpScale, lpEnd: 250, hp: 60, q: 1.2 });
        this.tone(out, { f0: 220, f1: 25, dur: 0.4, vol: 1.3 });
        this.noise(out, { dur: 0.05, lp: 9000, hp: 2500 });
        break;
      case 'p45':
      case 'magnum':
        this.noise(out, { dur: weapon === 'magnum' ? 0.3 : 0.14, lp: 4200 * lpScale, lpEnd: 700, hp: 200 });
        this.tone(out, { f0: weapon === 'magnum' ? 130 : 190, f1: 50, dur: 0.1, vol: 0.9 });
        break;
      case 'bulldog':
        this.noise(out, { dur: 0.2, lp: 4200 * lpScale, lpEnd: 700, hp: 110 });
        this.tone(out, { f0: 140, f1: 40, dur: 0.12, vol: 1 });
        break;
      case 'hornet':
      case 'stinger':
        this.noise(out, { dur: 0.1, lp: 6000 * lpScale, lpEnd: 1400, hp: 250 });
        this.tone(out, { f0: 200, f1: 60, dur: 0.07, vol: 0.7 });
        break;
      default:
        this.noise(out, { dur: 0.16, lp: 5000 * lpScale, lpEnd: 900, hp: 150 });
        this.tone(out, { f0: 160, f1: 45, dur: 0.1, vol: 0.9 });
    }
  }

  hit(head: boolean): void {
    if (!this.ctx) return;
    this.tone(this.out(0.5), { f0: head ? 1900 : 1200, f1: head ? 1500 : 900, dur: 0.07, type: 'square', vol: 0.5 });
  }
  kill(): void {
    if (!this.ctx) return;
    const out = this.out(0.5);
    this.tone(out, { f0: 700, f1: 700, dur: 0.1, type: 'triangle' });
    this.tone(out, { f0: 1050, f1: 1050, dur: 0.18, type: 'triangle', start: 0.09 });
  }
  hurt(): void {
    if (!this.ctx) return;
    const out = this.out(0.9);
    this.tone(out, { f0: 120, f1: 50, dur: 0.18 });
    this.noise(out, { dur: 0.1, lp: 800 });
  }
  empty(): void { if (this.ctx) this.tone(this.out(0.4), { f0: 900, f1: 700, dur: 0.03, type: 'square', vol: 0.4 }); }
  reload(duration: number): void {
    if (!this.ctx) return;
    const out = this.out(0.5);
    this.noise(out, { dur: 0.05, lp: 3000, hp: 800 });
    this.tone(out, { f0: 400, f1: 250, dur: 0.05, type: 'square', vol: 0.3 });
    const t2 = Math.max(0.3, duration - 0.35);
    this.noise(out, { dur: 0.06, lp: 2500, hp: 600, start: t2 });
    this.tone(out, { f0: 300, f1: 180, dur: 0.07, type: 'square', vol: 0.4, start: t2 });
  }
  step(gain = 0.25, pan = 0): void { if (this.ctx) this.noise(this.out(gain, pan), { dur: 0.08, lp: 600, lpEnd: 200 }); }
  jump(): void { if (this.ctx) this.noise(this.out(0.2), { dur: 0.1, lp: 900 }); }
  switchWeapon(): void { if (this.ctx) this.noise(this.out(0.3), { dur: 0.05, lp: 2500, hp: 700 }); }
  spawn(): void { if (this.ctx) this.tone(this.out(0.3), { f0: 300, f1: 900, dur: 0.25 }); }
  throwGrenade(): void { if (this.ctx) this.noise(this.out(0.3), { dur: 0.15, lp: 1500, lpEnd: 500 }); }
  boom(gain = 1, pan = 0): void {
    if (!this.ctx) return;
    const out = this.out(gain, pan);
    this.noise(out, { dur: 0.9, lp: 2200, lpEnd: 120, hp: 40 });
    this.tone(out, { f0: 90, f1: 22, dur: 0.7, vol: 1.6 });
  }
  /** Jet flyover + incoming whistle for an airstrike. */
  airstrike(ms: number): void {
    if (!this.ctx) return;
    const out = this.out(0.8);
    const d = Math.max(0.6, ms / 1000);
    this.noise(out, { dur: d, lp: 800, lpEnd: 3500, hp: 150, attack: d * 0.8 });
    this.tone(out, { f0: 1800, f1: 400, dur: d, type: 'sawtooth', vol: 0.18 });
  }
  resupply(): void {
    if (!this.ctx) return;
    const out = this.out(0.4);
    this.tone(out, { f0: 500, f1: 500, dur: 0.07, type: 'square', vol: 0.3 });
    this.tone(out, { f0: 750, f1: 750, dur: 0.09, type: 'square', vol: 0.3, start: 0.09 });
  }
  uav(): void {
    if (!this.ctx) return;
    const out = this.out(0.35);
    this.tone(out, { f0: 600, f1: 900, dur: 0.12, type: 'triangle' });
    this.tone(out, { f0: 900, f1: 1200, dur: 0.18, type: 'triangle', start: 0.12 });
  }
}
