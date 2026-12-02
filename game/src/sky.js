// sky.js — Powder Run cinematic sunset sky (Builder 1, final graphics revision).
//
// A real procedural sky dome, not a gradient wash:
//   * deep indigo-violet zenith -> purple -> pink -> orange/gold horizon
//     band, warmest toward the low sun azimuth, cool mauve away from it
//   * a low warm sun: bright core + wide golden glow, in the shader
//   * layered FBM clouds: long horizontal streaks, pink/orange-lit on
//     the sun side, lavender-blue in shadow, brighter along their
//     illuminated edges (density near the mask threshold reads brighter)
// All procedural (GLSL value noise), no textures, no files, no network.
// The sun direction here is THE sun direction for the whole scene: it
// matches the render.js directional-light azimuth and the
// environment.js sun-glow plane, and render.js aims its directional
// light along the same azimuth at a low elevation.

import * as THREE from 'three';

// Normalised direction from the scene origin toward the low sun.
// Elevation ~19 deg, ahead-left of the rider (camera looks down -z).
// High enough to clear the far ridge crest through the sun-notch pass
// carved in terrain.js (below ~17 deg the disc sat behind the ridge
// and only the glow showed); low enough to stay a golden-hour sun.
export const SUN_DIR = new THREE.Vector3(-56, 66, -190).normalize();

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  // Push the dome to the far plane so nothing can poke through it.
  gl_Position.z = gl_Position.w;
}
`;

const SKY_FRAG = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform vec3 uSunDir;

// --- deterministic value noise / fbm (hash-based, no textures) ---
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p = p * 2.03 + vec2(17.3, 9.1);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 dir = normalize(vDir);
  float y = dir.y;
  vec2 sunAz = normalize(uSunDir.xz);
  vec2 flatDir = length(dir.xz) > 0.0001 ? normalize(dir.xz) : vec2(0.0, 1.0);
  float towardSun = max(dot(flatDir, sunAz), 0.0); // 1 = looking at the sun

  // ---- base gradient: indigo zenith -> purple -> pink -> horizon ----
  vec3 zenith  = vec3(0.10, 0.12, 0.32); // deep blue-violet
  vec3 purple  = vec3(0.42, 0.33, 0.66);
  vec3 pink    = vec3(0.85, 0.42, 0.55);
  vec3 horizonCool = vec3(0.78, 0.62, 0.76); // mauve, away from the sun
  vec3 horizonWarm = vec3(1.00, 0.58, 0.26); // golden orange, near the sun
  // Warm horizon only low down and only toward the sun azimuth.
  float warmBand = (1.0 - smoothstep(0.0, 0.42, y)) * pow(towardSun, 1.6);
  vec3 horizon = mix(horizonCool, horizonWarm, warmBand);
  vec3 col = horizon;
  col = mix(col, pink,   smoothstep(0.02, 0.20, y) * (0.55 + 0.45 * warmBand));
  col = mix(col, purple, smoothstep(0.16, 0.48, y));
  col = mix(col, zenith, smoothstep(0.34, 0.72, y));
  // Below the horizon (never really visible, but never black).
  col = mix(vec3(0.55, 0.48, 0.60), col, smoothstep(-0.08, 0.02, y));

  // ---- sun disc + glow (in-shader; the terrain.js mesh disc is gone) ----
  // The wide haze is kept modest: the first version's pow(d,6)*0.35
  // washed the whole sun-side sky to pale white and swamped both the
  // disc and the clouds. The disc itself is bigger and brighter now
  // (radius ~3.4 deg) so it reads as a real low sun, not a glow blob.
  // The disc colours are deliberately SATURATED gold: measured on the
  // round-2 capture the disc centre was (248,244,234) — near-white —
  // because the environment.js glow plane (pale cream, in front of the
  // dome) washes it out; the saturated orange ring + gold core push
  // the composite back toward the reference's golden orb.
  float d = max(dot(dir, uSunDir), 0.0);
  col += vec3(1.0, 0.55, 0.22) * pow(d, 6.0) * 0.18;   // wide warm haze
  col += vec3(1.0, 0.72, 0.38) * pow(d, 60.0) * 0.7;   // inner glow
  col += vec3(1.0, 0.55, 0.15) * pow(d, 120.0) * 1.2;  // saturated orange ring
  col += vec3(1.0, 0.84, 0.45) * pow(d, 600.0) * 3.2;  // gold core
  col += vec3(1.0, 0.72, 0.30) * smoothstep(0.9985, 0.9994, d) * 1.6; // disc edge

  // ---- layered clouds: long horizontal streaks, lit toward the sun ----
  // Project the view direction onto a cloud plane so streaks keep their
  // shape across the dome; squash x so they read as long bands.
  // Scale 2.0 (was 1.15): the first version's features were so large
  // and low-contrast that the sky read as a smooth gradient with one
  // faint streak — smaller, more numerous streaks with a lower density
  // threshold and stronger lit/shadow split so they cannot be missed.
  vec2 cp = dir.xz / max(dir.y + 0.28, 0.06);
  cp.x *= 0.45;
  cp *= 2.0;
  // Domain warp: a second fbm bends the streaks so they are not straight.
  float warp = fbm(cp * 0.8 + vec2(3.7, 1.2));
  float n = fbm(cp + vec2(warp * 0.9, warp * 0.35));
  // A second, higher, thinner layer for depth.
  float n2 = fbm(cp * 2.3 + vec2(11.0, 4.0) + warp);
  float band = smoothstep(0.03, 0.16, y) * (1.0 - smoothstep(0.50, 0.90, y));
  float mask = smoothstep(0.44, 0.62, n) * band;
  float mask2 = smoothstep(0.50, 0.68, n2) * band * 0.7;
  // Illuminated edges: where the density is near the threshold the cloud
  // is thin and catches the sun; dense cores stay a touch deeper.
  float edge = 1.0 - abs(n - 0.53) / 0.18;
  edge = clamp(edge, 0.0, 1.0);
  float facing = 0.25 + 0.75 * pow(towardSun, 1.4);
  vec3 cloudShadow = vec3(0.42, 0.36, 0.66); // lavender-blue shadow side
  vec3 cloudLit    = vec3(1.00, 0.55, 0.30); // orange sun side
  vec3 cloudGold   = vec3(1.00, 0.80, 0.50); // gold rim right by the sun
  vec3 cloudCol = mix(cloudShadow, cloudLit, facing);
  cloudCol = mix(cloudCol, cloudGold, pow(towardSun, 3.0) * 0.55);
  cloudCol *= 0.90 + 0.45 * clamp(edge, 0.0, 1.0); // bright rims, deeper cores
  float alpha = clamp(mask * 1.0 + mask2 * 0.6, 0.0, 0.97);
  col = mix(col, cloudCol, alpha);

  gl_FragColor = vec4(col, 1.0);
}
`;

// Build the sunset sky dome and add it to the scene. Returns the mesh
// (kept on the renderer as this.skyDome). The dome is centred on the
// scene origin at radius 420 — inside the camera far plane (500) and
// far outside the fog range, so fog never touches it (fog: false).
export function buildSky(scene) {
  const geo = new THREE.SphereGeometry(420, 48, 32);
  const material = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    uniforms: { uSunDir: { value: SUN_DIR.clone() } },
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const dome = new THREE.Mesh(geo, material);
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  scene.add(dome);
  return dome;
}
