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

  // Jump off a ramp: rising whoosh.
  jump() {
    this._tone(300, 720, 0.22, 'sine', 0.2);
  }

  // Crash: low thud plus noise-ish buzz.
  crash() {
    this._tone(180, 55, 0.3, 'sawtooth', 0.28);
    this._tone(90, 40, 0.35, 'square', 0.14, 0.02);
  }

  // Wave up: cheerful little climb.
  wave() {
    this._tone(523, 523, 0.1, 'triangle', 0.18);
    this._tone(659, 659, 0.1, 'triangle', 0.18, 0.09);
    this._tone(784, 784, 0.16, 'triangle', 0.18, 0.18);
  }

  // Near miss: quick tick.
  nearMiss() {
    this._tone(1500, 1900, 0.07, 'sine', 0.12);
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
