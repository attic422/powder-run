// shots.js — ?shot=start|play|jump|end&seed= staging for screenshots.
//
// Each shot mode drives the game with a simple autopilot (steer toward
// collectibles, away from obstacles, jump at ramps) and sets
// window.__shotReady = true once the scene is settled and ready to capture.
// The autopilot actually plays, so play/jump shots show a live game with a
// real score, lives and wave on the HUD. The end shot deliberately steers
// into obstacles until the game is over.

export function parseShotParams() {
  const q = new URLSearchParams(window.location.search);
  return {
    shot: q.get('shot') || null,
    seed: parseInt(q.get('seed') || '20261202', 10),
  };
}

// Autopilot: returns { left, right, jump } for this frame.
// Picks the safest steering target by scoring candidate x positions
// against every obstacle ahead (so dodging one pine never steers into
// another), biased toward nearby pinecones and star crystals.
function autopilot(game, mode) {
  const { player, world } = game;
  const input = { left: false, right: false, jump: false };
  // Look ahead 45 m AND include things already alongside the rider
  // (z up to +4): the collision window is z ±3.5, so an obstacle beside
  // the sled can still hit it — the autopilot must not steer into one
  // while chasing a star crystal just behind the obstacle row.
  const ahead = world.entities
    .filter((e) => e.z < 4 && e.z > -60)
    .sort((a, b) => b.z - a.z); // nearest first (largest z = closest)

  if (mode === 'end') {
    // Steer INTO the nearest obstacle on purpose.
    const obs = ahead.find((e) => ['tree', 'boulder', 'log', 'snowman', 'gap'].includes(e.type));
    if (obs) {
      if (obs.x > player.x + 0.4) input.right = true;
      else if (obs.x < player.x - 0.4) input.left = true;
    }
    return input;
  }

  let bestX = player.x;
  let bestScore = -Infinity;
  for (let cx = -12; cx <= 12; cx += 2) {
    let score = 0;
    for (const e of ahead) {
      const d = Math.abs(e.x - cx);
      const near = Math.max(0, 1 - (-e.z) / 60); // closer entities matter more
      if (['tree', 'boulder', 'log', 'snowman'].includes(e.type)) {
        // Avoidance width matches the real collision radius in player.js
        // (base radius x scale + 0.55), plus the log's extra span.
        const base = { tree: 0.95, boulder: 1.15, log: 1.05, snowman: 0.95 }[e.type] * e.scale + 0.55;
        const w = e.type === 'log' ? base + 1.1 : base;
        // Keep a generous margin: the rider crosses the slope at finite
        // lateral speed, so plan the dodge early and stay well clear.
        if (d < w + 1.6) score -= (w + 1.6 - d) * (3 + near * 2);
        else if (d < w + 2.6) score -= 0.4;
      } else if (e.type === 'gap') {
        // Gaps are deadly when grounded: avoid them hard, jump only as a
        // last resort when already lined up over one.
        if (d < e.scale + 1.5) score -= (e.scale + 1.5 - d) * (3 + near * 2);
      } else if (e.type === 'pinecone' || e.type === 'star') {
        if (d < 1.5) score += e.type === 'star' ? 0.8 : 0.35;
      } else if (e.type === 'ramp' && mode === 'jump') {
        // Jump shot: line up on ramps to catch the launch.
        if (d < 2) score += 1.5;
      }
    }
    score -= Math.abs(cx - player.x) * 0.05; // prefer small course changes
    if (score > bestScore) {
      bestScore = score;
      bestX = cx;
    }
  }
  if (bestX > player.x + 0.3) input.right = true;
  else if (bestX < player.x - 0.3) input.left = true;
  input._bestX = bestX;

  // Jump over a gap only when it is right at the sled: jumping too early
  // lands the rider inside the gap (airtime covers ~9 m, the danger
  // window is 7 m wide). Ramps launch the rider on their own in
  // player.js, so the autopilot never jumps for a ramp — it would sail
  // straight over the launch.
  const gap = ahead.find((e) => e.type === 'gap' && e.z > -6 && e.z < -0.5);
  if (gap && player.grounded && Math.abs(gap.x - player.x) < gap.scale + 1.5) input.jump = true;

  return input;
}

export function setupShots(game) {
  const { shot, seed } = parseShotParams();
  if (!shot) return null;

  const api = {
    shot,
    seed,
    active: true,
    debug: { bestX: 0, px: 0 },
    // Filled in each frame by main.js: game.autopilotInput = api.input()
    input() {
      if (!game.started) return { left: false, right: false, jump: false };
      const out = autopilot(game, shot);
      api.debug.bestX = out._bestX;
      api.debug.px = game.player.x;
      return out;
    },
  };

  const settle = () => {
    window.__shotReady = true;
  };

  if (shot === 'start') {
    // Title screen: just let a few frames render, then ready.
    setTimeout(settle, 1200);
  } else if (shot === 'play') {
    // Start the game and let the autopilot play until there is a real
    // score and some distance on the HUD.
    game.startGame(seed);
    const check = setInterval(() => {
      if (game.player.dead) {
        clearInterval(check);
        game.startGame(seed);
        return;
      }
      if (game.score >= 20 && game.world.distance > 150) {
        clearInterval(check);
        setTimeout(settle, 350);
      }
    }, 200);
    // Safety: never wait forever.
    setTimeout(() => { clearInterval(check); settle(); }, 25000);
  } else if (shot === 'jump') {
    game.startGame(seed);
    let launched = false;
    const check = setInterval(() => {
      // Fire the moment the rider is high in the air — no extra delay,
      // so the capturer still has most of the ~1.2 s airtime left.
      if (!launched && !game.player.grounded && game.player.y > 1.5) {
        launched = true;
        clearInterval(check);
        settle();
      }
      if (game.player.dead) {
        clearInterval(check);
        game.startGame(seed);
      }
    }, 50);
    setTimeout(() => { clearInterval(check); settle(); }, 30000);
  } else if (shot === 'end') {
    // Autopilot crashes on purpose until lives run out.
    game.startGame(seed);
    const check = setInterval(() => {
      if (game.state === 'gameover') {
        clearInterval(check);
        setTimeout(settle, 600);
      }
    }, 200);
    setTimeout(() => { clearInterval(check); settle(); }, 60000);
  }

  return api;
}
