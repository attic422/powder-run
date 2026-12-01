// world.js — Powder Run slope, spawning, speed ramp and wave counter.
//
// The rider stays near z = 0 while the mountain scrolls toward the camera:
// entities spawn far down the slope (z = -150) and move toward +z as the
// rider's distance grows. The slope rises into the distance (golden-hour
// mountain), so ground height is a function of z.
//
// Spawning is pattern-based and always leaves a survivable gap: obstacle
// rows never block the whole width, ramps and collectible lines are placed
// where the rider can reach them, and the rare star crystal sits in the
// riskier spots (close to obstacles) so it pays for risk.

// Seeded RNG (mulberry32) so ?shot=&seed= runs are reproducible.
export function makeRng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const SLOPE_TILT = 0.1; // radians; ground rises toward -z
export const SLOPE_HALF_WIDTH = 14; // playable half-width in metres
export const SPAWN_Z = -150;
export const DESPAWN_Z = 14;

export function groundY(z) {
  return -z * Math.tan(SLOPE_TILT);
}

let nextId = 1;

export class World {
  constructor(seed = 12345) {
    this.rng = makeRng(seed);
    this.seed = seed;
    this.entities = [];
    this.distance = 0; // metres travelled
    this.speed = 10; // m/s, starts slow and easy
    this.wave = 1; // wave = distance stage, +1 every 500 m
    this.nextRowAt = 40; // distance at which the next spawn row appears
    this.spawnedRows = 0;
    this.lastCorridorX = 0; // centre of the free corridor of the last
    // obstacle/gap row — chained so a safe path always runs down the slope
    this.stats = { pinecones: 0, stars: 0, obstacles: 0, ramps: 0, gaps: 0 };
  }

  reset(seed) {
    if (seed !== undefined) {
      this.seed = seed;
      this.rng = makeRng(seed);
    }
    this.entities = [];
    this.distance = 0;
    this.speed = 10;
    this.wave = 1;
    this.nextRowAt = 40;
    this.spawnedRows = 0;
    this.lastCorridorX = 0;
    this.stats = { pinecones: 0, stars: 0, obstacles: 0, ramps: 0, gaps: 0 };
  }

  // Speed starts slow (10 m/s) and grows gently with distance.
  currentSpeed() {
    return Math.min(10 + this.distance * 0.012, 32);
  }

  update(dt) {
    this.speed = this.currentSpeed();
    const dz = this.speed * dt;
    this.distance += dz;
    const newWave = Math.floor(this.distance / 500) + 1;
    let waveUp = false;
    if (newWave !== this.wave) {
      this.wave = newWave;
      waveUp = true;
    }
    // Move everything toward the rider.
    for (const e of this.entities) e.z += dz;
    // Drop what passed behind the camera.
    this.entities = this.entities.filter((e) => e.z < DESPAWN_Z);
    // Spawn rows as the rider covers ground.
    while (this.distance + 150 >= this.nextRowAt) {
      this._spawnRow(this.nextRowAt);
      this.nextRowAt += 13 + this.rng() * 6;
    }
    return { waveUp, dz };
  }

  // One spawn row at a given distance. Always leaves a free corridor.
  _spawnRow(dist) {
    const r = this.rng;
    const z = SPAWN_Z;
    const difficulty = Math.min(1, this.distance / 2400); // 0 early, 1 late
    this.spawnedRows += 1;

    // Decorative pines off the sides of the slope (no collision).
    if (r() < 0.85) {
      const side = r() < 0.5 ? -1 : 1;
      this._add('decoTree', side * (17 + r() * 12), z - r() * 8, 0.8 + r() * 0.9);
    }
    if (r() < 0.5) {
      const side = r() < 0.5 ? -1 : 1;
      this._add('decoTree', side * (16 + r() * 10), z - 4 - r() * 8, 0.7 + r() * 0.8);
    }
    // Drifting snow mounds on the ground for speed feel.
    if (r() < 0.6) {
      this._add('mound', (r() * 2 - 1) * 12, z - r() * 6, 0.6 + r() * 0.8);
    }

    const roll = r();
    if (roll < 0.16) {
      // Ramp row: a launch ramp on the safe path, sometimes with a
      // pinecone arc over it.
      const x = Math.max(-11, Math.min(11, this.lastCorridorX + (r() * 2 - 1) * 2));
      this._add('ramp', x, z, 1);
      this.stats.ramps += 1;
      if (r() < 0.7) {
        for (let i = 0; i < 3; i++) this._add('pinecone', x, z - 3 - i * 2.2, 1);
      }
    } else if (roll < 0.26) {
      // Gap row: a hole in the snow to jump. scale = half-width, 2-3.5 m.
      // The gap sits on the chained safe path (jump it, or slip around
      // it inside the corridor) so it never walls the rider off.
      const x = Math.max(-10, Math.min(10, this.lastCorridorX + (r() * 2 - 1) * 3));
      this.lastCorridorX = x;
      const w = 2 + r() * 1.5;
      this._add('gap', x, z, w);
      this.stats.gaps += 1;
      if (r() < 0.6) {
        for (let i = 0; i < 3; i++) this._add('pinecone', x, z - 2 - i * 2, 1);
      }
    } else if (roll < 0.48) {
      // Collectible line: a friendly arc of pinecones, no obstacles.
      const x0 = (r() * 2 - 1) * 10;
      const n = 4 + Math.floor(r() * 3);
      for (let i = 0; i < n; i++) {
        this._add('pinecone', x0 + Math.sin(i * 0.9) * 2.5, z - i * 2.4, 1);
      }
      // Rare star crystal, off to one side, near the edge (riskier).
      if (r() < 0.35) {
        this._add('star', (r() < 0.5 ? -1 : 1) * (9 + r() * 3), z - 4 - r() * 6, 1);
        this.stats.stars += 1;
      }
    } else {
      // Obstacle row: 1-3 obstacles, always leaving a corridor >= 5 m wide.
      // The corridor chains from the previous row's corridor (centres at
      // most 5 m apart) so a survivable path always runs down the slope —
      // rows can never combine into a wall.
      const count = 1 + Math.floor(r() * (difficulty > 0.5 ? 3 : 2));
      const corridorX = Math.max(-9, Math.min(9, this.lastCorridorX + (r() * 2 - 1) * 5));
      this.lastCorridorX = corridorX;
      const corridorHalf = 2.6;
      const kinds = ['tree', 'boulder', 'log', 'snowman'];
      let placed = 0;
      let guard = 0;
      while (placed < count && guard < 12) {
        guard += 1;
        const x = (r() * 2 - 1) * 12.5;
        if (Math.abs(x - corridorX) < corridorHalf + 1.2) continue; // keep corridor
        const kind = kinds[Math.floor(r() * kinds.length)];
        this._add(kind, x, z - r() * 4, 0.85 + r() * 0.45);
        placed += 1;
        this.stats.obstacles += 1;
      }
      // A pinecone or two just past the obstacles as a reward for threading it.
      if (r() < 0.55) {
        this._add('pinecone', corridorX + (r() * 2 - 1), z - 6, 1);
      }
      // Star crystal tucked close beside an obstacle: risk pays +50.
      if (r() < 0.22) {
        const ox = Math.max(-12, Math.min(12, corridorX + (r() < 0.5 ? -1 : 1) * 4.5));
        this._add('star', ox, z - 2 - r() * 3, 1);
        this.stats.stars += 1;
      }
      // Ice patch: slippery, not a crash — it just makes steering loose.
      if (r() < 0.25) {
        this._add('ice', (r() * 2 - 1) * 10, z - 8 - r() * 6, 1.2 + r() * 0.8);
      }
    }
  }

  _add(type, x, z, scale) {
    const e = {
      id: nextId++,
      type,
      x,
      z,
      scale,
      y: groundY(z),
      hit: false, // crashed into already
      collected: false,
      nearMissed: false,
      mesh: null,
    };
    this.entities.push(e);
    return e;
  }
}
