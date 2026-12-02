// player.js — Powder Run rider: free-form steering, jumping, collisions,
// lives and invulnerability.
//
// FREE TO SLIDE ANYWHERE: the rider steers continuously across the whole
// slope width (x from -13 to +13). There are no lanes, no snapping, no
// lane-switching — hold a direction and the sled glides there.

import { SLOPE_HALF_WIDTH, groundY } from './world.js';

export const MAX_X = SLOPE_HALF_WIDTH - 1;
export const GRAVITY = 26;
export const JUMP_VELOCITY = 10.5;

const OBSTACLE_RADIUS = {
  tree: 0.95,
  boulder: 1.15,
  log: 1.05,
  snowman: 0.95,
};

const OBSTACLE_LABEL = {
  tree: 'pine tree',
  boulder: 'boulder',
  log: 'fallen log',
  snowman: 'snowman',
};

export class Player {
  constructor() {
    this.reset();
  }

  reset() {
    this.x = 0;
    this.y = 0; // height above the snow (jump)
    this.vy = 0;
    this.grounded = true;
    this.lives = 3;
    this.invuln = 0; // seconds of post-crash invulnerability
    this.slippery = 0; // seconds of ice-patch loose steering
    this.airTime = 0; // seconds spent airborne from a ramp
    this.wasAirborne = false;
    this.steer = 0; // -1 .. 1 smoothed steering input
    this.recovery = 0; // seconds of post-landing heaviness (steering
    // answers slower while the rider settles back onto the snow)
    this.dead = false;
  }

  get groundYNow() {
    return groundY(0);
  }

  // input: { left, right, jump } — booleans from keys / mouse.
  // events: callback object { onCollect, onStar, onCrash, onNearMiss,
  //   onAirtime, onIce } called by main.js to update score/HUD/audio.
  update(dt, input, world, events) {
    if (this.dead) return;

    // --- steering: free-form, continuous, no lanes ---
    // Responsive turn-in, smooth release: the sled answers a new
    // direction quickly (rate 14) but eases back toward centre (rate 7)
    // instead of snapping straight, so carving feels weighted rather
    // than twitchy. Ice stays loose (3.2 in / 2.2 out). Top lateral
    // speed is unchanged (17 m/s, 10 on ice) — only the response curve
    // changed. Landing recovery briefly dulls the response further.
    const target = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const engaging = target !== 0 && Math.abs(target) > Math.abs(this.steer);
    let steerRate = this.slippery > 0 ? (engaging ? 3.2 : 2.2) : (engaging ? 14 : 7);
    if (this.recovery > 0) steerRate *= 0.55;
    this.steer += (target - this.steer) * Math.min(1, steerRate * dt);
    const steerSpeed = this.slippery > 0 ? 10 : 17;
    this.x += this.steer * steerSpeed * dt;
    if (this.x > MAX_X) this.x = MAX_X;
    if (this.x < -MAX_X) this.x = -MAX_X;
    if (this.recovery > 0) this.recovery -= dt;

    // --- jumping ---
    if (input.jump && this.grounded) {
      this.vy = JUMP_VELOCITY;
      this.grounded = false;
      this.airTime = 0;
      this.wasAirborne = true;
      if (events.onJump) events.onJump();
    }

    // --- vertical physics ---
    if (!this.grounded) {
      this.vy -= GRAVITY * dt;
      this.y += this.vy * dt;
      this.airTime += dt;
      if (this.y <= 0) {
        this.y = 0;
        this.vy = 0;
        this.grounded = true;
        // Airtime bonus pays for risk: long ramp jumps earn points.
        if (this.wasAirborne && this.airTime > 0.45) {
          const bonus = Math.round(this.airTime * 10);
          if (events.onAirtime) events.onAirtime(bonus, this.airTime);
        }
        // Landing has weight: a brief recovery window where steering
        // answers slower, so a big jump feels settled, not instant.
        // (render.js already squashes the rider + sprays powder here.)
        if (this.wasAirborne) this.recovery = 0.28;
        this.wasAirborne = false;
        this.airTime = 0;
      }
    }

    if (this.invuln > 0) this.invuln -= dt;
    if (this.slippery > 0) this.slippery -= dt;

    // --- interactions with world entities ---
    // Scoring-integrity fix (B5 §7): stop processing entities the moment
    // a fatal crash sets this.dead — otherwise a pinecone / near-miss
    // later in this same loop would add points after onGameOver had
    // already snapshotted the final score.
    for (const e of world.entities) {
      if (this.dead) break;
      if (e.z > 3.5 || e.z < -3.5) continue; // only things at the rider
      const dx = e.x - this.x;
      const adx = Math.abs(dx);

      if (e.type === 'pinecone' && !e.collected) {
        if (adx < 1.3 && this.y < 2.2) {
          e.collected = true;
          if (events.onCollect) events.onCollect(e, 10);
        }
      } else if (e.type === 'star' && !e.collected) {
        if (adx < 1.4 && this.y < 2.4) {
          e.collected = true;
          if (events.onStar) events.onStar(e, 50);
        }
      } else if (e.type === 'ramp' && this.grounded) {
        if (adx < 1.8) {
          // Launch! Bigger than a normal jump (vy 15: ~1.15 s airtime).
          this.vy = 15;
          this.grounded = false;
          this.airTime = 0;
          this.wasAirborne = true;
          if (events.onRamp) events.onRamp(e);
        }
      } else if (e.type === 'gap' && this.grounded) {
        const halfW = e.scale + 0.5;
        if (adx < halfW) {
          this._crash('Fell into a snow gap!', world, events, e);
          e.hit = true;
        }
      } else if (e.type === 'ice' && this.grounded) {
        if (adx < e.scale * 1.6) {
          if (this.slippery <= 0 && events.onIce) events.onIce(e);
          this.slippery = 0.9;
        }
      } else if (OBSTACLE_RADIUS[e.type] && !e.hit) {
        const rad = OBSTACLE_RADIUS[e.type] * e.scale;
        // Logs are wide: they block a horizontal span, not a point.
        const hitX = e.type === 'log' ? adx < rad + 1.1 : adx < rad + 0.55;
        if (hitX && this.y < 1.1) {
          e.hit = true;
          this._crash('Hit a ' + OBSTACLE_LABEL[e.type] + '!', world, events, e);
        } else if (!e.nearMissed && this.y < 1.6 && adx < rad + 1.9 && adx >= rad + 0.55) {
          // Brushed past it: near-miss bonus, pays for risk.
          e.nearMissed = true;
          if (events.onNearMiss) events.onNearMiss(e, 5);
        }
      }
    }
  }

  _crash(reason, world, events, entity) {
    if (this.invuln > 0 || this.dead) return;
    this.lives -= 1;
    this.invuln = 2.0; // brief mercy window, rider blinks
    this.steer = 0;
    if (events.onCrash) events.onCrash(reason, this.lives, entity);
    if (this.lives <= 0) {
      this.dead = true;
      // CHECKPOINT 2 REWORK fix: a fatal crash left invuln at 2.0 s,
      // but update() early-returns once dead, so invuln never decayed
      // and the rider blinked forever on the game-over screen. Clear
      // it here (render.js also guards the blink on !dead).
      this.invuln = 0;
      if (events.onGameOver) events.onGameOver();
    }
  }
}
