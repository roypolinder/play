import type { WeaponId } from '@shared/weapons';

/** How a gunshot is heard: distance changes its delay, tone and loudness; indoors it rings in a small room. */
export interface ShotHearing { gain?: number; pan?: number; silenced?: boolean; dist?: number; indoor?: boolean }

/** Character of each weapon's report: crack loudness, body length/brightness, low punch and tail. */
interface ShotVoice { crack: number; body: number; bodyLp: number; bodyHp: number; punch: number; punchF: number; tail: number }
const SHOT_VOICE: Record<WeaponId, ShotVoice> = {
  raider:  { crack: 1, body: 0.07, bodyLp: 5200, bodyHp: 450, punch: 0.3, punchF: 120, tail: 0.16 },
  warhawk: { crack: 1.1, body: 0.08, bodyLp: 4800, bodyHp: 400, punch: 0.38, punchF: 110, tail: 0.2 },
  hornet:  { crack: 0.75, body: 0.05, bodyLp: 6000, bodyHp: 700, punch: 0.18, punchF: 150, tail: 0.1 },
  stinger: { crack: 0.8, body: 0.055, bodyLp: 5600, bodyHp: 600, punch: 0.22, punchF: 140, tail: 0.12 },
  bulldog: { crack: 1.05, body: 0.08, bodyLp: 4600, bodyHp: 380, punch: 0.38, punchF: 105, tail: 0.2 },
  hammer:  { crack: 0.95, body: 0.13, bodyLp: 3600, bodyHp: 220, punch: 0.55, punchF: 90, tail: 0.28 },
  longbow: { crack: 1.35, body: 0.12, bodyLp: 5000, bodyHp: 350, punch: 0.5, punchF: 95, tail: 0.38 },
  p45:     { crack: 0.85, body: 0.05, bodyLp: 5500, bodyHp: 550, punch: 0.22, punchF: 150, tail: 0.1 },
  magnum:  { crack: 1.2, body: 0.1, bodyLp: 4400, bodyHp: 330, punch: 0.45, punchF: 100, tail: 0.24 },
};

/** All sounds are synthesized with WebAudio, so there are no audio assets to ship. */
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noiseBuf!: AudioBuffer;
  private volume = 0.6;
  /** Reverbs: a short dense room and a long sparse outdoor echo. */
  private rooms!: { indoor: ConvolverNode; outdoor: ConvolverNode };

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
    const room = (seconds: number, decay: number, echoes: [number, number][], dark: number) => {
      const len = Math.floor(ctx.sampleRate * seconds);
      const buf = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const data = buf.getChannelData(ch);
        let lp = 0;
        for (let i = 0; i < len; i++) {
          const t = i / ctx.sampleRate;
          lp += ((Math.random() * 2 - 1) - lp) * dark; // darker tail
          data[i] = lp * Math.exp(-t * decay);
        }
        for (const [at, amp] of echoes) {
          const i0 = Math.floor(at * ctx.sampleRate) + ch * 37;
          for (let k = 0; k < 400 && i0 + k < len; k++) data[i0 + k] = (data[i0 + k] ?? 0) + (Math.random() * 2 - 1) * amp * Math.exp(-k / 90);
        }
      }
      const c = ctx.createConvolver();
      c.buffer = buf;
      c.connect(this.master);
      return c;
    };
    // short and fairly bright: a room gives a quick slap, outdoors only a faint reflection off nearby walls
    this.rooms = {
      indoor: room(0.38, 13, [[0.009, 0.35], [0.017, 0.22]], 0.45),
      outdoor: room(0.9, 6, [[0.11, 0.12]], 0.3),
    };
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

  /**
   * Output for a positioned gunshot: low-pass for distance, stereo pan, and a send into the indoor or outdoor reverb.
   */
  private shotOut(gain: number, pan: number, lp: number, wet: number, indoor: boolean): GainNode {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.value = gain;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = lp;
    g.connect(f);
    let tail: AudioNode = f;
    if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); tail = f.connect(p); }
    tail.connect(this.master);
    const send = ctx.createGain();
    send.gain.value = wet;
    f.connect(send).connect(indoor ? this.rooms.indoor : this.rooms.outdoor);
    return g;
  }

  private noise(out: AudioNode, o: { dur: number; lp: number; hp?: number; q?: number; attack?: number; start?: number; lpEnd?: number; vol?: number }): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + (o.start ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.setValueAtTime(o.lp, t); f.Q.value = o.q ?? 0.7;
    if (o.lpEnd) f.frequency.exponentialRampToValueAtTime(o.lpEnd, t + o.dur);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(o.vol ?? 1, t + (o.attack ?? 0.002));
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

  /**
   * A gunshot: a very short, bright crack (the muzzle blast), a mid-range "body" that decays in tens of milliseconds,
   * a small low punch and a short tail. Far away it arrives later (speed of sound), loses the crack and gets quieter;
   * indoors it slaps off the walls of a small room.
   */
  shot(weapon: WeaponId, o: ShotHearing = {}): void {
    if (!this.ctx) return;
    const gain = o.gain ?? 1, dist = o.dist ?? 0, silenced = !!o.silenced, indoor = !!o.indoor;
    const st = dist > 12 ? dist / 343 : 0;
    const lp = Math.max(1400, 18000 / (1 + dist / 25)) * (silenced ? 0.35 : 1);
    const wet = (indoor ? 0.22 : 0.04 + Math.min(0.14, dist / 400)) * (silenced ? 0.3 : 1);
    const out = this.shotOut(gain * (silenced ? 0.3 : 0.85), o.pan ?? 0, lp, wet, indoor);
    const v = SHOT_VOICE[weapon];
    const far = Math.min(1, dist / 60);
    // crack: a few milliseconds of bright broadband noise (fades first with distance and with a suppressor)
    if (!silenced) this.noise(out, { dur: 0.012 + v.crack * 0.006, lp: 16000, hp: 1800, vol: v.crack * (1 - far * 0.8), start: st });
    // body: the "bang" itself, mid frequencies, short
    this.noise(out, { dur: v.body, lp: v.bodyLp, lpEnd: v.bodyLp * 0.25, hp: v.bodyHp, q: 0.9, vol: silenced ? 0.45 : 0.9, start: st });
    // punch: brief low thump, much smaller than the crack
    this.tone(out, { f0: v.punchF, f1: v.punchF * 0.55, dur: 0.045 + v.punch * 0.04, vol: v.punch * (silenced ? 0.5 : 1), start: st });
    // tail: the air settling (longer for big calibres), darker with distance
    this.noise(out, { dur: v.tail, lp: 2200 * (1 - far * 0.5), lpEnd: 300, hp: 120, vol: 0.22 + far * 0.15, attack: 0.008, start: st + 0.01 });
    // mechanism click for pistols and bolt actions, only audible up close
    if (dist < 8 && (weapon === 'p45' || weapon === 'longbow')) this.noise(out, { dur: 0.015, lp: 7000, hp: 3000, vol: 0.25, start: st + (weapon === 'longbow' ? 0.5 : 0.03) });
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
  /** Footstep; `soft` ground (carpet, deep snow, sand) muffles it. */
  step(gain = 0.25, pan = 0, soft = false): void { if (this.ctx) this.noise(this.out(gain * (soft ? 0.3 : 1), pan), { dur: soft ? 0.12 : 0.08, lp: soft ? 260 : 600, lpEnd: soft ? 120 : 200 }); }
  /** Two thumps; louder the closer you are to dying. */
  heartbeat(intensity: number): void {
    if (!this.ctx) return;
    const out = this.out(0.35 + intensity * 0.6);
    this.tone(out, { f0: 62, f1: 40, dur: 0.12, vol: 1 });
    this.tone(out, { f0: 55, f1: 36, dur: 0.14, vol: 0.8, start: 0.2 });
  }
  /** Planted bomb beep. */
  beep(gain = 0.5, pan = 0): void { if (this.ctx) this.tone(this.out(gain, pan), { f0: 2350, f1: 2300, dur: 0.07, type: 'square', vol: 0.35 }); }
  /** Ping marker. */
  ping(enemy: boolean): void {
    if (!this.ctx) return;
    const out = this.out(0.35);
    this.tone(out, { f0: enemy ? 1250 : 980, f1: enemy ? 1250 : 980, dur: 0.08, type: 'triangle' });
    this.tone(out, { f0: enemy ? 1650 : 1300, f1: enemy ? 1650 : 1300, dur: 0.14, type: 'triangle', start: 0.08 });
  }
  slide(): void { if (this.ctx) this.noise(this.out(0.35), { dur: 0.55, lp: 1800, lpEnd: 300, hp: 120, attack: 0.03 }); }
  mantle(): void {
    if (!this.ctx) return;
    const out = this.out(0.3);
    this.noise(out, { dur: 0.12, lp: 900, lpEnd: 300 });
    this.noise(out, { dur: 0.1, lp: 700, start: 0.2 });
  }
  /** Out of breath after a long sprint. */
  breath(): void { if (this.ctx) this.noise(this.out(0.12), { dur: 0.45, lp: 1400, hp: 400, attack: 0.15 }); }
  jump(): void { if (this.ctx) this.noise(this.out(0.2), { dur: 0.1, lp: 900 }); }
  switchWeapon(): void { if (this.ctx) this.noise(this.out(0.3), { dur: 0.05, lp: 2500, hp: 700 }); }
  spawn(): void { if (this.ctx) this.tone(this.out(0.3), { f0: 300, f1: 900, dur: 0.25 }); }
  throwGrenade(): void { if (this.ctx) this.noise(this.out(0.3), { dur: 0.15, lp: 1500, lpEnd: 500 }); }
  boom(gain = 1, pan = 0, dist = 0, indoor = false): void {
    if (!this.ctx) return;
    const out = this.shotOut(gain, pan, Math.max(500, 12000 / (1 + dist / 20)), indoor ? 0.35 : 0.12, indoor);
    const st = dist > 12 ? dist / 343 : 0;
    this.noise(out, { dur: 0.9, lp: 2200, lpEnd: 120, hp: 40, start: st });
    this.tone(out, { f0: 90, f1: 22, dur: 0.7, vol: 1.6, start: st });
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
