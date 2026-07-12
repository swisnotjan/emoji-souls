import * as THREE from 'three';
import { rand, textTexture } from './utils.js';

const MAX_PARTICLES = 2200;

// soft round particle texture
function makeDotTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.shake = 0;          // trauma 0..1
    this.hitStopTimer = 0;

    // ---- pooled particles (additive points; fade to black = invisible) ----
    this.pCount = MAX_PARTICLES;
    this.pPos = new Float32Array(this.pCount * 3);
    this.pCol = new Float32Array(this.pCount * 3);
    this.pSize = new Float32Array(this.pCount);
    this.pool = [];
    for (let i = 0; i < this.pCount; i++) {
      this.pool.push({
        i, life: 0, maxLife: 1,
        vx: 0, vy: 0, vz: 0, gravity: 0, drag: 1,
        r: 1, g: 1, b: 1, size: 1, shrink: 0,
      });
      this.pPos[i * 3 + 1] = -999;
    }
    this.active = [];

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.pCol, 3));
    geo.setAttribute('psize', new THREE.BufferAttribute(this.pSize, 1));
    const mat = new THREE.PointsMaterial({
      size: 1, map: makeDotTexture(), transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, vertexColors: true, sizeAttenuation: true,
    });
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('uniform float size;', 'attribute float psize;')
        .replace('gl_PointSize = size;', 'gl_PointSize = psize;');
    };
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 20;
    scene.add(this.points);

    // ---- transient meshes: rings, telegraphs, sprites, bolts ----
    this.transients = [];

    // shared geometries
    this.ringGeo = new THREE.RingGeometry(0.85, 1, 40);
    this.circleGeo = new THREE.CircleGeometry(1, 40);
    this.planeGeo = new THREE.PlaneGeometry(1, 1);
  }

  // ================= particles =================
  burst(x, y, z, {
    count = 12, color = 0xffaa33, color2 = null, speed = 4, up = 2,
    life = 0.5, size = 22, gravity = -9, drag = 2, spread = 1, shrink = 0.5,
  } = {}) {
    const c1 = new THREE.Color(color);
    const c2 = color2 ? new THREE.Color(color2) : c1;
    for (let n = 0; n < count; n++) {
      const p = this.pool.pop();
      if (!p) break;
      const a = rand(Math.PI * 2);
      const sp = speed * rand(0.35, 1);
      p.life = p.maxLife = life * rand(0.6, 1.2);
      p.vx = Math.cos(a) * sp * spread;
      p.vz = Math.sin(a) * sp * spread;
      p.vy = up * rand(0.3, 1.3);
      p.gravity = gravity; p.drag = drag;
      const mixT = Math.random();
      p.r = c1.r + (c2.r - c1.r) * mixT;
      p.g = c1.g + (c2.g - c1.g) * mixT;
      p.b = c1.b + (c2.b - c1.b) * mixT;
      p.size = size * rand(0.6, 1.4);
      p.shrink = shrink;
      this.pPos[p.i * 3] = x + rand(-0.2, 0.2);
      this.pPos[p.i * 3 + 1] = y + rand(-0.1, 0.1);
      this.pPos[p.i * 3 + 2] = z + rand(-0.2, 0.2);
      this.active.push(p);
    }
  }

  // ================= transient helpers =================
  _addTransient(mesh, update) {
    this.scene.add(mesh);
    const t = { mesh, update, age: 0, done: false };
    this.transients.push(t);
    return t;
  }

  _killTransient(t) {
    t.done = true;
    this.scene.remove(t.mesh);
    if (t.mesh.material?.map && t.mesh.userData.ownMap) t.mesh.material.map.dispose();
    if (t.mesh.userData.ownGeo) t.mesh.geometry.dispose();
    t.mesh.material?.dispose?.();
  }

  // expanding flat ring on the ground (shockwaves, ripples, heal aura)
  ring(x, z, { color = 0xffffff, fromR = 0.3, toR = 4, dur = 0.6, y = 0.06, opacity = 0.8, additive = true } = {}) {
    const mat = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    const m = new THREE.Mesh(this.ringGeo, mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, y, z);
    m.renderOrder = 3;
    return this._addTransient(m, (t, dt) => {
      const k = t.age / dur;
      if (k >= 1) return this._killTransient(t);
      const r = fromR + (toR - fromR) * k;
      m.scale.set(r, r, 1);
      mat.opacity = opacity * (1 - k);
    });
  }

  // ground telegraph circle: red zone that "fills" over duration
  telegraphCircle(x, z, radius, dur, { color = 0xff3322 } = {}) {
    const g = new THREE.Group();
    const outline = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.85, depthWrite: false,
    }));
    outline.scale.set(radius, radius, 1);
    const fill = new THREE.Mesh(this.circleGeo, new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.3, depthWrite: false,
    }));
    fill.scale.set(0.01, 0.01, 1);
    g.add(outline, fill);
    g.rotation.x = -Math.PI / 2;
    g.position.set(x, 0.07, z);
    g.renderOrder = 2;
    const tr = this._addTransient(g, (t) => {
      const k = t.age / dur;
      if (k >= 1) return this._killTransient(t);
      fill.scale.set(radius * k, radius * k, 1);
      outline.material.opacity = 0.55 + 0.4 * Math.sin(t.age * 18);
    });
    tr.mesh.userData.ownGeo = false;
    return tr;
  }

  // rectangular telegraph (laser sweeps): long strip from origin at angle
  telegraphRect(x, z, angle, length, width, dur, { color = 0xff3322 } = {}) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.3, depthWrite: false });
    const m = new THREE.Mesh(this.planeGeo, mat);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = -angle;
    m.scale.set(length, width, 1);
    m.position.set(x + Math.cos(angle) * length / 2, 0.07, z + Math.sin(angle) * length / 2);
    m.renderOrder = 2;
    return this._addTransient(m, (t) => {
      if (t.age >= dur) return this._killTransient(t);
      mat.opacity = 0.22 + 0.18 * Math.sin(t.age * 20);
    });
  }

  // visible laser beam strip
  laserBeam(x, z, angle, length, dur, { color = 0xff5522, width = 0.9 } = {}) {
    const mat = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const m = new THREE.Mesh(this.planeGeo, mat);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = -angle;
    m.scale.set(length, width, 1);
    m.position.set(x + Math.cos(angle) * length / 2, 0.5, z + Math.sin(angle) * length / 2);
    m.renderOrder = 10;
    return this._addTransient(m, (t) => {
      const k = t.age / dur;
      if (k >= 1) return this._killTransient(t);
      mat.opacity = 0.9 * (1 - k * k);
      m.scale.y = width * (1 - k * 0.7);
    });
  }

  // jagged lightning bolt between two points
  lightning(from, to, { color = 0x9adfff, segments = 8, dur = 0.18, amp = 0.8 } = {}) {
    const pts = [];
    for (let i = 0; i <= segments; i++) {
      const k = i / segments;
      pts.push(new THREE.Vector3(
        from.x + (to.x - from.x) * k + (i > 0 && i < segments ? rand(-amp, amp) : 0),
        from.y + (to.y - from.y) * k + (i > 0 && i < segments ? rand(-amp * 0.5, amp * 0.5) : 0),
        from.z + (to.z - from.z) * k + (i > 0 && i < segments ? rand(-amp, amp) : 0),
      ));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 1, blending: THREE.AdditiveBlending });
    const line = new THREE.Line(geo, mat);
    line.userData.ownGeo = true;
    line.renderOrder = 15;
    return this._addTransient(line, (t) => {
      if (t.age >= dur) return this._killTransient(t);
      mat.opacity = 1 - t.age / dur;
    });
  }

  // melee slash arc (sector on ground plane, tilted up slightly)
  slashArc(x, z, angle, range, arc, { color = 0xfff2c0, dur = 0.16 } = {}) {
    const geo = new THREE.RingGeometry(range * 0.35, range, 24, 1, -arc / 2, arc);
    const mat = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.85, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = -angle;
    m.position.set(x, 0.9, z);
    m.renderOrder = 14;
    m.userData.ownGeo = true;
    return this._addTransient(m, (t) => {
      const k = t.age / dur;
      if (k >= 1) return this._killTransient(t);
      mat.opacity = 0.85 * (1 - k);
      m.scale.setScalar(1 + k * 0.25);
    });
  }

  // floating damage number / text sprite
  damageNumber(x, y, z, text, color = '#ffd75e', scale = 1) {
    const { tex, aspect } = textTexture(text, color, 56);
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
    const s = new THREE.Sprite(mat);
    s.scale.set(0.9 * aspect * scale, 0.9 * scale, 1);
    s.position.set(x + rand(-0.3, 0.3), y, z);
    s.renderOrder = 25;
    s.userData.ownMap = true;
    const dur = 0.85;
    return this._addTransient(s, (t) => {
      if (t.age >= dur) return this._killTransient(t);
      s.position.y += (t.age < 0.25 ? 3.2 : 0.7) * 0.016;
      mat.opacity = t.age > dur * 0.5 ? 1 - (t.age - dur * 0.5) / (dur * 0.5) : 1;
    });
  }

  // glowing orb projectile visual is handled by entities; this is impact flash
  flash(x, y, z, { color = 0xffffff, size = 3, dur = 0.15 } = {}) {
    const mat = new THREE.SpriteMaterial({
      map: this.points.material.map, color, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const s = new THREE.Sprite(mat);
    s.position.set(x, y, z);
    s.renderOrder = 22;
    return this._addTransient(s, (t) => {
      const k = t.age / dur;
      if (k >= 1) return this._killTransient(t);
      s.scale.setScalar(size * (0.5 + k));
      mat.opacity = 1 - k;
    });
  }

  // ================= feel =================
  addShake(amount) { this.shake = Math.min(1, this.shake + amount); }
  hitStop(dur) { this.hitStopTimer = Math.max(this.hitStopTimer, dur); }

  // returns current time scale multiplier (hit-stop)
  consumeTimeScale(realDt) {
    if (this.hitStopTimer > 0) {
      this.hitStopTimer -= realDt;
      return 0.06; // near-freeze, keeps tiny motion so it feels alive
    }
    return 1;
  }

  update(dt) {
    // particles
    const pos = this.pPos, col = this.pCol, sz = this.pSize;
    for (let i = this.active.length - 1; i >= 0; i--) {
      const p = this.active[i];
      p.life -= dt;
      const idx = p.i * 3;
      if (p.life <= 0) {
        pos[idx + 1] = -999;
        sz[p.i] = 0;
        this.active.splice(i, 1);
        this.pool.push(p);
        continue;
      }
      const dr = Math.max(0, 1 - p.drag * dt);
      p.vx *= dr; p.vz *= dr;
      p.vy += p.gravity * dt;
      pos[idx] += p.vx * dt;
      pos[idx + 1] += p.vy * dt;
      pos[idx + 2] += p.vz * dt;
      if (pos[idx + 1] < 0.05) { pos[idx + 1] = 0.05; p.vy *= -0.3; }
      const k = p.life / p.maxLife;
      col[idx] = p.r * k; col[idx + 1] = p.g * k; col[idx + 2] = p.b * k;
      // 0.055 converts the "pixel-ish" size API to sane world-space point sizes
      sz[p.i] = p.size * (1 - p.shrink * (1 - k)) * 0.055;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
    this.points.geometry.attributes.psize.needsUpdate = true;

    // transients
    for (let i = this.transients.length - 1; i >= 0; i--) {
      const t = this.transients[i];
      if (t.done) { this.transients.splice(i, 1); continue; }
      t.age += dt;
      t.update(t, dt);
      if (t.done) this.transients.splice(i, 1);
    }

    // shake decay
    this.shake = Math.max(0, this.shake - dt * 2.2);
  }
}
