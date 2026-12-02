// render.js — Powder Run visuals, Checkpoint 2 (gameplay integration).
//
// The Checkpoint 1 models are wired into the playable game here:
//   * rider + wooden sled — buildRiderOnSled() from models-rider.js
//   * rocks, snowmen, pinecones, star crystals, frozen lakes, ramps and
//     logs — models-props.js
//   * pines — buildPineVariant() from models-trees.js (cached + cloned,
//     so the heavy swept-branch geometry is built once per variant)
//   * bare trees — createBareTreeGroup() from trees.js
//   * terrain, mountains, cliffs, forest — buildEnvironment() from
//     environment.js (the environment builder's file)
// The v1 primitives they replace are gone, including the two v1 bugs the
// Checkpoint 1 team found: the snowman's face now sits on +z (toward the
// camera) via buildSnowman, and the ramp now slopes the right way via
// buildRamp. Penguins, foxes, rabbits, gaps and snow mounds keep the v1
// builders — Checkpoint 1 did not replace them.
//
// New in this checkpoint: a close third-person chase camera like the
// reference concept (rider large in frame, strong downhill perspective,
// dynamic FOV with speed, subtle banking), sled tracks pressed into the
// snow behind the sled, and pooled powder spray when carving or landing.
// The hot loop allocates nothing per frame: tracks and spray write into
// preallocated buffers. All art is procedural Three.js geometry with
// flat/vertex colours. No textures, no copied assets, no network.

import * as THREE from 'three';
import { groundY } from './world.js';
import { terrainHeight } from './terrain.js';
import { buildRiderOnSled } from './models-rider.js';
import {
  buildRock, buildSnowman, buildPinecone, buildStarCrystal,
  buildFrozenLake, buildRamp, buildLog,
} from './models-props.js';
import { buildPineVariant } from './models-trees.js';
import { createBareTreeGroup } from './trees.js';
import { buildEnvironment } from './environment.js';
import { buildSky } from './sky.js';

// ---- shared material / geometry caches (perf: reuse, never rebuild) ----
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
const coneGeo = (r, h, s = 7) => geo(`cone${r}|${h}|${s}`, () => new THREE.ConeGeometry(r, h, s));
const cylGeo = (rt, rb, h, s = 6) => geo(`cyl${rt}|${rb}|${h}|${s}`, () => new THREE.CylinderGeometry(rt, rb, h, s));
const sphGeo = (r, w = 12, h = 10) => geo(`sph${r}|${w}|${h}`, () => new THREE.SphereGeometry(r, w, h));
const boxGeo = (x, y, z) => geo(`box${x}|${y}|${z}`, () => new THREE.BoxGeometry(x, y, z));
const circGeo = (r, s = 18) => geo(`circ${r}|${s}`, () => new THREE.CircleGeometry(r, s));

// One built pine per variant, cloned per entity so the swept-branch
// geometry is built once and shared (clone shares geometry/material).
const PINE_VARIANT_CACHE = new Map();
function pineVariant(i) {
  let g = PINE_VARIANT_CACHE.get(i);
  if (!g) {
    g = buildPineVariant(i);
    PINE_VARIANT_CACHE.set(i, g);
  }
  return g;
}

// Soft round sprite for Points clouds. A bare THREE.PointsMaterial
// renders hard white SQUARES (that was the snowfall flakes and the
// powder spray); a radial-gradient canvas texture makes each point a
// soft round puff/flake. One shared texture, created once.
let SOFT_DOT = null;
function softDotTexture() {
  if (SOFT_DOT) return SOFT_DOT;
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
  SOFT_DOT = new THREE.CanvasTexture(c);
  return SOFT_DOT;
}

// Sled-track ribbon: twin ruts pressed into the snow, each with a
// raised ridge of displaced powder along both edges — not two flat
// white lines. Per sample, per runner: 4 verts (outer ridge edge,
// rut outer edge, rut inner edge, inner ridge edge), so each runner
// renders as 3 strips: pale ridge / shadowed blue rut / pale ridge.
// The rut sits lower (+0.10 m) and reads deep steel blue (pressed,
// shadowed snow); the ridges sit higher (+0.16 m) and read bright
// white (fresh powder thrown up by the runners). Colours fade with
// age from fresh-pressed blue toward plain snow.
const TRAIL_MAX = 40; // samples; one per 0.8 m => ~32 m of track
const TRAIL_SPACING = 0.8;
const TRACK_RUT_FRESH = new THREE.Color(0x2f6cb0); // fresh pressed rut, deep steel blue — must read against white snow even after ACES + warm sun (the old 0x6ea3d8 washed out to pale blue-white in stills)
const TRACK_RUT_OLD = new THREE.Color(0xb9cfe8); // old rut, back toward snow — still visibly blue, not white
const TRACK_RIDGE_FRESH = new THREE.Color(0xffffff); // fresh powder ridge
const TRACK_RIDGE_OLD = new THREE.Color(0xf2f6fb); // settled ridge

// Powder-spray pool: one Points cloud, fixed size, no allocation.
// FINAL POLISH: 900 slots (was 700) — longer-lived particles at a
// higher rate need the headroom.
const SPRAY_MAX = 900;
const SPRAY_FOG = new THREE.Color(0xc9d6ec); // spray fades toward the cool fog
// Spray tint: powder starts as a cool blue-grey (0.80, 0.87, 0.97),
// NOT pure white. Pure-white puffs are invisible against the white
// snow in stills — the revision proved the spray exists in motion but
// it does not read in a frozen frame. Shadowed powder at sunset IS
// blue-violet (the hemisphere fill), so a cool tint still reads as
// snow while separating from the sunlit white slope.

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // Colour management (the beige-snow fix, part 1 of 2): the old build
    // set no tone mapping and no output colour space, so the warm sun
    // and warm hemisphere clipped white snow straight to warm beige.
    // ACES filmic rolls warm highlights off toward white instead of
    // clipping them to sand, and sRGB output keeps material colours in
    // the space they were authored in. Exposure 1.15 keeps the snow
    // bright without blowing the sunlit crests out.
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    // Exposure 1.05 (was 1.15): the sunset sky is bright near the sun,
    // and the extra headroom keeps sunlit snow WHITE instead of
    // clipping it to warm beige.
    this.renderer.toneMappingExposure = 1.05;
    this.scene = new THREE.Scene();
    // Sunset sky: the procedural dome in sky.js (deep violet zenith,
    // pink/orange horizon, FBM clouds, low warm sun) replaces the old
    // flat canvas gradient. scene.background stays as a fallback colour
    // in case the dome ever fails to render — it is never visible when
    // the dome is up. Fog is a pale mauve-pink so distant peaks melt
    // into sunset haze instead of cold blue; range unchanged (55–230 m).
    this.scene.background = new THREE.Color(0x8a6fb0);
    this.scene.fog = new THREE.Fog(0xc2b2d4, 55, 230);

    // Close chase camera (reference concept): the rider is large in
    // frame, the slope runs away downhill ahead of them. The camera
    // tracks the rider's x TIGHTLY (0.85) so the rider stays near the
    // centre of the frame even at the slope edges — looser tracking
    // let the rider drift to the screen edge and half out of frame.
    //
    // Camera presets, measured against the reference concept at
    // 1920x1080 in live play (score >= 20, dist > 150 m; rider
    // screen-height fraction = sled base to pompom top projected
    // through the live camera; full corridor |x| <= 14 visible at
    // 20/30/45 m ahead in every preset). Checkpoint 2 rework,
    // prep/checkpoint2/cam-compare.mjs:
    //   current — rejected Checkpoint 2 camera (dist 5.8, rider 23.1%)
    //   close   — dist 3.6, height 2.0, FOV 56 (rider 41.4% — too big:
    //             the rider's head crosses frame centre and blocks the
    //             middle of the view)
    //   mid     — dist 4.4, height 2.35, FOV 58 (rider 32.2% — inside
    //             the 25–35% target, rider centre low in frame like
    //             the reference; CHOSEN default)
    //   wide    — dist 5.2, height 2.7, FOV 60 (rider 26.0% — in range
    //             but barely better than current)
    // The shipped default is `mid`. (The old `?cam=<name>` URL
    // override was removed in the final polish: no debug/test hooks
    // ship in the release build — the camera is the `mid` preset,
    // always.)
    const CAM_PRESETS = {
      current: { dist: 5.8, height: 3.0, lookY: 1.1, fov: 60, fovMax: 74 },
      close: { dist: 3.6, height: 2.0, lookY: 1.15, fov: 56, fovMax: 68 },
      mid: { dist: 4.4, height: 2.35, lookY: 1.15, fov: 58, fovMax: 70 },
      wide: { dist: 5.2, height: 2.7, lookY: 1.1, fov: 60, fovMax: 72 },
    };
    const camName = 'mid';
    this.camPreset = CAM_PRESETS[camName];
    this.camName = camName;
    this.camera = new THREE.PerspectiveCamera(this.camPreset.fov, 1, 0.1, 500);
    this.camera.position.set(0, this.camPreset.height, this.camPreset.dist);
    this.camFov = this.camPreset.fov;

    // Lighting: LOW warm sunset sun + cool violet sky fill. The sun
    // sits ahead-left at ~14° elevation, along the same azimuth as the
    // sky dome's sun (sky.js SUN_DIR) and the terrain sun disc, so the
    // light, the visible sun and the shadows all agree. Warm key
    // (0xffab5e) from the front-left lights the -x faces and the tops;
    // the cool fill from behind/above the chase camera lights the
    // camera-facing (+z) sides; the violet hemisphere keeps shadowed
    // snow BLUE-VIOLET (not black, not beige). Long shadows: the low
    // sun throws them toward +x/+z, i.e. toward the camera, like the
    // reference's long soft shadows across the snow.
    //
    // LIGHT DIRECTIONS (for the vegetation work — these are the values
    // the other builders should light against):
    //   sun  (-16, 20, -55), warm 0xffab5e, intensity 3.0 — low in the
    //     west (-x), ahead of the rider, ~19° elevation.
    //   fill (10, 16, 24), cool 0xd8e4ff, intensity 1.3 — behind and
    //     above the chase camera. This is what lights the camera-facing
    //     sides of the pines, rider and props; 1.3 because the lower sun
    //     lights the tops less than the old 30° sun did.
    //   hemi sky 0x8fa8e0 / ground 0x5f7398, intensity 0.75 — BLUE sky
    //     bounce (the first sunset version used a violet 0x9a86d8, which
    //     turned shadowed snow lilac instead of the reference's blue)
    //     so shadowed snow reads BLUE and shadow sides stay readable.
    // Shadow map 2048, frustum tightened to ±24 m around the rider
    // (was 1024 / ±30 m), bias -0.0004 + normalBias 0.03: crisp
    // contact shadows under rider/sled/trees without acne on the snow.
    const hemi = new THREE.HemisphereLight(0x8fa8e0, 0x5f7398, 0.75);
    this.scene.add(hemi);
    this.hemi = hemi;
    const sun = new THREE.DirectionalLight(0xffab5e, 3.0);
    sun.position.set(-16, 20, -55);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -24;
    sun.shadow.camera.right = 24;
    sun.shadow.camera.top = 24;
    sun.shadow.camera.bottom = -24;
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 110;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    this.scene.add(sun);
    this.sun = sun;
    const fill = new THREE.DirectionalLight(0xd8e4ff, 1.3);
    fill.position.set(10, 16, 24);
    this.scene.add(fill);
    this.fill = fill;

    // Terrain, mountains, cliffs and the edge forest (environment.js).
    // buildEnvironment may return helpers (e.g. a scrolling PineForest);
    // the renderer drives any returned forest with the world speed.
    this.environment = buildEnvironment(this.scene);
    // Sunset sky dome (sky.js), applied AFTER buildEnvironment: the
    // dome is a shader sphere, so nothing can overwrite it the way the
    // old canvas gradient could be overwritten. The environment's
    // sun-glow plane and the terrain sun disc share the dome's sun
    // direction (SUN_DIR), so all three agree.
    this.skyDome = buildSky(this.scene);
    this._buildRider();
    this._buildSnowfall();
    this._buildTracks();
    this._buildSpray();

    this.entityMeshes = new Map(); // entity id -> THREE.Group
    this.time = 0;
    this._wasGrounded = true;
    this._landT = 0; // 1 just after landing, eases to 0 (squash + dip)
    this._camX = 0;
    this._camY = this.camPreset.height;
    this._lastTrailDist = 0;
  }

  resize(w, h) {
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // (Sky is the shader dome in sky.js now — see buildSky() above.
  // The old _applyCoolSky canvas gradient is deleted: a flat 2-stop
  // gradient was the single biggest gap vs the reference, and the dome
  // replaces it entirely.)

  _buildRider() {
    // Checkpoint 1 rider seated on the Checkpoint 1 wooden sled.
    const g = buildRiderOnSled();
    // Warm light on the rider so the sled and parka pop against the snow.
    const warm = new THREE.PointLight(0xffd9a0, 6, 12, 2);
    warm.position.set(0, 3, 2);
    g.add(warm);
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    g.position.set(0, 0, 0);
    this.scene.add(g);
    this.rider = g;
  }

  _buildSnowfall() {
    // Two flake layers — fine flakes and bigger soft flakes — denser than
    // before and with varied fall speeds.
    this.snowLayers = [];
    const layers = [
      { count: 1100, size: 0.14, opacity: 0.8 },
      { count: 350, size: 0.32, opacity: 0.65 },
    ];
    for (const L of layers) {
      const pos = new Float32Array(L.count * 3);
      const vel = new Float32Array(L.count);
      for (let i = 0; i < L.count; i++) {
        pos[i * 3] = (Math.random() * 2 - 1) * 40;
        pos[i * 3 + 1] = Math.random() * 22;
        pos[i * 3 + 2] = 10 - Math.random() * 150;
        vel[i] = 1.5 + Math.random() * 2.5;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const pts = new THREE.Points(geo, new THREE.PointsMaterial({
        color: 0xffffff, size: L.size, transparent: true, opacity: L.opacity,
        sizeAttenuation: true, map: softDotTexture(), alphaTest: 0.01, depthWrite: false,
      }));
      this.scene.add(pts);
      this.snowLayers.push({ pts, vel });
    }
  }

  _buildTracks() {
    // One BufferGeometry for both runners: TRAIL_MAX samples,
    // 8 verts per sample (2 runners x 4 verts). Indices are built
    // once; only the draw range changes as samples come and go.
    // Per runner per segment: 3 quads (ridge / rut / ridge) = 18
    // indices, so 36 indices per segment across both runners.
    const verts = TRAIL_MAX * 8;
    this.trailPos = new Float32Array(verts * 3);
    this.trailCol = new Float32Array(verts * 3);
    const idx = [];
    for (let i = 0; i < TRAIL_MAX - 1; i++) {
      for (let r = 0; r < 2; r++) {
        const a = i * 8 + r * 4;
        const b = a + 8;
        for (let q = 0; q < 3; q++) {
          idx.push(a + q, b + q, a + q + 1, b + q, b + q + 1, a + q + 1);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.trailPos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.trailCol, 3));
    geo.setIndex(idx);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      vertexColors: true, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    }));
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    this.scene.add(mesh);
    this.trailGeo = geo;
    this.trailXs = []; // sled x at each sample, oldest first
    this.trailZs = []; // sample z (scrolls with the world)
    this._trailRut = new THREE.Color();
    this._trailRidge = new THREE.Color();
  }

  _buildSpray() {
    this.sprayPos = new Float32Array(SPRAY_MAX * 3);
    this.sprayCol = new Float32Array(SPRAY_MAX * 3);
    this.sprayVel = new Float32Array(SPRAY_MAX * 3);
    this.sprayLife = new Float32Array(SPRAY_MAX);
    this.sprayMaxLife = new Float32Array(SPRAY_MAX);
    this.sprayCursor = 0;
    this.sprayEmitAcc = 0;
    for (let i = 0; i < SPRAY_MAX; i++) this.sprayPos[i * 3 + 1] = -50; // parked below the world
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.sprayPos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.sprayCol, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({
      color: 0xffffff, vertexColors: true, size: 2.0, transparent: true,
      opacity: 0.95, sizeAttenuation: true, depthWrite: false,
      map: softDotTexture(), alphaTest: 0.01,
    }));
    pts.frustumCulled = false;
    this.scene.add(pts);
    this.sprayGeo = geo;
    this._sprayCol = new THREE.Color();
  }

  // Emit n powder particles at (x, y, z): up and out, drifting back.
  // `out` is a lateral fan bias (positive = +x): carving throws powder
  // to the OUTSIDE of the turn, so the caller passes -steer * 2.2 —
  // a symmetric puff reads as dust, a fanned one reads as carving.
  _sprayBurst(x, y, z, n, spread = 1, up = 1, out = 0) {
    for (let k = 0; k < n; k++) {
      const i = this.sprayCursor;
      this.sprayCursor = (this.sprayCursor + 1) % SPRAY_MAX;
      this.sprayPos[i * 3] = x + (Math.random() - 0.5) * 0.7 * spread;
      this.sprayPos[i * 3 + 1] = y + Math.random() * 0.2;
      this.sprayPos[i * 3 + 2] = z + (Math.random() - 0.5) * 0.5;
      this.sprayVel[i * 3] = (Math.random() - 0.5) * 2.4 * spread + out;
      // Kicked UP, not along the ground: spray that hugs the snow is
      // below the chase camera's bottom edge within a metre of the
      // sled, so it reads as nothing. Arcing up keeps it in frame.
      // FINAL POLISH: stronger up-bias (2.4-5.4 m/s, was 1.6-4.0) and
      // longer life (1.3-2.3 s, was 0.7-1.3). Geometry: at 32 m/s a
      // ground-hugging particle crosses the visible ~1 m strip in
      // ~0.1 s, but a particle rising at ~3 m/s is ~1 m up after
      // 0.3 s — and at that height it stays inside the frustum until
      // it is ~3 m past the sled, i.e. visible ~3x longer. The camera
      // preset is untouched; the cloud rises into frame instead.
      this.sprayVel[i * 3 + 1] = (2.4 + Math.random() * 3.0) * up;
      this.sprayVel[i * 3 + 2] = (2.0 + Math.random() * 2.5) * spread;
      const life = 1.3 + Math.random() * 1.0;
      this.sprayLife[i] = life;
      this.sprayMaxLife[i] = life;
    }
  }

  // ---- shared builders kept from v1 (no Checkpoint 1 replacement) ----
  _shadowDisc(g, r, y = 0.05) {
    // Soft cool-blue shadow pooled under a tree / animal.
    const disc = new THREE.Mesh(
      circGeo(r, 14),
      new THREE.MeshBasicMaterial({ color: 0x8fb0d8, transparent: true, opacity: 0.28 })
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = y;
    disc.userData.noShadow = true;
    g.add(disc);
  }

  _penguin(g, s) {
    // Friendly penguin: upright black-and-white body, orange beak + feet,
    // flippers. Faces +z (toward the rider) so it reads clearly.
    const black = mat(0x1d2433);
    const white = mat(0xffffff);
    const orange = mat(0xf4842b);
    const body = new THREE.Mesh(sphGeo(0.5 * s, 12, 10), black);
    body.scale.set(1, 1.25, 0.9);
    body.position.y = 0.62 * s;
    body.castShadow = true;
    g.add(body);
    const belly = new THREE.Mesh(sphGeo(0.34 * s, 10, 8), white);
    belly.scale.set(1, 1.15, 0.6);
    belly.position.set(0, 0.58 * s, 0.22 * s);
    g.add(belly);
    const head = new THREE.Mesh(sphGeo(0.32 * s, 12, 10), black);
    head.position.y = 1.28 * s;
    head.castShadow = true;
    g.add(head);
    const face = new THREE.Mesh(sphGeo(0.2 * s, 10, 8), white);
    face.scale.set(1, 0.8, 0.5);
    face.position.set(0, 1.22 * s, 0.2 * s);
    g.add(face);
    const beak = new THREE.Mesh(coneGeo(0.09 * s, 0.28 * s, 6), orange);
    beak.rotation.x = Math.PI / 2;
    beak.position.set(0, 1.2 * s, 0.38 * s);
    g.add(beak);
    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(sphGeo(0.055 * s, 6, 5), mat(0x111111));
      eye.position.set(sx * 0.12 * s, 1.34 * s, 0.3 * s);
      g.add(eye);
      const flipper = new THREE.Mesh(boxGeo(0.12 * s, 0.5 * s, 0.18 * s), black);
      flipper.position.set(sx * 0.52 * s, 0.7 * s, 0);
      flipper.rotation.z = -sx * 0.35;
      g.add(flipper);
      const foot = new THREE.Mesh(boxGeo(0.22 * s, 0.07 * s, 0.3 * s), orange);
      foot.position.set(sx * 0.18 * s, 0.04 * s, 0.08 * s);
      g.add(foot);
    }
    this._shadowDisc(g, 0.7 * s);
  }

  _fox(g, s) {
    // Arctic fox: orange body, white chest, pointed ears, bushy tail with
    // a white tip. Faces +z (toward the rider). An obstacle — dodge it.
    const orange = mat(0xe07830);
    const white = mat(0xffffff);
    const dark = mat(0x2b2d42);
    const body = new THREE.Mesh(sphGeo(0.55 * s, 12, 10), orange);
    body.scale.set(1, 0.75, 1.5);
    body.position.y = 0.55 * s;
    body.castShadow = true;
    g.add(body);
    const chest = new THREE.Mesh(sphGeo(0.4 * s, 10, 8), white);
    chest.scale.set(0.8, 0.8, 0.9);
    chest.position.set(0, 0.5 * s, 0.45 * s);
    g.add(chest);
    const head = new THREE.Mesh(sphGeo(0.34 * s, 12, 10), orange);
    head.position.set(0, 0.95 * s, 0.75 * s);
    head.castShadow = true;
    g.add(head);
    for (const sx of [-1, 1]) {
      const ear = new THREE.Mesh(coneGeo(0.14 * s, 0.38 * s, 5), orange);
      ear.position.set(sx * 0.18 * s, 1.28 * s, 0.7 * s);
      g.add(ear);
      const eye = new THREE.Mesh(sphGeo(0.05 * s, 6, 5), dark);
      eye.position.set(sx * 0.13 * s, 1.02 * s, 1.02 * s);
      g.add(eye);
      const leg = new THREE.Mesh(boxGeo(0.12 * s, 0.4 * s, 0.12 * s), dark);
      leg.position.set(sx * 0.2 * s, 0.2 * s, 0.55 * s);
      g.add(leg);
      const backLeg = new THREE.Mesh(boxGeo(0.12 * s, 0.4 * s, 0.12 * s), dark);
      backLeg.position.set(sx * 0.2 * s, 0.2 * s, -0.55 * s);
      g.add(backLeg);
    }
    const snout = new THREE.Mesh(coneGeo(0.13 * s, 0.35 * s, 6), white);
    snout.rotation.x = Math.PI / 2;
    snout.position.set(0, 0.88 * s, 1.05 * s);
    g.add(snout);
    const nose = new THREE.Mesh(sphGeo(0.06 * s, 6, 5), dark);
    nose.position.set(0, 0.9 * s, 1.22 * s);
    g.add(nose);
    // Bushy tail, angled up behind, white tip.
    const tail = new THREE.Mesh(coneGeo(0.24 * s, 1.0 * s, 7), orange);
    tail.position.set(0, 0.8 * s, -0.95 * s);
    tail.rotation.x = -1.1;
    tail.castShadow = true;
    g.add(tail);
    const tailTip = new THREE.Mesh(coneGeo(0.15 * s, 0.4 * s, 7), white);
    tailTip.position.set(0, 1.05 * s, -1.25 * s);
    tailTip.rotation.x = -1.1;
    g.add(tailTip);
    this._shadowDisc(g, 1.0 * s);
  }

  _rabbit(g, s) {
    // Snow rabbit: white body, long upright ears with pink inside,
    // dark eyes, pink nose. A friendly decoration that hops.
    const white = mat(0xffffff);
    const pink = mat(0xf4a7b9);
    const dark = mat(0x1d2433);
    const body = new THREE.Mesh(sphGeo(0.5 * s, 12, 10), white);
    body.scale.set(1, 0.9, 1.2);
    body.position.y = 0.5 * s;
    body.castShadow = true;
    g.add(body);
    const head = new THREE.Mesh(sphGeo(0.32 * s, 12, 10), white);
    head.position.set(0, 1.05 * s, 0.45 * s);
    head.castShadow = true;
    g.add(head);
    for (const sx of [-1, 1]) {
      const ear = new THREE.Mesh(cylGeo(0.09 * s, 0.11 * s, 0.7 * s, 6), white);
      ear.position.set(sx * 0.14 * s, 1.55 * s, 0.4 * s);
      ear.rotation.z = -sx * 0.12;
      g.add(ear);
      const inner = new THREE.Mesh(cylGeo(0.04 * s, 0.05 * s, 0.5 * s, 5), pink);
      inner.position.set(sx * 0.14 * s, 1.52 * s, 0.48 * s);
      inner.rotation.z = -sx * 0.12;
      g.add(inner);
      const eye = new THREE.Mesh(sphGeo(0.05 * s, 6, 5), dark);
      eye.position.set(sx * 0.13 * s, 1.12 * s, 0.72 * s);
      g.add(eye);
    }
    const nose = new THREE.Mesh(sphGeo(0.05 * s, 6, 5), pink);
    nose.position.set(0, 1.0 * s, 0.76 * s);
    g.add(nose);
    const tail = new THREE.Mesh(sphGeo(0.16 * s, 8, 6), white);
    tail.position.set(0, 0.55 * s, -0.6 * s);
    g.add(tail);
    this._shadowDisc(g, 0.7 * s);
  }

  // ---- entity meshes (one group per world entity, created on demand) ----
  _meshFor(e) {
    const s = e.scale;
    let g;
    switch (e.type) {
      case 'tree':
      case 'decoTree': {
        // Checkpoint 1 pine: one of six drooping-branch variants, cloned
        // from the per-variant cache. Deterministic rotation per entity
        // so trees don't line up.
        g = pineVariant(e.id % 6).clone();
        g.scale.setScalar(s);
        g.rotation.y = (e.id * 1.7) % (Math.PI * 2);
        return g;
      }
      case 'bareTree': {
        g = createBareTreeGroup(s, e.id);
        g.rotation.y = (e.id * 1.7) % (Math.PI * 2);
        return g;
      }
      case 'boulder':
        // Checkpoint 1 displaced-icosahedron rock, snow-capped.
        return buildRock(s, e.id);
      case 'log':
        // Checkpoint 1 fallen log with growth rings and snow stripe.
        // No rotation: the log lies across the slope and the collision
        // model treats it as a horizontal span.
        return buildLog(s, e.id);
      case 'snowman':
        // Checkpoint 1 snowman — face on +z (toward the camera), which
        // fixes the v1 bug where the face was on -z and never seen.
        // No rotation: turning it would hide the face again.
        return buildSnowman(s, e.id);
      case 'ramp':
        // Checkpoint 1 ramp — slopes the right way (high lip at the
        // -z take-off end), fixing the v1 ramp that sloped backwards.
        // No rotation: turning it would break the launch direction.
        return buildRamp(s);
      case 'ice':
        // Checkpoint 1 frozen lake: cracked blue ice with a snow rim.
        return buildFrozenLake(s);
      case 'pinecone':
        // Checkpoint 1 golden pinecone (phyllotaxis scales).
        // CHECKPOINT 2 REWORK fix: the model is ~1.7 m tall at scale 1
        // and read as a giant gold boulder in the foreground. Halve it
        // HERE (placement scale only — the model in models-props.js is
        // untouched) so it reads as a collectible, ~0.85 m tall.
        // Collision in player.js uses a fixed 1.3 m pickup radius, so
        // the smaller visual is, if anything, a more generous pickup.
        {
          const pg = buildPinecone(s);
          pg.scale.setScalar(0.5);
          return pg;
        }
      case 'star':
        // Checkpoint 1 blue star crystal cluster.
        return buildStarCrystal(s);
      default:
        g = new THREE.Group();
        g.rotation.y = (e.id * 1.7) % (Math.PI * 2);
        break;
    }
    switch (e.type) {
      case 'penguin': {
        this._penguin(g, s);
        break;
      }
      case 'fox': {
        this._fox(g, s);
        break;
      }
      case 'rabbit': {
        this._rabbit(g, s);
        break;
      }
      case 'gap': {
        // Dark hole in the snow with a warning rim of orange flags.
        // scale is the hole's half-width in metres.
        const hole = new THREE.Mesh(circGeo(1.0 * s, 20), mat(0x1d3557, { roughness: 1 }));
        hole.rotation.x = -Math.PI / 2;
        hole.position.y = 0.03;
        hole.userData.noShadow = true;
        g.add(hole);
        for (const fx of [-(s + 0.6), s + 0.6]) {
          const pole = new THREE.Mesh(cylGeo(0.05, 0.05, 1.1, 5), mat(0x333333));
          pole.position.set(fx, 0.55, 0);
          g.add(pole);
          const flag = new THREE.Mesh(boxGeo(0.5, 0.32, 0.04), mat(0xef476f));
          flag.position.set(fx + 0.25, 0.95, 0);
          g.add(flag);
        }
        break;
      }
      case 'mound': {
        const mound = new THREE.Mesh(sphGeo(1.6 * s, 10, 8), mat(0xffffff));
        mound.scale.y = 0.32;
        mound.position.y = 0.05;
        g.add(mound);
        break;
      }
      default:
        break;
    }
    return g;
  }

  sync(world, player, dt, state) {
    this.time += dt;
    const t = this.time;
    const dz = world.speed * dt;
    // Scroll the environment's forest with the world (no-op when the
    // environment returns no forest).
    if (this.environment && this.environment.forest) {
      this.environment.forest.update(dt, world.speed);
    }
    // Create / move / remove entity meshes to match the world.
    const seen = new Set();
    for (const e of world.entities) {
      seen.add(e.id);
      let mesh = this.entityMeshes.get(e.id);
      if (!mesh) {
        mesh = this._meshFor(e);
        this.entityMeshes.set(e.id, mesh);
        this.scene.add(mesh);
      }
      if (e.collected) {
        mesh.visible = false;
        continue;
      }
      mesh.visible = true;
      // FLOATING-TREES FIX: every entity stands on terrainHeight, the
      // visible snow surface — NOT on groundY. The old code planted
      // gameplay trees/boulders/snowmen on groundY while the terrain
      // banks rise up to ~1.6 m above groundY at |x| ~ 12, so trees
      // floated above the snow on the banks (and sank into it in the
      // dips). Collision is x/z only (player.js), so standing entities
      // on the visible ground cannot break gameplay; the rider is the
      // only object that must ride groundY, and it stays at z ~ 0
      // where terrainHeight is faded close to groundY anyway.
      mesh.position.set(e.x, terrainHeight(e.x, e.z), e.z);
      // Animals feel alive: waddle, bob, hop and look around.
      if (e.type === 'penguin') {
        mesh.rotation.z = Math.sin(t * 5 + e.id) * 0.12;
        mesh.position.y = terrainHeight(e.x, e.z) + Math.abs(Math.sin(t * 5 + e.id)) * 0.08;
      } else if (e.type === 'fox') {
        mesh.rotation.y = ((e.id * 1.7) % (Math.PI * 2)) + Math.sin(t * 1.5 + e.id) * 0.3;
        mesh.position.y = terrainHeight(e.x, e.z) + Math.abs(Math.sin(t * 2.2 + e.id)) * 0.05;
      } else if (e.type === 'rabbit') {
        mesh.position.y = terrainHeight(e.x, e.z) + Math.max(0, Math.sin(t * 3 + e.id)) * 0.35;
      } else if (e.type === 'tree' || e.type === 'decoTree' || e.type === 'bareTree') {
        mesh.rotation.z = Math.sin(t * 0.8 + e.id) * 0.012; // faint sway
      }
      if (e.type === 'star') {
        mesh.rotation.y = t * 2.2;
        mesh.position.y = terrainHeight(e.x, e.z) + Math.sin(t * 3) * 0.18;
      }
      if (e.type === 'pinecone') {
        mesh.rotation.y = t * 1.4;
      }
    }
    for (const [id, mesh] of this.entityMeshes) {
      if (!seen.has(id)) {
        this.scene.remove(mesh);
        this.entityMeshes.delete(id);
      }
    }

    // ---- rider pose: lean into steering, pitch on jumps, squash on land ----
    const px = player.x;
    const py = groundY(0) + player.y;
    this.rider.position.set(px, py, 0);
    if (!this._wasGrounded && player.grounded) {
      // Just landed: squash + a powder burst at the runners.
      this._landT = 1;
      if (state === 'playing') this._sprayBurst(px, py + 0.15, 0.3, 120, 2.0, 1);
    } else if (this._wasGrounded && !player.grounded) {
      // Just launched: a kick of powder off the take-off.
      if (state === 'playing') this._sprayBurst(px, py + 0.15, 0.3, 40, 1, 1.2);
    }
    this._wasGrounded = player.grounded;
    this._landT = Math.max(0, this._landT - dt * 3);
    const land = this._landT;
    this.rider.rotation.z = -player.steer * 0.35;
    this.rider.rotation.y = -player.steer * 0.15;
    this.rider.rotation.x = (player.grounded ? 0 : -0.18) + land * 0.14;
    this.rider.scale.set(1 + 0.03 * land, 1 - 0.05 * land, 1 + 0.02 * land);
    // Blink while invulnerable after a crash. CHECKPOINT 2 REWORK fix:
    // never blink when dead — after a fatal crash invuln is cleared in
    // player.js, but this guard is the belt to those braces.
    this.rider.visible = !(player.invuln > 0 && !player.dead && Math.floor(t * 10) % 2 === 0);

    // ---- sled tracks + carving spray (playing only) ----
    if (state === 'playing') {
      // Scroll the trail with the world and drop samples behind the camera.
      const xs = this.trailXs;
      const zs = this.trailZs;
      for (let i = 0; i < zs.length; i++) zs[i] += dz;
      while (zs.length && zs[zs.length - 1] > 7) { xs.pop(); zs.pop(); }
      if (world.distance - this._lastTrailDist >= TRAIL_SPACING) {
        this._lastTrailDist = world.distance;
        xs.unshift(px);
        zs.unshift(0);
        if (xs.length > TRAIL_MAX) { xs.pop(); zs.pop(); }
      }
      this._writeTrail();
      // Powder off the runners. CHECKPOINT 2 REWORK fix: the old code
      // sprayed ONLY while carving hard (|steer| > 0.5), so a straight
      // run showed no powder at all. Now there is a baseline emission
      // proportional to speed even steering straight — 8 particles/s at
      // the 10 m/s start, ~15/s at full speed (32 m/s) — split across
      // both runners, biased outward by the steering direction. Carving
      // hard still adds its extra burst on top.
      if (player.grounded) {
        const speedFrac = Math.min(1, Math.max(0, (world.speed - 10) / 22));
        // Baseline emission, so a straight run shows a visible powder
        // wake in STILLS, not only while carving: ~55/s at the 10 m/s
        // start, ~100/s at full speed (was 40/80). With the longer
        // life above, ~130-200 particles are alive behind the sled
        // instead of ~100 — and they rise into frame instead of
        // hugging the snow below the camera's bottom edge. Carving
        // adds its burst on top.
        // (Measured: the visible spray window behind the sled is only
        // the ~2 m strip before the camera's bottom edge, and powder
        // crosses it in ~0.1 s, so the rate has to be high for the
        // zone to stay populated — a low rate reads as no spray even
        // with hundreds of particles alive behind the camera.)
        this.sprayEmitAcc += dt * (55 + 45 * speedFrac);
        const carve = Math.abs(player.steer);
        if (carve > 0.5) this.sprayEmitAcc += dt * (carve - 0.5) * 300;
        while (this.sprayEmitAcc >= 1) {
          this.sprayEmitAcc -= 1;
          // Alternate runners; bias outward in the steering direction.
          const side = ((this.sprayCursor % 2) === 0 ? -0.42 : 0.42) + player.steer * 0.25;
          this._sprayBurst(px + side, py + 0.2, 0.4, 1, 1.0, 0.8, -player.steer * 2.2);
        }
      }
    }
    this._updateSpray(dt, dz);

    // ---- close chase camera (reference concept) ----
    // Low and close behind the sled: the rider is large in frame but the
    // slope ahead stays open so hazards read early. Tracks the rider's
    // x tightly so the rider stays near the centre even at the slope
    // edges, banks a touch with steering, and widens its FOV as the
    // sled speeds up for a sense of speed. All distances/heights/FOV
    // come from the active camera preset (see the constructor).
    const P = this.camPreset;
    const camTargetX = px * 0.85;
    this._camX += (camTargetX - this._camX) * Math.min(1, dt * 5);
    const camTargetY = P.height + player.y * 0.4;
    this._camY += (camTargetY - this._camY) * Math.min(1, dt * 6);
    this.camera.position.set(this._camX, this._camY, P.dist);
    this.camera.lookAt(px * 0.9 + player.steer * 0.8, P.lookY + player.y * 0.3, -30);
    this.camera.rotateZ(-player.steer * 0.035);
    const speedFrac = Math.min(1, Math.max(0, (world.speed - 10) / 22));
    const fovTarget = P.fov + speedFrac * (P.fovMax - P.fov);
    if (Math.abs(fovTarget - this.camFov) > 0.05) {
      this.camFov = fovTarget;
      this.camera.fov = fovTarget;
      this.camera.updateProjectionMatrix();
    }

    // Snowfall drifts down and wraps around the camera (both layers).
    for (const layer of this.snowLayers) {
      const pos = layer.pts.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        let y = pos.getY(i) - layer.vel[i] * dt;
        let z = pos.getZ(i) + world.speed * dt * 0.55;
        if (y < 0) y = 22;
        if (z > 12) z = -150;
        pos.setY(i, y);
        pos.setZ(i, z);
      }
      pos.needsUpdate = true;
    }

    this.renderer.render(this.scene, this.camera);
  }

  // Rewrite the track ribbon from the current samples (preallocated
  // buffers only). Samples are newest-first; colour fades with age.
  // Each sample follows the sled's ACTUAL recorded x (trailXs), so the
  // ruts curve with every steer — and every vertex samples
  // terrainHeight at its own x, so the ruts climb and dip with the
  // snow instead of floating above it on a flat plane.
  _writeTrail() {
    const xs = this.trailXs;
    const zs = this.trailZs;
    const n = xs.length;
    const pos = this.trailPos;
    const col = this.trailCol;
    for (let i = 0; i < n; i++) {
      const x = xs[i];
      const z = zs[i];
      const age = n > 1 ? i / (n - 1) : 0;
      this._trailRut.copy(TRACK_RUT_FRESH).lerp(TRACK_RUT_OLD, age);
      this._trailRidge.copy(TRACK_RIDGE_FRESH).lerp(TRACK_RIDGE_OLD, age);
      // Per runner: [ridge-outer, rut-outer, rut-inner, ridge-inner].
      // Runner centres ±0.42 m, rut half-width 0.22 m (0.44 m grooves —
      // the old 0.16 m ruts were sub-pixel slivers at chase distance
      // and the pale rut colour washed out entirely), ridges out to
      // ±0.42 m from the runner centre. The two inner ridges meet at
      // the centre line, so the pair reads as twin grooves in one
      // groomed band, like the reference. Ridges ride +0.16 m above
      // the snow (displaced powder berms — the snow-displacement
      // read), the rut +0.10 m (pressed, shadowed): the old +0.03 m
      // lift left the ribbon z-fighting/buried where the analytic
      // terrainHeight dips below the mesh-interpolated surface.
      for (let r = 0; r < 2; r++) {
        const cx = x + (r === 0 ? -0.42 : 0.42);
        const offs = [-0.42, -0.22, 0.22, 0.42];
        const lift = [0.16, 0.10, 0.10, 0.16];
        for (let k = 0; k < 4; k++) {
          const v = (i * 8 + r * 4 + k) * 3;
          const vx = cx + offs[k];
          pos[v] = vx;
          pos[v + 1] = terrainHeight(vx, z) + lift[k];
          pos[v + 2] = z;
          const cc = (k === 0 || k === 3) ? this._trailRidge : this._trailRut;
          col[v] = cc.r;
          col[v + 1] = cc.g;
          col[v + 2] = cc.b;
        }
      }
    }
    this.trailGeo.attributes.position.needsUpdate = true;
    this.trailGeo.attributes.color.needsUpdate = true;
    this.trailGeo.setDrawRange(0, Math.max(0, (n - 1) * 36));
  }

  // Advance the spray pool: gravity, world scroll, fade toward fog.
  _updateSpray(dt, dz) {
    const pos = this.sprayPos;
    const vel = this.sprayVel;
    const col = this.sprayCol;
    for (let i = 0; i < SPRAY_MAX; i++) {
      if (this.sprayLife[i] <= 0) continue;
      this.sprayLife[i] -= dt;
      if (this.sprayLife[i] <= 0) {
        pos[i * 3 + 1] = -50;
        continue;
      }
      vel[i * 3 + 1] -= 2.2 * dt; // floatier (was 3.5): the cloud
      // hangs up in frame instead of dropping back to the snow at once
      pos[i * 3] += vel[i * 3] * dt;
      pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
      pos[i * 3 + 2] += vel[i * 3 + 2] * dt + dz;
      // Rest ON the snow, not under it: the old absolute floor (y =
      // 0.02) let particles sink below the terrain undulations around
      // the rider (terrainHeight swings ±0.3 m there), so the spray
      // was emitted in large numbers yet invisible in stills — buried.
      // The floor follows the analytic snow surface at the particle.
      const floorY = terrainHeight(pos[i * 3], pos[i * 3 + 2]) + 0.03;
      if (pos[i * 3 + 1] < floorY) { pos[i * 3 + 1] = floorY; vel[i * 3 + 1] = 0; }
      const f = 1 - this.sprayLife[i] / this.sprayMaxLife[i];
      // Cool powder tint (see SPRAY_FOG note): fresh powder starts
      // blue-grey and fades toward fog, so the cloud separates from
      // the white snow in stills instead of vanishing into it.
      this._sprayCol.setRGB(0.8, 0.87, 0.97).lerp(SPRAY_FOG, f);
      col[i * 3] = this._sprayCol.r;
      col[i * 3 + 1] = this._sprayCol.g;
      col[i * 3 + 2] = this._sprayCol.b;
    }
    this.sprayGeo.attributes.position.needsUpdate = true;
    this.sprayGeo.attributes.color.needsUpdate = true;
  }
}
