// audio.js — generated WebAudio blips for Powder Run. No audio files, no
// samples from any other game. Everything is synthesized with oscillators.
export class SoundFX {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  // Must be called from a user gesture at least once (title click / key).
  ensure() {
    if (!this.ctx) {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) this.ctx = new AC();
      } catch (e) {
        this.ctx = null;
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  }

  _tone(freqStart, freqEnd, dur, type, vol, delay = 0) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, freqEnd), t0 + dur);
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  // Filtered-noise helper: a short burst of white noise through a
  // biquad filter with a swept cutoff, under an exponential envelope.
  // Gives crash / ice / jump a noise texture no pure oscillator has,
  // so each event is timbrally distinct, not just a different pitch.
  _noise(dur, vol, filterType, freqStart, freqEnd, delay = 0) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = filterType;
    filt.frequency.setValueAtTime(Math.max(20, freqStart), t0);
    filt.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + dur);
    filt.Q.value = 1.1;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filt);
    filt.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }

  // Golden pinecone picked up: bright two-note chirp.
  collect() {
    this._tone(880, 1320, 0.12, 'sine', 0.22);
    this._tone(1320, 1760, 0.14, 'sine', 0.16, 0.07);
  }

  // Rare star crystal: sparkly arpeggio.
  star() {
    this._tone(1046, 1046, 0.1, 'triangle', 0.2);
    this._tone(1318, 1318, 0.1, 'triangle', 0.2, 0.08);
    this._tone(1568, 2093, 0.18, 'triangle', 0.2, 0.16);
  }

  // Jump off a ramp: rising whoosh — sine rise plus a bandpass
  // noise swell sweeping up. Rises (never falls), unlike ice.
  jump() {
    this._tone(300, 720, 0.22, 'sine', 0.2);
    this._noise(0.22, 0.1, 'bandpass', 500, 2400);
  }

  // Crash: low thud plus noise-ish buzz, now with a real lowpass
  // noise impact under it. The lowest, roughest event in the set.
  crash() {
    this._tone(180, 55, 0.3, 'sawtooth', 0.28);
    this._tone(90, 40, 0.35, 'square', 0.14, 0.02);
    this._noise(0.3, 0.3, 'lowpass', 900, 120);
  }

  // Ice patch: slippery shimmer — two detuned HIGH sines gliding
  // DOWN (1900→750, 2300→900) over a bright bandpass noise
  // shimmer. The only event that is high AND falling; jump rises
  // from low, wave climbs in steps, crash thuds low.
  ice() {
    this._tone(1900, 750, 0.38, 'sine', 0.12);
    this._tone(2300, 900, 0.38, 'sine', 0.08, 0.03);
    this._noise(0.38, 0.07, 'bandpass', 2800, 3200);
  }

  // Wave up: cheerful little climb.
  wave() {
    this._tone(523, 523, 0.1, 'triangle', 0.18);
    this._tone(659, 659, 0.1, 'triangle', 0.18, 0.09);
    this._tone(784, 784, 0.16, 'triangle', 0.18, 0.18);
  }

  // Near miss: quick tick — a single very short high blip plus a
  // highpass noise tick. One note only (collect plays two), and far
  // shorter than any other event (0.07 s).
  nearMiss() {
    this._tone(1500, 1900, 0.07, 'sine', 0.12);
    this._noise(0.05, 0.08, 'highpass', 3000, 3000);
  }

  // Game over: descending notes.
  gameOver() {
    this._tone(392, 392, 0.18, 'triangle', 0.2);
    this._tone(330, 330, 0.18, 'triangle', 0.2, 0.18);
    this._tone(262, 196, 0.4, 'triangle', 0.22, 0.36);
  }

  // UI click.
  click() {
    this._tone(660, 660, 0.06, 'sine', 0.14);
  }
}
