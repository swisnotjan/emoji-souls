import * as THREE from 'three';
import { dist2d, rand } from './utils.js';

const STYLE = {
  arrow: { color: 0xf0e0b0, size: 0.55, trail: 0xcbb98a, trailRate: 0, glow: false },
  magic: { color: 0x8adfff, size: 0.42, trail: 0x66aaff, trailRate: 1, glow: true },
  fire: { color: 0xff7722, size: 0.6, trail: 0xff5510, trailRate: 1, glow: true },
  shadow: { color: 0xb46cff, size: 0.55, trail: 0x7733cc, trailRate: 1, glow: true },
  spark: { color: 0xffe066, size: 0.35, trail: 0xffaa22, trailRate: 0.5, glow: true },
};

export class Projectiles {
  constructor(game) {
    this.g = game;
    this.list = [];
    this.dotTex = game.effects.points.material.map;
  }

  spawn(opts) {
    const style = STYLE[opts.type] || STYLE.magic;
    let mesh;
    if (opts.type === 'arrow') {
      mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(0.7, 0.09),
        new THREE.MeshBasicMaterial({ color: style.color, transparent: true, depthWrite: false })
      );
    } else {
      const mat = new THREE.SpriteMaterial({
        map: this.dotTex, color: style.color, transparent: true,
        blending: THREE.AdditiveBlending, depthWrite: false,
      });
      mesh = new THREE.Sprite(mat);
      mesh.scale.setScalar(style.size * 2.6);
    }
    mesh.renderOrder = 18;
    this.g.scene.add(mesh);
    const p = {
      y: 1, radius: 0.35, life: 3, pierce: false, homing: 0,
      ...opts, mesh, style, hitList: new Set(), trailT: 0,
    };
    this.list.push(p);
    return p;
  }

  _kill(p, impact = true) {
    p.dead = true;
    this.g.scene.remove(p.mesh);
    p.mesh.material.dispose();
    if (p.mesh.geometry) p.mesh.geometry.dispose();
    if (impact) {
      this.g.effects.flash(p.x, p.y, p.z, { color: p.style.trail, size: 1.6, dur: 0.18 });
      this.g.effects.burst(p.x, p.y, p.z, {
        count: 6, color: p.style.color, color2: p.style.trail, speed: 3, up: 1.5, life: 0.35, size: 13,
      });
    }
  }

  update(dt) {
    const g = this.g;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      p.life -= dt;
      if (p.life <= 0) { this._kill(p, false); this.list.splice(i, 1); continue; }

      // homing (player magic bolts curve toward nearest enemy)
      if (p.homing > 0 && p.from === 'player') {
        let best = null, bd = 8;
        for (const e of g.allTargets()) {
          const d = dist2d(p.x, p.z, e.x, e.z);
          if (d < bd) { bd = d; best = e; }
        }
        if (best) {
          const sp = Math.hypot(p.vx, p.vz);
          const ang = Math.atan2(p.vz, p.vx);
          const want = Math.atan2(best.z - p.z, best.x - p.x);
          let da = ((want - ang) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
          const na = ang + Math.max(-p.homing * dt, Math.min(p.homing * dt, da));
          p.vx = Math.cos(na) * sp;
          p.vz = Math.sin(na) * sp;
        }
      }

      p.x += p.vx * dt;
      p.z += p.vz * dt;
      p.mesh.position.set(p.x, p.y, p.z);
      if (p.type === 'arrow') {
        p.mesh.quaternion.copy(g.camera.quaternion);
        p.mesh.rotateZ(-Math.atan2(p.vz, p.vx));
      }

      // trail
      if (p.style.trailRate > 0) {
        p.trailT -= dt;
        if (p.trailT <= 0) {
          p.trailT = 0.03 / p.style.trailRate;
          g.effects.burst(p.x, p.y, p.z, {
            count: 1, color: p.style.trail, speed: 0.4, up: 0.3, life: 0.35, size: 12, gravity: 0, drag: 1,
          });
        }
      }

      let dead = false;

      // hit targets
      if (p.from === 'player') {
        for (const e of g.allTargets()) {
          if (p.hitList.has(e)) continue;
          if (dist2d(p.x, p.z, e.x, e.z) < p.radius + e.radius) {
            p.hitList.add(e);
            e.takeDamage(p.dmg, p.x - p.vx * 0.1, p.z - p.vz * 0.1, 4, p.type !== 'arrow');
            g.audio.hit(false);
            g.effects.hitStop(0.03);
            g.effects.addShake(0.12);
            if (!p.pierce) { dead = true; break; }
          }
        }
      } else {
        const pl = g.player;
        if (pl.alive && dist2d(p.x, p.z, pl.x, pl.z) < p.radius + pl.radius) {
          if (pl.takeDamage(p.dmg, p.x - p.vx * 0.1, p.z - p.vz * 0.1, 5)) dead = true;
          else if (pl.iframes > 0) { /* rolled through — projectile continues */ }
        }
      }

      // obstacles
      if (!dead) {
        for (const o of g.world.obstacles) {
          if (dist2d(p.x, p.z, o.x, o.z) < o.r * 0.8) { dead = true; break; }
        }
      }
      if (!dead && (Math.abs(p.x) > 90 || Math.abs(p.z) > 90)) dead = true;

      if (dead) { this._kill(p); this.list.splice(i, 1); }
    }
  }

  clearEnemyProjectiles() {
    for (let i = this.list.length - 1; i >= 0; i--) {
      if (this.list[i].from === 'enemy') { this._kill(this.list[i], false); this.list.splice(i, 1); }
    }
  }
}
