// environment.js — Powder Run "Golden Summit" environment (Checkpoint 2).
//
// One entry point for the whole mountain scene, wired into render.js
// with a single call:
//
//   import { buildEnvironment } from './environment.js';
//   this.environment = buildEnvironment(this.scene);   // constructor
//
// render.js already drives `this.environment.forest.update(dt, speed)`
// every frame, so buildEnvironment AUGMENTS that forest update to scroll
// the roadside scenery too (fences, lanterns, cabins, waterfall, lake):
// the returned `forest` is the real PineForest, and its `update` method
// is the combined one. The same function is also returned as
// `environment.update` for explicit use — call EXACTLY ONE of
// `environment.forest.update` / `environment.update` per frame, never
// both, or the scenery scrolls twice as fast as the world.
//
// What it builds (all procedural, no files, no network):
//   * the downhill snowfield, layered mountain ranges, slope-edge cliffs
//     and snow sparkles (from terrain.js — the single source of truth
//     for ground height, so nothing here can float above the terrain)
//   * the dense instanced pine forest (from trees.js — the 6 rebuilt
//     drooping-branch variants, softened so they read as snow-laden
//     boughs)
//   * alpine cabins with warm lit windows, warm lanterns on posts,
//     split-rail wooden fences along the route, a frozen waterfall on
//     the right cliff and a frozen lake — the Golden Summit landmarks
//     from the reference concept (blueprint only; the image itself is
//     never used in the game).
//
// Everything roadside scrolls with the world (fences, lanterns, cabins,
// waterfall, lake wrap back to the far end) so the slope never runs out
// of scenery; the mountains and cliffs are distant enough to stay put.
// Every object sits ON terrainHeight(x, z), never on the flat base
// slope, and casts/receives shadows like the rest of the scene.
//
// Imports: 'three', ground helpers from world.js/terrain.js and the
// forest from trees.js — all files owned by the environment builder.
// No gameplay, audio or HUD code lives here.

import * as THREE from 'three';
import { groundY, SLOPE_TILT } from './world.js';
import {
  terrainHeight,
  seededRandom,
  buildGround,
  buildMountains,
  buildCliffs,
  buildSparkles,
} from './terrain.js';
import { PineForest } from './trees.js';

// ---- shared material / geometry cache (reuse, never rebuild) -----------
const MAT_CACHE = new Map();
function mat(color, opts = {}) {
  const key = color + '|' + JSON.stringify(opts);
  let m = MAT_CACHE.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0, flatShading: true, ...opts });
    MAT_CACHE.set(key, m);
  }
  return m;
}

const GEO_CACHE = new Map();
function geo(key, make) {
  let g = GEO_CACHE.get(key);
  if (!g) {
    g = make();
    GEO_CACHE.set(key, g);
  }
  return g;
}
const boxGeo = (x, y, z) => geo(`box${x}|${y}|${z}`, () => new THREE.BoxGeometry(x, y, z));
const cylGeo = (rt, rb, h, s = 8) => geo(`cyl${rt}|${rb}|${h}|${s}`, () => new THREE.CylinderGeometry(rt, rb, h, s));
const sphGeo = (r, w = 10, h = 8) => geo(`sph${r}|${w}|${h}`, () => new THREE.SphereGeometry(r, w, h));
const coneGeo = (r, h, s = 7) => geo(`cone${r}|${h}|${s}`, () => new THREE.ConeGeometry(r, h, s));
const circGeo = (r, s = 24) => geo(`circ${r}|${s}`, () => new THREE.CircleGeometry(r, s));

// Jittered box (rock faces): vertices nudged so no two rocks share a
// face. `seg` sets the subdivision: more segments = smaller facets, so
// the jitter breaks up large flat faces instead of just skewing them.
function jitteredBox(w, h, d, rng, amt = 0.5, seg = [2, 3, 2]) {
  const g = new THREE.BoxGeometry(w, h, d, seg[0], seg[1], seg[2]);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    p.setX(i, p.getX(i) + (rng() - 0.5) * amt);
    p.setY(i, p.getY(i) + (rng() - 0.5) * amt * 0.6);
    p.setZ(i, p.getZ(i) + (rng() - 0.5) * amt);
  }
  g.computeVertexNormals();
  return g;
}

// ---- alpine cabin --------------------------------------------------------
// Log cabin, gable roof with snow slabs, warm lit windows, chimney and a
// woodpile. Faces +z (toward the rider/camera). Children are positioned
// relative to the cabin base (y = 0 at the ground), so the caller places
// the whole group at terrainHeight(x, z).
function makeCabin(rng) {
  const g = new THREE.Group();
  const wood = mat(0x7a5230);
  const woodDark = mat(0x5d3d22);
  const snow = mat(0xffffff, { roughness: 0.95 });
  const roofMat = mat(0x8a5f3c);

  const walls = new THREE.Mesh(boxGeo(3.4, 2.3, 2.8), wood);
  walls.position.y = 1.15;
  walls.castShadow = true;
  walls.receiveShadow = true;
  g.add(walls);

  // Gable roof: two sloped panels meeting at a ridge (ridge along z).
  for (const s of [-1, 1]) {
    const panel = new THREE.Mesh(boxGeo(2.15, 0.16, 3.3), roofMat);
    panel.position.set(s * 0.85, 2.9, 0);
    panel.rotation.z = -s * 0.62;
    panel.castShadow = true;
    g.add(panel);
    // Snow slab lying on the panel, offset along its normal.
    const slab = new THREE.Mesh(boxGeo(2.2, 0.12, 3.35), snow);
    slab.position.set(s * 0.93, 3.02, 0);
    slab.rotation.z = -s * 0.62;
    g.add(slab);
  }
  // Triangular gables front and back (ShapeGeometry, double-sided).
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-1.7, 2.3);
  gableShape.lineTo(1.7, 2.3);
  gableShape.lineTo(0, 3.51);
  gableShape.closePath();
  const gableGeo = new THREE.ShapeGeometry(gableShape);
  const gableMat = new THREE.MeshStandardMaterial({ color: 0x6b4526, roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
  const gableF = new THREE.Mesh(gableGeo, gableMat);
  gableF.position.z = 1.41;
  g.add(gableF);
  const gableB = new THREE.Mesh(gableGeo, gableMat);
  gableB.position.z = -1.41;
  gableB.rotation.y = Math.PI;
  g.add(gableB);

  // Chimney with a snow cap.
  const chimney = new THREE.Mesh(boxGeo(0.5, 1.3, 0.5), mat(0x8a8578));
  chimney.position.set(1.0, 3.3, -0.7);
  chimney.castShadow = true;
  g.add(chimney);
  const chimneySnow = new THREE.Mesh(boxGeo(0.6, 0.15, 0.6), snow);
  chimneySnow.position.set(1.0, 3.98, -0.7);
  g.add(chimneySnow);

  // Warm lit windows: emissive amber, no point lights (cheap, and the
  // glow reads at golden hour without any extra light in the scene).
  const windowMat = new THREE.MeshStandardMaterial({
    color: 0x2a1c10, emissive: 0xffb347, emissiveIntensity: 1.8, roughness: 0.4, metalness: 0,
  });
  for (const wx of [-0.95, 0.95]) {
    const win = new THREE.Mesh(boxGeo(0.55, 0.65, 0.06), windowMat);
    win.position.set(wx, 1.35, 1.41);
    g.add(win);
    const barV = new THREE.Mesh(boxGeo(0.06, 0.65, 0.08), woodDark);
    barV.position.set(wx, 1.35, 1.44);
    g.add(barV);
    const barH = new THREE.Mesh(boxGeo(0.55, 0.06, 0.08), woodDark);
    barH.position.set(wx, 1.35, 1.44);
    g.add(barH);
  }
  // Door.
  const door = new THREE.Mesh(boxGeo(0.8, 1.4, 0.08), mat(0x4a3220));
  door.position.set(0, 0.7, 1.42);
  g.add(door);

  // Woodpile beside the door.
  const logMat = mat(0x7a4a21);
  for (const [lx, ly, lz] of [[2.05, 0.17, 0.5], [2.05, 0.17, 0.85], [2.05, 0.48, 0.68]]) {
    const log = new THREE.Mesh(cylGeo(0.16, 0.16, 1.0, 7), logMat);
    log.rotation.x = Math.PI / 2;
    log.position.set(lx, ly, lz);
    log.castShadow = true;
    g.add(log);
  }

  // Snow mound at the base, so the cabin sits IN the snow, not on it.
  const mound = new THREE.Mesh(sphGeo(2.4, 10, 8), snow);
  mound.scale.set(1, 0.22, 0.9);
  mound.position.y = 0.02;
  mound.receiveShadow = true;
  g.add(mound);

  return g;
}

// ---- warm lantern --------------------------------------------------------
// Wooden post with an arm and a hanging amber lantern (emissive core +
// a faint transparent glow box — no point light, so six of them cost
// nothing at render time). Children relative to the post base.
function makeLantern() {
  const g = new THREE.Group();
  const post = new THREE.Mesh(cylGeo(0.09, 0.11, 2.4, 7), mat(0x4a3220));
  post.position.y = 1.2;
  post.castShadow = true;
  g.add(post);
  // Arm reaching toward the slope (caller rotates the group so the arm
  // points inward).
  const arm = new THREE.Mesh(boxGeo(0.7, 0.1, 0.1), mat(0x4a3220));
  arm.position.set(0.3, 2.32, 0);
  g.add(arm);
  // Lantern: dark frame, emissive amber core, cap and snow.
  const frame = new THREE.Mesh(boxGeo(0.3, 0.38, 0.3), mat(0x22223b, { roughness: 0.5, metalness: 0.4 }));
  frame.position.set(0.58, 2.02, 0);
  frame.castShadow = true;
  g.add(frame);
  const core = new THREE.Mesh(
    boxGeo(0.2, 0.26, 0.2),
    new THREE.MeshStandardMaterial({ color: 0x201505, emissive: 0xffb347, emissiveIntensity: 3.0, roughness: 0.4 })
  );
  core.position.set(0.58, 2.02, 0);
  g.add(core);
  const cap = new THREE.Mesh(coneGeo(0.24, 0.18, 4), mat(0x22223b, { roughness: 0.5, metalness: 0.4 }));
  cap.position.set(0.58, 2.28, 0);
  cap.rotation.y = Math.PI / 4;
  g.add(cap);
  const glow = new THREE.Mesh(
    boxGeo(0.6, 0.6, 0.6),
    new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.22, depthWrite: false })
  );
  glow.position.set(0.58, 2.02, 0);
  g.add(glow);
  const snowCap = new THREE.Mesh(sphGeo(0.14, 8, 6), mat(0xffffff, { roughness: 0.95 }));
  snowCap.scale.y = 0.5;
  snowCap.position.set(0, 2.42, 0);
  g.add(snowCap);
  return g;
}

// ---- frozen waterfall ----------------------------------------------------
// Procedural ice texture: vertical streaks on a DEEP blue gradient,
// drawn once on a canvas (local, no file, no network). The old
// texture ran pale cyan → mid blue with thin white streaks and read
// as a striped curtain; this one runs near-white at the top through
// saturated ice blue to deep blue at the base, with thick high-
// contrast white falls and dark blue shadow streaks, so the sheet
// reads as layered frozen water even before the geometry in front
// of it.
function makeFallsTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#dff3fd');
  grad.addColorStop(0.35, '#8ed0f2');
  grad.addColorStop(0.7, '#4aa5dd');
  grad.addColorStop(1, '#2a6fb0');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 256);
  const rng = seededRandom(5150);
  // Long vertical streaks: white ice, varying width and alpha.
  for (let i = 0; i < 60; i++) {
    const x = rng() * 128;
    const w = 2 + rng() * 9;
    ctx.fillStyle = `rgba(255,255,255,${0.30 + rng() * 0.50})`;
    ctx.fillRect(x, 0, w, 256);
  }
  // Bright highlight threads.
  for (let i = 0; i < 18; i++) {
    const x = rng() * 128;
    ctx.fillStyle = `rgba(255,255,255,${0.7 + rng() * 0.3})`;
    ctx.fillRect(x, rng() * 40, 1.5, 180 + rng() * 76);
  }
  // Cool blue shadow streaks for depth.
  for (let i = 0; i < 24; i++) {
    const x = rng() * 128;
    ctx.fillStyle = `rgba(20,80,140,${0.25 + rng() * 0.25})`;
    ctx.fillRect(x, 0, 2 + rng() * 6, 256);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// One frozen waterfall: layered blue ice on a blue-grey crag, with
// a frozen pool at its base. Children relative to the group origin
// (ground at the rock base); `side` = +1 puts it on the right cliff,
// -1 mirrors it to the left. `scale` shrinks the small far fall.
//
// The first versions were a single grey-brown jittered box with one
// flat striped plane on its face: from the chase view it read as a
// flat dark tower / striped curtain, not ice. This version rebuilds
// it as LAYERS, the way a real frozen fall reads:
//   * narrower blue-grey rock (no more warm brown slab) in three
//     overlapping masses, so the silhouette is a broken crag;
//   * a deep-blue streaked back sheet on a face group angled toward
//     the slope, standing proud of the jittered rock so no rock
//     vertex can poke through it;
//   * seven vertical ice COLUMNS of varying width, length, depth and
//     blue in front of the sheet — frozen curtain folds as geometry,
//     not texture — plus a bright luminous core strip;
//   * icicles hanging from the lip AND rising from the pool, more of
//     them and longer, and a brighter cyan pool.
// If this still reads as an unfinished slab in the verification
// stills, the honest outcome is to REMOVE the falls, not to keep
// polishing them — see the build note in the report.
function makeWaterfall(rng, side, scale) {
  const g = new THREE.Group();
  const rockMat = mat(0x6b7280, { roughness: 1 });
  const rockMat2 = mat(0x59616e, { roughness: 1 });
  const snow = mat(0xffffff, { roughness: 0.95 });

  // Main rock mass: narrower and cooler than the old 6.5 m brown slab,
  // sunk 2 m into the slope so its base never floats; gentler jitter
  // (1.0) so the ice face in front of it stays clear of rock vertices.
  const rock = new THREE.Mesh(jitteredBox(5.0, 14, 4.5, rng, 1.0, [3, 5, 3]), rockMat);
  rock.position.y = 5;
  rock.rotation.z = side * 0.05;
  rock.rotation.x = 0.04;
  rock.castShadow = true;
  rock.receiveShadow = true;
  g.add(rock);
  // Shoulder mass overlapping the main rock, offset back and to the
  // side, so the silhouette is a broken crag, not one slab.
  const shoulder = new THREE.Mesh(jitteredBox(3.6, 9, 3.5, rng, 1.0, [3, 4, 3]), rockMat2);
  shoulder.position.set(side * 2.2, 2.5, 1.6);
  shoulder.rotation.z = -side * 0.08;
  shoulder.rotation.y = 0.3;
  shoulder.castShadow = true;
  shoulder.receiveShadow = true;
  g.add(shoulder);
  // Top crag breaking the slab silhouette on the far side.
  const crag = new THREE.Mesh(jitteredBox(2.6, 5, 3.0, rng, 0.9, [2, 3, 2]), rockMat2);
  crag.position.set(-side * 1.2, 9.5, 1.2);
  crag.rotation.y = 0.5;
  crag.rotation.z = -side * 0.1;
  crag.castShadow = true;
  g.add(crag);
  // Snow lip crowning the rock.
  const lip = new THREE.Mesh(boxGeo(5.5, 1.0, 5), snow);
  lip.position.y = 12.2;
  lip.rotation.z = side * 0.04;
  g.add(lip);

  // Ice face: a sub-group angled toward the slope (like the old plane),
  // standing 0.65 m proud of the rock's nominal face so jittered rock
  // vertices (max +0.5 m) can never poke through the sheet. All ice
  // children live in this group's local space: +z faces the slope and
  // the chase camera, +y is up the fall, x runs across it.
  const face = new THREE.Group();
  face.position.set(-side * 3.15, 6.2, 0);
  face.rotation.y = -side * (Math.PI / 2 - 0.3);
  g.add(face);
  const iceMat = new THREE.MeshStandardMaterial({
    map: makeFallsTexture(), transparent: true, opacity: 0.96,
    roughness: 0.12, metalness: 0.08, side: THREE.DoubleSide,
    emissive: 0x0e2c44, emissiveIntensity: 0.5,
  });
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 12), iceMat);
  face.add(sheet);

  // Layered ice columns: frozen curtain folds as geometry. Seven
  // vertical slabs of varying width/length/depth/blue, the outer ones
  // shorter, so the face has real relief and the light catches
  // different folds. Colours run pale cyan at the edges to deep blue
  // in the middle, like the reference's layered fall.
  const colMats = [
    mat(0xd8f0fc, { roughness: 0.15, metalness: 0.1 }),
    mat(0x9fd8f2, { roughness: 0.15, metalness: 0.1 }),
    mat(0x6fbde4, { roughness: 0.12, metalness: 0.1 }),
    mat(0x4a9fd8, { roughness: 0.12, metalness: 0.1 }),
  ];
  for (let k = 0; k < 7; k++) {
    const w = 0.35 + rng() * 0.45;
    const h = 7 + rng() * 4.5;
    const col = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.28), colMats[k % 4]);
    col.position.set(-1.5 + k * 0.5 + (rng() - 0.5) * 0.15, (rng() - 0.5) * 0.8, 0.18 + rng() * 0.22);
    col.rotation.z = (rng() - 0.5) * 0.06;
    face.add(col);
  }
  // Bright luminous core: a narrow pale strip down the middle that
  // catches the eye like the reference fall's bright centre.
  const core = new THREE.Mesh(
    new THREE.PlaneGeometry(0.9, 11),
    new THREE.MeshBasicMaterial({ color: 0xe8f7ff, transparent: true, opacity: 0.55, depthWrite: false })
  );
  core.position.set(0.2, 0, 0.6);
  face.add(core);

  // Icicles hanging from the top lip and rising from the pool.
  const iceCone = mat(0xd8eefb, { roughness: 0.15 });
  for (let k = 0; k < 8; k++) {
    const ic = new THREE.Mesh(coneGeo(0.14 + rng() * 0.14, 0.6 + rng() * 1.4, 6), iceCone);
    ic.position.set(-1.7 + k * 0.48, 5.7, 0.3 + rng() * 0.15);
    ic.rotation.x = Math.PI; // point down
    face.add(ic);
  }
  for (let k = 0; k < 5; k++) {
    const ic = new THREE.Mesh(coneGeo(0.18 + rng() * 0.12, 0.5 + rng() * 0.8, 6), iceCone);
    ic.position.set(-1.5 + k * 0.7, -5.7, 0.25 + rng() * 0.15);
    face.add(ic);
  }

  // Frozen pool at the base, in front of the falls: sunk low with its
  // downhill edge hidden by snow lumps, so it sits IN the slope
  // instead of floating above it like a shelf. Brighter cyan now, to
  // read as ice rather than a grey disc.
  const pool = new THREE.Mesh(
    new THREE.CylinderGeometry(1.8, 1.8, 0.5, 24),
    mat(0x7ec8ee, { roughness: 0.08, metalness: 0.3 })
  );
  pool.position.set(-side * 2.6, -0.7, 0);
  pool.scale.z = 0.75;
  pool.receiveShadow = true;
  g.add(pool);
  for (let k = 0; k < 3; k++) {
    const lump = new THREE.Mesh(sphGeo(0.6 + rng() * 0.4, 8, 6), snow);
    lump.scale.y = 0.4;
    lump.position.set(-side * (4.2 + rng() * 0.6), -0.35, -1.2 + k * 1.2);
    g.add(lump);
  }

  g.scale.setScalar(scale);
  return g;
}

// ---- frozen lake ---------------------------------------------------------
// Flat glossy ice ellipse with a darker centre, pale cracks and a rim of
// snow lumps + snow-covered rocks. Children relative to the lake centre.
function makeFrozenLake(rng) {
  const g = new THREE.Group();
  const ice = new THREE.Mesh(
    circGeo(6.5, 28),
    mat(0x8fd0e8, { roughness: 0.08, metalness: 0.3 })
  );
  ice.rotation.x = -Math.PI / 2;
  ice.scale.set(1.35, 1, 1);
  ice.position.y = 0.08;
  ice.receiveShadow = true;
  g.add(ice);
  // Darker deep-water centre.
  const deep = new THREE.Mesh(
    circGeo(4.5, 24),
    mat(0x5fb2d8, { roughness: 0.06, metalness: 0.35 })
  );
  deep.rotation.x = -Math.PI / 2;
  deep.scale.set(1.35, 1, 1);
  deep.position.y = 0.12;
  g.add(deep);
  // Pale cracks.
  const crackMat = mat(0xe8f6ff, { roughness: 0.3 });
  for (let k = 0; k < 3; k++) {
    const crack = new THREE.Mesh(boxGeo(2.2 + rng() * 1.2, 0.02, 0.07), crackMat);
    crack.position.set((rng() - 0.5) * 5, 0.15, (rng() - 0.5) * 4);
    crack.rotation.y = rng() * Math.PI;
    g.add(crack);
  }
  // Snow rim: small flattened lumps around the edge, hiding the disc's
  // seam. Kept small and flat: the first version's big round lumps read
  // as separate snowballs sitting on the ice.
  const snow = mat(0xffffff, { roughness: 0.95 });
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2 + rng() * 0.4;
    const lump = new THREE.Mesh(sphGeo(0.5 + rng() * 0.3, 8, 6), snow);
    lump.scale.y = 0.25;
    lump.position.set(Math.cos(a) * 7.9, 0.1, Math.sin(a) * 6.0);
    lump.receiveShadow = true;
    g.add(lump);
  }
  // Two snow-covered rocks at the rim: small and sunk, so they read as
  // rocks, not as giant faceted boulders perched on the ice (the first
  // version's 0.9 m rocks read as floating balls from the chase view).
  for (const [rx, rz] of [[7.5, 2.5], [-7.0, -3.5]]) {
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.55, 0), mat(0x8d99ae, { roughness: 1 }));
    rock.position.set(rx, 0.15, rz);
    rock.rotation.set(0.4, 0.7, 0.2);
    rock.castShadow = true;
    g.add(rock);
    const cap = new THREE.Mesh(sphGeo(0.4, 8, 6), snow);
    cap.scale.y = 0.45;
    cap.position.set(rx, 0.55, rz);
    g.add(cap);
  }
  return g;
}

// ---- alpine peaks (Checkpoint 2 rework) --------------------------------
// One alpine peak: a cone whose vertices are jittered hard (radial +
// vertical) so no face stays flat, with per-vertex two-tone colour —
// snow above a noisy snowline, rock below, warm on the sunlit (+x)
// flank and cool blue-grey in shadow. This is the layer the old build
// lacked: the terrain.js peaks read as flat beige triangles because
// they are smooth cones in one rock tone under peach fog; these sit
// closer, darker and rougher, and frame the valley from the flanks.
function makeAlpinePeak(rng, radius, height) {
  const geo = new THREE.ConeGeometry(radius, height, 12, 6);
  const p = geo.attributes.position;
  const colors = new Float32Array(p.count * 3);
  const rockWarm = new THREE.Color(0x8a7a68);
  const rockCool = new THREE.Color(0x5f6f8e);
  const rockDark = new THREE.Color(0x4a5872);
  const snow = new THREE.Color(0xffffff);
  const snowShade = new THREE.Color(0xdfe8f5);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x0 = p.getX(i);
    const y0 = p.getY(i);
    const z0 = p.getZ(i);
    const hFrac = (y0 + height / 2) / height; // 0 base, 1 tip
    let x = x0;
    let z = z0;
    let y = y0;
    if (hFrac > 0.02 && hFrac < 0.98) {
      const jr = 0.72 + rng() * 0.55;
      x = x0 * jr;
      z = z0 * jr;
      y = y0 + (rng() - 0.5) * height * 0.05;
      p.setX(i, x);
      p.setY(i, y);
      p.setZ(i, z);
    }
    const snowline = 0.52 + 0.14 * Math.sin(x * 0.08 + height) + (rng() - 0.5) * 0.1;
    if (hFrac > snowline) {
      c.copy(snow).lerp(snowShade, rng() * 0.4);
    } else {
      c.copy(rockCool).lerp(rockWarm, Math.max(0, x / radius) * 0.7 + rng() * 0.2);
      if (hFrac < 0.25) c.lerp(rockDark, 0.4);
    }
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  geo.translate(0, height / 2, 0); // origin at the base
  return new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 1, metalness: 0, flatShading: true,
  }));
}

// ---- sky clouds + sun glow (Checkpoint 2 rework) ------------------------
// Soft 3D cloud puffs: flattened ellipsoid clusters, warm-lit below.
// MeshBasicMaterial, unfogged (fog would wash them to peach at this
// distance), mostly white with a warm variant — they read as clouds
// against the blue gradient, not as flat backdrop blobs. They drift
// slowly sideways and wrap; scrollScenery drives them.
function makeClouds(scene) {
  const rng = seededRandom(31337);
  const mats = [
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, fog: false }),
    new THREE.MeshBasicMaterial({ color: 0xffe2c8, transparent: true, opacity: 0.75, fog: false }),
  ];
  const clouds = [];
  for (let i = 0; i < 9; i++) {
    const cl = new THREE.Group();
    const puffs = 3 + Math.floor(rng() * 3);
    for (let k = 0; k < puffs; k++) {
      const s = new THREE.Mesh(sphGeo(1, 10, 8), mats[k % 2]);
      s.scale.set(6 + rng() * 9, 1.6 + rng() * 1.3, 3 + rng() * 3);
      s.position.set((k - puffs / 2) * 6 + (rng() - 0.5) * 4, (rng() - 0.5) * 1.5, (rng() - 0.5) * 4);
      cl.add(s);
    }
    cl.position.set((rng() * 2 - 1) * 220, 55 + rng() * 45, -150 - rng() * 130);
    scene.add(cl);
    clouds.push({ g: cl, speed: 0.3 + rng() * 0.5 });
  }
  return clouds;
}

// Soft radial glow around the low sun disc (terrain.js puts the disc at
// (-58, 58, -190)): a big transparent plane with a warm radial falloff,
// just in front of the disc, so the sun reads as glowing instead of a
// flat pale circle. Fog:false, depthWrite off.
function makeSunGlow(scene) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, 'rgba(255, 236, 190, 0.85)');
  g.addColorStop(0.35, 'rgba(255, 205, 130, 0.4)');
  g.addColorStop(1, 'rgba(255, 190, 110, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(150, 150),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.5, fog: false, depthWrite: false })
  );
  plane.position.set(-58, 58, -189);
  plane.lookAt(0, 5, 10);
  scene.add(plane);
  return plane;
}

// ---- the environment -----------------------------------------------------

export function buildEnvironment(scene) {
  const group = new THREE.Group();
  scene.add(group);

  // Sky: owned by render.js _applyCoolSky() (cool blue above, warm gold
  // low band), applied AFTER buildEnvironment — the peach gradient this
  // file used to set here was the single biggest beige source in the old
  // build and is intentionally gone. What this file adds to the sky
  // instead: drifting 3D cloud puffs and a soft glow around the low sun
  // disc (makeClouds / makeSunGlow below), which sit in front of the
  // gradient and never fight it.

  // Terrain, mountains, cliffs, sparkles: the heightfield everything
  // else stands on. (buildMountains also adds the low golden sun disc.)
  buildGround(scene);
  buildMountains(scene);
  buildCliffs(scene);
  buildSparkles(scene);

  // Sky extras (the gradient itself is render.js _applyCoolSky):
  // drifting cloud puffs and a soft glow around the low sun disc.
  const clouds = makeClouds(scene);
  makeSunGlow(scene);

  // The forest.
  const forest = new PineForest(scene, 175);

  const rng = seededRandom(20261202);

  // ---- alpine peaks: the close, rough, two-tone flanking ranges --------
  // [x, z, height, radius] — near flanks frame the valley like the
  // reference, mid flanks layer behind them, far flanks sit near the
  // fog limit so they read as hazy blue giants (atmospheric depth).
  // No far-centre row: fog far is 230 m, so anything past z=-210 is
  // 100% fog colour and invisible; the terrain.js ridges already cover
  // the far centre.
  const ALPINE_PEAKS = [
    [-105, -85, 62, 78], [-135, -120, 55, 88],
    [105, -85, 58, 74], [130, -120, 66, 92],
    [-95, -160, 70, 95], [-150, -180, 48, 70],
    [98, -155, 60, 84], [150, -175, 50, 72],
    [-130, -205, 80, 100], [135, -200, 85, 105],
    // Centre range: two big peaks rising above the terrain.js near
    // range in the middle of the view, so the horizon centre reads as
    // rough two-tone mountains, not smooth pale triangles. Placed
    // clear of the sun disc (-58, 58, -190): at the disc's x the
    // left peak's surface is ~36 m, below the disc's 58 m, so the sun
    // stays visible above it.
    [75, -185, 90, 80], [-120, -190, 80, 85],
  ];
  for (const [px, pz, ph, pr] of ALPINE_PEAKS) {
    const peak = makeAlpinePeak(rng, pr, ph);
    peak.position.set(px, groundY(pz) - 4, pz);
    group.add(peak);
  }

  // ---- cabins (4) ----
  const cabins = [];
  const cabinSpots = [
    { x: 21, z: -45, s: 1.0 },
    { x: 24, z: -105, s: 1.1 },
    { x: -22, z: -80, s: 0.95 },
    { x: -25, z: -140, s: 0.85 },
  ];
  for (const spot of cabinSpots) {
    const cabin = makeCabin(rng);
    cabin.position.set(spot.x, terrainHeight(spot.x, spot.z), spot.z);
    cabin.rotation.y = (rng() - 0.5) * 0.5;
    cabin.scale.setScalar(spot.s);
    group.add(cabin);
    cabins.push({ g: cabin, x: spot.x, z: spot.z, s: spot.s });
  }

  // ---- split-rail fences, both edges of the route ----
  // Instanced: one mesh for all posts, one for all rails. Segments are
  // 6 m long, from z = +12 to z = -174, and scroll with the world.
  const FENCE_X = 15.4;
  const FENCE_WRAP = 192; // 32 segments * 6 m
  const fenceSegs = [];
  for (const side of [-1, 1]) {
    for (let i = 0; i < 32; i++) fenceSegs.push({ side, z: 12 - i * 6 });
  }
  const postMesh = new THREE.InstancedMesh(
    boxGeo(0.18, 1.15, 0.18), mat(0x5d3d22), fenceSegs.length * 2
  );
  const railMesh = new THREE.InstancedMesh(
    boxGeo(0.13, 0.15, 5.9), mat(0x7a5230), fenceSegs.length * 2
  );
  postMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  railMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  postMesh.castShadow = true;
  postMesh.frustumCulled = false;
  railMesh.frustumCulled = false;
  group.add(postMesh);
  group.add(railMesh);

  // ---- lanterns (6), on the fence line ----
  const lanterns = [];
  const lanternSpots = [
    { side: -1, z: -8 }, { side: 1, z: -31 }, { side: -1, z: -54 },
    { side: 1, z: -77 }, { side: -1, z: -100 }, { side: 1, z: -123 },
  ];
  for (const spot of lanternSpots) {
    const lamp = makeLantern();
    // Arm points inward, toward the slope: rotate so +x (the arm) faces
    // the centre (side -1 faces +x already; side +1 turns around).
    lamp.rotation.y = spot.side < 0 ? 0 : Math.PI;
    lamp.position.set(spot.side * FENCE_X, 0, spot.z);
    group.add(lamp);
    lanterns.push({ g: lamp, side: spot.side, z: spot.z });
  }
  const LANTERN_WRAP = 138; // 6 lanterns * 23 m

  // ---- frozen waterfalls: big one on the right cliff, small on the left ----
  // The main fall sits tucked into the cliff line (x = 25.5) so it reads
  // as water coming out of the cliff, not as a freestanding tower on
  // the slope (the first version at x = 23 loomed over the fence line).
  const fallsMain = makeWaterfall(rng, 1, 0.9);
  fallsMain.position.set(25.5, terrainHeight(25.5, -65), -65);
  group.add(fallsMain);
  const fallsSmall = makeWaterfall(rng, -1, 0.55);
  fallsSmall.position.set(-26, terrainHeight(-26, -125), -125);
  group.add(fallsSmall);
  const falls = [
    { g: fallsMain, x: 25.5, z: -65, side: 1 },
    { g: fallsSmall, x: -26, z: -125, side: -1 },
  ];

  // ---- frozen lake (left side, mid-distance) ----
  const lake = makeFrozenLake(rng);
  lake.position.set(-21, terrainHeight(-21, -55), -55);
  group.add(lake);
  const lakeState = { g: lake, x: -21, z: -55 };

  // ---- scrolling ---------------------------------------------------------
  const dummy = new THREE.Object3D();
  const SCROLL_WRAP = 186;

  function writeFences() {
    let pi = 0;
    let ri = 0;
    for (const seg of fenceSegs) {
      const x = seg.side * FENCE_X;
      for (const dz of [-3, 3]) {
        dummy.position.set(x, terrainHeight(x, seg.z + dz) + 0.42, seg.z + dz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        postMesh.setMatrixAt(pi++, dummy.matrix);
      }
      for (const ry of [0.55, 0.95]) {
        dummy.position.set(x, terrainHeight(x, seg.z) + ry, seg.z);
        dummy.rotation.set(SLOPE_TILT, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        railMesh.setMatrixAt(ri++, dummy.matrix);
      }
    }
    postMesh.instanceMatrix.needsUpdate = true;
    railMesh.instanceMatrix.needsUpdate = true;
  }
  writeFences();

  function placeOnGround(obj, x, z) {
    obj.position.set(x, terrainHeight(x, z), z);
  }

  // Scroll the roadside scenery with the world (the forest scrolls in
  // its own update, called first). Wraps keep the distribution uniform.
  function scrollScenery(dt, speed) {
    // Clouds drift sideways even when the world speed is 0 (title
    // screen), so they move before the dz === 0 early return below.
    for (const cl of clouds) {
      cl.g.position.x += cl.speed * dt;
      if (cl.g.position.x > 260) cl.g.position.x = -260;
    }
    const dz = speed * dt;
    if (dz === 0) return;

    for (const seg of fenceSegs) {
      seg.z += dz;
      if (seg.z > 15) seg.z -= FENCE_WRAP;
    }
    writeFences();

    for (const lamp of lanterns) {
      lamp.z += dz;
      if (lamp.z > 15) lamp.z -= LANTERN_WRAP;
      placeOnGround(lamp.g, lamp.side * FENCE_X, lamp.z);
    }
    for (const cabin of cabins) {
      cabin.z += dz;
      if (cabin.z > 16) {
        cabin.z -= SCROLL_WRAP;
        cabin.x = (rng() < 0.5 ? -1 : 1) * (19 + rng() * 8);
        cabin.g.rotation.y = (rng() - 0.5) * 0.5;
      }
      placeOnGround(cabin.g, cabin.x, cabin.z);
    }
    for (const fall of falls) {
      fall.z += dz;
      if (fall.z > 16) fall.z -= SCROLL_WRAP;
      placeOnGround(fall.g, fall.x, fall.z);
    }
    lakeState.z += dz;
    if (lakeState.z > 16) {
      lakeState.z -= SCROLL_WRAP;
      lakeState.x = -lakeState.x; // alternate sides each time round
    }
    placeOnGround(lakeState.g, lakeState.x, lakeState.z);
  }

  // The combined per-frame update: forest first, then the scenery.
  // render.js already calls environment.forest.update every frame, so
  // the forest's update IS this function (see the header note) — the
  // same function is also returned as environment.update for explicit
  // use. Call exactly one of them per frame, never both.
  const forestUpdate = forest.update.bind(forest);
  function update(dt, speed) {
    forestUpdate(dt, speed);
    scrollScenery(dt, speed);
  }
  forest.update = update;

  return { group, update, forest };
}
