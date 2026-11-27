// All sounds are synthesized with WebAudio, so there are no audio assets to ship.
export class Sound {
  constructor() { this.ctx = null; this.volume = 0.6; }

  init() {
    if (this.ctx) { this.ctx.resume?.(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    const comp = this.ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(this.ctx.destination);
    const len = this.ctx.sampleRate;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  setVolume(v) { this.volume = v; if (this.master) this.master.gain.value = v; }

  // out node with gain + optional stereo pan
  _out(gain, pan) {
    const g = this.ctx.createGain();
    g.gain.value = gain;
    let node = g;
    if (pan && this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      g.connect(p); node = p;
    }
    node.connect(this.master);
    return g;
  }

  _noise(out, { dur, lp, hp = 0, q = 0.7, attack = 0.002, start = 0, lpEnd }) {
    const c = this.ctx, t = c.currentTime + start;
    const src = c.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(lp, t);
    if (lpEnd) f.frequency.exponentialRampToValueAtTime(lpEnd, t + dur);
    f.Q.value = q;
    const env = c.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(1, t + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let chain = src.connect(f);
    if (hp) { const h = c.createBiquadFilter(); h.type = 'highpass'; h.frequency.value = hp; chain = chain.connect(h); }
    chain.connect(env).connect(out);
    src.start(t, Math.random()); src.stop(t + dur + 0.05);
  }

  _tone(out, { f0, f1, dur, type = 'sine', vol = 1, start = 0 }) {
    const c = this.ctx, t = c.currentTime + start;
    const o = c.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    const env = c.createGain();
    env.gain.setValueAtTime(vol, t);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(env).connect(out);
    o.start(t); o.stop(t + dur + 0.02);
  }

  shot(weapon, gain = 1, pan = 0) {
    if (!this.ctx) return;
    const out = this._out(gain, pan);
    if (weapon === 0) {
      this._noise(out, { dur: 0.16, lp: 5000, lpEnd: 900, hp: 150 });
      this._tone(out, { f0: 160, f1: 45, dur: 0.1, vol: 0.9 });
    } else if (weapon === 1) {
      this._noise(out, { dur: 0.45, lp: 3500, lpEnd: 400, hp: 80 });
      this._tone(out, { f0: 110, f1: 30, dur: 0.25, vol: 1.2 });
      this._noise(out, { dur: 0.25, lp: 1200, lpEnd: 200, start: 0.07 });
    } else {
      this._noise(out, { dur: 0.7, lp: 4500, lpEnd: 250, hp: 60, q: 1.2 });
      this._tone(out, { f0: 220, f1: 25, dur: 0.4, vol: 1.3 });
      this._noise(out, { dur: 0.05, lp: 9000, hp: 2500 });
    }
  }

  hit(head) {
    if (!this.ctx) return;
    const out = this._out(0.5, 0);
    this._tone(out, { f0: head ? 1900 : 1200, f1: head ? 1500 : 900, dur: 0.07, type: 'square', vol: 0.5 });
  }
  kill() {
    if (!this.ctx) return;
    const out = this._out(0.5, 0);
    this._tone(out, { f0: 700, f1: 700, dur: 0.1, type: 'triangle' });
    this._tone(out, { f0: 1050, f1: 1050, dur: 0.18, type: 'triangle', start: 0.09 });
  }
  hurt() {
    if (!this.ctx) return;
    const out = this._out(0.9, 0);
    this._tone(out, { f0: 120, f1: 50, dur: 0.18, vol: 1 });
    this._noise(out, { dur: 0.1, lp: 800 });
  }
  empty() { if (!this.ctx) return; this._tone(this._out(0.4, 0), { f0: 900, f1: 700, dur: 0.03, type: 'square', vol: 0.4 }); }
  reload(duration) {
    if (!this.ctx) return;
    const out = this._out(0.5, 0);
    this._noise(out, { dur: 0.05, lp: 3000, hp: 800 });
    this._tone(out, { f0: 400, f1: 250, dur: 0.05, type: 'square', vol: 0.3 });
    const t2 = Math.max(0.3, duration - 0.35);
    this._noise(out, { dur: 0.06, lp: 2500, hp: 600, start: t2 });
    this._tone(out, { f0: 300, f1: 180, dur: 0.07, type: 'square', vol: 0.4, start: t2 });
  }
  step(gain = 0.25, pan = 0) {
    if (!this.ctx) return;
    this._noise(this._out(gain, pan), { dur: 0.08, lp: 600, lpEnd: 200 });
  }
  jump() { if (this.ctx) this._noise(this._out(0.2, 0), { dur: 0.1, lp: 900 }); }
  switch() { if (this.ctx) this._noise(this._out(0.3, 0), { dur: 0.05, lp: 2500, hp: 700 }); }
  spawn() { if (this.ctx) this._tone(this._out(0.3, 0), { f0: 300, f1: 900, dur: 0.25, type: 'sine' }); }
}
