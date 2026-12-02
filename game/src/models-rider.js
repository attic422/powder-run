// models-rider.js — Powder Run winter rider and wooden sled.
//
// Deliberately crafted procedural models, no crude box primitives:
// the rider's puffer jacket is a LatheGeometry profile with puff
// segments and quilt seams, the scarf is a custom tapered flat tube
// with a wave and fringe, goggles are lens + strap, the backpack has
// straps, buckles, pockets and a bottle, and the sled's runners are
// TubeGeometry swept along a curve that curls up at the front and
// continues back as a hand rail the rider actually grips. Sled slats
// are beveled extrusions with a procedural wood-grain texture, held
// off the runners by posts at every slat. All geometry is original,
// built from Three.js primitives and curves.
//
// Coordinate convention: forward is -z (the sled nose and the rider's
// face point toward -z), up is +y, ground is y = 0. The rider is
// built seated at ground level: the seat (butt) rests at slat height
// (y ~ 0.22), boots flat on the front slats, hands closed around the
// sled's side rails at (±0.42, 0.55, -0.35).

import * as THREE from 'three';

const MAT_CACHE = new Map();
export function riderMat(color, opts = {}) {
  const key = color + '|' + JSON.stringify(opts);
  let m = MAT_CACHE.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, flatShading: false, ...opts });
    MAT_CACHE.set(key, m);
  }
  return m;
}

// Deterministic pseudo-random (mulberry32) so textures and fur read
// the same on every load.
function mulberry32(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Jitter a geometry's vertices along their radial direction (from the
// geometry origin) by up to ±amount — used for fur / pom-pom fluff.
function jitterGeometry(geo, amount, seed) {
  const rand = mulberry32(seed);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = v.clone().normalize();
    const d = (rand() - 0.5) * 2 * amount;
    v.addScaledVector(n, d);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

// A limb segment between two points: a capsule swept along the segment,
// so arms and legs read as curved tubes instead of boxes.
export function limbBetween(a, b, radius, material) {
  const start = new THREE.Vector3(...a);
  const end = new THREE.Vector3(...b);
  const dir = new THREE.Vector3().subVectors(end, start);
  const len = dir.length();
  const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(radius, len, 6, 12), material);
  mesh.position.copy(start).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  mesh.castShadow = true;
  return mesh;
}

// A thin ring (torus) wrapped around a limb segment at fraction t
// along it, oriented perpendicular to the limb — quilt seams on the
// sleeves, cuff bands at the wrists.
function ringOnLimb(a, b, t, radius, tube, material) {
  const start = new THREE.Vector3(...a);
  const end = new THREE.Vector3(...b);
  const dir = new THREE.Vector3().subVectors(end, start).normalize();
  const mesh = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 6, 18), material);
  mesh.position.copy(start).addScaledVector(dir, t * start.distanceTo(end));
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
  mesh.castShadow = true;
  return mesh;
}

// Rounded-rectangle shape, for extruding beveled slats / frames.
function roundedRectShape(w, h, r) {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

// Procedural wood-grain texture (canvas, no network): long grain
// streaks along x plus a couple of knots. Falls back to null outside
// a browser (node import) so the module stays import-safe.
let WOOD_TEX = null;
function woodTexture() {
  if (WOOD_TEX) return WOOD_TEX;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#c08d55';
  ctx.fillRect(0, 0, 256, 128);
  const rand = mulberry32(20261201);
  for (let i = 0; i < 90; i++) {
    const y = rand() * 128;
    const w = 30 + rand() * 200;
    const x = rand() * 256 - 20;
    const dark = rand() > 0.5;
    ctx.strokeStyle = dark
      ? `rgba(90, 55, 20, ${0.08 + rand() * 0.18})`
      : `rgba(235, 195, 135, ${0.06 + rand() * 0.12})`;
    ctx.lineWidth = 0.6 + rand() * 2.2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.bezierCurveTo(x + w * 0.3, y + (rand() - 0.5) * 6, x + w * 0.7, y + (rand() - 0.5) * 6, x + w, y + (rand() - 0.5) * 4);
    ctx.stroke();
  }
  for (let k = 0; k < 2; k++) {
    const kx = 30 + rand() * 196, ky = 20 + rand() * 88;
    for (let r = 7; r > 0; r -= 2) {
      ctx.strokeStyle = `rgba(80, 48, 18, ${0.10 + (7 - r) * 0.02})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(kx, ky, r * 1.8, r, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  if ('colorSpace' in tex) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  WOOD_TEX = tex;
  return tex;
}

// A tube along a curve with a radius that tapers along its length and
// an elliptical cross-section flattened against a fixed up vector, so
// a scarf reads as a flat band, not a hose. Frames are built from the
// curve tangent and world-up, never from twisting Frenet frames.
function taperedFlatTube(curve, tubularSegments, radialSegments, radiusFn, flatten) {
  const positions = [];
  const uvs = [];
  const indices = [];
  const up = new THREE.Vector3(0, 1, 0);
  const P = new THREE.Vector3();
  const T = new THREE.Vector3();
  const N = new THREE.Vector3();
  const B = new THREE.Vector3();
  const off = new THREE.Vector3();
  for (let i = 0; i <= tubularSegments; i++) {
    const t = i / tubularSegments;
    curve.getPointAt(t, P);
    curve.getTangentAt(t, T);
    N.crossVectors(T, up).normalize();
    if (N.lengthSq() < 0.5) N.set(1, 0, 0);
    B.crossVectors(T, N).normalize();
    const r = radiusFn(t);
    for (let j = 0; j <= radialSegments; j++) {
      const a = (j / radialSegments) * Math.PI * 2;
      const sin = Math.sin(a), cos = Math.cos(a);
      off.set(0, 0, 0).addScaledVector(N, cos * r).addScaledVector(B, sin * r * flatten);
      positions.push(P.x + off.x, P.y + off.y, P.z + off.z);
      uvs.push(t, j / radialSegments);
    }
  }
  for (let i = 0; i < tubularSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * (radialSegments + 1) + j;
      const b = a + radialSegments + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// ---- sled --------------------------------------------------------------

// Wooden sled: two curved steel runners that curl up at the front and
// continue back as hand rails, five beveled wooden slats with varied
// tones and real grain, a post under every slat tying it to the
// runners, crossbars, a front handle bar and a rope loop.
export function buildSled() {
  const g = new THREE.Group();
  const tex = woodTexture();
  const slatTints = [0xf2e2c8, 0xe8cfa5, 0xdfc090, 0xf5e8d2, 0xe2c69a];
  const steel = riderMat(0xd8dce2, { roughness: 0.35, metalness: 0.7 });
  const steelDark = riderMat(0x9aa1a8, { roughness: 0.4, metalness: 0.7 });
  const woodDark = riderMat(0x6e451f, { roughness: 0.8 });

  // Runners: steel tube running the sled's length at y 0.07, curling
  // up at the front and bending back into a hand rail at y ~0.55 —
  // the rail the rider's hands grip. One continuous tube per side,
  // exactly like a real wooden sled's steel runner.
  const railGrip = { y: 0.55, z: -0.35 };
  for (const sx of [-0.42, 0.42]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx, 0.07, 0.95),
      new THREE.Vector3(sx, 0.07, 0.30),
      new THREE.Vector3(sx, 0.07, -0.55),
      new THREE.Vector3(sx, 0.09, -0.80),
      new THREE.Vector3(sx, 0.18, -0.95),
      new THREE.Vector3(sx, 0.34, -1.03),
      new THREE.Vector3(sx, 0.50, -1.02),
      new THREE.Vector3(sx, 0.56, -0.90),
      new THREE.Vector3(sx, 0.56, -0.65),
      new THREE.Vector3(sx, railGrip.y, railGrip.z),
      new THREE.Vector3(sx, 0.54, -0.20),
    ]);
    const runner = new THREE.Mesh(new THREE.TubeGeometry(curve, 40, 0.055, 10, false), steel);
    runner.castShadow = true;
    g.add(runner);
    // Runner tip cap where the tube ends at the back of the rail.
    const endCap = new THREE.Mesh(new THREE.SphereGeometry(0.058, 10, 8), steelDark);
    endCap.position.set(sx, 0.54, -0.20);
    g.add(endCap);
  }
  // Front handle bar: a steel arc joining the two runner curls.
  const barCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.42, 0.42, -1.03),
    new THREE.Vector3(-0.25, 0.52, -1.06),
    new THREE.Vector3(0, 0.55, -1.07),
    new THREE.Vector3(0.25, 0.52, -1.06),
    new THREE.Vector3(0.42, 0.42, -1.03),
  ]);
  const frontBar = new THREE.Mesh(new THREE.TubeGeometry(barCurve, 16, 0.04, 8, false), steel);
  frontBar.castShadow = true;
  g.add(frontBar);

  // Five slats: beveled extrusions (rounded-rect shape, bevel on all
  // edges), each a different tint over the shared grain texture, so
  // they read as individual planks with visible grain.
  const slatGeo = new THREE.ExtrudeGeometry(roundedRectShape(0.98, 0.30, 0.04), {
    depth: 0.045, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2, curveSegments: 6,
  });
  slatGeo.rotateX(-Math.PI / 2);
  const slatZs = [-0.62, -0.26, 0.10, 0.46, 0.82];
  for (let i = 0; i < 5; i++) {
    const z = slatZs[i];
    const mat = tex
      ? new THREE.MeshStandardMaterial({ map: tex, color: slatTints[i], roughness: 0.75, metalness: 0 })
      : riderMat(slatTints[i], { roughness: 0.75 });
    const slat = new THREE.Mesh(slatGeo, mat);
    slat.position.set(0, 0.16, z);
    slat.castShadow = true;
    slat.receiveShadow = true;
    g.add(slat);
    // Bolt heads where the posts meet the slat, one per side.
    for (const sx of [-0.42, 0.42]) {
      const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.012, 10), steelDark);
      bolt.position.set(sx, 0.216, z);
      g.add(bolt);
    }
  }

  // Structural posts: one under EVERY slat on both sides, tying the
  // slats down to the runners so nothing floats.
  for (const z of slatZs) {
    for (const sx of [-0.42, 0.42]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.038, 0.10, 8), woodDark);
      post.position.set(sx, 0.115, z);
      post.castShadow = true;
      g.add(post);
    }
  }
  // Structural crossbars under the slats, joining the two runners.
  for (const z of [-0.55, 0.10, 0.75]) {
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.86, 8), woodDark);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(0, 0.12, z);
    bar.castShadow = true;
    g.add(bar);
  }
  // Front rope handle: a small loop hanging from the front bar.
  const ropeCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.18, 0.50, -1.05),
    new THREE.Vector3(0, 0.38, -1.18),
    new THREE.Vector3(0.18, 0.50, -1.05),
  ]);
  const rope = new THREE.Mesh(
    new THREE.TubeGeometry(ropeCurve, 12, 0.025, 6, false),
    riderMat(0xd9c9a8, { roughness: 1 })
  );
  g.add(rope);
  return g;
}

// ---- rider -------------------------------------------------------------

// Winter rider: quilted puffer jacket (lathe profile with puff
// bulges + seam rings), fur-trimmed collar, yellow scarf streaming
// behind, goggles with lenses + strap, brown backpack with straps,
// buckles, pockets and a blue bottle, arms long enough to grip the
// sled's side rails, legs bent with boots flat on the front slats.
// Seated at ground level: seat at y ~0.22, facing -z.
export function buildRider() {
  const g = new THREE.Group();
  const parka = riderMat(0xd7263d, { roughness: 0.7 });
  const parkaDark = riderMat(0xa81e30, { roughness: 0.7 });
  const dark = riderMat(0x2b2d42, { roughness: 0.85 });
  const skin = riderMat(0xf2c79b, { roughness: 0.6 });
  const mustard = riderMat(0xffc400, { roughness: 0.8 }); // concept yellow scarf
  const furWhite = riderMat(0xf5f0e6, { roughness: 1 });
  const lensMat = riderMat(0x1b2a4a, { roughness: 0.12, metalness: 0.65 });

  // Puffer torso: lathe profile with alternating bulges — the puff
  // segments of a quilted jacket — flattened front-to-back, leaning
  // slightly forward. Torso base sits at y 0.20 (seat level).
  const TORSO_Y = 0.20, TORSO_Z = 0.10, LEAN = 0.26;
  const profile = [
    new THREE.Vector2(0.02, 0),
    new THREE.Vector2(0.28, 0.02),
    new THREE.Vector2(0.36, 0.10),
    new THREE.Vector2(0.325, 0.20),
    new THREE.Vector2(0.375, 0.30),
    new THREE.Vector2(0.335, 0.40),
    new THREE.Vector2(0.385, 0.50),
    new THREE.Vector2(0.345, 0.60),
    new THREE.Vector2(0.36, 0.68),
    new THREE.Vector2(0.28, 0.76),
    new THREE.Vector2(0.14, 0.80),
  ];
  const torso = new THREE.Mesh(new THREE.LatheGeometry(profile, 20), parka);
  torso.scale.set(1, 1, 0.72);
  torso.position.set(0, TORSO_Y, TORSO_Z);
  torso.rotation.x = LEAN;
  torso.castShadow = true;
  g.add(torso);
  // Quilt seams: thin dark rings around the torso at each puff dip.
  // A dip at profile height h sits at y = TORSO_Y + h*cos(LEAN),
  // z = TORSO_Z - h*sin(LEAN); the ring is squashed in z like the torso.
  for (const [h, r] of [[0.20, 0.325], [0.40, 0.335], [0.60, 0.345]]) {
    const seam = new THREE.Mesh(new THREE.TorusGeometry(r, 0.012, 6, 24), parkaDark);
    seam.rotation.x = Math.PI / 2 - LEAN;
    seam.position.set(0, TORSO_Y + h * Math.cos(LEAN), TORSO_Z - h * Math.sin(LEAN));
    seam.scale.set(1, 0.72, 1);
    g.add(seam);
  }
  // Hem band at the jacket bottom.
  const hem = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.025, 6, 24), parkaDark);
  hem.rotation.x = Math.PI / 2 - LEAN;
  hem.position.set(0, TORSO_Y + 0.06 * Math.cos(LEAN), TORSO_Z - 0.06 * Math.sin(LEAN));
  hem.scale.set(1, 0.72, 1);
  g.add(hem);
  // Zipper: a thin dark strip down the front of the jacket, riding
  // just proud of the torso surface (front surface runs z ≈ -0.22
  // at the waist to ≈ -0.32 at the chest).
  const zipper = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.5, 0.02), dark);
  zipper.position.set(0, 0.68, -0.27);
  zipper.rotation.x = LEAN;
  g.add(zipper);
  const zipPull = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 0.015), riderMat(0xc9a227, { metalness: 0.6, roughness: 0.35 }));
  zipPull.position.set(0, 0.52, -0.225);
  zipPull.rotation.x = LEAN;
  g.add(zipPull);
  // Chest pocket (left chest) with a flap.
  const chestPocket = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.04), parkaDark);
  chestPocket.position.set(0.20, 0.78, -0.31);
  chestPocket.rotation.x = LEAN;
  chestPocket.castShadow = true;
  g.add(chestPocket);
  const chestFlap = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.045), parka);
  chestFlap.position.set(0.20, 0.85, -0.315);
  chestFlap.rotation.x = LEAN;
  g.add(chestFlap);
  // Side pockets at the waist, half-embedded in the jacket sides.
  for (const sx of [-1, 1]) {
    const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.18), parkaDark);
    pocket.position.set(sx * 0.36, 0.42, -0.02);
    pocket.castShadow = true;
    g.add(pocket);
    const pocketFlap = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.05, 0.18), parka);
    pocketFlap.position.set(sx * 0.36, 0.50, -0.02);
    g.add(pocketFlap);
  }
  // Collar: a raised ring at the neck.
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.05, 8, 20), parkaDark);
  collar.rotation.x = Math.PI / 2 - LEAN;
  collar.position.set(0, 0.98, -0.08);
  g.add(collar);

  // Backpack (per the reference concept: brown leather pack with a
  // flap, buckles and shoulder straps, worn on the rider's back).
  // Torso back surface at y 0.70 is z ≈ 0.25; the pack front sits
  // just proud of it so the pack reads as worn, not floating.
  const packMat = riderMat(0x6b4423, { roughness: 0.75 });
  const packDark = riderMat(0x4e2f16, { roughness: 0.8 });
  const pack = new THREE.Mesh(new THREE.SphereGeometry(0.28, 18, 14), packMat);
  pack.scale.set(1, 1.15, 0.62);
  pack.position.set(0, 0.68, 0.40);
  pack.rotation.x = LEAN;
  pack.castShadow = true;
  g.add(pack);
  const packFlap = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 12), packDark);
  packFlap.scale.set(1, 0.62, 0.55);
  packFlap.position.set(0, 0.84, 0.47);
  packFlap.rotation.x = LEAN;
  g.add(packFlap);
  // Buckles: small gold clasps on the flap, with strap ends below.
  for (const sx of [-0.11, 0.11]) {
    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.09, 0.02), riderMat(0xc9a227, { metalness: 0.6, roughness: 0.35 }));
    buckle.position.set(sx, 0.78, 0.60);
    buckle.rotation.x = LEAN;
    g.add(buckle);
    const strapEnd = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.12, 0.015), packDark);
    strapEnd.position.set(sx, 0.68, 0.585);
    strapEnd.rotation.x = LEAN;
    g.add(strapEnd);
  }
  // Front pocket on the pack (faces backwards, visible from the rear)
  // with a zipper line.
  const packPocket = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10), packMat);
  packPocket.scale.set(0.7, 0.5, 0.25);
  packPocket.position.set(0, 0.62, 0.56);
  g.add(packPocket);
  const packZip = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.015, 0.01), dark);
  packZip.position.set(0, 0.66, 0.615);
  g.add(packZip);
  // Top handle loop.
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.02, 6, 14), packDark);
  handle.position.set(0, 1.02, 0.40);
  g.add(handle);
  // Shoulder straps: tubes from the pack top, over the shoulders,
  // down the chest to the waist — resting on the jacket front.
  for (const sx of [-1, 1]) {
    const strapCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * 0.15, 0.88, 0.52),
      new THREE.Vector3(sx * 0.19, 0.97, 0.16),
      new THREE.Vector3(sx * 0.21, 0.92, -0.14),
      new THREE.Vector3(sx * 0.21, 0.80, -0.315),
      new THREE.Vector3(sx * 0.20, 0.60, -0.295),
      new THREE.Vector3(sx * 0.18, 0.42, -0.235),
    ]);
    const strapMesh = new THREE.Mesh(new THREE.TubeGeometry(strapCurve, 20, 0.035, 8, false), packDark);
    strapMesh.castShadow = true;
    g.add(strapMesh);
    // Chest buckle where the two straps meet the waist.
    const chestBuckle = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.05, 0.02), riderMat(0xc9a227, { metalness: 0.6, roughness: 0.35 }));
    chestBuckle.position.set(sx * 0.19, 0.55, -0.29);
    chestBuckle.rotation.x = LEAN;
    g.add(chestBuckle);
  }
  // Side pockets on the pack; the right one holds the blue bottle.
  for (const sx of [-1, 1]) {
    const pocket = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.2, 10), packDark);
    pocket.position.set(sx * 0.28, 0.62, 0.40);
    g.add(pocket);
  }
  const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.16, 8), riderMat(0x3a86ff, { roughness: 0.3 }));
  bottle.position.set(0.29, 0.78, 0.40);
  g.add(bottle);
  const bottleCap = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.03, 8), riderMat(0xe8f4ff, { roughness: 0.4 }));
  bottleCap.position.set(0.29, 0.87, 0.40);
  g.add(bottleCap);
  // Rolled map in the left side pocket.
  const mapRoll = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.12, 8), riderMat(0xefe3c8, { roughness: 0.9 }));
  mapRoll.position.set(-0.29, 0.76, 0.40);
  mapRoll.rotation.z = 0.15;
  g.add(mapRoll);

  // Head: skin sphere, beanie + pom-pom, goggles with strap and
  // lenses, and a real face — nose, mouth and cheeks — so the front
  // view is not blank.
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.26, 20, 16), skin);
  head.position.set(0, 1.22, -0.06);
  head.castShadow = true;
  g.add(head);
  // Beanie (per the reference concept: a red knit beanie with a pink
  // pom-pom, NOT a helmet) — squashed sphere cap, ribbed band, pom-pom.
  const beanie = new THREE.Mesh(
    new THREE.SphereGeometry(0.27, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
    riderMat(0xd7263d, { roughness: 0.9 })
  );
  beanie.position.set(0, 1.26, -0.06);
  beanie.scale.y = 0.9;
  beanie.castShadow = true;
  g.add(beanie);
  const beanieBand = new THREE.Mesh(new THREE.TorusGeometry(0.265, 0.045, 8, 20), parkaDark);
  beanieBand.rotation.x = Math.PI / 2;
  beanieBand.position.set(0, 1.24, -0.06);
  g.add(beanieBand);
  const beanieBand2 = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.03, 8, 20), riderMat(0xd7263d, { roughness: 0.9 }));
  beanieBand2.rotation.x = Math.PI / 2;
  beanieBand2.position.set(0, 1.30, -0.06);
  g.add(beanieBand2);
  const pomPom = new THREE.Mesh(jitterGeometry(new THREE.SphereGeometry(0.09, 12, 10), 0.015, 77), riderMat(0xef476f, { roughness: 1 }));
  pomPom.position.set(0, 1.56, -0.06);
  pomPom.castShadow = true;
  g.add(pomPom);
  const pomPom2 = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), riderMat(0xf78ca2, { roughness: 1 }));
  pomPom2.position.set(0.05, 1.60, -0.04);
  g.add(pomPom2);
  // Fur-trimmed collar: a noise-displaced torus so the fur reads
  // soft and irregular, plus fluff tufts around it.
  const furCollar = new THREE.Mesh(
    jitterGeometry(new THREE.TorusGeometry(0.21, 0.075, 10, 24), 0.018, 42),
    furWhite
  );
  furCollar.rotation.x = Math.PI / 2 - LEAN;
  furCollar.position.set(0, 1.00, -0.08);
  furCollar.castShadow = true;
  g.add(furCollar);
  for (let k = 0; k < 8; k++) {
    const ang = (k / 8) * Math.PI * 2;
    const fluff = new THREE.Mesh(
      jitterGeometry(new THREE.SphereGeometry(0.04 + (k % 3) * 0.008, 8, 6), 0.008, 100 + k),
      furWhite
    );
    fluff.position.set(Math.cos(ang) * 0.22, 1.02 + Math.sin(ang) * 0.03, -0.06 + Math.sin(ang) * 0.15);
    g.add(fluff);
  }
  // Goggle strap: a dark band around the head.
  const strap = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.035, 8, 24), dark);
  strap.rotation.x = Math.PI / 2;
  strap.position.set(0, 1.25, -0.06);
  strap.scale.set(1, 1, 1.05);
  g.add(strap);
  // Goggle frame: a beveled rounded-rect extrusion, sitting proud of
  // the face, with two glossy lenses. Sized to the face (the head is
  // 0.52 across) so the goggles read as goggles, not a visor.
  const frameGeo = new THREE.ExtrudeGeometry(roundedRectShape(0.38, 0.14, 0.05), {
    depth: 0.05, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 2, curveSegments: 8,
  });
  const frame = new THREE.Mesh(frameGeo, dark);
  frame.position.set(0, 1.25, -0.34);
  frame.rotation.x = 0.08;
  frame.castShadow = true;
  g.add(frame);
  for (const sx of [-0.095, 0.095]) {
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.03, 16), lensMat);
    lens.rotation.x = Math.PI / 2;
    lens.position.set(sx, 1.25, -0.355);
    g.add(lens);
    // Lens glint: a tiny pale disc on the upper lens edge.
    const glint = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.032, 8), riderMat(0xbfd9ff, { roughness: 0.2, metalness: 0.3 }));
    glint.rotation.x = Math.PI / 2;
    glint.position.set(sx - 0.025, 1.275, -0.356);
    g.add(glint);
  }
  // Face: nose, smile and cheeks on the -z side of the head.
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.07, 10), skin);
  nose.rotation.x = -Math.PI / 2;
  nose.position.set(0, 1.16, -0.33);
  g.add(nose);
  const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.016, 0.012), riderMat(0x8a4a3a, { roughness: 0.7 }));
  mouth.position.set(0, 1.10, -0.298);
  mouth.rotation.z = 0.06;
  g.add(mouth);
  for (const sx of [-1, 1]) {
    const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), riderMat(0xf2a58e, { roughness: 0.7 }));
    cheek.scale.set(1, 0.8, 0.5);
    cheek.position.set(sx * 0.11, 1.13, -0.27);
    g.add(cheek);
  }

  // Scarf: a ring around the neck plus a trailing end that streams
  // behind AND to the rider's left (reference concept: the yellow
  // scarf blows out to the side as the sled runs). The tail is a
  // tapered FLAT tube with a gentle vertical wave, so it reads as a
  // scarf band, not a hose — plus fringe and snowflake marks.
  const scarfRing = new THREE.Mesh(new THREE.TorusGeometry(0.20, 0.055, 8, 20), mustard);
  scarfRing.rotation.x = Math.PI / 2 - LEAN;
  scarfRing.position.set(0, 1.03, -0.06);
  g.add(scarfRing);
  const scarfKnot = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), mustard);
  scarfKnot.scale.set(1, 0.8, 1);
  scarfKnot.position.set(-0.17, 1.02, 0.06);
  g.add(scarfKnot);
  const scarfCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.17, 1.02, 0.06),
    new THREE.Vector3(-0.31, 1.08, 0.30),
    new THREE.Vector3(-0.47, 1.02, 0.58),
    new THREE.Vector3(-0.59, 1.08, 0.84),
    new THREE.Vector3(-0.63, 1.00, 1.08),
    new THREE.Vector3(-0.59, 1.06, 1.28),
  ]);
  const scarfTail = new THREE.Mesh(
    taperedFlatTube(scarfCurve, 30, 10, (t) => 0.095 - 0.045 * t, 0.6),
    mustard
  );
  scarfTail.castShadow = true;
  g.add(scarfTail);
  // Fringe at the end of the scarf tail, fanned across its width.
  for (let i = 0; i < 5; i++) {
    const fringe = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.10, 0.014), mustard);
    fringe.position.set(-0.59 + (i - 2) * 0.035, 1.00, 1.32);
    fringe.rotation.x = 0.3;
    fringe.rotation.z = (i - 2) * 0.18;
    g.add(fringe);
  }
  // Snowflake marks on the scarf tail (concept: yellow scarf with white
  // snowflakes) — each a tiny white asterisk of three crossed bars,
  // lying flat on the tail's top surface.
  const flakeMat = riderMat(0xffffff, { roughness: 0.9 });
  for (const [fx, fy, fz] of [[-0.39, 1.10, 0.44], [-0.56, 1.10, 0.72], [-0.62, 1.08, 1.00]]) {
    for (let k = 0; k < 3; k++) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.012, 0.02), flakeMat);
      bar.position.set(fx, fy, fz);
      bar.rotation.y = (k * Math.PI) / 3;
      g.add(bar);
    }
  }

  // Arms: LONG enough to reach the sled's side rails. Shoulder ->
  // elbow swung wide -> wrist at the rail -> gloved hand closed
  // around the rail (finger torus + palm + thumb).
  for (const sx of [-1, 1]) {
    const shoulder = [sx * 0.33, 0.82, -0.04];
    const elbow = [sx * 0.52, 0.68, -0.20];
    const wrist = [sx * 0.425, 0.57, -0.32];
    const grip = [sx * 0.42, 0.55, -0.35];
    g.add(limbBetween(shoulder, elbow, 0.105, parka));
    g.add(limbBetween(elbow, wrist, 0.09, parka));
    // Quilt seam rings on the sleeves.
    g.add(ringOnLimb(shoulder, elbow, 0.5, 0.108, 0.012, parkaDark));
    g.add(ringOnLimb(elbow, wrist, 0.5, 0.093, 0.012, parkaDark));
    // Cuff band at the wrist.
    g.add(ringOnLimb(elbow, wrist, 0.92, 0.095, 0.028, parkaDark));
    // Glove: palm mitt + finger torus wrapped around the rail +
    // thumb on the inner side, so the hand reads as gripping.
    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.10, 12, 10), dark);
    glove.scale.set(0.95, 1.05, 1.25);
    glove.position.set(grip[0], grip[1] - 0.02, grip[2] + 0.02);
    glove.castShadow = true;
    g.add(glove);
    const fingers = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.03, 8, 14), dark);
    fingers.position.set(...grip);
    g.add(fingers);
    g.add(limbBetween([sx * 0.40, 0.58, -0.35], [sx * 0.35, 0.60, -0.37], 0.028, dark));
  }

  // Legs: seated with knees raised — thigh forward-up, shin down to
  // the boot flat on the front slat, toes pointing forward.
  for (const sx of [-1, 1]) {
    const hip = [sx * 0.20, 0.30, 0.10];
    const knee = [sx * 0.22, 0.52, -0.30];
    const ankle = [sx * 0.22, 0.30, -0.55];
    g.add(limbBetween(hip, knee, 0.13, dark));
    g.add(limbBetween(knee, ankle, 0.11, dark));
    // Boot: a shaft (cylinder) plus a foot (rounded, forward-pointing)
    // in dark brown, with a sole and a cuff at the top of the shaft.
    const bootMat = riderMat(0x4a3220, { roughness: 0.6 });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.18, 12), bootMat);
    shaft.position.set(sx * 0.22, 0.28, -0.55);
    shaft.castShadow = true;
    g.add(shaft);
    const bootCuff = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.02, 6, 14), riderMat(0x6b4a2f, { roughness: 0.7 }));
    bootCuff.rotation.x = Math.PI / 2;
    bootCuff.position.set(sx * 0.22, 0.37, -0.55);
    g.add(bootCuff);
    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 10), bootMat);
    foot.scale.set(1, 0.65, 1.5);
    foot.position.set(sx * 0.22, 0.27, -0.65);
    foot.castShadow = true;
    g.add(foot);
    // Boot sole: a thin darker strip under the foot, resting on the slat.
    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.03, 0.36), riderMat(0x2b2118, { roughness: 0.9 }));
    sole.position.set(sx * 0.22, 0.225, -0.65);
    g.add(sole);
  }

  // Golden pinecone badge pinned to the parka, riding on the chest.
  const badge = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.15, 8), riderMat(0xffb703, { metalness: 0.5, roughness: 0.35 }));
  badge.position.set(0.19, 0.74, -0.315);
  badge.rotation.x = Math.PI - LEAN;
  g.add(badge);
  return g;
}

// Rider seated on the sled, as seen in the game. The rider is built
// at ground level already seated at slat height, so no offset is
// needed — the hands land exactly on the sled's side rails.
export function buildRiderOnSled() {
  const g = new THREE.Group();
  g.add(buildSled());
  g.add(buildRider());
  return g;
}
