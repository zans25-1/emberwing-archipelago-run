// Synthesized WebAudio for Emberwing: engine, wind, chimes, warnings and a
// small music bed. No audio files, nothing downloaded. Everything unlocks
// on the first key or tap and the game stays fully playable muted.

export class FlightAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.lastBeep = 0;
  }

  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    this.master.gain.value = 0.55;
    this.master.connect(ctx.destination);

    // Engine: two detuned saws through a lowpass, pitch follows throttle.
    this.engineGain = ctx.createGain(); this.engineGain.gain.value = 0;
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass'; this.engineFilter.frequency.value = 420;
    this.oscA = ctx.createOscillator(); this.oscA.type = 'sawtooth';
    this.oscB = ctx.createOscillator(); this.oscB.type = 'square';
    const gB = ctx.createGain(); gB.gain.value = 0.4;
    this.oscA.connect(this.engineFilter);
    this.oscB.connect(gB); gB.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain); this.engineGain.connect(this.master);
    this.oscA.start(); this.oscB.start();

    // Wind: looped filtered noise, loudness follows airspeed.
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = buf; windSrc.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass'; this.windFilter.frequency.value = 700; this.windFilter.Q.value = 0.6;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0;
    windSrc.connect(this.windFilter); this.windFilter.connect(this.windGain);
    this.windGain.connect(this.master);
    windSrc.start();
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.55;
  }

  // Called every frame with the aircraft state.
  update(p, flying) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const rpm = p.engineOut ? 0 : 0.25 + p.throttle * 0.75;
    this.oscA.frequency.setTargetAtTime(46 + rpm * 88, t, 0.08);
    this.oscB.frequency.setTargetAtTime(23 + rpm * 44, t, 0.08);
    this.engineFilter.frequency.setTargetAtTime(300 + rpm * 900, t, 0.1);
    this.engineGain.gain.setTargetAtTime(flying && !p.crashed ? 0.05 + rpm * 0.075 : 0, t, 0.15);
    this.windGain.gain.setTargetAtTime(flying ? Math.min(0.16, p.speed / 620) : 0, t, 0.2);
    this.windFilter.frequency.setTargetAtTime(420 + p.speed * 11, t, 0.2);
  }

  tone(freq, dur, type = 'sine', vol = 0.16, slideTo = null, delay = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx, t0 = ctx.currentTime + delay;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    o.connect(g); g.connect(this.master);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }

  noiseBurst(dur, vol, freq) {
    if (!this.ctx) return;
    const ctx = this.ctx, t0 = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t0); src.stop(t0 + dur + 0.05);
  }

  click() { this.tone(880, 0.07, 'triangle', 0.1); }
  ringChime(combo) {
    const base = 660 * Math.pow(1.059, Math.min(combo, 8));
    this.tone(base, 0.34, 'sine', 0.2);
    this.tone(base * 1.5, 0.42, 'sine', 0.14, null, 0.07);
  }
  nearMiss() { this.noiseBurst(0.28, 0.2, 2600); }
  dropWhistle() { this.tone(1500, 0.7, 'sine', 0.07, 620); }
  crateLand(good) {
    this.noiseBurst(0.22, 0.24, 500);
    if (good) { this.tone(784, 0.3, 'triangle', 0.18); this.tone(1046, 0.4, 'triangle', 0.16, null, 0.1); }
  }
  touchdown(hard) { this.noiseBurst(hard ? 0.5 : 0.25, hard ? 0.5 : 0.25, 380); }
  crash() {
    this.noiseBurst(1.1, 0.7, 300);
    this.tone(90, 0.9, 'sawtooth', 0.25, 34);
  }
  warning() {
    const now = performance.now();
    if (now - this.lastBeep < 620) return;
    this.lastBeep = now;
    this.tone(1175, 0.13, 'square', 0.07);
    this.tone(1175, 0.13, 'square', 0.07, null, 0.17);
  }
  fanfare() {
    [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.5, 'triangle', 0.18, null, i * 0.13));
  }
  sadTrombone() {
    [392, 370, 349, 311].forEach((f, i) => this.tone(f, 0.42, 'sawtooth', 0.07, f * 0.97, i * 0.24));
  }
}
