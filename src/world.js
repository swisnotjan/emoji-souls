import * as THREE from 'three';
import { rand, clamp, lerp, makeNoise2D, dist2d } from './utils.js';

export const MAP_HALF = 78;          // playable bounds
export const DAY_LENGTH = 200;       // seconds per full day/night cycle

// Points of interest (shared with other modules)
export const POI = {
  spawn: { x: 0, z: 6 },
  bonfires: [
    { x: 3, z: 2, name: 'Meadow Bonfire' },
    { x: 30, z: 24, name: 'Lakeside Bonfire' },
    { x: 0, z: -36, name: 'Ruins Bonfire' },
  ],
  lake: { x: 44, z: 4, r: 16 },
  arenas: [
    { x: 54, z: 50, r: 16, boss: 'wyrm' },
    { x: 0, z: -64, r: 16, boss: 'king' },
    { x: -56, z: 48, r: 17, boss: 'colossus' },
  ],
};

export class World {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.noise = makeNoise2D(42);
    this.obstacles = [];   // {x, z, r}
    this.bushes = [];      // {group, x, z, r, alive, hp}
    this.bonfires = [];    // {group, x, z, flameLight, name, flame}
    this.time = 0;
    this.dayT = 0.28;      // start mid-morning

    this._buildLights();
    this._buildGround();
    this._buildWater();
    this._buildGrass();
    this._buildProps();
    this._buildBonfires();
    this._buildArenas();
    this._buildStars();

    scene.fog = new THREE.Fog(0x9fbfdd, 55, 150);
  }

  // ============================== lighting & sky ==============================
  _buildLights() {
    this.sun = new THREE.DirectionalLight(0xffeecc, 2.2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -55; sc.right = 55; sc.top = 55; sc.bottom = -55;
    sc.near = 5; sc.far = 200;
    this.sun.shadow.bias = -0.0015;
    this.scene.add(this.sun, this.sun.target);

    this.hemi = new THREE.HemisphereLight(0xbfd8ff, 0x4a5d3a, 0.7);
    this.scene.add(this.hemi);
  }

  _buildStars() {
    const n = 700;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = rand(Math.PI * 2), e = rand(0.15, 1.4);
      const r = 400;
      pos[i * 3] = Math.cos(a) * Math.cos(e) * r;
      pos[i * 3 + 1] = Math.sin(e) * r;
      pos[i * 3 + 2] = Math.sin(a) * Math.cos(e) * r;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.starMat = new THREE.PointsMaterial({
      color: 0xcfe0ff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0,
      depthWrite: false,
    });
    this.stars = new THREE.Points(geo, this.starMat);
    this.stars.renderOrder = -1;
    this.scene.add(this.stars);
  }

  // ============================== ground ==============================
  _groundCanvas() {
    const S = 1024;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const ctx = c.getContext('2d');
    const w2u = (wx) => ((wx + 80) / 160) * S; // world → canvas

    // base grass with noise patches
    ctx.fillStyle = '#5d8a42';
    ctx.fillRect(0, 0, S, S);
    for (let i = 0; i < 2600; i++) {
      const x = rand(S), y = rand(S);
      const n = this.noise(x * 0.012, y * 0.012);
      const g = 118 + n * 46 + rand(-12, 12);
      ctx.fillStyle = `rgb(${72 + n * 22 | 0},${g | 0},${52 + n * 14 | 0})`;
      ctx.beginPath();
      ctx.arc(x, y, rand(9, 34), 0, Math.PI * 2);
      ctx.fill();
    }

    // dirt paths between POIs
    const path = (pts, w) => {
      ctx.strokeStyle = '#9c8156';
      ctx.lineWidth = w;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.globalAlpha = 0.75;
      ctx.beginPath();
      ctx.moveTo(w2u(pts[0][0]), w2u(pts[0][1]));
      for (let i = 1; i < pts.length; i++) ctx.lineTo(w2u(pts[i][0]), w2u(pts[i][1]));
      ctx.stroke();
      ctx.globalAlpha = 1;
    };
    path([[0, 6], [14, 10], [28, 20], [40, 32], [54, 46]], 26);   // → fire arena
    path([[0, 4], [-2, -16], [0, -36], [0, -52]], 26);            // → ruins/shadow
    path([[0, 6], [-18, 8], [-36, 18], [-50, 34], [-56, 44]], 26);// → mech arena
    path([[14, 10], [30, 10]], 18);                               // → lake shore

    // dirt circles around bonfires & arenas
    const dirtCircle = (wx, wz, r) => {
      ctx.fillStyle = '#8f7550';
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.arc(w2u(wx), w2u(wz), r, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    };
    POI.bonfires.forEach((b) => dirtCircle(b.x, b.z, 28));
    // sandy shore around lake
    ctx.fillStyle = '#c9b782';
    ctx.beginPath();
    ctx.arc(w2u(POI.lake.x), w2u(POI.lake.z), ((POI.lake.r + 2.5) / 160) * S, 0, Math.PI * 2);
    ctx.fill();

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  }

  _buildGround() {
    const geo = new THREE.PlaneGeometry(200, 200, 1, 1);
    const mat = new THREE.MeshLambertMaterial({ map: this._groundCanvas() });
    this.ground = new THREE.Mesh(geo, mat);
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.receiveShadow = true;
    this.scene.add(this.ground);
  }

  // ============================== water ==============================
  _buildWater() {
    const { x, z, r } = POI.lake;
    this.waterUniforms = {
      uTime: { value: 0 },
      uDay: { value: 1 },
    };
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      uniforms: this.waterUniforms,
      vertexShader: /* glsl */`
        varying vec2 vUv;
        varying vec3 vWorld;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorld = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */`
        uniform float uTime;
        uniform float uDay;
        varying vec2 vUv;
        varying vec3 vWorld;
        void main() {
          vec2 p = vUv * 2.0 - 1.0;
          float d = length(p);
          if (d > 1.0) discard;
          // layered moving waves
          float w = sin(vWorld.x * 1.4 + uTime * 1.7) * 0.5
                  + sin(vWorld.z * 1.9 - uTime * 1.3) * 0.5
                  + sin((vWorld.x + vWorld.z) * 0.8 + uTime * 0.9) * 0.5;
          w = w * 0.5 + 0.5;
          vec3 deep = vec3(0.05, 0.23, 0.38) * (0.35 + 0.65 * uDay);
          vec3 shallow = vec3(0.18, 0.52, 0.62) * (0.35 + 0.65 * uDay);
          float depth = smoothstep(0.95, 0.3, d); // deep at center, shallow at shore
          vec3 col = mix(shallow, deep, depth);
          col += (w - 0.5) * 0.07;
          // wandering light streaks
          float streak = sin(vWorld.x * 1.9 + uTime * 1.1 + sin(vWorld.z * 1.4 + uTime * 0.7) * 2.5);
          col += smoothstep(0.93, 1.0, streak) * 0.07 * uDay;
          // shore foam
          float foam = smoothstep(0.88, 0.98, d + sin(uTime * 1.5 + vWorld.x * 2.0) * 0.015);
          col = mix(col, vec3(0.85, 0.92, 0.9) * (0.4 + 0.6 * uDay), foam * 0.8);
          gl_FragColor = vec4(col, 0.88);
        }`,
    });
    const m = new THREE.Mesh(new THREE.CircleGeometry(r, 48), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0.12, z);
    m.renderOrder = 2;
    this.scene.add(m);
    this.waterLevel = 0.12;
  }

  inWater(x, z) {
    return dist2d(x, z, POI.lake.x, POI.lake.z) < POI.lake.r - 0.5;
  }

  // ============================== grass ==============================
  _buildGrass() {
    const COUNT = 20000;
    const blade = new THREE.PlaneGeometry(0.09, 0.62, 1, 2);
    blade.translate(0, 0.31, 0);

    const offsets = new Float32Array(COUNT * 3);
    const params = new Float32Array(COUNT * 3); // scale, phase, hue
    let placed = 0, guard = 0;
    while (placed < COUNT && guard++ < COUNT * 8) {
      const x = rand(-MAP_HALF, MAP_HALF);
      const z = rand(-MAP_HALF, MAP_HALF);
      if (dist2d(x, z, POI.lake.x, POI.lake.z) < POI.lake.r + 1.5) continue;
      let inArena = false;
      for (const a of POI.arenas) if (dist2d(x, z, a.x, a.z) < a.r + 2) { inArena = true; break; }
      if (inArena) continue;
      let nearFire = false;
      for (const b of POI.bonfires) if (dist2d(x, z, b.x, b.z) < 3.2) { nearFire = true; break; }
      if (nearFire) continue;
      offsets[placed * 3] = x;
      offsets[placed * 3 + 1] = 0;
      offsets[placed * 3 + 2] = z;
      params[placed * 3] = rand(0.6, 1.5);
      params[placed * 3 + 1] = rand(Math.PI * 2);
      params[placed * 3 + 2] = rand(-0.12, 0.14);
      placed++;
    }

    const geo = new THREE.InstancedBufferGeometry();
    geo.index = blade.index;
    geo.attributes.position = blade.attributes.position;
    geo.attributes.uv = blade.attributes.uv;
    geo.setAttribute('offset', new THREE.InstancedBufferAttribute(offsets, 3));
    geo.setAttribute('param', new THREE.InstancedBufferAttribute(params, 3));
    geo.instanceCount = placed;

    this.grassUniforms = {
      uTime: { value: 0 },
      uChars: { value: Array.from({ length: 6 }, () => new THREE.Vector3(0, -99, 0)) },
      uAmbient: { value: new THREE.Color(1, 1, 1) },
    };

    const mat = new THREE.ShaderMaterial({
      uniforms: this.grassUniforms,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */`
        attribute vec3 offset;
        attribute vec3 param; // scale, phase, hue
        uniform float uTime;
        uniform vec3 uChars[6];
        varying float vH;
        varying float vHue;
        void main() {
          vH = uv.y;
          vHue = param.z;
          vec3 pos = position * param.x;
          float bendK = vH * vH; // top bends more
          // wind
          float wind = sin(uTime * 1.6 + param.y + offset.x * 0.15 + offset.z * 0.1) * 0.28
                     + sin(uTime * 3.7 + param.y * 2.0) * 0.06;
          pos.x += wind * bendK;
          pos.z += wind * 0.4 * bendK;
          // characters push grass away
          for (int i = 0; i < 6; i++) {
            vec2 d = offset.xz - uChars[i].xz;
            float dist = length(d);
            float push = smoothstep(1.5, 0.0, dist) * step(-50.0, uChars[i].y);
            if (push > 0.001 && dist > 0.001) {
              vec2 dir = d / dist;
              pos.x += dir.x * push * 0.75 * bendK;
              pos.z += dir.y * push * 0.75 * bendK;
              pos.y -= push * 0.25 * bendK;
            }
          }
          vec3 world = pos + offset;
          gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 uAmbient;
        varying float vH;
        varying float vHue;
        void main() {
          vec3 base = mix(vec3(0.24, 0.45, 0.14), vec3(0.55, 0.78, 0.30), vH);
          base += vec3(vHue * 0.5, vHue, vHue * 0.2);
          gl_FragColor = vec4(base * uAmbient, 1.0);
        }`,
    });

    this.grass = new THREE.Mesh(geo, mat);
    this.grass.frustumCulled = false;
    this.scene.add(this.grass);
  }

  setGrassCharacters(list) {
    // list: array of {x, z} up to 6
    const u = this.grassUniforms.uChars.value;
    for (let i = 0; i < 6; i++) {
      if (i < list.length) u[i].set(list[i].x, 0, list[i].z);
      else u[i].set(0, -99, 0);
    }
  }

  // ============================== props ==============================
  _buildProps() {
    const treeTrunkMat = new THREE.MeshLambertMaterial({ color: 0x6b4a2e });
    const leafMats = [
      new THREE.MeshLambertMaterial({ color: 0x3f7a2f, flatShading: true }),
      new THREE.MeshLambertMaterial({ color: 0x4f8a35, flatShading: true }),
      new THREE.MeshLambertMaterial({ color: 0x5f9440, flatShading: true }),
    ];
    const rockMat = new THREE.MeshLambertMaterial({ color: 0x8a8a92, flatShading: true });
    const ruinMat = new THREE.MeshLambertMaterial({ color: 0xb0a894, flatShading: true });

    const canPlace = (x, z, r) => {
      if (dist2d(x, z, POI.lake.x, POI.lake.z) < POI.lake.r + r + 1) return false;
      for (const a of POI.arenas) if (dist2d(x, z, a.x, a.z) < a.r + r + 2) return false;
      for (const b of POI.bonfires) if (dist2d(x, z, b.x, b.z) < 5) return false;
      if (dist2d(x, z, 0, 6) < 7) return false; // spawn clear
      for (const o of this.obstacles) if (dist2d(x, z, o.x, o.z) < o.r + r + 1) return false;
      return true;
    };

    // ---- trees (denser forest in the west) ----
    const tree = (x, z, big = false) => {
      const g = new THREE.Group();
      const h = big ? rand(3.2, 4.4) : rand(2.2, 3.2);
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.34, h, 6), treeTrunkMat);
      trunk.position.y = h / 2;
      trunk.castShadow = true;
      g.add(trunk);
      const layers = big ? 3 : 2;
      for (let i = 0; i < layers; i++) {
        const s = (big ? 2.4 : 1.8) * (1 - i * 0.26);
        const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(s, 0), leafMats[(Math.random() * 3) | 0]);
        leaf.position.y = h * 0.75 + i * s * 0.75;
        leaf.position.x = rand(-0.3, 0.3);
        leaf.position.z = rand(-0.3, 0.3);
        leaf.castShadow = true;
        g.add(leaf);
      }
      g.position.set(x, 0, z);
      g.rotation.y = rand(Math.PI * 2);
      this.scene.add(g);
      this.obstacles.push({ x, z, r: 0.55 });
    };

    for (let i = 0; i < 90; i++) {
      const x = rand(-72, -20), z = rand(-30, 30);
      if (canPlace(x, z, 0.6)) tree(x, z, Math.random() < 0.35);
    }
    for (let i = 0; i < 60; i++) {
      const x = rand(-MAP_HALF, MAP_HALF), z = rand(-MAP_HALF, MAP_HALF);
      if (canPlace(x, z, 0.6)) tree(x, z, Math.random() < 0.2);
    }

    // ---- rocks ----
    for (let i = 0; i < 46; i++) {
      const x = rand(-MAP_HALF, MAP_HALF), z = rand(-MAP_HALF, MAP_HALF);
      const s = rand(0.5, 1.6);
      if (!canPlace(x, z, s)) continue;
      const rock = new THREE.Mesh(new THREE.IcosahedronGeometry(s, 0), rockMat);
      rock.position.set(x, s * 0.4, z);
      rock.rotation.set(rand(Math.PI), rand(Math.PI), rand(Math.PI));
      rock.castShadow = true;
      rock.receiveShadow = true;
      this.scene.add(rock);
      this.obstacles.push({ x, z, r: s * 0.85 });
    }

    // ---- ruins (north, around shadow path) ----
    const column = (x, z, h, broken = true) => {
      const g = new THREE.Group();
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, h, 8), ruinMat);
      col.position.y = h / 2;
      col.castShadow = true;
      if (broken) col.rotation.z = rand(-0.09, 0.09);
      g.add(col);
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.5, 1.7), ruinMat);
      base.position.y = 0.25;
      base.castShadow = true;
      g.add(base);
      g.position.set(x, 0, z);
      this.scene.add(g);
      this.obstacles.push({ x, z, r: 0.95 });
    };
    const wall = (x, z, len, angle) => {
      const h = rand(1.4, 2.6);
      const m = new THREE.Mesh(new THREE.BoxGeometry(len, h, 0.8), ruinMat);
      m.position.set(x, h / 2, z);
      m.rotation.y = angle;
      m.castShadow = true;
      m.receiveShadow = true;
      this.scene.add(m);
      // approximate wall with circles
      const steps = Math.ceil(len / 1.4);
      for (let i = 0; i <= steps; i++) {
        const k = i / steps - 0.5;
        this.obstacles.push({ x: x + Math.cos(angle) * len * k, z: z - Math.sin(angle) * len * k, r: 0.75 });
      }
    };

    column(-6, -44, rand(2.5, 4)); column(6, -44, rand(2.5, 4));
    column(-6, -52, rand(1.5, 3)); column(6, -52, rand(2, 4));
    column(-10, -48, 1.2); column(10, -48, 1.6);
    wall(-12, -42, 7, 0.3); wall(12, -43, 6, -0.4); wall(-9, -55, 8, -0.2);
    column(24, -30, 2.2); column(-26, -34, 1.8);
    wall(20, -20, 6, 0.8);

    // ---- bushes (cuttable) ----
    const bushMat = new THREE.MeshLambertMaterial({ color: 0x3e7c30, flatShading: true });
    for (let i = 0; i < 70; i++) {
      const x = rand(-MAP_HALF, MAP_HALF), z = rand(-MAP_HALF, MAP_HALF);
      if (!canPlace(x, z, 0.8)) continue;
      const g = new THREE.Group();
      for (let k = 0; k < 3; k++) {
        const s = rand(0.4, 0.75);
        const b = new THREE.Mesh(new THREE.IcosahedronGeometry(s, 0), bushMat);
        b.position.set(rand(-0.4, 0.4), s * 0.7, rand(-0.4, 0.4));
        b.castShadow = true;
        g.add(b);
      }
      g.position.set(x, 0, z);
      this.scene.add(g);
      this.bushes.push({ group: g, x, z, r: 0.9, alive: true });
    }

    // ---- outer boundary: ring of big rocks/trees look ----
    const bMat = new THREE.MeshLambertMaterial({ color: 0x5d6068, flatShading: true });
    for (let a = 0; a < Math.PI * 2; a += 0.09) {
      const rr = 82 + rand(0, 6);
      const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
      const s = rand(2, 4.5);
      const rock = new THREE.Mesh(new THREE.IcosahedronGeometry(s, 0), bMat);
      rock.position.set(x, s * 0.35, z);
      rock.rotation.set(rand(3), rand(3), rand(3));
      this.scene.add(rock);
    }
  }

  // ============================== bonfires ==============================
  _buildBonfires() {
    const stoneMat = new THREE.MeshLambertMaterial({ color: 0x77787f, flatShading: true });
    const logMat = new THREE.MeshLambertMaterial({ color: 0x4c3520 });
    const swordMat = new THREE.MeshLambertMaterial({ color: 0xcfd2da, emissive: 0x332200 });

    for (const bf of POI.bonfires) {
      const g = new THREE.Group();
      // ring of stones
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 5) {
        const s = new THREE.Mesh(new THREE.IcosahedronGeometry(rand(0.22, 0.34), 0), stoneMat);
        s.position.set(Math.cos(a) * 0.95, 0.16, Math.sin(a) * 0.95);
        s.castShadow = true;
        g.add(s);
      }
      // crossed logs
      for (let i = 0; i < 3; i++) {
        const log = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 1.3, 5), logMat);
        log.rotation.z = Math.PI / 2.4;
        log.rotation.y = (i / 3) * Math.PI * 2;
        log.position.y = 0.25;
        g.add(log);
      }
      // coiled sword (bonfire signature)
      const blade = new THREE.Mesh(new THREE.ConeGeometry(0.07, 1.6, 4), swordMat);
      blade.position.y = 1.0;
      g.add(blade);
      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.06, 0.1), swordMat);
      guard.position.y = 1.35;
      g.add(guard);

      // inner flame glow cone
      const flameMat = new THREE.MeshBasicMaterial({
        color: 0xff8a2a, transparent: true, opacity: 0.55,
        blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.95, 8), flameMat);
      flame.position.y = 0.7;
      flame.renderOrder = 8;
      g.add(flame);

      const light = new THREE.PointLight(0xff9040, 3, 10, 2);
      light.position.y = 1.2;
      g.add(light);

      g.position.set(bf.x, 0, bf.z);
      this.scene.add(g);
      this.bonfires.push({ group: g, x: bf.x, z: bf.z, name: bf.name, flameLight: light, flame });
      this.obstacles.push({ x: bf.x, z: bf.z, r: 1.0 });
    }
  }

  // ============================== boss arenas ==============================
  _buildArenas() {
    const floorMat = new THREE.MeshLambertMaterial({ color: 0x9a938a, flatShading: true });
    const pillarMat = new THREE.MeshLambertMaterial({ color: 0x847c72, flatShading: true });
    this.arenas = [];

    for (const a of POI.arenas) {
      // stone floor disc
      const floor = new THREE.Mesh(new THREE.CylinderGeometry(a.r, a.r + 1, 0.35, 40), floorMat);
      floor.position.set(a.x, 0.13, a.z);
      floor.receiveShadow = true;
      this.scene.add(floor);

      // perimeter pillars (with a gap facing map center = entrance)
      const entranceAngle = Math.atan2(0 - a.z, 0 - a.x);
      for (let ang = 0; ang < Math.PI * 2; ang += Math.PI / 7) {
        let d = Math.abs(((ang - entranceAngle) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
        if (d > Math.PI) d = Math.PI * 2 - d;
        if (d < 0.42) continue; // entrance gap
        const h = rand(2.6, 4.6);
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.62, h, 7), pillarMat);
        const px = a.x + Math.cos(ang) * (a.r - 0.6);
        const pz = a.z + Math.sin(ang) * (a.r - 0.6);
        p.position.set(px, h / 2, pz);
        p.castShadow = true;
        this.scene.add(p);
        this.obstacles.push({ x: px, z: pz, r: 0.8 });
      }

      // barrier cylinder (activated during boss fight)
      const barrierMat = new THREE.MeshBasicMaterial({
        color: 0xffb545, transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      });
      const barrier = new THREE.Mesh(
        new THREE.CylinderGeometry(a.r - 0.3, a.r - 0.3, 7, 48, 1, true), barrierMat);
      barrier.position.set(a.x, 3.5, a.z);
      barrier.renderOrder = 12;
      barrier.visible = false;
      this.scene.add(barrier);

      this.arenas.push({ ...a, barrier, barrierMat, sealed: false });
    }
  }

  setArenaSealed(index, sealed) {
    const a = this.arenas[index];
    a.sealed = sealed;
    a.barrier.visible = true;
    a.targetOpacity = sealed ? 0.22 : (a.gated ? 0.13 : 0);
  }

  setArenaGated(index, gated) {
    const a = this.arenas[index];
    a.gated = gated;
    a.barrierMat.color.set(gated ? 0x8899ff : 0xffb545);
    a.barrier.visible = true;
    a.targetOpacity = gated ? 0.13 : (a.sealed ? 0.22 : 0);
  }

  // ============================== collision ==============================
  // pushes a circle (x, z, r) out of obstacles and map bounds; returns {x, z}
  resolveCollision(x, z, r, isPlayer = false) {
    for (const o of this.obstacles) {
      const dx = x - o.x, dz = z - o.z;
      const d = Math.hypot(dx, dz);
      const min = o.r + r;
      if (d < min && d > 0.0001) {
        x = o.x + (dx / d) * min;
        z = o.z + (dz / d) * min;
      }
    }
    // bush soft-block
    for (const b of this.bushes) {
      if (!b.alive) continue;
      const dx = x - b.x, dz = z - b.z;
      const d = Math.hypot(dx, dz);
      const min = b.r * 0.5 + r;
      if (d < min && d > 0.0001) {
        x = b.x + (dx / d) * min;
        z = b.z + (dz / d) * min;
      }
    }
    // sealed arenas: keep entities inside/outside
    for (const a of this.arenas) {
      const dx = x - a.x, dz = z - a.z;
      const d = Math.hypot(dx, dz);
      if (a.sealed && a._containsPlayer) {
        if (isPlayer) {
          const rim = a.r - 0.8;
          if (d > rim) {
            x = a.x + (dx / d) * rim;
            z = a.z + (dz / d) * rim;
          }
        } else {
          // regular enemies are shut out of a sealed boss arena
          const rim = a.r + 0.3;
          if (d < rim && d > 0.001) {
            x = a.x + (dx / d) * rim;
            z = a.z + (dz / d) * rim;
          }
        }
      } else if (a.gated) {
        const rim = a.r + 0.3;
        if (d < rim && d > 0.001) {
          x = a.x + (dx / d) * rim;
          z = a.z + (dz / d) * rim;
        }
      }
    }
    x = clamp(x, -MAP_HALF, MAP_HALF);
    z = clamp(z, -MAP_HALF, MAP_HALF);
    return { x, z };
  }

  // bushes near a strike point get destroyed; returns count cut
  cutBushes(x, z, radius, effects) {
    let cut = 0;
    for (const b of this.bushes) {
      if (!b.alive) continue;
      if (dist2d(x, z, b.x, b.z) < radius + b.r * 0.6) {
        b.alive = false;
        cut++;
        effects.burst(b.x, 0.6, b.z, {
          count: 16, color: 0x4fa32f, color2: 0x2c6e1e, speed: 4, up: 3.5, life: 0.7, size: 16, gravity: -10,
        });
        // shrink & remove
        const g = b.group;
        const shrink = () => {
          g.scale.multiplyScalar(0.82);
          g.position.y -= 0.06;
          if (g.scale.x > 0.05) requestAnimationFrame(shrink);
          else this.scene.remove(g);
        };
        shrink();
      }
    }
    return cut;
  }

  // ============================== day/night ==============================
  update(dt, effects, playerPos) {
    this.time += dt;
    this.dayT = (this.dayT + dt / DAY_LENGTH) % 1;
    this.grassUniforms.uTime.value = this.time;
    this.waterUniforms.uTime.value = this.time;

    // sun path: dayT 0..0.5 is daytime (sunElev > 0), 0.5..1 is night
    const sunElev = Math.sin(this.dayT * Math.PI * 2);
    const dayness = clamp((sunElev + 0.15) / 0.5, 0, 1);            // 0 night → 1 full day

    // light source: sun during day, moon at night
    const azimuth = this.dayT * Math.PI * 2;
    const srcElev = Math.abs(sunElev) * 0.9 + 0.25;
    const dir = new THREE.Vector3(
      Math.cos(azimuth), srcElev, Math.sin(azimuth) * 0.6
    ).normalize();

    const px = playerPos ? playerPos.x : 0;
    const pz = playerPos ? playerPos.z : 0;
    this.sun.position.set(px + dir.x * 60, dir.y * 60, pz + dir.z * 60);
    this.sun.target.position.set(px, 0, pz);

    // colors
    const dayCol = new THREE.Color(0xfff2d8);
    const duskCol = new THREE.Color(0xff9a4a);
    const nightCol = new THREE.Color(0x7288cc);
    const duskiness = clamp(1 - Math.abs(sunElev) * 3.2, 0, 1);
    const lightCol = new THREE.Color();
    if (sunElev > 0) lightCol.lerpColors(dayCol, duskCol, duskiness);
    else lightCol.lerpColors(nightCol, duskCol, duskiness * 0.6);
    this.sun.color.copy(lightCol);
    this.sun.intensity = sunElev > 0 ? lerp(0.7, 2.6, dayness) : 0.7;

    this.hemi.intensity = lerp(0.34, 0.75, dayness);

    // sky + fog
    const skyDay = new THREE.Color(0x87b5e0);
    const skyDusk = new THREE.Color(0xd97a4e);
    const skyNight = new THREE.Color(0x0d1226);
    const sky = new THREE.Color();
    if (sunElev > 0.12) sky.copy(skyDay).lerp(skyDusk, duskiness);
    else if (sunElev > -0.12) sky.lerpColors(skyNight, skyDusk, clamp((sunElev + 0.12) / 0.24, 0, 1));
    else sky.copy(skyNight);
    this.scene.background = sky;
    this.scene.fog.color.copy(sky);
    this.scene.fog.near = lerp(30, 55, dayness);

    this.starMat.opacity = clamp((-sunElev - 0.05) * 4, 0, 1) * 0.9;

    // grass ambient tint follows light
    this.grassUniforms.uAmbient.value.setRGB(
      lerp(0.42, 1.05, dayness) * (1 + duskiness * 0.15),
      lerp(0.48, 1.0, dayness),
      lerp(0.62, 0.95, dayness)
    );
    this.waterUniforms.uDay.value = lerp(0.25, 1, dayness);

    // bonfire flames flicker + particles
    for (const bf of this.bonfires) {
      bf.flameLight.intensity = 2.6 + Math.sin(this.time * 11 + bf.x) * 0.7 + Math.random() * 0.5;
      bf.flame.scale.setScalar(1 + Math.sin(this.time * 9 + bf.z) * 0.13);
      if (Math.random() < 0.4) {
        effects.burst(bf.x + rand(-0.2, 0.2), 0.5, bf.z + rand(-0.2, 0.2), {
          count: 1, color: 0xffa030, color2: 0xff5510, speed: 0.3, up: 2.2, life: 0.9, size: 15, gravity: 1.5, drag: 0.5,
        });
      }
    }

    // arena barriers fade
    for (const a of this.arenas) {
      if (!a.barrier.visible) continue;
      const target = a.targetOpacity ?? 0;
      a.barrierMat.opacity = lerp(a.barrierMat.opacity, target + Math.sin(this.time * 4) * 0.04 * (target > 0 ? 1 : 0), 0.08);
      if (target === 0 && a.barrierMat.opacity < 0.01) a.barrier.visible = false;
    }

    return { dayness, sunElev };
  }
}
