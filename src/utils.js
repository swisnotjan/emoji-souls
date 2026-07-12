import * as THREE from 'three';

// ---------- math ----------
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
export const rand = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
export const randPick = (arr) => arr[(Math.random() * arr.length) | 0];
export const dist2d = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
export const angleLerp = (a, b, t) => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
};

// ---------- emoji textures ----------
const texCache = new Map();

export function emojiTexture(emoji, size = 160) {
  const key = emoji + size;
  if (texCache.has(key)) return texCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.font = `${Math.floor(size * 0.78)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(emoji, size / 2, size / 2 + size * 0.04);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  texCache.set(key, tex);
  return tex;
}

// text label texture (for damage numbers)
export function textTexture(text, color = '#fff', px = 64, stroke = true) {
  const c = document.createElement('canvas');
  const font = `bold ${px}px Georgia, serif`;
  const mctx = c.getContext('2d');
  mctx.font = font;
  const w = Math.ceil(mctx.measureText(text).width) + 16;
  c.width = w; c.height = px + 20;
  const ctx = c.getContext('2d');
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (stroke) {
    ctx.lineWidth = px / 8;
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.strokeText(text, w / 2, c.height / 2);
  }
  ctx.fillStyle = color;
  ctx.fillText(text, w / 2, c.height / 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return { tex, aspect: w / c.height };
}

// ---------- billboard emoji character ----------
// Plane that always faces the camera, with blob shadow, squash/stretch and tint.
export class EmojiBillboard {
  constructor(emoji, size = 1.6) {
    this.size = size;
    this.group = new THREE.Group();

    this.mat = new THREE.MeshBasicMaterial({
      map: emojiTexture(emoji),
      transparent: true,
      alphaTest: 0.08,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), this.mat);
    this.mesh.position.y = size * 0.62;
    this.mesh.renderOrder = 5;
    this.group.add(this.mesh);

    // blob shadow
    const shMat = new THREE.MeshBasicMaterial({
      color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false,
    });
    this.shadow = new THREE.Mesh(new THREE.CircleGeometry(size * 0.34, 20), shMat);
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.02;
    this.shadow.renderOrder = 1;
    this.group.add(this.shadow);

    // animation state
    this.squashX = 1; this.squashY = 1;   // target-driven
    this.bob = 0;
    this.tintFlash = 0;                    // 0..1 red flash
    this.baseY = size * 0.62;
    this.spin = 0;                         // roll spin
    this.flipX = false;
  }

  setEmoji(emoji) { this.mat.map = emojiTexture(emoji); this.mat.needsUpdate = true; }

  flash(amount = 1) { this.tintFlash = amount; }

  update(dt, camera) {
    // face camera
    this.mesh.quaternion.copy(camera.quaternion);
    if (this.spin !== 0) this.mesh.rotateZ(this.spin);

    // squash/stretch eases back to 1
    this.squashX = damp(this.squashX, 1, 8, dt);
    this.squashY = damp(this.squashY, 1, 8, dt);
    const fx = this.flipX ? -1 : 1;
    this.mesh.scale.set(this.squashX * fx, this.squashY, 1);
    this.mesh.position.y = this.baseY + this.bob;

    // red flash decay
    if (this.tintFlash > 0) {
      this.tintFlash = Math.max(0, this.tintFlash - dt * 5);
      const t = this.tintFlash;
      this.mat.color.setRGB(1, 1 - t * 0.75, 1 - t * 0.75);
    }
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.shadow.geometry.dispose();
    this.shadow.material.dispose();
    this.mat.dispose();
  }
}

// ---------- simple seeded noise (for terrain variety) ----------
export function makeNoise2D(seed = 1337) {
  const perm = new Uint8Array(512);
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const p = [...Array(256).keys()];
  for (let i = 255; i > 0; i--) { const j = (rnd() * (i + 1)) | 0; [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const grad = (h, x, y) => ((h & 1) ? -x : x) + ((h & 2) ? -y : y);
  return (x, y) => {
    const X = Math.floor(x) & 255, Y = Math.floor(y) & 255;
    x -= Math.floor(x); y -= Math.floor(y);
    const u = fade(x), v = fade(y);
    const a = perm[X] + Y, b = perm[X + 1] + Y;
    return lerp(
      lerp(grad(perm[a], x, y), grad(perm[b], x - 1, y), u),
      lerp(grad(perm[a + 1], x, y - 1), grad(perm[b + 1], x - 1, y - 1), u),
      v
    );
  };
}
