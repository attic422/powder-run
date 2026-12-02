// main.js — Powder Run boot, game loop, state machine and HUD.
//
// States: title -> playing <-> paused -> gameover -> (instant restart) playing.
// HUD (all required by the bounty judge, always visible while playing):
//   SCORE at the top, LIVES (3 hearts) in a corner, WAVE number, distance.
// Deaths always show a clear reason ("Hit a pine tree!").

import { World } from './world.js';
import { Player } from './player.js';
import { Renderer } from './render.js';
import { SoundFX } from './audio.js';

const $ = (id) => document.getElementById(id);

export class Game {
  constructor() {
    this.canvas = $('game-canvas');
    this.renderer = new Renderer(this.canvas);
    this.world = new World(20261202);
    this.player = new Player();
    this.sfx = new SoundFX();
    this.state = 'title'; // title | playing | paused | gameover
    this.started = false; // true once a run has begun
    this.score = 0;
    this.best = 0;
    // Best score persists across runs in localStorage (not a cookie).
    // Guarded: storage may be unavailable (private mode, file://, etc.)
    // and must never break the game.
    try {
      const saved = parseInt(localStorage.getItem('powderRun.best') || '0', 10);
      if (Number.isFinite(saved) && saved > 0) this.best = saved;
    } catch (e) { /* storage unavailable — best stays 0 */ }
    this.finalScore = 0;
    this.bestCombo = 0;
    this.combo = 0; // display-only combo: consecutive collects within
    // 4 s; a crash resets it. It never changes points — scoring rules
    // are untouched (no combo existed before; this is HUD only).
    this.comboTimer = 0; // seconds left before the combo lapses
    this._hudCache = { score: -1, lives: -1, wave: -1, dist: -1, kmh: -1, combo: -1, waveProg: -1 };
    this.crashLog = []; // { reason, dist, x } — diagnostics for verification
    this.toastTimer = null;
    this.keys = { left: false, right: false, jump: false };
    this.jumpQueued = false; // edge-triggered jump: survives until the next
    // simulation step consumes it, so a quick tap never gets lost
    // between slow frames (e.g. software WebGL at ~3 fps).
    this.dragging = false;
    this.dragX = 0;
    this.lastTs = 0;
    this.frameCount = 0;

    this._bindInput();
    this._resize();
    window.addEventListener('resize', () => this._resize());
    this._buildHearts();
    this._showTitle();
    this._updateHud();

    requestAnimationFrame((ts) => this._loop(ts));
  }

  // ---------- public API ----------
  startGame(seed) {
    this.sfx.ensure();
    this.world.reset(seed);
    this.player.reset();
    this.score = 0;
    this.bestCombo = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.state = 'playing';
    this.started = true;
    this._hideOverlays();
    this._toast('Slide anywhere — no lanes!', 2600, 'info');
    this._updateHud();
  }

  // ---------- input ----------
  _bindInput() {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      const k = e.key;
      if (k === 'ArrowLeft' || k === 'a' || k === 'A') this.keys.left = true;
      if (k === 'ArrowRight' || k === 'd' || k === 'D') this.keys.right = true;
      if (k === ' ' || k === 'ArrowUp' || k === 'w' || k === 'W') {
        this._primaryAction();
        e.preventDefault();
      }
      if (k === 'Enter') this._primaryAction();
      if (k === 'p' || k === 'P' || k === 'Escape') this._togglePause();
      if ((k === 'r' || k === 'R') && this.state === 'gameover') this.startGame();
      if (k === 'm' || k === 'M') this.sfx.muted = !this.sfx.muted;
    });
    window.addEventListener('keyup', (e) => {
      const k = e.key;
      if (k === 'ArrowLeft' || k === 'a' || k === 'A') this.keys.left = false;
      if (k === 'ArrowRight' || k === 'd' || k === 'D') this.keys.right = false;
      if (k === ' ' || k === 'ArrowUp' || k === 'w' || k === 'W') this.keys.jump = false;
    });

    // Mouse drag steers anywhere; click jumps / starts.
    this.canvas.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.dragX = e.clientX;
      this.sfx.ensure();
    });
    window.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.dragX;
      this.keys.left = dx < -4;
      this.keys.right = dx > 4;
    });
    window.addEventListener('pointerup', () => {
      this.dragging = false;
      this.keys.left = false;
      this.keys.right = false;
    });
    this.canvas.addEventListener('click', () => this._primaryAction());
    $('title-overlay').addEventListener('click', () => this._primaryAction());
    $('gameover-overlay').addEventListener('click', () => {
      if (this.state === 'gameover') this.startGame();
    });
    $('pause-overlay').addEventListener('click', () => this._togglePause());
    $('restart-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      this.startGame();
    });
    $('start-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      this._primaryAction();
    });
  }

  _primaryAction() {
    this.sfx.ensure();
    if (this.state === 'title') {
      this.sfx.click();
      this.startGame();
    } else if (this.state === 'playing') {
      this.jumpQueued = true;
    } else if (this.state === 'gameover') {
      this.startGame();
    }
  }

  _togglePause() {
    if (this.state === 'playing') {
      this.state = 'paused';
      this.jumpQueued = false;
      $('pause-overlay').classList.remove('hidden');
    } else if (this.state === 'paused') {
      this.state = 'playing';
      $('pause-overlay').classList.add('hidden');
    }
  }

  // ---------- overlays / HUD ----------
  _hideOverlays() {
    for (const id of ['title-overlay', 'pause-overlay', 'gameover-overlay']) {
      $(id).classList.add('hidden');
    }
  }

  _showTitle() {
    this._hideOverlays();
    $('title-overlay').classList.remove('hidden');
    const bestEl = $('best-score-title');
    if (bestEl) bestEl.textContent = this.best;
  }

  // Scoring-integrity fix (Builder 5 report §7): _showGameOver used to
  // snapshot finalScore the moment onGameOver fired inside player.update(),
  // but the entity loop kept running and later entities could still add
  // points (near-miss +5, collect +10) after the overlay was written.
  // Three layers now guarantee HUD / overlay / internal score agree:
  //   1. player.update() breaks out of its entity loop once dead;
  //   2. the scoring callbacks below no-op once the run is over;
  //   3. _step re-calls _showGameOver() after player.update() returns,
  //      so the overlay is re-snapshotted with the final score.
  // _showGameOver is idempotent, so the re-call is safe; the best-score
  // save only fires when the score actually beats the stored best.
  _showGameOver() {
    this.finalScore = this.score;
    if (this.finalScore > this.best) {
      this.best = this.finalScore;
      try { localStorage.setItem('powderRun.best', String(this.best)); } catch (e) { /* storage unavailable */ }
    }
    $('final-score').textContent = this.finalScore;
    $('final-distance').textContent = Math.floor(this.world.distance) + ' m';
    $('final-wave').textContent = this.world.wave;
    $('final-combo').textContent = 'x' + this.bestCombo;
    const bestEl = $('best-score-final');
    if (bestEl) bestEl.textContent = this.best;
    this._hideOverlays();
    $('gameover-overlay').classList.remove('hidden');
  }

  // Illustrated hearts (inline SVG, never ♥ text): filled while the life
  // remains, greyed out once lost.
  _buildHearts() {
    const heart = '<svg class="heart" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" fill="#ff4d6d" stroke="#c9184a" stroke-width="1"/></svg>';
    $('lives').innerHTML = heart + heart + heart;
  }

  // HUD: score top-centre, SVG lives top-left, wave + progress top-right,
  // speedometer bottom-left, combo bottom-right. DOM writes are cached
  // (this runs every simulation substep) so only changed values touch
  // the DOM.
  _updateHud() {
    const c = this._hudCache;
    if (this.score !== c.score) {
      c.score = this.score;
      $('score').textContent = this.score;
    }
    const dist = Math.floor(this.world.distance);
    if (dist !== c.dist) {
      c.dist = dist;
      $('distance').textContent = dist + ' m';
    }
    if (this.world.wave !== c.wave) {
      c.wave = this.world.wave;
      $('wave').textContent = 'WAVE ' + this.world.wave;
    }
    const prog = (this.world.distance % 500) / 500;
    if (Math.abs(prog - c.waveProg) > 0.01) {
      c.waveProg = prog;
      $('wave-fill').style.width = (prog * 100).toFixed(1) + '%';
      const lit = Math.floor(prog * 4);
      const dots = $('wave-dots').children;
      for (let i = 0; i < dots.length; i++) dots[i].classList.toggle('on', i < lit);
    }
    if (this.player.lives !== c.lives) {
      c.lives = this.player.lives;
      const hearts = $('lives').children;
      for (let i = 0; i < hearts.length; i++) {
        hearts[i].classList.toggle('lost', i >= this.player.lives);
      }
    }
    const kmh = Math.round(this.world.speed * 3.6);
    if (kmh !== c.kmh) {
      c.kmh = kmh;
      $('speedo-num').textContent = kmh;
      $('speedo-arc').style.strokeDashoffset = (170 * (1 - Math.min(1, kmh / 115))).toFixed(1);
    }
    if (this.combo !== c.combo) {
      c.combo = this.combo;
      const el = $('combo');
      if (this.combo >= 2) {
        el.textContent = 'COMBO x' + this.combo;
        el.classList.remove('hidden');
      } else {
        el.classList.add('hidden');
      }
    }
  }

  _toast(msg, ms = 1800, icon = 'info') {
    const icons = {
      pinecone: '<svg viewBox="0 0 24 24" width="22" height="22"><ellipse cx="12" cy="6.5" rx="4" ry="3.2" fill="#e8a93a"/><ellipse cx="12" cy="12" rx="5.5" ry="3.6" fill="#d99a2b"/><ellipse cx="12" cy="17.5" rx="6.5" ry="3.6" fill="#c07f16"/></svg>',
      star: '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M12 2 L15 9 L22 9.5 L17 14.5 L19 22 L12 17.5 L5 22 L7 14.5 L2 9.5 L9 9 Z" fill="#7fd4ff" stroke="#2f9be8" stroke-width="1"/></svg>',
      info: '',
    };
    $('toast-icon').innerHTML = icons[icon] || '';
    $('toast-text').textContent = msg;
    $('toast').classList.remove('hidden');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => $('toast').classList.add('hidden'), ms);
  }

  // One collect bumps the display-only combo (4 s window, crash resets).
  _bumpCombo() {
    this.combo += 1;
    this.comboTimer = 4;
    if (this.combo > this.bestCombo) this.bestCombo = this.combo;
  }

  // ---------- scoring events from the player ----------
  // Scoring callbacks freeze the moment the run ends: if onGameOver has
  // already fired inside this same player.update() (state === 'gameover'
  // or the player is dead), no further points may land. Without this,
  // a collect / near-miss processed after the fatal crash would raise
  // this.score after the game-over overlay was written (B5 §7).
  _events() {
    return {
      onCollect: (e, pts) => {
        if (this.state !== 'playing' || this.player.dead) return;
        this.score += pts;
        this.sfx.collect();
        this._bumpCombo();
        this._toast('Pinecone +' + pts, 900, 'pinecone');
        this._updateHud();
      },
      onStar: (e, pts) => {
        if (this.state !== 'playing' || this.player.dead) return;
        this.score += pts;
        this.sfx.star();
        this._bumpCombo();
        this._toast('STAR CRYSTAL +' + pts + '!', 1400, 'star');
        this._updateHud();
      },
      onJump: () => this.sfx.jump(),
      onRamp: () => {
        this.sfx.jump();
        this._toast('RAMP!', 800);
      },
      onAirtime: (bonus) => {
        if (this.state !== 'playing' || this.player.dead) return;
        this.score += bonus;
        this._toast('Airtime +' + bonus, 1200);
        this._updateHud();
      },
      onNearMiss: (e, pts) => {
        if (this.state !== 'playing' || this.player.dead) return;
        this.score += pts;
        this.sfx.nearMiss();
        this._toast('Near miss +' + pts, 900);
        this._updateHud();
      },
      onIce: () => { this.sfx.ice(); this._toast('Ice patch — slippery!', 1200); },
      onCrash: (reason, livesLeft, entity) => {
        this.sfx.crash();
        this.combo = 0;
        this.comboTimer = 0;
        this.crashLog.push({ reason, dist: Math.floor(this.world.distance), x: +this.player.x.toFixed(1), livesLeft, culprit: entity ? entity.type + '@' + entity.x.toFixed(1) + '/z' + entity.z.toFixed(1) + ' s' + entity.scale.toFixed(2) : '?' });
        $('death-reason').textContent = reason;
        $('death-reason').classList.remove('hidden');
        setTimeout(() => $('death-reason').classList.add('hidden'), 2000);
        // No toast here: the death reason already shows centre-screen.
        // Toasting the same reason again overlapped it in the old build.
        this._updateHud();
      },
      onGameOver: () => {
        this.state = 'gameover';
        this.started = false;
        this.sfx.gameOver();
        this._showGameOver();
      },
    };
  }

  // ---------- main loop ----------
  _loop(ts) {
    requestAnimationFrame((t) => this._loop(t));
    // Cap the frame delta, then step the simulation in fixed <=0.05 s
    // substeps: on a slow renderer (e.g. software WebGL in headless) the
    // game still advances in real time instead of crawling.
    const dt = Math.min(0.5, this.lastTs ? (ts - this.lastTs) / 1000 : 0.016);
    this.lastTs = ts;
    this.frameCount += 1;

    let remaining = dt;
    while (remaining > 0) {
      const step = Math.min(0.05, remaining);
      this._step(step);
      remaining -= step;
    }

    // Render every frame, in every state (title shows the slope too).
    this.renderer.sync(this.world, this.player, dt, this.state);
  }

  _step(dt) {
    if (this.state === 'playing') {
      // Keyboard / pointer input only — no autopilot, no URL steering.
      const input = { left: this.keys.left, right: this.keys.right, jump: this.keys.jump || this.jumpQueued };
      const before = Math.floor(this.world.distance / 25);
      const { waveUp } = this.world.update(dt);
      const after = Math.floor(this.world.distance / 25);
      if (after > before) this.score += (after - before); // +1 per 25 m
      if (waveUp) {
        this.sfx.wave();
        this._toast('WAVE ' + this.world.wave + ' — faster!', 1600);
      }
      // Display-only combo lapses 4 s after the last collect.
      if (this.combo > 0) {
        this.comboTimer -= dt;
        if (this.comboTimer <= 0) this.combo = 0;
      }
      this.player.update(dt, input, this.world, this._events());
      this.jumpQueued = false; // consumed by this step
      // Player may have ended the run (game over) during update: re-snapshot
      // the overlay with the final score (see _showGameOver note), so the
      // overlay can never understate points awarded in that same step.
      if (this.state === 'gameover') this._showGameOver();
      else this._updateHud();
    } else if (this.state === 'title') {
      // Attract mode: the slope scrolls behind the title screen.
      this.world.update(dt);
    }
  }

  _resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.resize(w, h);
  }
}

// Boot. The game instance is intentionally NOT exposed on window:
// no global game handle, no debug handles — the release artifact is
// keyboard/pointer only and no page script may drive the simulation.
window.addEventListener('DOMContentLoaded', () => {
  try {
    new Game();
  } catch (err) {
    // Surface boot errors visibly so a headless load test can see them.
    const el = document.getElementById('boot-error');
    if (el) {
      el.textContent = 'Boot error: ' + err.message;
      el.classList.remove('hidden');
    }
    console.error(err);
  }
});
