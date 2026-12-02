// models-trees.js — Powder Run pines, REBUILT (trees rework, 2026-12-02).
//
// NEW ASSET APPROACH — layered foliage CARDS, not solid geometry.
// The two previous approaches both failed the same way: stacked cones
// read as green blobs, and swept drooping branches + needle masses +
// tuft cones read as lumpy green blobs with spikes. The problem was
// never the outline — it was that solid geometry cannot carry needle
// detail at this scale. So the foliage is now TEXTURED CARDS:
//
//   * Each tier of a pine is a ring of 6-8 radial CARDS (planes) with a
//     canvas-generated NEEDLE TEXTURE: dark-green needle strokes with
//     gaps between clusters and a wavy, irregular lower edge, so the
//     silhouette is a drooping bough, not a solid disc.
//   * On top of every tier sits a thick SNOW BLANKET: a custom
//     wavy-edged, domed, lumpy disc (smooth-shaded white geometry) that
//     drapes over the tier's upper surface and curls down at the rim.
//     The reference concept's signature is exactly this: white snow
//     ON TOP of each dark-green tier, green showing at the rim and
//     underneath — not snow as an afterthought on the tips.
//   * A few small snow lumps sit on the blankets for lumpiness.
//
// CC0 investigation (2026-12-02, this revision): a fresh sweep found ONE
// genuine CC0 snow-covered pine GLB — Mint (mint.gg)
// "Snow Covered Pine Tree", CC0 1.0 Universal, 2.9 MB
// (2,892,596 bytes), 19,950 triangles, 1 mesh, 3 embedded textures,
// downloaded and verified as a valid glTF 2.0 file from
// https://cdn.mint.gg/owned-artifacts/51afb22198182ef1e83f2a8a07774566eaf3d5557f3f2096e05a32b3e3db72c7
// (page: https://mint.gg/free-3d-models/snow-covered-pine-tree).
// REJECTED as the tree approach: the preview shows the model is ~85%
// white — thick smooth snow sausages bury the green almost entirely,
// the trunk shows through a gappy middle, and it is a SINGLE variant
// (the bounty needs 5+ genuinely different trees). It moves AWAY from
// the reference (dark green tiers with snow caps on top), and the kit
// RULES ask for original art. Quaternius / Kenney / Poly Haven /
// Sketchfab CC0 pines (re-checked today via the earlier sweep) are the
// same low-poly stacked-cone style the user already rejected, with no
// snow. Decision: procedural cards, no vendored asset.
//
// Six genuinely different models (same slots/names as before so the
// Checkpoint 1 viewer and render.js keep working):
//   0. Classic Droop — full, symmetrical, heavy snow.
//   1. Tall Spire — stretched tall and narrow, short cards.
//   2. Wide Snowy — short and broad, snow on almost every tier.
//   3. Windbent — trunk curved leeward, cards longer on one side.
//   4. Young Sapling — small, bright green, light snow.
//   5. Twin-Top — forked crown, two drooping leaders.
// Exports (buildPineVariant, buildTieredPine, PINE_VARIANT_NAMES,
// needleMaterial) are stable for trees.js / render.js / viewer.js.

import * as THREE from 'three';
import { treeMat, shadowDisc } from './trees.js';
import { seededRandom } from './terrain.js';

// Deterministic 0..1 hash from two integers (radius noise — no rng state).
function hash2(i, j) {
  const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

// --- procedural needle texture (canvas, no network) -----------------------
// One bough fan: dense dark-green needle strokes over a darker wash,
// needle clusters with transparent gaps between them, and a wavy,
// irregular lower edge (needle tips at varying lengths). The card's
// top edge is ragged too, so it tucks under the snow blanket above.
// Three variants (different seed / hue balance) so neighbouring cards
// and tiers do not repeat the same pattern.
const NEEDLE_GREENS = ['#14532a', '#1e6b34', '#2a7d3f', '#17612e', '#2f8f4a'];
const NEEDLE_TEX = [null, null, null];
const NEEDLE_MAT = [null, null, null];

function makeNeedleTexture(seed) {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d');
  const rng = seededRandom(seed * 1013 + 7);
  // Wavy bottom envelope: needle tips end near this line.
  const env = (x) => 158 + 52 * Math.sin(x * 0.045 + seed) + 24 * Math.sin(x * 0.11 + seed * 2.7);
  // Underlayer: near-solid dark-green wash of short DIAGONAL strokes
  // (vertical strokes read as hanging tinsel — real bough needles fan
  // outward-down), so the card reads as foliage mass with a ragged
  // edge, not sparse lines on transparency.
  for (let x = 4; x < S - 2; x += 3) {
    const yTop = 12 + rng() * 30;
    const yBot = Math.min(S - 6, env(x) + rng() * 16);
    const slant = (rng() - 0.5) * 36;
    ctx.strokeStyle = NEEDLE_GREENS[Math.floor(rng() * 2)];
    ctx.globalAlpha = 0.92;
    ctx.lineWidth = 3 + rng() * 2.5;
    ctx.beginPath();
    ctx.moveTo(x, yTop);
    ctx.lineTo(x + slant, yBot);
    ctx.stroke();
  }
  // Needle clusters: groups of strokes fanning downward-outward at
  // 30-60° from vertical, with real gaps between clusters so the
  // bough shows branch structure.
  for (let cl = 0; cl < 30; cl++) {
    const cx = 8 + rng() * (S - 16);
    const cy = 26 + rng() * 64;
    const n = 5 + Math.floor(rng() * 7);
    const fan = (rng() < 0.5 ? -1 : 1) * (0.5 + rng() * 0.6);
    for (let k = 0; k < n; k++) {
      const ang = Math.PI / 2 + fan + (rng() - 0.5) * 0.5; // fanned down-out
      const len = 26 + rng() * 68;
      const x2 = cx + (rng() - 0.5) * 18;
      const y2 = cy + (rng() - 0.5) * 16;
      ctx.strokeStyle = NEEDLE_GREENS[1 + Math.floor(rng() * (NEEDLE_GREENS.length - 1))];
      ctx.globalAlpha = 0.7 + rng() * 0.3;
      ctx.lineWidth = 1.6 + rng() * 1.8;
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 + Math.cos(ang) * len, y2 + Math.sin(ang) * len);
      ctx.stroke();
    }
  }
  // A few pale tip strokes for a frosted edge highlight.
  for (let k = 0; k < 26; k++) {
    const x = 8 + rng() * (S - 16);
    const y = env(x) - 6 - rng() * 26;
    ctx.strokeStyle = '#4caf6d';
    ctx.globalAlpha = 0.5 + rng() * 0.3;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rng() - 0.5) * 14, y + 14 + rng() * 22);
    ctx.stroke();
  }
  // SNOW resting on the upper needles: soft white clumps along the top
  // of the card (just below the blanket above it), fading downward.
  // This is what makes every tier read snowy from the game's low
  // camera, where the blanket tops themselves are hidden: the white
  // band per tier is the blanket rim PLUS the snowy top of the card
  // face below it. Solid alpha so it survives the alphaTest.
  for (let cl = 0; cl < 24; cl++) {
    const cx = 6 + rng() * (S - 12);
    const cy = 10 + rng() * 82; // upper third of the card
    const rw = 13 + rng() * 26;
    const rh = 7 + rng() * 13;
    ctx.fillStyle = '#f4f8ff';
    ctx.globalAlpha = 0.92;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rw, rh, 0, 0, Math.PI * 2);
    ctx.fill();
    // Cool shade under each clump so the snow has depth, not flat white.
    ctx.fillStyle = '#d2e0f0';
    ctx.globalAlpha = 0.5;
    ctx.beginPath();
    ctx.ellipse(cx + 2, cy + rh * 0.55, rw * 0.85, rh * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // White-tipped needles poking through the snow near the top.
  for (let k = 0; k < 30; k++) {
    const x = 8 + rng() * (S - 16);
    const y = 14 + rng() * 70;
    ctx.strokeStyle = '#eef4fb';
    ctx.globalAlpha = 0.6 + rng() * 0.3;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rng() - 0.5) * 10, y + 10 + rng() * 16);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function needleTexture(i) {
  if (!NEEDLE_TEX[i]) NEEDLE_TEX[i] = makeNeedleTexture(11 + i * 37);
  return NEEDLE_TEX[i];
}

// Shared needle material for texture variant i. alphaTest (not
// transparent) so cards never hit transparency sorting, DoubleSide so
// a card never vanishes edge-on. Small dark-green emissive lift: the
// low sun leaves camera-facing foliage in shadow, and without it the
// needle texture reads near-black. userData.texKey is what the forest
// merge in trees.js buckets on — the material colour is white (the
// texture carries the green), so colour alone cannot identify it.
export function needleMaterial(i) {
  if (!NEEDLE_MAT[i]) {
    const m = new THREE.MeshStandardMaterial({
      map: needleTexture(i),
      alphaTest: 0.45,
      side: THREE.DoubleSide,
      roughness: 0.9,
      metalness: 0,
      emissive: 0x0e2f1a,
      emissiveIntensity: 0.55,
    });
    m.userData.texKey = 'needle' + i;
    NEEDLE_MAT[i] = m;
  }
  return NEEDLE_MAT[i];
}

const SNOW_MAT = () => treeMat(0xffffff, { roughness: 0.95, flatShading: false, side: THREE.DoubleSide });
const TRUNK_MAT = treeMat(0x6e451f);

// One shared unit plane — every card is the same geometry, scaled per
// mesh, so the forest merge stays cheap.
const CARD_GEO = new THREE.PlaneGeometry(1, 1);
// One shared unit sphere for snow lumps.
const LUMP_GEO = new THREE.SphereGeometry(1, 7, 5);

// --- swept geometry (trunk + leaders only) --------------------------------
// A tapered, curved solid along a spine: rings of `radial` vertices,
// per-vertex radius noise for an irregular silhouette. Closed with a
// tip apex. (Unchanged from the previous build — the trunk was never
// the problem.)
function sweptGeometry(spine, radii, radial = 7, squash = 0.62, noise = 0.22) {
  const n = spine.length;
  const pos = [];
  const idx = [];
  const up = new THREE.Vector3(0, 1, 0);
  const alt = new THREE.Vector3(1, 0, 0);
  for (let i = 0; i < n; i++) {
    const c = spine[i];
    const prev = spine[Math.max(0, i - 1)];
    const next = spine[Math.min(n - 1, i + 1)];
    const tan = new THREE.Vector3().subVectors(next, prev).normalize();
    const ref = Math.abs(tan.dot(up)) > 0.9 ? alt : up;
    const n1 = new THREE.Vector3().crossVectors(tan, ref).normalize();
    const n2 = new THREE.Vector3().crossVectors(tan, n1).normalize();
    for (let j = 0; j < radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const r = radii[i] * (1 + noise * (hash2(i, j) - 0.5) * 2);
      const px = c.x + (n1.x * Math.cos(a) + n2.x * Math.sin(a) * squash) * r;
      const py = c.y + (n1.y * Math.cos(a) + n2.y * Math.sin(a) * squash) * r;
      const pz = c.z + (n1.z * Math.cos(a) + n2.z * Math.sin(a) * squash) * r;
      pos.push(px, py, pz);
    }
  }
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * radial + j;
      const b = i * radial + ((j + 1) % radial);
      const c2 = (i + 1) * radial + j;
      const d = (i + 1) * radial + ((j + 1) % radial);
      idx.push(a, c2, b, b, c2, d);
    }
  }
  const last = spine[n - 1];
  const before = spine[n - 2];
  const tipDir = new THREE.Vector3().subVectors(last, before).normalize();
  const apex = pos.length / 3;
  pos.push(last.x + tipDir.x * 0.06, last.y + tipDir.y * 0.06, last.z + tipDir.z * 0.06);
  for (let j = 0; j < radial; j++) {
    idx.push((n - 1) * radial + j, apex, (n - 1) * radial + ((j + 1) % radial));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// --- snow blanket geometry -------------------------------------------------
// A thick, lumpy, wavy-edged disc that drapes over a tier's upper
// surface: domed in the middle, curling down at the rim (the drape
// ring), radius wobbling per angle so no two blankets share an edge.
// Smooth normals — snow is soft, not faceted.
function snowBlanketGeometry(R, rng) {
  const RAD = 18;
  // [radius fraction, height fraction] from centre to rim + drape ring.
  // Domed (not a plate): the centre rises well above the rim so the
  // snow reads as a mound draped over the tier.
  const prof = [
    [0.00, 0.36],
    [0.30, 0.32],
    [0.62, 0.16],
    [0.88, 0.02],
    [1.00, -0.16],
    [1.04, -0.30],
  ];
  const phi1 = rng() * Math.PI * 2;
  const phi2 = rng() * Math.PI * 2;
  const pos = [];
  const idx = [];
  pos.push(0, prof[0][1] * R, 0); // centre vertex
  for (let ri = 1; ri < prof.length; ri++) {
    const [rf, yf] = prof[ri];
    for (let j = 0; j < RAD; j++) {
      const a = (j / RAD) * Math.PI * 2;
      const wob = 1 + 0.09 * Math.sin(3 * a + phi1) + 0.05 * Math.sin(7 * a + phi2) + (hash2(ri, j) - 0.5) * 0.07;
      const r = R * rf * wob;
      pos.push(Math.cos(a) * r, yf * R, Math.sin(a) * r);
    }
  }
  for (let j = 0; j < RAD; j++) idx.push(0, 1 + j, 1 + ((j + 1) % RAD));
  for (let ri = 1; ri < prof.length - 1; ri++) {
    const a0 = 1 + (ri - 1) * RAD;
    const b0 = 1 + ri * RAD;
    for (let j = 0; j < RAD; j++) {
      const j2 = (j + 1) % RAD;
      idx.push(a0 + j, b0 + j, a0 + j2, a0 + j2, b0 + j, b0 + j2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// --- per-variant configs ---------------------------------------------------
// Structurally distinct parameters per tree — not scale factors on one
// shape: tier count, cards per tier, skirt radius range, snow load,
// blanket size, trunk lean/curve, crown form.
const VARIANTS = [
  { // 0. Classic Droop
    name: 'Classic Droop', height: 5.6, tiers: 7, perTier: 7,
    rBase: 2.0, rTop: 0.55, snow: 0.9, blanket: 0.88, lean: 0, trunkR: 0.26, green: 0x1e6b34, forked: false,
  },
  { // 1. Tall Spire
    name: 'Tall Spire', height: 7.6, tiers: 8, perTier: 6,
    rBase: 1.5, rTop: 0.35, snow: 0.5, blanket: 0.86, lean: 0.05, trunkR: 0.23, green: 0x17612e, forked: false,
  },
  { // 2. Wide Snowy
    name: 'Wide Snowy', height: 4.4, tiers: 6, perTier: 8,
    rBase: 2.5, rTop: 0.8, snow: 1.0, blanket: 0.84, lean: 0, trunkR: 0.29, green: 0x2a7d3f, forked: false,
  },
  { // 3. Windbent — trunk curved leeward, cards longer on one side.
    name: 'Windbent', height: 5.2, tiers: 7, perTier: 7,
    rBase: 2.1, rTop: 0.6, snow: 0.65, blanket: 0.86, lean: 0.85, trunkR: 0.25, green: 0x1e6b34, forked: false,
    windbend: true,
  },
  { // 4. Young Sapling
    name: 'Young Sapling', height: 2.7, tiers: 5, perTier: 6,
    rBase: 1.0, rTop: 0.35, snow: 0.3, blanket: 0.86, lean: 0.08, trunkR: 0.15, green: 0x2f8f4a, forked: false,
  },
  { // 5. Twin-Top — forked crown, two drooping leaders.
    name: 'Twin-Top', height: 5.4, tiers: 7, perTier: 7,
    rBase: 1.9, rTop: 0.6, snow: 0.75, blanket: 0.86, lean: 0, trunkR: 0.25, green: 0x2a7d3f, forked: true,
  },
];

// One tier: a ring of drooping needle cards + a snow blanket on top +
// a snow lump or two. `y` is the tier's base height, `R` its skirt
// radius, `cx/cz` the tier centre (windbent shifts it leeward).
// Cards tilt ~26° from vertical, tops tucked under the blanket,
// bottoms flaring out and down past the tier below — the overlap is
// what keeps the tree dense from every angle.
function addTier(g, cfg, y, R, cx, cz, tierIdx, rng, cards, cardH) {
  const k = cards;
  const rMid = R * 0.72;
  const cardW = (2 * Math.PI * rMid / k) * 1.5;
  const azOff = tierIdx * 2.4 + rng() * 0.8; // tiers spiral, never aligned
  for (let i = 0; i < k; i++) {
    const az = azOff + (i / k) * Math.PI * 2 + (rng() - 0.5) * 0.22;
    let wScale = 1;
    if (cfg.windbend) wScale = 1 + 0.45 * Math.cos(az); // long leeward
    const card = new THREE.Mesh(CARD_GEO, needleMaterial((i + tierIdx) % 3));
    card.position.set(cx + Math.cos(az) * rMid, y - cardH * 0.16, cz + Math.sin(az) * rMid);
    card.rotation.order = 'YXZ';
    card.rotation.y = Math.PI / 2 - az;
    card.rotation.x = -(0.62 + (rng() - 0.5) * 0.16); // top tips inward
    card.scale.set(cardW * wScale, cardH, 1);
    card.castShadow = true;
    g.add(card);
  }
  // Snow blanket on the tier's upper surface — present on most tiers
  // (snow load), always on the top two tiers of snowy variants.
  const hasSnow = rng() < cfg.snow || tierIdx >= cfg.tiers - 2;
  if (hasSnow) {
    const blanket = new THREE.Mesh(snowBlanketGeometry(R * cfg.blanket * (0.9 + rng() * 0.2), rng), SNOW_MAT());
    blanket.position.set(cx, y - 0.04, cz);
    blanket.rotation.y = rng() * Math.PI * 2;
    blanket.castShadow = true;
    g.add(blanket);
    // One or two FLAT lumps on the blanket so it reads lumpy, not a
    // plate — sunk low, never a ball perched on top.
    const lumps = 1 + (rng() < 0.5 ? 1 : 0);
    for (let l = 0; l < lumps; l++) {
      const lump = new THREE.Mesh(LUMP_GEO, SNOW_MAT());
      const lr = R * cfg.blanket * 0.32 * (0.7 + rng() * 0.6);
      const la = rng() * Math.PI * 2;
      lump.position.set(cx + Math.cos(la) * lr * 0.5, y - 0.04 + R * cfg.blanket * 0.22, cz + Math.sin(la) * lr * 0.5);
      lump.scale.set(lr, lr * 0.38, lr * 0.85);
      lump.castShadow = true;
      g.add(lump);
    }
  }
}

// Build a tiered card pine from a config. Shared by buildPineVariant
// (forest + entity trees) and createPineGroup (trees.js).
export function buildTieredPine(cfg, seed = 1) {
  const rng = seededRandom(seed * 7919 + 17);
  const g = new THREE.Group();
  const H = cfg.height;

  // --- trunk: curved swept tube (leans with `lean`, windbent curves hard).
  const trunkSpine = [];
  const trunkRadii = [];
  const trunkN = 5;
  for (let i = 0; i <= trunkN; i++) {
    const t = i / trunkN;
    trunkSpine.push(new THREE.Vector3(
      cfg.lean * t * t * H * 0.32,
      t * H * 0.92,
      Math.sin(t * 2.1 + seed) * 0.05 * t
    ));
    trunkRadii.push(cfg.trunkR * (1 - t * 0.72) + 0.03);
  }
  const trunk = new THREE.Mesh(
    sweptGeometry(trunkSpine, trunkRadii, 7, 0.9, 0.12),
    TRUNK_MAT
  );
  trunk.castShadow = true;
  g.add(trunk);
  // Dark-green CORE swept along the trunk spine: the trunk showed
  // through as brown rectangles in the gaps between tiers. The core
  // follows the trunk's lean exactly (a straight cylinder poked out
  // on the windward side of the Windbent variant) and sits inside the
  // card ring (radius ~0.5R), so it only ever shows through gaps,
  // reading as dark foliage shadow, never as geometry of its own.
  const coreRadii = trunkSpine.map((p, i) => {
    const frac = Math.max(0, Math.min(1, (p.y / H - 0.16) / 0.7));
    const wide = 0.5 * (cfg.rBase + (cfg.rTop - cfg.rBase) * frac) + 0.02;
    // Below the foliage the core hugs the trunk (radius ≈ trunk) so
    // no dark "pot" shows under the lowest tier — the brown trunk
    // itself is the correct look there. Blend in over 0.10–0.22H,
    // hidden behind the lowest tier's cards.
    const hug = trunkRadii[i] * 1.1;
    const s = Math.max(0, Math.min(1, (p.y / H - 0.10) / 0.12));
    return hug + (wide - hug) * s;
  });
  const core = new THREE.Mesh(
    sweptGeometry(trunkSpine, coreRadii, 7, 0.9, 0.1),
    // DoubleSide: sweptGeometry's winding leaves the tube's near wall
    // culled from outside, so a single-sided core let the trunk show
    // through it; two-sided lighting renders the near wall correctly.
    treeMat(0x0f3d20, { emissive: 0x0f3d20, emissiveIntensity: 0.15, side: THREE.DoubleSide })
  );
  core.castShadow = true;
  g.add(core);
  const trunkTop = trunkSpine[trunkN];

  // --- tiers, bottom to top ------------------------------------------------
  const spacing = H * 0.7 / Math.max(1, cfg.tiers - 1);
  for (let w = 0; w < cfg.tiers; w++) {
    const frac = cfg.tiers === 1 ? 1 : w / (cfg.tiers - 1);
    const y = H * (0.16 + 0.7 * frac);
    const R = cfg.rBase + (cfg.rTop - cfg.rBase) * frac;
    // Tier centre follows the (possibly leaning) trunk.
    const cx = cfg.lean * Math.pow(y / H, 2) * H * 0.32;
    const cz = Math.sin((y / H) * 2.1 + seed) * 0.05 * (y / H);
    addTier(g, cfg, y, R, cx, cz, w, rng, cfg.perTier, spacing * 1.85);
  }

  // --- crown leader(s): curved tip(s) with mini card tiers + snow cap ----
  function addLeader(leanX, leanZ) {
    const spine = [];
    const radii = [];
    const segs = 5;
    const topY = H * 0.95; // barely above the top tier — no bare stick
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      spine.push(new THREE.Vector3(
        trunkTop.x + leanX * t * t * 0.9,
        trunkTop.y + (topY - trunkTop.y) * t,
        trunkTop.z + leanZ * t * t * 0.9
      ));
      radii.push(Math.max(0.015, 0.15 * (1 - t * 0.85) + 0.01));
    }
    const leader = new THREE.Mesh(sweptGeometry(spine, radii, 6, 0.8, 0.2), TRUNK_MAT);
    leader.castShadow = true;
    g.add(leader);
    // Two mini tiers on the leader so the crown is foliage, not a bare
    // spike — the upper one sits AT the leader top, hiding the stick.
    for (let m = 0; m < 2; m++) {
      const t = 0.3 + m * 0.55;
      const i = Math.min(segs, Math.round(t * segs));
      addTier(g, cfg, spine[i].y - 0.12, 0.55 - m * 0.10, spine[i].x, spine[i].z, m + 8, rng, 5, 0.65);
    }
    // Snowy tip: a FLAT cap, not a ball on a stick.
    const tip = new THREE.Mesh(LUMP_GEO, SNOW_MAT());
    tip.position.set(spine[segs].x, spine[segs].y - 0.14, spine[segs].z);
    tip.scale.set(0.2, 0.1, 0.2);
    g.add(tip);
  }
  if (cfg.forked) {
    addLeader(0.55, 0.15);
    addLeader(-0.5, -0.2);
  } else {
    addLeader(cfg.lean * 0.25, 0.1);
  }

  shadowDisc(g, Math.max(1.2, cfg.rBase * 0.85));
  return g;
}

export function buildPineVariant(index) {
  const cfg = VARIANTS[index] || VARIANTS[0];
  return buildTieredPine(cfg, 1000 + index * 77);
}

export const PINE_VARIANT_NAMES = VARIANTS.map(
  (v) => `${v.name} — ${v.height.toFixed(1)} m, ${v.tiers} tiers`
);
