// models-props.js — Powder Run props: rocks, snowmen, collectibles,
// ramps and fallen logs.
//
// Every prop is deliberately crafted procedural geometry: displaced
// icosahedra for rocks, lathe + sphere stacks for snowmen, ringed
// scales for pinecones, extruded supports for ramps. No box-only
// props, no copied assets.

import * as THREE from 'three';
import { seededRandom } from './terrain.js';

const MAT_CACHE = new Map();
export function propMat(color, opts = {}) {
  const key = color + '|' + JSON.stringify(opts);
  let m = MAT_CACHE.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0, flatShading: true, ...opts });
    MAT_CACHE.set(key, m);
  }
  return m;
}

// ---- rock --------------------------------------------------------------

// Displaced icosahedron: every vertex pushed out by a seeded noise so
// the rock is lumpy and irregular, with a snow cap and snow blobs on
// its upper faces. Visually distinct from trees at speed: grey, low,
// faceted, snow-topped.
export function buildRock(s = 1, seed = 1) {
  const g = new THREE.Group();
  const rng = seededRandom(seed * 3323 + 11);
  const geo = new THREE.IcosahedronGeometry(1.05 * s, 1);
  const p = geo.attributes.position;
  // Displace by a deterministic hash of each vertex's POSITION, so
  // vertices shared between faces move together — per-vertex random
  // calls crack the mesh into shards.
  const hash = (x, y, z) => {
    const v = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
    return v - Math.floor(v);
  };
  for (let i = 0; i < p.count; i++) {
    const n = 0.82 + hash(p.getX(i), p.getY(i), p.getZ(i)) * 0.36;
    p.setXYZ(i, p.getX(i) * n, p.getY(i) * n, p.getZ(i) * n);
  }
  geo.computeVertexNormals();
  const rock = new THREE.Mesh(geo, propMat(0x8d99ae, { roughness: 1, flatShading: true }));
  rock.position.y = 0.85 * s;
  rock.scale.y = 0.85;
  rock.rotation.set(0.4, 0.7, 0.2);
  rock.castShadow = true;
  rock.receiveShadow = true;
  g.add(rock);
  // Snow cap: a flattened dome on the top, plus two smaller blobs.
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.72 * s, 14, 10), propMat(0xffffff, { roughness: 0.95 }));
  cap.scale.y = 0.45;
  cap.position.set(0.1 * s, 1.62 * s, 0.05 * s);
  g.add(cap);
  for (const [bx, by, bz, br] of [[-0.55, 1.25, 0.4, 0.32], [0.6, 1.15, -0.35, 0.28]]) {
    const blob = new THREE.Mesh(new THREE.SphereGeometry(br * s, 10, 8), propMat(0xffffff, { roughness: 0.95 }));
    blob.scale.y = 0.5;
    blob.position.set(bx * s, by * s, bz * s);
    g.add(blob);
  }
  return g;
}

// ---- snowman -----------------------------------------------------------

// Three stacked spheres (squashed slightly, so they settle into each
// other), carrot nose, coal eyes and buttons, stick arms with twig
// fingers, a striped scarf with a trailing end, and a top hat.
export function buildSnowman(s = 1, seed = 1) {
  const g = new THREE.Group();
  const rng = seededRandom(seed * 571 + 3);
  const white = propMat(0xffffff, { roughness: 0.95, flatShading: false });
  const coal = propMat(0x1d2433, { roughness: 0.6 });
  const carrot = propMat(0xe76f51, { roughness: 0.7 });
  const scarfMat = propMat(0xd7263d, { roughness: 0.85 }); // concept: red scarf

  const base = new THREE.Mesh(new THREE.SphereGeometry(0.75 * s, 20, 16), white);
  base.scale.y = 0.92;
  base.position.y = 0.68 * s;
  base.castShadow = true;
  g.add(base);
  const mid = new THREE.Mesh(new THREE.SphereGeometry(0.55 * s, 20, 16), white);
  mid.scale.y = 0.95;
  mid.position.y = 1.72 * s;
  mid.castShadow = true;
  g.add(mid);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.38 * s, 20, 16), white);
  head.position.y = 2.48 * s;
  head.castShadow = true;
  g.add(head);

  // Carrot nose: a tapered cone pointing forward (+z, toward the
  // game camera — the camera sits behind the rider at +z, so the face
  // must be on the +z side to be seen at all).
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.09 * s, 0.48 * s, 10), carrot);
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, 2.48 * s, 0.55 * s);
  g.add(nose);
  // Coal eyes + smile (small dark spheres).
  for (const sx of [-0.14, 0.14]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.05 * s, 8, 6), coal);
    eye.position.set(sx * s, 2.58 * s, 0.34 * s);
    g.add(eye);
  }
  for (let i = -2; i <= 2; i++) {
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.028 * s, 6, 5), coal);
    dot.position.set(i * 0.09 * s, (2.36 - Math.abs(i) * 0.02) * s, 0.36 * s);
    g.add(dot);
  }
  // Coal buttons down the middle sphere.
  for (let i = 0; i < 3; i++) {
    const btn = new THREE.Mesh(new THREE.SphereGeometry(0.05 * s, 8, 6), coal);
    btn.position.set(0, (1.55 + i * 0.22) * s, 0.52 * s);
    g.add(btn);
  }
  // Stick arms: cylinders angled out, with two twig fingers each.
  for (const sx of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.035 * s, 0.05 * s, 1.1 * s, 6), propMat(0x6e451f));
    arm.position.set(sx * 0.85 * s, 1.95 * s, 0);
    arm.rotation.z = sx * 1.0;
    arm.castShadow = true;
    g.add(arm);
    for (const fz of [-0.18, 0.18]) {
      const twig = new THREE.Mesh(new THREE.CylinderGeometry(0.015 * s, 0.025 * s, 0.35 * s, 5), propMat(0x6e451f));
      twig.position.set(sx * 1.32 * s, 2.32 * s, fz * s);
      twig.rotation.z = sx * 0.9;
      twig.rotation.x = fz > 0 ? 0.5 : -0.5;
      g.add(twig);
    }
  }
  // Scarf: a torus ring at the neck plus a trailing end streaming back.
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.36 * s, 0.09 * s, 8, 20), scarfMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 2.18 * s;
  g.add(ring);
  const tailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.2 * s, 2.14 * s, 0.3 * s),
    new THREE.Vector3(0.34 * s, 1.95 * s, 0.55 * s),
    new THREE.Vector3(0.28 * s, 1.7 * s, 0.7 * s),
  ]);
  const tail = new THREE.Mesh(new THREE.TubeGeometry(tailCurve, 12, 0.08 * s, 8, false), scarfMat);
  g.add(tail);
  // Top hat: brim disc + crown cylinder, tilted jauntily.
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.42 * s, 0.42 * s, 0.04 * s, 18), propMat(0x22223b, { roughness: 0.5 }));
  brim.position.set(0.05 * s, 2.82 * s, 0);
  brim.rotation.z = 0.08 + (rng() - 0.5) * 0.06;
  g.add(brim);
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.27 * s, 0.3 * s, 0.38 * s, 16), propMat(0x22223b, { roughness: 0.5 }));
  crown.position.set(0.05 * s, 3.0 * s, 0);
  crown.rotation.z = 0.08;
  crown.castShadow = true;
  g.add(crown);
  // Hat band: a thin red torus around the crown.
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.285 * s, 0.025 * s, 6, 20), propMat(0xd7263d, { roughness: 0.7 }));
  band.rotation.x = Math.PI / 2;
  band.position.set(0.05 * s, 2.88 * s, 0);
  g.add(band);
  return g;
}

// ---- collectibles ------------------------------------------------------

// Merge geometries that all carry position, normal and color
// attributes into one BufferGeometry (one draw call for the whole
// pinecone / crystal instead of dozens).
function mergeColoredGeometries(geoms) {
  const parts = geoms.map((g) => (g.index ? g.toNonIndexed() : g));
  let count = 0;
  for (const p of parts) count += p.attributes.position.count;
  const position = new Float32Array(count * 3);
  const normal = new Float32Array(count * 3);
  const color = new Float32Array(count * 3);
  let o = 0;
  for (const p of parts) {
    position.set(p.attributes.position.array, o * 3);
    normal.set(p.attributes.normal.array, o * 3);
    color.set(p.attributes.color.array, o * 3);
    o += p.attributes.position.count;
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(position, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(color, 3));
  return merged;
}

// Merge geometries carrying position + normal only (color is added
// afterwards by colorizeCrystalFaces).
function mergePlainGeometries(geoms) {
  const parts = geoms.map((g) => (g.index ? g.toNonIndexed() : g));
  let count = 0;
  for (const p of parts) count += p.attributes.position.count;
  const position = new Float32Array(count * 3);
  const normal = new Float32Array(count * 3);
  let o = 0;
  for (const p of parts) {
    position.set(p.attributes.position.array, o * 3);
    normal.set(p.attributes.normal.array, o * 3);
    o += p.attributes.position.count;
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(position, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  return merged;
}

// A single pinecone scale: a curved, tapered petal — broad and
// rounded, cupped across its width like a spoon, tip curling back
// toward the core — built as a small parametric grid in local space
// (stalk at the origin, length along +Y, outer face toward +Z).
function makeScaleGeometry(L, W) {
  const NU = 6, NV = 5;
  const positions = [];
  const indices = [];
  for (let iu = 0; iu <= NU; iu++) {
    const u = iu / NU;
    // Broad rounded petal: narrow-ish at the stalk, widest just past
    // the middle, rounding off toward the tip.
    const halfW = W * Math.pow(Math.sin(Math.PI * (0.15 + 0.75 * u)), 0.9);
    for (let iv = 0; iv <= NV; iv++) {
      const v = (iv / NV) * 2 - 1;
      positions.push(
        v * halfW,
        u * L,
        0.10 * L * Math.sin(Math.PI * u)      // gentle outward bulge
        - 0.30 * L * Math.pow(u, 2.2)          // tip curls back to the core
        - 0.22 * W * v * v                     // edges cup back (spoon shape)
      );
    }
  }
  for (let iu = 0; iu < NU; iu++) {
    for (let iv = 0; iv < NV; iv++) {
      const a = iu * (NV + 1) + iv;
      const b = a + NV + 1;
      indices.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// Golden pinecone (reference concept: layered overlapping scales in a
// natural spiral, warm metallic gold). Scales are placed by
// phyllotaxis — the golden angle, 137.5° apart — so the visible rows
// are the Fibonacci spirals a real pinecone grows. Each scale is a
// curved petal overlapping the row below (scale length ~2.5x the row
// spacing), broadest at mid-cone, with per-scale gold variation:
// darker at the stalk, lighter toward the tip.
export function buildPinecone(s = 1) {
  const g = new THREE.Group();
  // Core: dark-gold lathe, mostly hidden behind the scales.
  const coreProfile = [
    new THREE.Vector2(0.02, 0.02),
    new THREE.Vector2(0.16, 0.08),
    new THREE.Vector2(0.30, 0.30),
    new THREE.Vector2(0.34, 0.60),
    new THREE.Vector2(0.28, 0.95),
    new THREE.Vector2(0.16, 1.25),
    new THREE.Vector2(0.07, 1.48),
    new THREE.Vector2(0.02, 1.58),
  ];
  const core = new THREE.Mesh(
    new THREE.LatheGeometry(coreProfile, 16),
    propMat(0x8a5a00, { metalness: 0.6, roughness: 0.45 })
  );
  core.position.y = 0.12;
  g.add(core);

  const GOLDEN_ANGLE = 2.399963; // 137.5077 degrees
  const N = 78;
  const darkGold = new THREE.Color(0xb97a00);
  const lightGold = new THREE.Color(0xffd34d);
  const scaleGeos = [];
  const m = new THREE.Matrix4();
  const c = new THREE.Color();
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1);
    const y = 0.22 + t * 1.32;
    // Cone profile: narrow at the base, widest around 40% height,
    // tapering to the tip.
    const prof = Math.pow(Math.sin(Math.PI * (0.10 + 0.90 * t)), 0.85);
    const R = Math.max(0.06, 0.38 * prof);
    const ang = i * GOLDEN_ANGLE;
    const radial = new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang));
    const L = 0.42 * (0.55 + 0.45 * prof) * (1 - 0.25 * THREE.MathUtils.smoothstep(t, 0.75, 1.0));
    const W = 0.62 * L;
    const geo = makeScaleGeometry(L, W);
    // Per-scale gold: darker at the stalk, lighter toward the tip,
    // plus a small deterministic jitter so no two scales are the
    // same flat gold.
    const h = Math.sin(i * 127.1) * 43758.5453;
    const jit = (h - Math.floor(h)) * 0.25;
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    for (let v = 0; v < pos.count; v++) {
      const u = THREE.MathUtils.clamp(pos.getY(v) / L, 0, 1);
      c.copy(darkGold).lerp(lightGold, THREE.MathUtils.clamp(0.2 + 0.65 * u + jit, 0, 1));
      colors[v * 3] = c.r;
      colors[v * 3 + 1] = c.g;
      colors[v * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    // Orientation: scales lie against the body like shingles — the
    // long axis points down-out along the cone all the way up, only
    // steepening slightly toward the tip so the small top scales
    // close over the core instead of flaring out like a flower.
    // (Swinging the axis up near the tip left the core exposed and
    // the crown splayed like petals.)
    const alpha = THREE.MathUtils.degToRad(THREE.MathUtils.lerp(152, 138, t));
    const d = radial.clone().multiplyScalar(Math.sin(alpha));
    d.y = Math.cos(alpha);
    const zAxis = radial.clone().addScaledVector(d, -radial.dot(d)).normalize();
    const xAxis = new THREE.Vector3().crossVectors(d, zAxis).normalize();
    m.makeBasis(xAxis, d, zAxis);
    m.setPosition(radial.x * R * 0.92, y, radial.z * R * 0.92);
    geo.applyMatrix4(m);
    scaleGeos.push(geo);
  }
  const goldMat = new THREE.MeshStandardMaterial({
    vertexColors: true, metalness: 0.7, roughness: 0.32,
    emissive: 0x8a5a00, emissiveIntensity: 0.3,
    side: THREE.DoubleSide, flatShading: false,
  });
  const scales = new THREE.Mesh(mergeColoredGeometries(scaleGeos), goldMat);
  scales.castShadow = true;
  g.add(scales);
  // Tip: a short gold nub capping the spiral — a tall sharp cone
  // reads as a spike, not a pinecone tip.
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.18, 8), propMat(0xd99400, { metalness: 0.7, roughness: 0.3 }));
  tip.position.y = 1.62;
  g.add(tip);
  // Stem at the base.
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.055, 0.22, 6), propMat(0x6e451f));
  stem.position.y = 0.08;
  stem.rotation.z = 0.1;
  g.add(stem);
  g.scale.setScalar(s);
  return g;
}

// Colorize a (non-indexed) crystal geometry per facet: deep blue at
// the base grading to icy blue at the tip, with a deterministic
// jitter per facet direction so neighbouring facets catch the light
// differently. Faces sharing a plane share a shade (no seams).
function colorizeCrystalFaces(geo) {
  const src = geo.index ? geo.toNonIndexed() : geo;
  const p = src.attributes.position;
  let minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < p.count; i++) {
    minY = Math.min(minY, p.getY(i));
    maxY = Math.max(maxY, p.getY(i));
  }
  src.computeVertexNormals(); // non-indexed => flat face normals
  const norm = src.attributes.normal;
  const colors = new Float32Array(p.count * 3);
  const deep = new THREE.Color(0x1d4ed8);
  const mid = new THREE.Color(0x3a86ff);
  const ice = new THREE.Color(0xa8d8ff);
  const c = new THREE.Color();
  for (let f = 0; f < p.count; f += 3) {
    const cy = (p.getY(f) + p.getY(f + 1) + p.getY(f + 2)) / 3;
    const t = THREE.MathUtils.clamp((cy - minY) / Math.max(maxY - minY, 0.001), 0, 1);
    c.copy(deep).lerp(mid, THREE.MathUtils.clamp(t * 1.5, 0, 1));
    if (t > 0.72) c.lerp(ice, (t - 0.72) / 0.28);
    const nx = norm.getX(f), ny = norm.getY(f), nz = norm.getZ(f);
    const seg = Math.round(Math.atan2(nz, nx) / (Math.PI / 3));
    const band = Math.floor(t * 4);
    const h = Math.sin(seg * 12.9898 + band * 78.233) * 43758.5453;
    const jit = 0.85 + (h - Math.floor(h)) * 0.30;
    c.multiplyScalar(jit * (1 + 0.12 * ny));
    for (let k = 0; k < 3; k++) {
      colors[(f + k) * 3] = c.r;
      colors[(f + k) * 3 + 1] = c.g;
      colors[(f + k) * 3 + 2] = c.b;
    }
  }
  src.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return src;
}

// One hexagonal crystal spike in local space: pointed base, prism
// body, pyramid tip. Base sits at y = 0.
function makeHexSpike(r, h, tipH) {
  const base = new THREE.ConeGeometry(r * 1.12, h * 0.32, 6);
  base.rotateX(Math.PI); // apex down
  base.translate(0, h * 0.16, 0);
  const prism = new THREE.CylinderGeometry(r, r * 1.12, h, 6, 1);
  prism.translate(0, h * 0.32 + h / 2, 0);
  const tip = new THREE.ConeGeometry(r, tipH, 6);
  tip.translate(0, h * 1.32 + tipH / 2, 0);
  return colorizeCrystalFaces(mergePlainGeometries([base, prism, tip]));
}

// Blue star crystal: per the reference concept the crystals are BLUE,
// not gold — a faceted hexagonal crystal cluster. A tall main spike
// with a pointed base and pyramid tip, three smaller side spikes
// leaning out from the lower third, and a paler, strongly emissive
// inner spike visible through the slightly transparent outer facets
// as the crystal's glowing core. Facet colors grade from deep blue at
// the base to icy blue at the tips, so it reads cold, faceted and
// glowing — visually distinct from the warm gold pinecone.
export function buildStarCrystal(s = 1) {
  const g = new THREE.Group();
  const blueMat = new THREE.MeshStandardMaterial({
    vertexColors: true, metalness: 0.45, roughness: 0.14, flatShading: true,
    emissive: 0x0b2a6b, emissiveIntensity: 0.55,
    transparent: true, opacity: 0.84,
  });
  const paleMat = new THREE.MeshStandardMaterial({
    color: 0x90e0ef, metalness: 0.3, roughness: 0.1, flatShading: true,
    emissive: 0x48cae4, emissiveIntensity: 1.3,
  });
  // Main spike, rotated so a flat facet (not a ridge) faces the camera.
  const main = new THREE.Mesh(makeHexSpike(0.30, 1.15, 0.8), blueMat);
  main.rotation.y = Math.PI / 6;
  main.position.y = 0.15;
  main.castShadow = true;
  g.add(main);
  // Inner spike: paler, strongly emissive — the glowing core seen
  // through the outer facets.
  const inner = new THREE.Mesh(makeHexSpike(0.23, 1.05, 0.62), paleMat);
  inner.rotation.y = Math.PI / 6;
  inner.position.y = 0.22;
  g.add(inner);
  // Side spikes: three smaller crystals leaning out from the lower
  // third, at staggered azimuths.
  const sideGeos = [];
  const m = new THREE.Matrix4();
  const tilt = new THREE.Matrix4();
  const rotY = new THREE.Matrix4();
  const trans = new THREE.Matrix4();
  for (let k = 0; k < 3; k++) {
    const az = (k / 3) * Math.PI * 2 + 0.7;
    const geo = makeHexSpike(0.15 + (k % 2) * 0.03, 0.6, 0.42);
    tilt.makeRotationZ(-0.55);
    rotY.makeRotationY(az);
    trans.makeTranslation(Math.cos(az) * 0.30, 0.5, -Math.sin(az) * 0.30);
    m.multiplyMatrices(trans, rotY).multiply(tilt);
    geo.applyMatrix4(m);
    sideGeos.push(geo);
  }
  const sides = new THREE.Mesh(mergeColoredGeometries(sideGeos), blueMat);
  sides.castShadow = true;
  g.add(sides);
  // Thin pale ring around the cluster's base — the glow line where
  // the crystal meets the snow.
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.03, 6, 24), paleMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.26;
  g.add(ring);
  g.scale.setScalar(s);
  return g;
}

// Frozen lake / pond (reference concept: a blue ice patch with cracks
// in the snow). A flat, low-roughness ice disc with dark crack lines
// radiating across it and a snow rim — visually distinct from snow,
// rocks and ramps at speed.
export function buildFrozenLake(s = 1) {
  const g = new THREE.Group();
  const ice = new THREE.Mesh(
    new THREE.CircleGeometry(1.9 * s, 24),
    propMat(0x7fc8e8, { roughness: 0.12, metalness: 0.3, flatShading: false })
  );
  ice.rotation.x = -Math.PI / 2;
  ice.position.y = 0.04;
  g.add(ice);
  const deepIce = new THREE.Mesh(
    new THREE.CircleGeometry(1.2 * s, 20),
    propMat(0x2a7db5, { roughness: 0.1, metalness: 0.35, flatShading: false })
  );
  deepIce.rotation.x = -Math.PI / 2;
  deepIce.position.y = 0.05;
  g.add(deepIce);
  // Cracks: thin dark-blue boxes laid across the ice at angles.
  const crackMat = propMat(0x1d4e6b, { roughness: 0.6 });
  const rng = seededRandom(99);
  for (let i = 0; i < 6; i++) {
    const crack = new THREE.Mesh(new THREE.BoxGeometry((0.7 + rng() * 0.9) * s, 0.012, 0.035 * s), crackMat);
    const ang = rng() * Math.PI;
    crack.rotation.y = ang;
    crack.position.set((rng() - 0.5) * 1.2 * s, 0.06, (rng() - 0.5) * 1.2 * s);
    g.add(crack);
  }
  // Snow rim around the pond's edge.
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(1.9 * s, 0.22 * s, 8, 24),
    propMat(0xffffff, { roughness: 0.95, flatShading: false })
  );
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.06;
  rim.scale.z = 0.45;
  g.add(rim);
  return g;
}

// ---- ramp --------------------------------------------------------------

// Wooden jump ramp: angled planks with snow on top, triangular side
// supports (ExtrudeGeometry), a bright lip at the take-off edge, and
// cross-bracing underneath — clearly a ramp, not a flat board.
export function buildRamp(s = 1) {
  const g = new THREE.Group();
  const wood = propMat(0xc98f4e, { roughness: 0.8, flatShading: false });
  const woodDark = propMat(0x8a5a2b, { roughness: 0.85 });
  const snow = propMat(0xffffff, { roughness: 0.95, flatShading: false });
  const lipMat = propMat(0xffb703, { roughness: 0.5 });

  // Deck: one solid angled base, with four plank strips laid on top
  // of it (so the deck reads as one ramp, not floating boards), snow
  // dusting on the deck, and a bright lip at the take-off edge.
  // Deck angle +0.30 rad (~17°): rotation.x = +0.3 raises the -z
  // (take-off) end and lowers the +z (approach) end — a ramp the
  // sled rides UP and launches off. (Sign matters: -0.3 slopes it
  // the wrong way, high toward the rider, as a side-profile shot
  // proved.) Deck centre y 0.72 so the low end just touches the snow.
  const deck = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.14, 4.2), wood);
  deck.position.set(0, 0.72, 0);
  deck.rotation.x = 0.3;
  deck.castShadow = true;
  deck.receiveShadow = true;
  g.add(deck);
  for (let i = 0; i < 4; i++) {
    const plank = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.05, 4.2), i % 2 ? wood : woodDark);
    plank.position.set(-0.9 + i * 0.6, 0.81, 0);
    plank.rotation.x = 0.3;
    plank.castShadow = true;
    g.add(plank);
  }
  const snowTop = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.04, 3.9), snow);
  snowTop.position.set(0, 0.86, 0.15);
  snowTop.rotation.x = 0.3;
  g.add(snowTop);
  // Bright lip at the take-off edge: its bottom sits on the deck top
  // at the high end (deck top at z=-2 is y≈1.39), so it reads as the
  // ramp's edge, not a floating bar.
  const lip = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.16, 0.4), lipMat);
  lip.position.set(0, 1.47, -1.95);
  lip.rotation.x = 0.3;
  g.add(lip);
  // White chevron arrows ON TOP of the snow (centres just above the
  // snow surface, following the deck's slope) pointing up toward
  // take-off. Snow top at z is 0.88 + (0.15 - z) * tan(0.30).
  const chevronMat = propMat(0xffffff, { roughness: 0.6, flatShading: false });
  for (const cz of [0.6, -0.5]) {
    const cy = 0.89 + (0.15 - cz) * 0.309; // snow surface height at cz
    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.03, 0.22), chevronMat);
      arm.position.set(side * 0.45, cy, cz);
      arm.rotation.x = 0.3;
      arm.rotation.y = side * 0.6;
      g.add(arm);
    }
  }
  // Supports: solid triangular side panels under the deck. The deck
  // is a wedge — nearly on the ground at its low end (z=+2.1) and
  // ~1.2 m up at the take-off (z=-2.1) — so vertical legs only make
  // sense at the high end; a triangular panel (extruded from the
  // ramp's side elevation) genuinely holds the whole deck. Shape x
  // runs along the ramp, y is height; rotating +90° about Y maps
  // shape-x onto world -z and the extrusion onto world +x.
  const tri = new THREE.Shape();
  tri.moveTo(0, 0);
  tri.lineTo(4.2, 0);
  tri.lineTo(4.2, 1.32);
  tri.lineTo(0, 0);
  const triGeo = new THREE.ExtrudeGeometry(tri, { depth: 0.14, bevelEnabled: false });
  for (const sx of [-1.28, 1.14]) {
    const panel = new THREE.Mesh(triGeo, woodDark);
    panel.rotation.y = Math.PI / 2;
    panel.position.set(sx, 0, 2.1);
    panel.castShadow = true;
    panel.receiveShadow = true;
    g.add(panel);
  }
  // One crossbar between the panels, low down where the deck is high.
  const crossbar = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.5, 8), woodDark);
  crossbar.rotation.z = Math.PI / 2;
  crossbar.position.set(0, 0.45, -1.2);
  g.add(crossbar);
  g.scale.setScalar(s);
  return g;
}

// ---- fallen log --------------------------------------------------------

// Fallen log: a bark cylinder with growth rings on the cut ends
// (concentric torus rings), a snow stripe along the top, and a few
// broken branch stubs.
export function buildLog(s = 1, seed = 1) {
  const g = new THREE.Group();
  const rng = seededRandom(seed * 977 + 7);
  const bark = propMat(0x7a4a21, { roughness: 1 });
  const log = new THREE.Mesh(new THREE.CylinderGeometry(0.55 * s, 0.58 * s, 3.4 * s, 12), bark);
  log.rotation.z = Math.PI / 2;
  log.position.y = 0.55 * s;
  log.castShadow = true;
  log.receiveShadow = true;
  g.add(log);
  // Growth rings on both cut ends: concentric flat rings.
  for (const ex of [-1.7, 1.7]) {
    const end = new THREE.Mesh(new THREE.CircleGeometry(0.55 * s, 16), propMat(0xc89b6a, { roughness: 0.9 }));
    end.position.set(ex * s, 0.55 * s, 0);
    end.rotation.y = ex < 0 ? -Math.PI / 2 : Math.PI / 2;
    g.add(end);
    for (const [r, col] of [[0.4, 0xa9743a], [0.25, 0xc89b6a], [0.12, 0x8a5a2b]]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r * s, 0.02 * s, 6, 20), propMat(col, { roughness: 0.9 }));
      ring.position.set(ex * s + (ex < 0 ? -0.01 : 0.01), 0.55 * s, 0);
      ring.rotation.y = Math.PI / 2;
      g.add(ring);
    }
  }
  // Snow stripe along the top of the log.
  const snowLine = new THREE.Mesh(new THREE.BoxGeometry(3.2 * s, 0.14 * s, 0.62 * s), propMat(0xffffff, { roughness: 0.95 }));
  snowLine.position.y = 1.06 * s;
  g.add(snowLine);
  // Broken branch stubs.
  for (let i = 0; i < 3; i++) {
    const stub = new THREE.Mesh(new THREE.CylinderGeometry(0.05 * s, 0.08 * s, 0.4 * s, 6), bark);
    stub.position.set((rng() * 2 - 1) * 1.2 * s, (0.95 + rng() * 0.15) * s, (rng() - 0.5) * 0.6 * s);
    stub.rotation.z = (rng() - 0.5) * 1.4;
    g.add(stub);
  }
  return g;
}
