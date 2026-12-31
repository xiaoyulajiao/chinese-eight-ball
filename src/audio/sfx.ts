// WebAudio 合成音效：无需外部音频资源，首次用户交互后解锁
export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  muted = false;

  private ensure(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      try {
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 0.55;
        this.master.connect(this.ctx.destination);
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  unlock(): void {
    this.ensure();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.55, this.ctx.currentTime, 0.02);
    }
  }

  private noiseBurst(ctx: AudioContext, duration: number, filterFreq: number, gain: number, type: BiquadFilterType = 'bandpass'): void {
    const len = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = filterFreq;
    filter.Q.value = 1.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
    src.connect(filter).connect(g).connect(this.master!);
    src.start();
  }

  private tone(freq: number, endFreq: number, duration: number, gain: number, type: OscillatorType = 'sine', delay = 0): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq !== freq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + duration);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(g).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  ballHit(speed: number): void {
    const ctx = this.ensure();
    if (!ctx) return;
    const s = Math.min(1, speed / 1100);
    if (s < 0.03) return;
    const f = 1500 + 1500 * s + Math.random() * 180;
    this.tone(f, f * 0.72, 0.055, 0.1 + 0.24 * s, 'triangle');
    this.noiseBurst(ctx, 0.035, 2800 + 1400 * s, 0.05 + 0.2 * s);
  }

  cushion(speed: number): void {
    const ctx = this.ensure();
    if (!ctx) return;
    const s = Math.min(1, speed / 1000);
    if (s < 0.03) return;
    this.tone(128 + 40 * s, 70, 0.1, 0.09 + 0.2 * s, 'sine');
    this.noiseBurst(ctx, 0.06, 420, 0.04 + 0.12 * s, 'lowpass');
  }

  cue(power: number): void {
    const ctx = this.ensure();
    if (!ctx) return;
    this.tone(880 + 250 * power, 320, 0.07, 0.12 + 0.14 * power, 'triangle');
    this.noiseBurst(ctx, 0.04, 2100, 0.04 + 0.14 * power);
  }

  pot(): void {
    const ctx = this.ensure();
    if (!ctx) return;
    this.noiseBurst(ctx, 0.16, 260, 0.18, 'lowpass');
    this.tone(260, 120, 0.14, 0.16, 'sine');
    this.tone(150, 82, 0.2, 0.13, 'sine', 0.05);
    this.noiseBurst(ctx, 0.05, 1800, 0.06, 'bandpass');
  }

  foul(): void {
    this.tone(220, 196, 0.16, 0.16, 'sawtooth');
    this.tone(164, 130, 0.26, 0.15, 'sawtooth', 0.14);
  }

  assign(): void {
    this.tone(660, 660, 0.1, 0.09, 'triangle');
    this.tone(880, 880, 0.14, 0.09, 'triangle', 0.08);
  }

  win(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => this.tone(f, f, 0.22, 0.14, 'triangle', i * 0.11));
    this.tone(1318.5, 1318.5, 0.4, 0.08, 'sine', 0.5);
  }

  lose(): void {
    const notes = [392, 329.63, 261.63, 196];
    notes.forEach((f, i) => this.tone(f, f, 0.26, 0.13, 'triangle', i * 0.13));
  }

  click(): void {
    this.tone(720, 620, 0.05, 0.07, 'triangle');
  }
}
