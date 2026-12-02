// snow-texture.js — Powder Run procedural snow surface maps.
//
// Three canvas-generated maps, vendored as code (no files, no network):
//   map          — white snow with fine blue-grey grain, soft drift
//                  mottling and bright sparkle glints, so the surface
//                  reads as snow up close and at distance. A second
//                  pass of larger (0.5–1 m) drift blotches plus
//                  downhill sastrugi streaks carries the texture out
//                  to gameplay distance, where the fine grain alone
//                  went sub-pixel and the mid-ground read flat.
//   bumpMap      — greyscale noise + soft drifts for micro-relief; the
//                  ground mesh is smooth at the vertex level, so this
//                  is what breaks the flat-plane look under the sun.
//   roughnessMap — mostly rough (powder), with smoother icy patches
//                  that catch the sun differently.
//
// Why this exists: the old snow was a near-white 256 px texture whose
// mottling was drawn at 0.12 alpha over a white base — under the warm
// sun + warm fog it rendered as one flat beige sheet. These maps carry
// real contrast (cool blue grain against white, dark icy patches in
// the roughness map) so the snow keeps its white/blue identity under
// warm golden-hour light instead of washing out to sand.

import * as THREE from 'three';
import { seededRandom } from './terrain.js';

// One tile covers ~4 m on the ground (repeat 30 x 75 over the 120x300 m
// field), so the finest grain is ~1 cm and the drift blotches ~0.5 m.
const TILE_METRES = 4;

function makeCanvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d')];
}

function finishTexture(canvas, srgb) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(30, 75);
  tex.anisotropy = 4;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Colour map: white base, soft cool drift blotches, fine blue-grey
// grain, bright sparkles, a few warm glints where the sun catches.
function makeSnowColourMap() {
  const [c, ctx] = makeCanvas(512);
  const rng = seededRandom(99);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 512, 512);
  // Soft drift mottling: large pale-blue radial washes, low alpha.
  for (let i = 0; i < 70; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const r = 18 + rng() * 55;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const cool = rng() < 0.75;
    g.addColorStop(0, cool ? 'rgba(196,212,238,0.28)' : 'rgba(255,238,205,0.18)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Larger drift structure (0.5–1 m on the ground): a second pass of
  // bigger, stronger blotches — the 4 m tile's small mottling alone
  // vanishes at gameplay distance, and the mid-ground read flat.
  for (let i = 0; i < 26; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const r = 55 + rng() * 75;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const cool = rng() < 0.8;
    g.addColorStop(0, cool ? 'rgba(183,203,235,0.34)' : 'rgba(255,233,196,0.20)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Sastrugi: wind-scoured streaks running DOWNHILL (canvas vertical =
  // the slope direction on the ground mesh). Long thin alternating
  // pale ridges / blue-grey troughs — the directional grain real
  // wind-packed snow shows, and it reads at 10–30 m where the fine
  // grain is sub-pixel. Alpha stays modest: texture, not stripes.
  for (let i = 0; i < 90; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const w = 2 + rng() * 5;
    const len = 90 + rng() * 220;
    const ridge = rng() < 0.55;
    ctx.fillStyle = ridge
      ? `rgba(255,255,255,${0.10 + rng() * 0.12})`
      : `rgba(168,190,224,${0.10 + rng() * 0.14})`;
    ctx.fillRect(x, y, w, len);
  }
  // Fine grain: thousands of 1 px cool specks — the surface detail
  // that stops the snow reading as a painted plane at close range.
  for (let i = 0; i < 9000; i++) {
    const v = 175 + Math.floor(rng() * 60);
    ctx.fillStyle = `rgba(${v - 25}, ${v - 8}, ${v}, ${0.10 + rng() * 0.16})`;
    ctx.fillRect(rng() * 512, rng() * 512, 1, 1);
  }
  // Slightly larger soft grains.
  for (let i = 0; i < 1200; i++) {
    const v = 200 + Math.floor(rng() * 40);
    ctx.fillStyle = `rgba(${v - 18}, ${v - 6}, ${v}, ${0.10 + rng() * 0.10})`;
    ctx.beginPath();
    ctx.arc(rng() * 512, rng() * 512, 1 + rng() * 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
  // Bright sparkle glints (sun catching ice crystals).
  for (let i = 0; i < 420; i++) {
    ctx.fillStyle = `rgba(255,255,255,${0.55 + rng() * 0.45})`;
    const s = rng() < 0.85 ? 1 : 2;
    ctx.fillRect(rng() * 512, rng() * 512, s, s);
  }
  // A few warm glints — sparse, so the snow stays white overall.
  for (let i = 0; i < 60; i++) {
    ctx.fillStyle = `rgba(255,236,200,${0.35 + rng() * 0.35})`;
    ctx.fillRect(rng() * 512, rng() * 512, 1, 1);
  }
  return finishTexture(c, true);
}

// Bump map: mid-grey base, soft lighter/darker drift blobs plus fine
// noise. Linear (no colour space): it is height data, not colour.
function makeSnowBumpMap() {
  const [c, ctx] = makeCanvas(512);
  const rng = seededRandom(1234);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 260; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const r = 6 + rng() * 30;
    const light = rng() < 0.5;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, light ? 'rgba(255,255,255,0.20)' : 'rgba(0,0,0,0.20)');
    g.addColorStop(1, 'rgba(128,128,128,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 9000; i++) {
    const v = 96 + Math.floor(rng() * 64);
    ctx.fillStyle = `rgba(${v},${v},${v},${0.25 + rng() * 0.3})`;
    ctx.fillRect(rng() * 512, rng() * 512, 1, 1);
  }
  // Larger soft relief + downhill sastrugi ridges, so the bump map
  // carries structure at the scale the sun can actually shade.
  for (let i = 0; i < 42; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const r = 20 + rng() * 42;
    const light = rng() < 0.5;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, light ? 'rgba(255,255,255,0.30)' : 'rgba(0,0,0,0.30)');
    g.addColorStop(1, 'rgba(128,128,128,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 60; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const w = 2 + rng() * 5;
    const len = 70 + rng() * 180;
    const light = rng() < 0.5;
    ctx.fillStyle = light ? `rgba(255,255,255,${0.14 + rng() * 0.12})` : `rgba(0,0,0,${0.14 + rng() * 0.12})`;
    ctx.fillRect(x, y, w, len);
  }
  return finishTexture(c, false);
}

// Roughness map: mostly near-white (rough powder, ~0.9) with smoother
// darker patches (wind-packed / icy snow, ~0.55) that catch the sun.
function makeSnowRoughnessMap() {
  const [c, ctx] = makeCanvas(512);
  const rng = seededRandom(777);
  ctx.fillStyle = '#e6e6e6';
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 46; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const r = 14 + rng() * 48;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(140,140,140,0.45)');
    g.addColorStop(1, 'rgba(230,230,230,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 2500; i++) {
    const v = 200 + Math.floor(rng() * 55);
    ctx.fillStyle = `rgba(${v},${v},${v},0.2)`;
    ctx.fillRect(rng() * 512, rng() * 512, 1, 1);
  }
  // Wind-scoured icy lanes downhill: smoother strips that catch the
  // sun differently from the powder around them.
  for (let i = 0; i < 26; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const w = 3 + rng() * 8;
    const len = 80 + rng() * 200;
    ctx.fillStyle = `rgba(120,120,120,${0.20 + rng() * 0.15})`;
    ctx.fillRect(x, y, w, len);
  }
  return finishTexture(c, false);
}

// All three snow maps, generated once per page load. TILE_METRES is
// documented here for the caller: one texture tile spans ~4 m, so the
// grain stays fine at the chase-camera distance.
export function makeSnowMaps() {
  return {
    map: makeSnowColourMap(),
    bumpMap: makeSnowBumpMap(),
    roughnessMap: makeSnowRoughnessMap(),
    tileMetres: TILE_METRES,
  };
}
