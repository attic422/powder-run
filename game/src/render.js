// render.js — Powder Run visuals. All art is procedural Three.js geometry
// with vertex/flat colours: golden-hour snowy pine forest, wooden sled,
// rider in a red parka and goggles. No textures, no copied assets.

import * as THREE from 'three';
import { groundY, SLOPE_TILT } from './world.js';

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0, flatShading: true, ...opts });
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.scene = new THREE.Scene();
    // Golden-hour sky: warm peach fading into the distance.
    this.scene.background = new THREE.Color(0xffc98d);
    this.scene.fog = new THREE.Fog(0xffd2a0, 55, 220);

    this.camera = new THREE.PerspectiveCamera(62, 1, 0.1, 500);
    this.camera.position.set(0, 5.6, 9.5);

    // Lighting: low warm sun + cool sky fill. Sun kept near-white so the
    // snow reads white; the golden-hour warmth comes from the sky and fog.
    const hemi = new THREE.HemisphereLight(0xfff2dc, 0xcfe0f2, 0.85);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xffeecf, 1.15);
    sun.position.set(28, 34, -30);
    this.scene.add(sun);
    const fill = new THREE.DirectionalLight(0xbfd4ff, 0.4);
    fill.position.set(-20, 12, 10);
    this.scene.add(fill);

    this._buildEnvironment();
    this._buildRider();
    this._buildSnowfall();

    this.entityMeshes = new Map(); // entity id -> THREE.Group
    this.time = 0;
  }

  resize(w, h) {
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  _buildEnvironment() {
    // The slope: white snow rising into the distance. Wide enough to fill
    // the whole view so no hard ground edge shows at the sides.
    const groundGeo = new THREE.PlaneGeometry(260, 340);
    groundGeo.rotateX(-Math.PI / 2);
    const ground = new THREE.Mesh(groundGeo, mat(0xffffff));
    ground.rotation.x = SLOPE_TILT;
    ground.position.set(0, 140 * Math.tan(SLOPE_TILT), -140);
    this.scene.add(ground);

    // Distant mountain silhouettes with snow caps.
    const mountainMat = mat(0x7d8fb5);
    const capMat = mat(0xffffff);
    const peaks = [
      [-70, -210, 55, 70],
      [-25, -235, 70, 90],
      [30, -220, 60, 78],
      [80, -205, 48, 62],
      [120, -230, 66, 84],
    ];
    for (const [x, z, h, r] of peaks) {
      const peak = new THREE.Mesh(new THREE.ConeGeometry(r, h, 5), mountainMat);
      peak.position.set(x, groundY(z) + h / 2 - 6, z);
      this.scene.add(peak);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(r * 0.42, h * 0.36, 5), capMat);
      cap.position.set(x, groundY(z) + h - 6 - h * 0.18, z);
      this.scene.add(cap);
    }

    // Low golden sun disc, unfogged so it stays bright.
    const sunDisc = new THREE.Mesh(
      new THREE.CircleGeometry(14, 32),
      new THREE.MeshBasicMaterial({ color: 0xffe9a8, fog: false })
    );
    sunDisc.position.set(-38, 30, -195);
    sunDisc.lookAt(0, 5, 10);
    this.scene.add(sunDisc);
    const glow = new THREE.Mesh(
      new THREE.CircleGeometry(22, 32),
      new THREE.MeshBasicMaterial({ color: 0xffd27a, fog: false, transparent: true, opacity: 0.35 })
    );
    glow.position.set(-38, 30, -196);
    glow.lookAt(0, 5, 10);
    this.scene.add(glow);
  }

  _buildRider() {
    // Wooden sled + young rider in a red parka and goggles.
    const g = new THREE.Group();

    // Sled: two runners + slats, warm wood.
    const wood = mat(0x8a5a2b);
    const woodDark = mat(0x6e451f);
    for (const sx of [-0.42, 0.42]) {
      const runner = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 1.7), woodDark);
      runner.position.set(sx, 0.08, 0);
      g.add(runner);
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 0.5), woodDark);
      tip.position.set(sx, 0.22, -0.95);
      tip.rotation.x = -0.55;
      g.add(tip);
    }
    for (let i = 0; i < 4; i++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.06, 0.28), wood);
      slat.position.set(0, 0.16, -0.55 + i * 0.38);
      g.add(slat);
    }

    // Rider: red parka torso, dark legs, helmet + goggles, scarf.
    const red = mat(0xd7263d);
    const dark = mat(0x2b2d42);
    const skin = mat(0xf2c79b);
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.62, 0.4), red);
    torso.position.set(0, 0.62, 0.1);
    torso.rotation.x = 0.35;
    g.add(torso);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 10), skin);
    head.position.set(0, 1.08, -0.02);
    g.add(head);
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.29, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), mat(0xef476f));
    helmet.position.set(0, 1.12, -0.02);
    g.add(helmet);
    const goggles = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.14, 0.12), mat(0x1b1f3b, { roughness: 0.2, metalness: 0.4 }));
    goggles.position.set(0, 1.08, -0.26);
    g.add(goggles);
    const scarf = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.1, 0.34), mat(0xffb703));
    scarf.position.set(0, 0.92, 0.05);
    g.add(scarf);
    for (const sx of [-0.24, 0.24]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.5, 0.24), dark);
      leg.position.set(sx, 0.42, -0.35);
      leg.rotation.x = -1.1;
      g.add(leg);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.55), red);
      arm.position.set(sx * 1.35, 0.72, -0.25);
      arm.rotation.x = 0.5;
      g.add(arm);
    }
    // Little golden pinecone badge on the parka.
    const badge = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.16, 6), mat(0xffb703, { metalness: 0.5, roughness: 0.35 }));
    badge.position.set(0.18, 0.78, -0.14);
    badge.rotation.x = Math.PI;
    g.add(badge);

    g.position.set(0, 0, 0);
    this.scene.add(g);
    this.rider = g;
  }

  _buildSnowfall() {
    const count = 700;
    const pos = new Float32Array(count * 3);
    this.snowVel = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() * 2 - 1) * 40;
      pos[i * 3 + 1] = Math.random() * 22;
      pos[i * 3 + 2] = 10 - Math.random() * 150;
      this.snowVel[i] = 1.5 + Math.random() * 2.5;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({
      color: 0xffffff, size: 0.16, transparent: true, opacity: 0.75, sizeAttenuation: true,
    }));
    this.scene.add(pts);
    this.snow = pts;
  }

  // ---- entity meshes (one group per world entity, created on demand) ----
  _meshFor(e) {
    const s = e.scale;
    let g = new THREE.Group();
    switch (e.type) {
      case 'tree':
      case 'decoTree': {
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22 * s, 0.3 * s, 1.1 * s, 6), mat(0x6e451f));
        trunk.position.y = 0.55 * s;
        g.add(trunk);
        const greens = [0x1e6b34, 0x2a7d3f, 0x17612e];
        for (let i = 0; i < 3; i++) {
          const cone = new THREE.Mesh(
            new THREE.ConeGeometry((1.5 - i * 0.38) * s, 1.7 * s, 7),
            mat(greens[i % 3])
          );
          cone.position.y = (1.5 + i * 1.15) * s;
          g.add(cone);
        }
        // Snow dusting on the top cone.
        const cap = new THREE.Mesh(new THREE.ConeGeometry(0.75 * s, 0.7 * s, 7), mat(0xffffff));
        cap.position.y = 4.15 * s;
        g.add(cap);
        break;
      }
      case 'boulder': {
        const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(1.05 * s, 0), mat(0x8d99ae, { roughness: 1 }));
        rock.position.y = 0.85 * s;
        rock.rotation.set(0.4, 0.7, 0.2);
        g.add(rock);
        const snowTop = new THREE.Mesh(new THREE.SphereGeometry(0.7 * s, 8, 6), mat(0xffffff));
        snowTop.position.y = 1.65 * s;
        snowTop.scale.y = 0.45;
        g.add(snowTop);
        break;
      }
      case 'log': {
        const log = new THREE.Mesh(new THREE.CylinderGeometry(0.55 * s, 0.55 * s, 3.4 * s, 8), mat(0x7a4a21));
        log.rotation.z = Math.PI / 2;
        log.position.y = 0.55 * s;
        g.add(log);
        const snowLine = new THREE.Mesh(new THREE.BoxGeometry(3.2 * s, 0.14, 0.7 * s), mat(0xffffff));
        snowLine.position.y = 1.05 * s;
        g.add(snowLine);
        break;
      }
      case 'snowman': {
        const white = mat(0xffffff);
        const base = new THREE.Mesh(new THREE.SphereGeometry(0.75 * s, 12, 10), white);
        base.position.y = 0.7 * s;
        g.add(base);
        const mid = new THREE.Mesh(new THREE.SphereGeometry(0.55 * s, 12, 10), white);
        mid.position.y = 1.75 * s;
        g.add(mid);
        const head = new THREE.Mesh(new THREE.SphereGeometry(0.38 * s, 12, 10), white);
        head.position.y = 2.5 * s;
        g.add(head);
        const nose = new THREE.Mesh(new THREE.ConeGeometry(0.09 * s, 0.45 * s, 6), mat(0xe76f51));
        nose.rotation.x = Math.PI / 2;
        nose.position.set(0, 2.5 * s, -0.55 * s);
        g.add(nose);
        const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.3 * s, 0.3 * s, 0.35 * s, 8), mat(0x22223b));
        hat.position.y = 2.85 * s;
        g.add(hat);
        break;
      }
      case 'ramp': {
        const ramp = new THREE.Mesh(new THREE.BoxGeometry(2.6 * s, 0.5, 4.2 * s), mat(0xc98f4e));
        ramp.position.y = 0.25;
        ramp.rotation.x = -0.22;
        g.add(ramp);
        const lip = new THREE.Mesh(new THREE.BoxGeometry(2.6 * s, 0.22, 0.5), mat(0xffb703));
        lip.position.set(0, 0.72, -2.0);
        lip.rotation.x = -0.22;
        g.add(lip);
        break;
      }
      case 'gap': {
        // Dark hole in the snow with a warning rim of orange flags.
        // scale is the hole's half-width in metres.
        const hole = new THREE.Mesh(new THREE.CircleGeometry(1.0 * s, 20), mat(0x1d3557, { roughness: 1 }));
        hole.rotation.x = -Math.PI / 2;
        hole.position.y = 0.03;
        g.add(hole);
        for (const fx of [-(s + 0.6), s + 0.6]) {
          const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.1, 5), mat(0x333333));
          pole.position.set(fx, 0.55, 0);
          g.add(pole);
          const flag = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.32, 0.04), mat(0xef476f));
          flag.position.set(fx + 0.25, 0.95, 0);
          g.add(flag);
        }
        break;
      }
      case 'ice': {
        const patch = new THREE.Mesh(new THREE.CircleGeometry(1.9 * s, 18), mat(0xa8d8ea, { roughness: 0.15, metalness: 0.25 }));
        patch.rotation.x = -Math.PI / 2;
        patch.position.y = 0.04;
        g.add(patch);
        break;
      }
      case 'pinecone': {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.85, 7), mat(0xffb703, { metalness: 0.55, roughness: 0.3 }));
        cone.position.y = 1.0;
        cone.rotation.x = Math.PI;
        g.add(cone);
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.3, 5), mat(0x6e451f));
        stem.position.y = 1.55;
        g.add(stem);
        break;
      }
      case 'star': {
        const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.7 * s, 0), mat(0xffe66d, { metalness: 0.6, roughness: 0.25, emissive: 0xaa8800, emissiveIntensity: 0.7 }));
        star.position.y = 1.4;
        g.add(star);
        break;
      }
      case 'mound': {
        const mound = new THREE.Mesh(new THREE.SphereGeometry(1.6 * s, 10, 8), mat(0xffffff));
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
      mesh.position.set(e.x, groundY(e.z), e.z);
      if (e.type === 'star') {
        mesh.rotation.y = this.time * 2.2;
        mesh.position.y = groundY(e.z) + Math.sin(this.time * 3) * 0.18;
      }
      if (e.type === 'pinecone') {
        mesh.rotation.y = this.time * 1.4;
      }
    }
    for (const [id, mesh] of this.entityMeshes) {
      if (!seen.has(id)) {
        this.scene.remove(mesh);
        this.entityMeshes.delete(id);
      }
    }

    // Rider pose.
    const px = player.x;
    const py = groundY(0) + player.y;
    this.rider.position.set(px, py, 0);
    // Lean into steering, tilt on jumps.
    this.rider.rotation.z = -player.steer * 0.35;
    this.rider.rotation.x = player.grounded ? 0 : -0.18;
    // Blink while invulnerable after a crash.
    this.rider.visible = !(player.invuln > 0 && Math.floor(this.time * 10) % 2 === 0);

    // Camera follows behind the sled, easing toward the rider's x.
    const camX = px * 0.55;
    this.camera.position.x += (camX - this.camera.position.x) * Math.min(1, dt * 5);
    this.camera.position.y = 5.6 + player.y * 0.35;
    this.camera.position.z = 9.5;
    this.camera.lookAt(px * 0.7, 1.4 + player.y * 0.3, -26);

    // Snowfall drifts down and wraps around the camera.
    const pos = this.snow.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      let y = pos.getY(i) - this.snowVel[i] * dt;
      let z = pos.getZ(i) + world.speed * dt * 0.55;
      if (y < 0) y = 22;
      if (z > 12) z = -150;
      pos.setY(i, y);
      pos.setZ(i, z);
    }
    pos.needsUpdate = true;

    this.renderer.render(this.scene, this.camera);
  }
}
