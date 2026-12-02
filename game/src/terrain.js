// terrain.js — Powder Run downhill terrain: a real heightfield the sled
// follows, layered mountain ranges, slope-edge cliffs and snowbanks.
//
// The sled, every entity and the camera all sample terrainHeight(x, z),
// the single source of truth for ground height. The ground mesh is built
// from that same function, so the mesh and the sled can never disagree.
// Base slope comes from world.js groundY(z); the rolling bumps on top of
// it are gentle in the middle corridor (so obstacles stay readable at
// speed) and grow toward the edges, where snowbanks rise into cliffs.

import * as THREE from 'three';
import { groundY } from './world.js';
import { makeSnowMaps } from './snow-texture.js';

// Smoothstep helper (0 at a, 1 at b, smooth in between).
function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// Deterministic pseudo-random from an integer seed (mulberry32).
export function seededRandom(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- deterministic 2D value noise / fbm (mountain detail) ----------
// Integer-hash value noise: deterministic per (x, y), no tables, no
// network. Used to carve ridges, gullies and a noisy snowline into the
// peaks, and to profile the far ridge walls.
function hash2(ix, iy) {
  let h = (Math.imul(ix | 0, 374761393) ^ Math.imul(iy | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise2(x, y) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi);
  const b = hash2(xi + 1, yi);
  const c = hash2(xi, yi + 1);
  const d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm2(x, y, oct = 3) {
  let sum = 0;
  let amp = 0.5;
  let fx = x;
  let fy = y;
  for (let i = 0; i < oct; i++) {
    sum += amp * vnoise2(fx, fy);
    fx = fx * 2.03 + 17.3;
    fy = fy * 2.03 + 9.1;
    amp *= 0.5;
  }
  return sum; // ~0..1
}

// Height of the snow at world position (x, z), in metres.
// Centre corridor: swells that stay readable at speed (the sled rides
// groundY(z) at z ~ 0, so rolls fade toward the rider and grow with
// distance ahead, where no gameplay entity sits close enough for a
// float/sink to show). Edges: bigger rolls plus lumpy snowbanks that
// climb toward the cliffs. Longitudinal swells give the downhill its
// valley-and-rise rhythm.
//
// BEIGE DIAGNOSIS (why the old snow read as sand, fixed here and in
// render.js): the heightfield was never the main cause — the old
// corridor rolls were small but present. The flat beige came from (1)
// a near-white texture with 0.12-alpha mottling (no contrast), (2)
// warm peach fog + warm peach sky gradient washing every distant
// surface, (3) warm sun + warm hemisphere with NO tone mapping, so
// white snow clipped straight to warm beige, and (4) a pale blue-grey
// vertex tint too weak to survive all that warmth. This file fixes
// (1) and (4) — real contrast in snow-texture.js, a deeper blue
// hollow tint — and render.js fixes (2) and (3) with a cool sky/fog
// and ACES tone mapping. The rolls below are also roughly doubled
// ahead of the rider so the terrain itself undulates visibly.
export function terrainHeight(x, z) {
  const base = groundY(z);
  const ax = Math.abs(x);
  const edge = smoothstep(2.5, 14, ax); // 0 in the corridor, 1 at the edge
  // Rolls fade toward the rider: the sled rides groundY(z) at z ~ 0,
  // so the snow there must stay within ~0.2 m of groundY or the sled
  // visibly sinks into / floats above the snow as it steers. The fade
  // is 0.2 at the rider and reaches full strength 25 m ahead, where
  // the rolls read as downhill undulation. (The first version of this
  // fade used smoothstep(-38, -10, z), which is 1.0 at z = 0 — no fade
  // at all — and let the rider-zone bump reach +1.24 m. Measured by
  // probe-terrain-b1.mjs; this version keeps it under ~0.3 m.)
  const ahead = 0.2 + 0.8 * smoothstep(6, 25, Math.max(0, -z));
  const roll =
    Math.sin(x * 0.11 + 1.3) * Math.sin(z * 0.045 + 0.6) * 0.8 +
    Math.sin(x * 0.23 + 4.0) * Math.sin(z * 0.11 + 2.2) * 0.45 +
    Math.sin(x * 0.05 + z * 0.028) * 0.6 +
    Math.sin(z * 0.021 + 0.8) * 0.45 +
    Math.sin(x * 0.42 + 2.1) * Math.sin(z * 0.16 + 0.9) * 0.22;
  // Snowbanks piling up beyond the playable slope, either side.
  // CAPPED low (7 m): the first version capped at 14 m and the banks
  // rose into steep smooth walls that hid the cliffs and trees behind
  // them, so the valley read as a bare gully. Lower, gentler banks let
  // the rock and forest show above the corridor edge.
  const bank = Math.min(7, Math.pow(Math.max(0, ax - 15), 2) * 0.03);
  // Lumpy snowbanks just outside the corridor: no gameplay entity sits
  // there (deco trees and the forest sample this same function, so they
  // stay planted), and the lumps break the smooth-bank wall silhouette.
  const bankLump = smoothstep(10, 20, ax) * Math.sin(x * 0.18 + z * 0.09 + 1.0) * 0.9;
  // A shallow valley line down the middle of the corridor, so the sled
  // settles into the run instead of perching on a ridge.
  const valley = -0.18 * Math.max(0, 1 - ax / 9) * (0.5 + 0.5 * Math.sin(z * 0.03 + 2.0));
  // Gentle banked curves: the whole corridor tilts a little with z, like
  // a real run winding down the mountain. Kept tiny (<= 0.22 m) so the
  // sled never feels tipped over.
  const banked = Math.sin(z * 0.018 + 1.1) * 0.22 * Math.max(0, 1 - ax / 14);
  return base + roll * (0.45 + 0.55 * edge) * ahead + bank + bankLump + valley + banked;
}

// ---- ground mesh -------------------------------------------------------

// Build the downhill snowfield: a dense heightfield mesh whose vertices
// are placed by terrainHeight, with per-vertex snow tinting — bright white
// on crests, cool blue in the hollows — so the rolls read at speed.
// Surface detail comes from snow-texture.js (colour + bump + roughness
// maps); the vertex tint is the large-scale shading underneath it.
export function buildGround(scene) {
  // 120 m wide (x ±60): wide enough to reach the cliffs, narrow
  // enough that the capped snowbanks never tower over the scene.
  // Segments are dense enough (~1.1 m x 1.5 m) to resolve the mogul
  // wavelengths in terrainHeight: a coarser mesh would smooth the
  // rolls away and leave trees (which sample the analytic function)
  // floating above or sunk into the rendered surface.
  const width = 120;
  const depth = 300;
  const segX = 110;
  const segZ = 200;
  const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colours = new Float32Array(pos.count * 3);
  const crest = new THREE.Color(0xffffff);
  const hollow = new THREE.Color(0x9fb8dd);
  const warm = new THREE.Color(0xffe9c4);
  const c = new THREE.Color();
  const heights = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i) - 140; // centre the field at z = -140
    const h = terrainHeight(x, z);
    heights[i] = h;
  }
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i) - 140;
    pos.setY(i, heights[i]);
    pos.setZ(i, z);
    // Tint by local bump height: crests catch the warm sun, hollows go blue.
    // Fixed scale (not normalized by the field's global extremes): the
    // snowbanks are metres high, so a global normalization squashed the
    // corridor's ±0.5 m rolls into one flat tint and the slope read as a
    // blank plane. The hollow colour is a deeper blue than the old
    // 0xcdd9ec — the old tint was too pale to survive the warm sun, so
    // shadowed snow washed out to beige with the lit snow. A bump of
    // -1.6 m is deep blue, +2.6 m is full white.
    const bump = heights[i] - groundY(z);
    const t = Math.min(1, Math.max(0, (bump + 1.6) / 4.2));
    c.copy(hollow).lerp(crest, t);
    if (x < -15) c.lerp(warm, 0.22); // sunlit side warms up (sun is at -x)
    colours[i * 3] = c.r;
    colours[i * 3 + 1] = c.g;
    colours[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  geo.computeVertexNormals();
  const snowMaps = makeSnowMaps();
  const material = new THREE.MeshStandardMaterial({
    map: snowMaps.map,
    bumpMap: snowMaps.bumpMap,
    bumpScale: 0.6,
    roughnessMap: snowMaps.roughnessMap,
    roughness: 1.0,
    vertexColors: true,
    metalness: 0,
    flatShading: false,
  });
  const ground = new THREE.Mesh(geo, material);
  ground.receiveShadow = true;
  scene.add(ground);
  return ground;
}

// ---- mountains ---------------------------------------------------------
// Sun direction for warm/cool flank tinting (matches sky.js SUN_DIR and
// the render.js directional light azimuth: low sun ahead-left).
const SUN_FLANK = new THREE.Vector3(-56, 66, -190).normalize();

// One jagged peak: a finely subdivided cone displaced by multi-octave
// noise into real ridges and gullies — no two faces share a plane —
// with per-vertex two-tone colour: snow above a NOISY snowline (so the
// snow/rock boundary wanders like a real mountain), banded rock below,
// warm gold on the sunlit flank, cool blue-violet in shadow. The snow
// is part of this mesh (no separate cap cone floating on top).
function makePeak(rng, radius, height, rockBase, seed) {
  const geo = new THREE.ConeGeometry(radius, height, 36, 14);
  const p = geo.attributes.position;
  const n1s = new Float32Array(p.count);
  const n2s = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const x0 = p.getX(i);
    const y0 = p.getY(i);
    const z0 = p.getZ(i);
    const hFrac = (y0 + height / 2) / height; // 0 base, 1 tip
    if (hFrac > 0.02 && hFrac < 0.98) {
      const th = Math.atan2(z0, x0);
      const n1 = fbm2(Math.cos(th) * 1.6 + seed, Math.sin(th) * 1.6 + hFrac * 2.6, 3);
      const n2 = fbm2(Math.cos(th) * 4.5 + seed * 2.0, Math.sin(th) * 4.5 + hFrac * 6.0, 3);
      n1s[i] = n1;
      n2s[i] = n2;
      // Broad ridges + fine gullies; keep the tip sharp and the base
      // planted by easing the displacement off at both ends.
      const ease = Math.sin(Math.PI * Math.min(1, Math.max(0, hFrac)));
      const radial = 0.74 + 0.52 * n1 + 0.16 * (n2 - 0.5);
      p.setX(i, x0 * radial);
      p.setZ(i, z0 * radial);
      p.setY(i, y0 + (n2 - 0.5) * height * 0.045 * ease);
    } else {
      n1s[i] = 0.5;
      n2s[i] = 0.5;
    }
  }
  geo.computeVertexNormals();
  // Per-vertex colour, AFTER normals: the warm/cool split needs the
  // real face direction, not the pre-displacement cone normal.
  const normals = geo.attributes.normal;
  const colours = new Float32Array(p.count * 3);
  const rockDark = new THREE.Color(0x3a4662);
  const rockLight = new THREE.Color(rockBase);
  const rockWarm = new THREE.Color(0x8a6f5c);
  const snow = new THREE.Color(0xffffff);
  const snowShade = new THREE.Color(0xd9e2f2);
  const snowWarm = new THREE.Color(0xffe2ba);
  const c = new THREE.Color();
  const nrm = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const y0 = p.getY(i);
    const hFrac = (y0 + height / 2) / height;
    nrm.set(normals.getX(i), normals.getY(i), normals.getZ(i));
    const lit = Math.max(0, nrm.dot(SUN_FLANK)); // 1 = faces the low sun
    // Noisy snowline: wanders ±~15% of the height around 0.52, so more
    // of the peak reads as snow (the first version's 0.55 left the
    // mid-range reading as dark rock pyramids against the sunset).
    const snowline = 0.52 + 0.22 * (n1s[i] - 0.5) + 0.10 * (n2s[i] - 0.5);
    if (hFrac > snowline) {
      // Snow: white, deeper blue in the gullies, warm gold on the
      // sunlit flank so the caps glow instead of reading flat white.
      c.copy(snow).lerp(snowShade, (1 - n2s[i]) * 0.55);
      c.lerp(snowWarm, lit * 0.30);
    } else {
      // Rock: strata bands + warm sunlit flank / cool shadow flank.
      const strata = 0.5 + 0.5 * Math.sin(hFrac * 26 + n1s[i] * 7.0);
      c.copy(rockDark).lerp(rockLight, 0.25 + 0.55 * strata);
      c.lerp(rockWarm, lit * 0.45);
      if (lit < 0.25) c.lerp(new THREE.Color(0x46536f), 0.25);
    }
    colours[i * 3] = c.r;
    colours[i * 3 + 1] = c.g;
    colours[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 1, metalness: 0, flatShading: true,
  }));
  mesh.position.y = height / 2;
  const group = new THREE.Group();
  group.add(mesh);
  return group;
}

// A jagged ridge WALL for the far distance: a vertical heightfield
// strip, not a flat triangle strip — every column has its own fbm
// profile, depth jitter and per-vertex snow/rock colour, so the far
// ranges read as real mountains through the haze instead of a row of
// pale triangles. `tint` is the atmospheric wash (0 = crisp, 1 = fully
// hazed toward the tint colour); `tintCol` is that haze colour.
// `notch` carves a mountain pass at the sun's azimuth ({x, depth,
// width}): the first sunset version's sun disc sat behind the far
// ridge crest and only its glow showed, so the ridge dips where the
// sun's line of sight crosses it and the disc sits IN the pass, like
// the reference sun sitting in a V between peaks.
function makeRidgeSilhouette(rng, width, baseY, z, colour, seedOffset, notch = null) {
  const cols = 110;
  const rows = 14;
  const maxH = 95;
  const geo = new THREE.PlaneGeometry(width, maxH, cols, rows);
  const p = geo.attributes.position;
  const colours = new Float32Array(p.count * 3);
  const rock = new THREE.Color(colour);
  const rockDark = new THREE.Color(colour).multiplyScalar(0.72);
  const snow = new THREE.Color(0xf4f6ff);
  const c = new THREE.Color();
  // Per-column peak height, from layered fbm (big slow peaks, teeth).
  const colH = new Float32Array(cols + 1);
  const colSnow = new Float32Array(cols + 1);
  for (let i = 0; i <= cols; i++) {
    const x = -width / 2 + (i / cols) * width;
    colH[i] =
      30 +
      26 * fbm2(x * 0.008 + seedOffset, seedOffset * 3.1, 3) +
      12 * fbm2(x * 0.03 + seedOffset * 2.0, seedOffset, 3) +
      5 * fbm2(x * 0.09, seedOffset * 5.0, 2);
    // Sun pass: dip the crest where the sun's line of sight crosses
    // this ridge, so the disc is visible instead of buried behind rock.
    if (notch) {
      const g = (x - notch.x) / notch.width;
      colH[i] *= 1 - notch.depth * Math.exp(-g * g);
    }
    colSnow[i] = 0.58 + 0.16 * (fbm2(x * 0.02, seedOffset * 7.0, 2) - 0.5);
  }
  let peak = 0;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y0 = p.getY(i); // -maxH/2 .. +maxH/2
    const t = (y0 + maxH / 2) / maxH; // 0 bottom, 1 top edge
    const col = Math.min(cols, Math.max(0, Math.round(((x + width / 2) / width) * cols)));
    const h = colH[col];
    peak = Math.max(peak, h);
    // Solid wall below the profile, jagged crest above: the row's
    // height follows the column profile with a slight convex curve so
    // the crest is a ridge line, not a flat top.
    const newY = baseY + h * Math.pow(t, 1.5);
    p.setY(i, newY);
    // Depth jitter: the wall is not a flat billboard — nearer/farther
    // facets catch different light and haze.
    p.setZ(i, z + (fbm2(x * 0.02 + seedOffset, y0 * 0.05, 2) - 0.5) * 18);
    // Colour: snow above the column's noisy snowline, banded rock
    // below, warmer toward the sun side (-x).
    if (t > colSnow[col]) {
      c.copy(snow);
    } else {
      const strata = 0.5 + 0.5 * Math.sin(t * 30 + colH[col] * 0.35);
      c.copy(rockDark).lerp(rock, 0.3 + 0.6 * strata);
      if (x < 0) c.lerp(new THREE.Color(0xb98a68), 0.18); // sunlit flank
    }
    colours[i * 3] = c.r;
    colours[i * 3 + 1] = c.g;
    colours[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, side: THREE.DoubleSide, flatShading: true })
  );
  mesh.userData.peak = peak;
  return mesh;
}

// Three layered ranges with decreasing contrast (atmospheric depth):
// far ridge = palest lilac, hazed toward sunset; mid range = deeper
// blue-violet; near peaks = darkest rock with crisp snow caps. The sun
// itself lives in the sky dome shader now (sky.js) — no mesh disc here,
// so the visible sun, the glow plane in environment.js and the
// directional light can never disagree about where the sun is.
export function buildMountains(scene) {
  const rng = seededRandom(20261202);
  const group = new THREE.Group();

  // Far hazy wall — pale lilac-pink, melting into the sunset haze.
  // Notch at x=-84: where the sun's line of sight crosses this ridge.
  const farRidge = makeRidgeSilhouette(rng, 620, groundY(-268), -270, 0x9a8fc4, 1.7, { x: -84, depth: 0.45, width: 48 });
  group.add(farRidge);
  // Second, slightly nearer ridge wall, a touch darker and bluer.
  // Notch at x=-76: the sun's crossing here.
  const midRidge = makeRidgeSilhouette(rng, 540, groundY(-244), -245, 0x7d84b8, 4.1, { x: -76, depth: 0.4, width: 42 });
  group.add(midRidge);

  // Mid range: solid peaks with noise-carved faces and wandering
  // snowlines. Darker blue-violet rock than v1 so the peaks hold their
  // shape through the fog instead of washing out.
  const midPeaks = [
    [-150, -222, 52, 66], [-95, -205, 58, 72], [-40, -228, 66, 82],
    [25, -210, 54, 68], [85, -200, 46, 58], [140, -220, 60, 76], [185, -206, 48, 60],
  ];
  for (const [x, z, h, r] of midPeaks) {
    const peak = makePeak(rng, r, h, 0x5f6f96, x * 0.13 + z * 0.07);
    peak.position.set(x, groundY(z) - 4, z);
    group.add(peak);
  }

  // Near range: darker rock faces, crisper caps, lower and closer so
  // they frame the slope instead of floating behind it.
  const nearPeaks = [
    [-120, -178, 34, 52], [-58, -168, 40, 60], [8, -180, 44, 64],
    [72, -166, 36, 54], [132, -176, 38, 56], [-168, -182, 30, 46],
  ];
  for (const [x, z, h, r] of nearPeaks) {
    const peak = makePeak(rng, r, h, 0x4f5d7d, x * 0.11 + z * 0.05 + 40);
    peak.position.set(x, groundY(z) - 3, z);
    group.add(peak);
  }

  scene.add(group);
  return group;
}

// ---- slope-edge cliffs -------------------------------------------------

// Rocky cliff walls lining both edges of the slope: broken, irregular
// rock faces with snow patches and a snow lip on top, so the playable
// corridor reads as a valley cut between cliffs rather than a flat plane
// ending in air.
//
// The first version read as flat brown concrete walls: straight,
// continuous, one colour, one flat face. This version breaks the wall
// into shorter segments with varied heights, depths and x-offsets (an
// irregular wall line), heavy vertex jitter, two alternating rock tones,
// and snow patches stuck to the faces, so no two stretches match.
export function buildCliffs(scene) {
  const rng = seededRandom(777);
  const group = new THREE.Group();
  const rockMats = [
    new THREE.MeshStandardMaterial({ color: 0x6f6a66, roughness: 1, metalness: 0, flatShading: true }),
    new THREE.MeshStandardMaterial({ color: 0x7d766c, roughness: 1, metalness: 0, flatShading: true }),
  ];
  const snowMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0, flatShading: true });
  for (const side of [-1, 1]) {
    for (let seg = 0; seg < 10; seg++) {
      const z0 = 12 - seg * 19;
      const len = 20 + rng() * 10;
      const h = 5 + rng() * 6;
      const w = 6 + rng() * 4;
      // Heavy jitter on a finely subdivided box: no flat faces survive.
      // The first version's 2x3x4 box read as flat brown wedges from the
      // high view — long straight edges and big flat quads.
      const geo = new THREE.BoxGeometry(w, h, len, 3, 4, 6);
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        p.setX(i, p.getX(i) + (rng() - 0.5) * 3.0);
        p.setY(i, p.getY(i) + (rng() - 0.5) * 2.0);
        p.setZ(i, p.getZ(i) + (rng() - 0.5) * 2.0);
      }
      geo.computeVertexNormals();
      const wall = new THREE.Mesh(geo, rockMats[seg % 2]);
      // Irregular wall line: each segment steps in or out a little.
      const cx = side * (28 + rng() * 5) + (rng() - 0.5) * 5;
      const cz = z0 - len / 2;
      wall.position.set(cx, groundY(cz) + h / 2 - 3.5, cz);
      wall.castShadow = true;
      wall.receiveShadow = true;
      group.add(wall);
      // Snow patches stuck to the face toward the slope: small lumps
      // sunk deep into the wall (only a rounded bump shows), so they
      // read as snow clinging to rock. The first version was a thin
      // wide plate standing proud of the face and read as a floating
      // disc from low angles.
      for (let k = 0; k < 2; k++) {
        const patch = new THREE.Mesh(new THREE.SphereGeometry(1.1 + rng() * 0.8, 7, 5), snowMat);
        patch.scale.set(0.85, 0.55 + rng() * 0.35, 1.0 + rng() * 0.5);
        patch.position.set(
          cx - side * (w / 2 - 0.8),
          groundY(cz) + 1 + rng() * (h - 2.5),
          cz + (rng() - 0.5) * (len - 6)
        );
        group.add(patch);
      }
      // Snow lip crowning the cliff top, tilted so it never reads as a
      // straight white stripe, and vertex-jittered so its edges are
      // not straight either. Wider and longer than the wall and sunk
      // into the top, so the whole top reads as snow-capped rock
      // instead of a white plank floating above a dark face.
      const lipGeo = new THREE.BoxGeometry(w + 2, 1.1, len + 1, 3, 1, 4);
      const lp = lipGeo.attributes.position;
      for (let i = 0; i < lp.count; i++) {
        lp.setX(i, lp.getX(i) + (rng() - 0.5) * 0.8);
        lp.setY(i, lp.getY(i) + (rng() - 0.5) * 0.6);
        lp.setZ(i, lp.getZ(i) + (rng() - 0.5) * 0.8);
      }
      lipGeo.computeVertexNormals();
      const lip = new THREE.Mesh(lipGeo, snowMat);
      lip.position.set(cx, groundY(cz) + h - 3.8, cz);
      lip.rotation.z = side * (0.03 + rng() * 0.05);
      lip.rotation.x = (rng() - 0.5) * 0.06;
      group.add(lip);
    }
  }
  scene.add(group);
  return group;
}

// Sparkle glints scattered across the snow (cheap Points, no texture).
export function buildSparkles(scene) {
  const count = 600;
  const pos = new Float32Array(count * 3);
  const rng = seededRandom(4242);
  for (let i = 0; i < count; i++) {
    const z = 12 - rng() * 170;
    const x = (rng() * 2 - 1) * 55;
    pos[i * 3] = x;
    pos[i * 3 + 1] = terrainHeight(x, z) + 0.08;
    pos[i * 3 + 2] = z;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  // Soft round glints, not hard squares (same fix as the snowfall /
  // spray in render.js: a radial-gradient sprite as the point map).
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.75)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const points = new THREE.Points(
    geo,
    new THREE.PointsMaterial({ color: 0xffffff, size: 0.16, transparent: true, opacity: 0.9, sizeAttenuation: true, map: new THREE.CanvasTexture(c), alphaTest: 0.01, depthWrite: false })
  );
  scene.add(points);
  return points;
}
