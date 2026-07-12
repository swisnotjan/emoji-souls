// All audio synthesized with Web Audio API. No external assets.
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.started = false;
    this.musicMode = 'none'; // 'explore' | 'boss' | 'none'
    this.musicTimer = null;
    this.beat = 0;
  }

  start() {
    if (this.started) return;
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.ctx = ctx;

    this.master = ctx.createGain();
    this.master.gain.value = 0.55;
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -18;
    this.comp.ratio.value = 6;
    this.master.connect(this.comp).connect(ctx.destination);

    // generated impulse reverb
    this.reverb = ctx.createConvolver();
    const len = ctx.sampleRate * 2.2;
    const impulse = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = impulse.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.8);
    }
    this.reverb.buffer = impulse;
    this.revGain = ctx.createGain();
    this.revGain.gain.value = 0.35;
    this.reverb.connect(this.revGain).connect(this.master);

    // reusable noise buffer
    const nlen = ctx.sampleRate * 1.5;
    this.noiseBuf = ctx.createBuffer(1, nlen, ctx.sampleRate);
    const nd = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < nlen; i++) nd[i] = Math.random() * 2 - 1;

    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = 0.5;
    this.musicBus.connect(this.master);
    this.musicBus.connect(this.reverb);

    this.started = true;
    this._musicLoop();
  }

  get now() { return this.ctx ? this.ctx.currentTime : 0; }

  // ---------- building blocks ----------
  _env(gainNode, t, attack, peak, decay, sustain = 0) {
    const g = gainNode.gain;
    g.setValueAtTime(0.0001, t);
    g.exponentialRampToValueAtTime(Math.max(peak, 0.0001), t + attack);
    g.exponentialRampToValueAtTime(Math.max(sustain, 0.0001), t + attack + decay);
    if (sustain > 0) g.exponentialRampToValueAtTime(0.0001, t + attack + decay + 0.3);
  }

  _osc(type, freq, t0, dur, gainVal, { slideTo = null, rev = 0.3, pan = 0 } = {}) {
    if (!this.started) return;
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(slideTo, 1), t0 + dur);
    const g = ctx.createGain();
    this._env(g, t0, 0.005, gainVal, dur);
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    o.connect(g).connect(p).connect(this.master);
    if (rev > 0) { const rg = ctx.createGain(); rg.gain.value = rev; g.connect(rg).connect(this.reverb); }
    o.start(t0); o.stop(t0 + dur + 0.4);
  }

  _noise(t0, dur, gainVal, { hp = 200, lp = 8000, rev = 0.2, slideLp = null } = {}) {
    if (!this.started) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const hpF = ctx.createBiquadFilter(); hpF.type = 'highpass'; hpF.frequency.value = hp;
    const lpF = ctx.createBiquadFilter(); lpF.type = 'lowpass'; lpF.frequency.setValueAtTime(lp, t0);
    if (slideLp) lpF.frequency.exponentialRampToValueAtTime(slideLp, t0 + dur);
    const g = ctx.createGain();
    this._env(g, t0, 0.004, gainVal, dur);
    src.connect(hpF).connect(lpF).connect(g).connect(this.master);
    if (rev > 0) { const rg = ctx.createGain(); rg.gain.value = rev; g.connect(rg).connect(this.reverb); }
    src.start(t0); src.stop(t0 + dur + 0.3);
  }

  // ---------- SFX ----------
  swing(heavy = false) {
    const t = this.now;
    this._noise(t, heavy ? 0.28 : 0.16, heavy ? 0.32 : 0.22, { hp: 500, lp: heavy ? 3200 : 5500, slideLp: 700, rev: 0.12 });
    if (heavy) this._osc('sawtooth', 130, t, 0.22, 0.10, { slideTo: 55, rev: 0.15 });
  }

  hit(heavy = false) {
    const t = this.now;
    this._osc('sine', heavy ? 95 : 150, t, 0.16, heavy ? 0.6 : 0.42, { slideTo: 42, rev: 0.25 });
    this._noise(t, 0.09, 0.3, { hp: 900, lp: 6000, rev: 0.15 });
    if (heavy) this._noise(t + 0.02, 0.22, 0.25, { hp: 120, lp: 1400, slideLp: 250, rev: 0.4 });
  }

  playerHurt() {
    const t = this.now;
    this._osc('square', 220, t, 0.14, 0.22, { slideTo: 110, rev: 0.2 });
    this._noise(t, 0.12, 0.28, { hp: 400, lp: 3000 });
  }

  roll() {
    this._noise(this.now, 0.22, 0.2, { hp: 150, lp: 1800, slideLp: 500, rev: 0.1 });
  }

  step(inWater = false) {
    const t = this.now;
    if (inWater) this._noise(t, 0.12, 0.12, { hp: 600, lp: 4500, slideLp: 1200, rev: 0.15 });
    else this._noise(t, 0.05, 0.07, { hp: 200, lp: 900, rev: 0.05 });
  }

  bowDraw() { this._noise(this.now, 0.35, 0.1, { hp: 800, lp: 2600, rev: 0.1 }); }

  arrow() {
    const t = this.now;
    this._noise(t, 0.18, 0.24, { hp: 1600, lp: 8000, slideLp: 2500, rev: 0.1 });
    this._osc('triangle', 700, t, 0.1, 0.1, { slideTo: 300 });
  }

  magic(heavy = false) {
    const t = this.now;
    const base = heavy ? 200 : 320;
    for (let i = 0; i < (heavy ? 5 : 3); i++) {
      this._osc('sine', base * (1 + i * 0.52), t + i * 0.025, 0.35, 0.14, { slideTo: base * (1.7 + i * 0.6), rev: 0.6 });
    }
    if (heavy) this._noise(t, 0.5, 0.2, { hp: 300, lp: 5000, slideLp: 800, rev: 0.5 });
  }

  fireball() {
    const t = this.now;
    this._noise(t, 0.4, 0.26, { hp: 150, lp: 2800, slideLp: 500, rev: 0.3 });
    this._osc('sawtooth', 140, t, 0.3, 0.1, { slideTo: 60, rev: 0.3 });
  }

  explosion() {
    const t = this.now;
    this._osc('sine', 90, t, 0.5, 0.7, { slideTo: 30, rev: 0.5 });
    this._noise(t, 0.55, 0.45, { hp: 60, lp: 3500, slideLp: 200, rev: 0.5 });
  }

  heal() {
    const t = this.now;
    [523, 659, 784, 1047].forEach((f, i) => this._osc('sine', f, t + i * 0.09, 0.5, 0.12, { rev: 0.7 }));
    this._noise(t, 0.6, 0.05, { hp: 2000, lp: 9000, rev: 0.6 });
  }

  pickup() {
    const t = this.now;
    [660, 880, 1320].forEach((f, i) => this._osc('triangle', f, t + i * 0.07, 0.25, 0.14, { rev: 0.5 }));
  }

  bigPickup() {
    const t = this.now;
    [392, 523, 659, 784, 1047].forEach((f, i) => this._osc('sine', f, t + i * 0.11, 0.7, 0.13, { rev: 0.8 }));
  }

  bonfireRest() {
    const t = this.now;
    [196, 262, 330, 392].forEach((f, i) => this._osc('sine', f, t + i * 0.15, 1.4, 0.14, { rev: 0.85 }));
    this._noise(t, 1.2, 0.06, { hp: 1200, lp: 6000, rev: 0.7 });
  }

  bossRoar() {
    const t = this.now;
    this._osc('sawtooth', 65, t, 1.1, 0.5, { slideTo: 38, rev: 0.6 });
    this._osc('square', 92, t + 0.05, 0.9, 0.25, { slideTo: 50, rev: 0.6 });
    this._noise(t, 1.0, 0.3, { hp: 80, lp: 1200, slideLp: 300, rev: 0.6 });
  }

  bossDeath() {
    const t = this.now;
    this._osc('sine', 70, t, 1.6, 0.6, { slideTo: 25, rev: 0.8 });
    this._noise(t, 1.4, 0.4, { hp: 60, lp: 2500, slideLp: 120, rev: 0.8 });
    [523, 659, 784, 988, 1175].forEach((f, i) => this._osc('sine', f, t + 0.7 + i * 0.14, 0.9, 0.1, { rev: 0.9 }));
  }

  deathSting() {
    const t = this.now;
    [220, 208, 196, 185].forEach((f, i) => this._osc('sawtooth', f, t + i * 0.4, 0.8, 0.12, { rev: 0.8 }));
    this._osc('sine', 55, t, 2.2, 0.35, { slideTo: 35, rev: 0.7 });
  }

  telegraph() {
    this._osc('square', 880, this.now, 0.1, 0.07, { slideTo: 660, rev: 0.3 });
  }

  laser() {
    const t = this.now;
    this._osc('sawtooth', 1400, t, 0.45, 0.14, { slideTo: 500, rev: 0.3 });
    this._osc('square', 700, t, 0.45, 0.08, { slideTo: 250, rev: 0.3 });
  }

  teleport() {
    const t = this.now;
    this._noise(t, 0.25, 0.18, { hp: 1500, lp: 9000, slideLp: 2000, rev: 0.5 });
    this._osc('sine', 900, t, 0.2, 0.1, { slideTo: 1800, rev: 0.5 });
  }

  bushCut() {
    this._noise(this.now, 0.15, 0.2, { hp: 1000, lp: 7000, slideLp: 2500, rev: 0.1 });
  }

  uiTick() { this._osc('sine', 740, this.now, 0.07, 0.08, { rev: 0.2 }); }

  gateOpen() {
    const t = this.now;
    this._osc('sine', 60, t, 1.5, 0.4, { slideTo: 90, rev: 0.7 });
    this._noise(t, 1.2, 0.2, { hp: 80, lp: 900, rev: 0.6 });
  }

  // ---------- generative music ----------
  setMusic(mode) {
    if (this.musicMode === mode) return;
    this.musicMode = mode;
    this.beat = 0;
  }

  _musicLoop() {
    // scheduled every 250ms tick; harmony depends on mode
    const tick = () => {
      if (!this.started) return;
      const t = this.now + 0.05;
      const b = this.beat++;
      const bus = this.musicBus;

      const note = (freq, dur, vol, type = 'sine') => {
        const o = this.ctx.createOscillator();
        o.type = type;
        o.frequency.value = freq;
        const g = this.ctx.createGain();
        this._env(g, t, 0.02, vol, dur);
        o.connect(g).connect(bus);
        o.start(t); o.stop(t + dur + 0.3);
      };

      if (this.musicMode === 'explore') {
        // slow airy pad every 16 ticks (4s), soft pentatonic pluck sometimes
        if (b % 16 === 0) {
          const roots = [110, 98, 87.3, 130.8]; // A2 G2 F2 C3
          const root = roots[(b / 16) % 4 | 0];
          [1, 1.5, 2, 3].forEach((m) => note(root * m, 3.8, 0.045, 'triangle'));
        }
        if (b % 4 === 2 && Math.random() < 0.4) {
          const pent = [440, 523.3, 587.3, 659.3, 784];
          note(pent[(Math.random() * pent.length) | 0], 1.6, 0.05, 'sine');
        }
      } else if (this.musicMode === 'boss') {
        // driving low pulse + tense minor stabs
        if (b % 2 === 0) note(55, 0.22, 0.16, 'sawtooth');
        if (b % 8 === 4) note(82.4, 0.4, 0.12, 'sawtooth');
        if (b % 16 === 8) {
          [220, 261.6, 311.1].forEach((f) => note(f, 1.2, 0.05, 'square'));
        }
        if (b % 4 === 0) {
          // percussive noise hit
          const src = this.ctx.createBufferSource();
          src.buffer = this.noiseBuf;
          const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 400;
          const g = this.ctx.createGain();
          this._env(g, t, 0.003, 0.14, 0.12);
          src.connect(f).connect(g).connect(bus);
          src.start(t); src.stop(t + 0.3);
        }
      }
      this.musicTimer = setTimeout(tick, 250);
    };
    tick();
  }
}
