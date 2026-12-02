// trees.js — Powder Run pines: detailed snow-covered trees.
//
// Two jobs in one file, both about pines:
//   * createPineGroup / createBareTreeGroup — a single detailed tree
//     built as a Group for world entities (obstacles and decorations).
//     Pines use the tiered-card build from models-trees.js (needle-
//     textured cards + snow blankets); bare trees keep their own build.
//   * PineForest — the dense forest lining the slope edges, drawn with
//     InstancedMesh (one instanced mesh per material bucket, so ~175
//     trees cost ~30 draw calls). The forest scrolls with the world
//     and wraps around, so the slope always feels wooded.

import * as THREE from 'three';
import { terrainHeight, seededRandom } from './terrain.js';
import { buildPineVariant, buildTieredPine, needleMaterial } from './models-trees.js';
// NOTE on the import above: models-trees.js imports { treeMat,
// shadowDisc } from this file, so the two modules form a cycle. It is
// safe because neither module calls an imported binding at module
// top level — every use happens inside functions that run only after
// both modules have finished evaluating (buildPineVariant runs from
// the PineForest constructor, treeMat/shadowDisc from buildPineVariant
// itself). The headless load test verifies the cycle resolves.

export const PINE_GREENS = [0x2a7d46, 0x35984f, 0x1f7a3a, 0x3aa856];
// Checkpoint 2 rework: brightened a step (was 0x1e6b34/0x2a7d3f/
// 0x17612e/0x2f8f4a) — the old greens went near-black on the
// camera-facing sides under the ahead-left sun. Foliage materials
// below also carry a small same-hue emissive lift for the same reason;
// see treeMat call sites in createPineGroup and PineForest.

// Shared materials / geometries (cached, never rebuilt per tree).
const MAT_CACHE = new Map();
export function treeMat(color, opts = {}) {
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
const sphGeo = (r, w = 10, h = 8) => geo(`sph${r}|${w}|${h}`, () => new THREE.SphereGeometry(r, w, h));
const circGeo = (r, s = 14) => geo(`circ${r}|${s}`, () => new THREE.CircleGeometry(r, s));

// Soft cool-blue contact shadow pooled under a tree.
export function shadowDisc(parent, r, y = 0.05) {
  const disc = new THREE.Mesh(
    circGeo(r, 14),
    new THREE.MeshBasicMaterial({ color: 0x8fb0d8, transparent: true, opacity: 0.28 })
  );
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = y;
  disc.userData.noShadow = true;
  parent.add(disc);
  return disc;
}

// One detailed pine: the same tiered-card build as the forest variants
// (needle-textured cards + snow blankets on every tier), sized by `s`
// and varied by `variant`/`seed`. Rebuilt 2026-12-02 — the old
// stacked-cone tiers read as green blobs with almost no visible snow.
export function createPineGroup(s, variant, seed = 1) {
  const green = PINE_GREENS[(variant + 1) % PINE_GREENS.length];
  return buildTieredPine({
    name: 'Entity Pine', height: 5.2 * s, tiers: 5, perTier: 7,
    rBase: 1.9 * s, rTop: 0.6 * s, snow: 0.85, blanket: 0.86,
    lean: 0, trunkR: 0.26 * s, green, forked: false,
  }, seed * 131 + variant * 57 + 5);
}

// Bare winter tree: dark trunk with bare branches and a dusting of snow.
export function createBareTreeGroup(s, seed = 1) {
  const g = new THREE.Group();
  const rng = seededRandom(seed * 104729 + 5);
  const trunk = new THREE.Mesh(cylGeo(0.16 * s, 0.28 * s, 2.6 * s, 6), treeMat(0x4a3220));
  trunk.position.y = 1.3 * s;
  trunk.castShadow = true;
  g.add(trunk);
  const branchMat = treeMat(0x4a3220);
  for (let b = 0; b < 5; b++) {
    const branch = new THREE.Mesh(cylGeo(0.04 * s, 0.09 * s, 1.7 * s, 5), branchMat);
    branch.position.y = (2.2 + rng() * 1.2) * s;
    branch.rotation.z = (rng() < 0.5 ? -1 : 1) * (0.5 + rng() * 0.5);
    branch.rotation.x = (rng() - 0.5) * 1.2;
    branch.rotation.y = rng() * Math.PI * 2;
    branch.castShadow = true;
    g.add(branch);
    // Snow clinging to the branch fork.
    if (b < 3) {
      const snow = new THREE.Mesh(sphGeo(0.16 * s, 8, 6), treeMat(0xffffff, { roughness: 0.95 }));
      snow.position.set(Math.sin(branch.rotation.y) * 0.5 * s, branch.position.y + 0.5 * s, Math.cos(branch.rotation.y) * 0.3 * s);
      snow.scale.y = 0.5;
      g.add(snow);
    }
  }
  shadowDisc(g, 1.1 * s);
  return g;
}

// ---- dense instanced forest --------------------------------------------

// Merge one rebuilt pine variant (a Group of needle-textured cards,
// snow blankets/lumps and a trunk) into a few plain geometries, one
// per material bucket (trunk / snow / one per needle texture), all in
// the tree's local space (origin at the base). UVs are carried through
// so the needle texture survives the merge; buckets are keyed on the
// material's userData.texKey first (needle materials are white — the
// texture carries the green — so colour alone cannot identify them).
// The result draws as one InstancedMesh per bucket, so the whole
// forest costs ~5 draw calls per variant.
function mergeVariantParts(group) {
  group.updateMatrixWorld(true);
  const buckets = new Map(); // bucket key -> { color, tex, positions, normals, uvs, indices }
  const v = new THREE.Vector3();
  const nm = new THREE.Matrix3();

  function bucketFor(mat) {
    const texKey = mat && mat.userData ? mat.userData.texKey : null;
    let key;
    let color;
    let tex = -1;
    if (texKey) {
      key = 'tex:' + texKey;
      color = 0x1e6b34;
      tex = parseInt(texKey.replace('needle', ''), 10);
    } else {
      const colorHex = mat && mat.color ? mat.color.getHex() : 0xffffff;
      if (colorHex === 0xffffff) { key = 'snow'; color = 0xffffff; }
      else if (colorHex === 0x6e451f) { key = 'trunk'; color = 0x6e451f; }
      else { key = 'green:' + colorHex; color = colorHex; }
    }
    let b = buckets.get(key);
    if (!b) {
      b = { color, tex, positions: [], normals: [], uvs: [], indices: [] };
      buckets.set(key, b);
    }
    return b;
  }

  function addGeo(geo, matrix, mat) {
    const b = bucketFor(mat);
    const pos = geo.attributes.position;
    const nor = geo.attributes.normal;
    const uv = geo.attributes.uv;
    const idx = geo.index;
    nm.getNormalMatrix(matrix);
    const base = b.positions.length / 3;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(matrix);
      b.positions.push(v.x, v.y, v.z);
      if (nor) {
        v.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
        b.normals.push(v.x, v.y, v.z);
      } else {
        b.normals.push(0, 1, 0);
      }
      if (uv) b.uvs.push(uv.getX(i), uv.getY(i));
      else b.uvs.push(0, 0);
    }
    if (idx) {
      for (let i = 0; i < idx.count; i++) b.indices.push(idx.getX(i) + base);
    } else {
      for (let i = 0; i < pos.count; i++) b.indices.push(base + i);
    }
  }

  group.traverse((o) => {
    if (!o.isMesh || o.userData.noShadow) return; // skip shadow discs
    addGeo(o.geometry, o.matrixWorld, o.material);
  });

  const parts = [];
  for (const b of buckets.values()) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(b.positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uvs, 2));
    geo.setIndex(b.indices);
    parts.push({ geometry: geo, color: b.color, tex: b.tex });
  }
  return parts;
}

// Forest of ~175 tiered-card pines (the 6 card-and-blanket variants
// from models-trees.js) lining the slope edges, drawn as InstancedMeshes
// — one per variant per material bucket, so ~175 trees cost ~30 draw
// calls. Trees scroll toward the camera at world speed and wrap back
// to the far end with a fresh clustered position, so the slope always
// feels wooded.
export class PineForest {
  constructor(scene, count = 175) {
    this.count = count;
    this.rng = seededRandom(20261202);
    // Build the 6 variants once, merged into instanced parts.
    this.variantParts = [];
    for (let v = 0; v < 6; v++) {
      this.variantParts.push(mergeVariantParts(buildPineVariant(v)));
    }
    // Cluster centres: real forests grow in clumps, not on a grid.
    // 26 clusters (was 20) with their own radius and weight, so the
    // forest reads as clumps with clearings between them instead of an
    // even roadside fringe: dense clusters pull most trees, a few
    // sparse ones leave gaps. Checkpoint 2 rework: the first shots
    // showed the left valley side nearly bare while the right was
    // dense, and the fringe read as uniform decoration.
    this.clusters = [];
    for (let c = 0; c < 26; c++) {
      const side = this.rng() < 0.5 ? -1 : 1;
      this.clusters.push({
        x: side * (17 + this.rng() * 26),
        z: 10 - this.rng() * 180,
        r: 4 + this.rng() * 9,
        w: 0.4 + this.rng() * 1.6,
      });
    }
    this.clusterWeight = this.clusters.reduce((a, c) => a + c.w, 0);
    this.trees = [];
    for (let t = 0; t < count; t++) {
      const tree = this._newTree(12 - this.rng() * 185);
      tree.variant = Math.floor(this.rng() * 6);
      this.trees.push(tree);
    }
    // One InstancedMesh per variant per part; trees of a variant share
    // the same part meshes (same local transform per tree).
    this.meshes = [];
    this.byVariant = [];
    for (let v = 0; v < 6; v++) {
      const idxs = [];
      for (let t = 0; t < count; t++) if (this.trees[t].variant === v) idxs.push(t);
      this.byVariant.push(idxs);
      for (const part of this.variantParts[v]) {
        // Needle-textured buckets reuse the shared needle material (map
        // + alphaTest); snow and trunk keep plain materials. Foliage
        // buckets get the same small same-hue emissive lift as the
        // entity pines (see models-trees.js): the camera-facing sides
        // of the forest would otherwise read near-black under the
        // ahead-left sun. Snow and trunk keep plain materials.
        const isFoliage = part.color !== 0xffffff && part.color !== 0x6e451f;
        const material = part.tex >= 0 ? needleMaterial(part.tex)
          : treeMat(part.color, part.color === 0xffffff ? { roughness: 0.95 }
            : isFoliage ? { emissive: part.color, emissiveIntensity: 0.22 } : {});
        const mesh = new THREE.InstancedMesh(
          part.geometry,
          material,
          idxs.length
        );
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.castShadow = false; // shadows come from the near entity trees
        mesh.frustumCulled = false;
        scene.add(mesh);
        this.meshes.push({ mesh, idxs });
      }
    }
    this._writeMatrices();
  }

  // Fresh tree: mostly in a cluster near the edges, a few scattered just
  // outside the playable corridor so the middle never feels empty either,
  // and a few tall ones far back (|x| 44–58) rising above the cliffs for
  // depth. Every tree is planted ON terrainHeight — see _writeMatrices:
  // the banks rise up to ~7 m, so planting on the flat base slope would
  // sink trees into the bank or float them above it.
  _newTree(z) {
    const r = this.rng;
    let x;
    let s = 0.8 + r() * 1.5;
    const pick = r();
    if (pick < 0.65) {
      // Weighted cluster pick: dense clusters attract more trees.
      let w = r() * this.clusterWeight;
      let c = this.clusters[0];
      for (const cl of this.clusters) { w -= cl.w; if (w <= 0) { c = cl; break; } }
      x = c.x + (r() + r() - 1) * c.r;
      z = c.z + (r() + r() - 1) * c.r * 1.8;
    } else if (pick < 0.9) {
      const side = r() < 0.5 ? -1 : 1;
      x = side * (13.5 + r() * 26);
    } else {
      // Far back row: tall trees above the cliff line.
      const side = r() < 0.5 ? -1 : 1;
      x = side * (44 + r() * 14);
      s = 1.6 + r() * 1.2;
    }
    x = Math.max(13.5, Math.min(58, Math.abs(x))) * (x < 0 ? -1 : 1);
    z = Math.max(-188, Math.min(12, z));
    return { x, z, s, rot: r() * Math.PI * 2, variant: 0 };
  }

  _writeMatrices() {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const v = new THREE.Vector3();
    const sc = new THREE.Vector3();
    for (const { mesh, idxs } of this.meshes) {
      for (let k = 0; k < idxs.length; k++) {
        const tree = this.trees[idxs[k]];
        // Plant ON the terrain: terrainHeight is the single source of
        // truth for ground height (banks rise ~7 m at the edges), so
        // sampling it here is what keeps forest trees from floating
        // above the banks or sinking into them.
        const y = terrainHeight(tree.x, tree.z);
        e.set(0, tree.rot, 0);
        q.setFromEuler(e);
        v.set(tree.x, y, tree.z);
        sc.set(tree.s, tree.s, tree.s);
        m.compose(v, q, sc);
        mesh.setMatrixAt(k, m);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  // Scroll the forest with the world; trees that pass the camera wrap to
  // the far end with a fresh position.
  update(dt, speed) {
    const dz = speed * dt;
    let moved = false;
    for (const tree of this.trees) {
      tree.z += dz;
      if (tree.z > 14) {
        const fresh = this._newTree(-175 - this.rng() * 10);
        tree.x = fresh.x;
        tree.z = fresh.z;
        tree.s = fresh.s;
        tree.rot = fresh.rot;
      }
      moved = true;
    }
    if (moved) this._writeMatrices();
  }
}
