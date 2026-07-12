import * as THREE from 'three';
import { EmojiBillboard, dist2d, angleLerp, damp, rand, clamp } from './utils.js';
import { POI } from './world.js';

const DEFS = [
  {
    id: 'wyrm', name: 'CINDER WYRM', sub: 'Keeper of the Ashen Flame', emoji: '🐲',
    hp: 640, radius: 1.15, size: 3.3, speed: 3.2, keepDist: 7,
    color: 0xff6622, contactDmg: 18,
    phases: [['volley', 'dash'], ['volley', 'dash', 'nova'], ['volley', 'dash', 'nova', 'meteors']],
    cooldown: 1.5,
  },
  {
    id: 'king', name: 'THE HOLLOW KING', sub: 'Sovereign of Forgotten Names', emoji: '💀',
    hp: 580, radius: 0.95, size: 2.9, speed: 3.6, keepDist: 4,
    color: 0x9955ff, contactDmg: 15,
    phases: [['teleslash', 'fan'], ['teleslash', 'fan', 'summon'], ['teleslash', 'fan', 'spiral']],
    cooldown: 1.4,
  },
  {
    id: 'colossus', name: 'RUST COLOSSUS', sub: 'Engine of the Old Kingdom', emoji: '🤖',
    hp: 860, radius: 1.35, size: 3.8, speed: 2.3, keepDist: 5,
    color: 0xff3344, contactDmg: 22,
    phases: [['stomp', 'rockets'], ['stomp', 'rockets', 'laser'], ['stomp', 'rockets', 'laser']],
    cooldown: 1.7,
  },
];

class Boss {
  constructor(game, def, arenaIdx) {
    this.g = game;
    this.def = def;
    this.arenaIdx = arenaIdx;
    const a = POI.arenas[arenaIdx];
    this.home = { x: a.x, z: a.z };
    this.arenaR = a.r;
    this.x = a.x; this.z = a.z;
    this.vx = 0; this.vz = 0;
    this.facing = 0;
    this.radius = def.radius;
    this.hp = def.hp;
    this.maxHp = def.hp;
    this.alive = true;
    this.defeated = false;
    this.active = false;      // fight in progress
    this.phase = 0;
    this.action = null;       // {name, t, data}
    this.cooldown = 1.2;
    this.hazards = [];        // expanding damage rings
    this.contactCd = 0;
    this.lastAttack = '';

    this.bb = new EmojiBillboard(def.emoji, def.size);
    this.bb.group.position.set(this.x, 0, this.z);
    this.g.scene.add(this.bb.group);

    // elemental aura under the boss
    const auraMat = new THREE.MeshBasicMaterial({
      color: def.color, transparent: true, opacity: 0.25,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.aura = new THREE.Mesh(new THREE.CircleGeometry(def.radius * 2.2, 32), auraMat);
    this.aura.rotation.x = -Math.PI / 2;
    this.aura.position.y = 0.05;
    this.aura.renderOrder = 2;
    this.bb.group.add(this.aura);
  }

  takeDamage(dmg, sx, sz, kb = 0, heavy = false) {
    if (!this.alive || !this.active) return;
    this.hp -= dmg;
    this.bb.flash(1);
    this.bb.squashX = 1.15; this.bb.squashY = 0.88;
    this.g.effects.damageNumber(this.x, this.def.size * 0.9, this.z, String(Math.round(dmg)), heavy ? '#ffb347' : '#ffd75e', heavy ? 1.4 : 1.05);
    this.g.effects.burst(this.x, 1.4, this.z, { count: heavy ? 14 : 7, color: 0xffffff, color2: this.def.color, speed: 4, life: 0.45, size: 15 });

    // phase transitions
    const frac = this.hp / this.maxHp;
    const nextPhase = frac < 0.33 ? 2 : frac < 0.66 ? 1 : 0;
    if (nextPhase > this.phase) {
      this.phase = nextPhase;
      this.action = null;
      this.cooldown = 1.3;
      this.g.audio.bossRoar();
      this.g.effects.addShake(0.7);
      this.g.effects.ring(this.x, this.z, { color: this.def.color, toR: 8, dur: 0.8 });
      this.g.effects.burst(this.x, 1.5, this.z, { count: 30, color: this.def.color, speed: 7, up: 5, life: 0.9, size: 22 });
      this.aura.material.opacity = 0.25 + this.phase * 0.15;
      this.aura.scale.setScalar(1 + this.phase * 0.25);
    }
    if (this.hp <= 0) this._die();
  }

  _die() {
    this.alive = false;
    this.active = false;
    this.action = null;
    this.hazards = [];
    this.defeated = true;
    this.g.audio.bossDeath();
    this.g.effects.addShake(1);
    this.g.effects.hitStop(0.25);
    const fx = this.g.effects;
    fx.ring(this.x, this.z, { color: this.def.color, toR: 14, dur: 1.2 });
    fx.ring(this.x, this.z, { color: 0xffffff, toR: 9, dur: 0.9 });
    for (let i = 0; i < 4; i++) {
      setTimeout(() => fx.burst(this.x + rand(-1.5, 1.5), 1.5, this.z + rand(-1.5, 1.5), {
        count: 30, color: 0xfff2c0, color2: this.def.color, speed: 8, up: 7, life: 1.2, size: 24, gravity: -3, drag: 1,
      }), i * 180);
    }
    this.g.onBossDefeated(this);
  }

  reset() {
    if (this.defeated) return;
    this.x = this.home.x; this.z = this.home.z;
    this.vx = this.vz = 0;
    this.hp = this.maxHp;
    this.phase = 0;
    this.active = false;
    this.action = null;
    this.hazards = [];
    this.cooldown = 1.2;
    this.bb.mat.opacity = 1;
    this.aura.material.opacity = 0.25;
    this.aura.scale.setScalar(1);
  }

  // ================= fight loop =================
  update(dt) {
    const g = this.g;
    const pl = g.player;

    if (this.defeated) {
      this.bb.spin = damp(this.bb.spin, Math.PI / 2, 4, dt);
      this.bb.mat.opacity = Math.max(0, this.bb.mat.opacity - dt * 0.7);
      this.bb.group.visible = this.bb.mat.opacity > 0.01;
      this.bb.update(dt, g.camera);
      return;
    }

    this.bb.group.position.set(this.x, 0, this.z);
    this.bb.bob = Math.sin(g.world.time * 2.4) * 0.08;
    this.aura.material.opacity = (0.22 + this.phase * 0.12) * (0.8 + Math.sin(g.world.time * 5) * 0.2);
    this.bb.update(dt, g.camera);

    if (!this.active) return;

    const distP = dist2d(this.x, this.z, pl.x, pl.z);
    const toPlayer = Math.atan2(pl.z - this.z, pl.x - this.x);
    this.contactCd = Math.max(0, this.contactCd - dt);

    // body contact damage
    if (distP < this.radius + pl.radius + 0.15 && this.contactCd <= 0 && pl.alive) {
      if (pl.takeDamage(this.def.contactDmg, this.x, this.z, 9)) this.contactCd = 0.8;
    }

    // hazards (expanding rings)
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i];
      h.r += h.speed * dt;
      if (Math.abs(dist2d(h.x, h.z, pl.x, pl.z) - h.r) < 0.9 && !h.hit && pl.alive) {
        if (pl.takeDamage(h.dmg, h.x, h.z, 11)) h.hit = true;
      }
      if (h.r > h.maxR) this.hazards.splice(i, 1);
    }

    if (this.action) {
      this._updateAction(dt, pl, toPlayer, distP);
    } else {
      // approach / reposition
      this.facing = angleLerp(this.facing, toPlayer, 1 - Math.exp(-5 * dt));
      let tx = 0, tz = 0;
      if (distP > this.def.keepDist + 1.5) {
        tx = Math.cos(toPlayer) * this.def.speed;
        tz = Math.sin(toPlayer) * this.def.speed;
      } else if (distP < this.def.keepDist - 2) {
        tx = -Math.cos(toPlayer) * this.def.speed * 0.6;
        tz = -Math.sin(toPlayer) * this.def.speed * 0.6;
      }
      this.vx = damp(this.vx, tx, 3, dt);
      this.vz = damp(this.vz, tz, 3, dt);
      this._integrate(dt);

      this.cooldown -= dt * (this.phase === 2 ? 1.45 : 1);
      if (this.cooldown <= 0 && pl.alive) this._pickAttack();
    }

    this.bb.flipX = Math.cos(this.facing) < 0;
    g.ui.updateBoss(this.hp / this.maxHp);
  }

  _integrate(dt) {
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    // stay in arena
    const d = dist2d(this.x, this.z, this.home.x, this.home.z);
    const rim = this.arenaR - 1.6;
    if (d > rim) {
      this.x = this.home.x + ((this.x - this.home.x) / d) * rim;
      this.z = this.home.z + ((this.z - this.home.z) / d) * rim;
    }
  }

  _pickAttack() {
    const moves = this.def.phases[this.phase];
    let name = moves[(Math.random() * moves.length) | 0];
    if (name === this.lastAttack && moves.length > 1) {
      name = moves[(moves.indexOf(name) + 1) % moves.length];
    }
    this.lastAttack = name;
    this.action = { name, t: 0, data: {} };
    this.bb.squashX = 1.2; this.bb.squashY = 0.82;
  }

  _endAction() {
    this.action = null;
    this.cooldown = this.def.cooldown * rand(0.8, 1.2);
  }

  _updateAction(dt, pl, toPlayer, distP) {
    const g = this.g;
    const fx = g.effects;
    const a = this.action;
    const prevT = a.t;
    a.t += dt;
    const crossed = (time) => prevT < time && a.t >= time;

    switch (a.name) {
      // ================= CINDER WYRM =================
      case 'volley': {
        if (crossed(0.01)) {
          this.facing = toPlayer;
          g.audio.telegraph();
          fx.burst(this.x, 2, this.z, { count: 10, color: 0xff8833, speed: 1, up: 2, life: 0.6, size: 18 });
        }
        if (crossed(0.75)) {
          g.audio.fireball();
          const n = 3 + this.phase * 2;
          const spread = 0.5 + this.phase * 0.15;
          const aim = Math.atan2(pl.z - this.z, pl.x - this.x);
          for (let i = 0; i < n; i++) {
            const ang = aim + (i / (n - 1) - 0.5) * spread * 2;
            g.projectiles.spawn({
              x: this.x + Math.cos(ang) * 1.5, z: this.z + Math.sin(ang) * 1.5, y: 1.4,
              vx: Math.cos(ang) * 12, vz: Math.sin(ang) * 12,
              dmg: 18, from: 'enemy', type: 'fire', life: 3, radius: 0.45,
            });
          }
          this.bb.squashX = 0.85; this.bb.squashY = 1.2;
        }
        if (a.t > 1.05) this._endAction();
        break;
      }
      case 'dash': {
        if (crossed(0.01)) {
          a.data.angle = toPlayer;
          this.facing = toPlayer;
          g.audio.telegraph();
          fx.telegraphRect(this.x, this.z, toPlayer, Math.min(distP + 8, 22), 2.4, 0.7);
        }
        if (a.t > 0.7 && a.t < 1.3) {
          this.vx = Math.cos(a.data.angle) * 19;
          this.vz = Math.sin(a.data.angle) * 19;
          this._integrate(dt);
          fx.burst(this.x, 0.8, this.z, { count: 3, color: 0xff6622, color2: 0xff3300, speed: 2, up: 2, life: 0.5, size: 18 });
          if (dist2d(this.x, this.z, pl.x, pl.z) < this.radius + pl.radius + 0.4 && !a.data.hit) {
            a.data.hit = true;
            pl.takeDamage(26, this.x, this.z, 13);
          }
          if (crossed(0.71)) g.audio.swing(true);
        }
        if (a.t >= 1.5) { this.vx *= 0.2; this.vz *= 0.2; this._endAction(); }
        break;
      }
      case 'nova': {
        if (crossed(0.01)) {
          g.audio.telegraph();
          fx.telegraphCircle(this.x, this.z, 5.5, 0.95, { color: 0xff5522 });
        }
        if (crossed(0.95)) {
          g.audio.explosion();
          fx.addShake(0.6);
          fx.ring(this.x, this.z, { color: 0xff7733, fromR: 0.5, toR: 13, dur: 13 / 10 });
          fx.ring(this.x, this.z, { color: 0xffcc55, fromR: 0.3, toR: 13, dur: 13 / 10 * 0.9 });
          this.hazards.push({ x: this.x, z: this.z, r: 0.5, speed: 10, maxR: 13, dmg: 24, hit: false });
          fx.burst(this.x, 1, this.z, { count: 26, color: 0xff7733, color2: 0xffcc55, speed: 8, up: 4, life: 0.7, size: 20 });
        }
        if (a.t > 1.4) this._endAction();
        break;
      }
      case 'meteors': {
        if (crossed(0.01)) {
          a.data.spots = [];
          g.audio.telegraph();
          const n = 5 + this.phase;
          for (let i = 0; i < n; i++) {
            const sx = pl.x + rand(-7, 7), sz = pl.z + rand(-7, 7);
            const d = dist2d(sx, sz, this.home.x, this.home.z);
            const cx = d > this.arenaR - 2 ? this.home.x + ((sx - this.home.x) / d) * (this.arenaR - 2) : sx;
            const cz = d > this.arenaR - 2 ? this.home.z + ((sz - this.home.z) / d) * (this.arenaR - 2) : sz;
            a.data.spots.push({ x: cx, z: cz, t: 0.9 + i * 0.16, done: false });
            setTimeout(() => fx.telegraphCircle(cx, cz, 2.5, 0.9), i * 160);
          }
        }
        for (const s of a.data.spots || []) {
          if (!s.done && a.t >= s.t) {
            s.done = true;
            g.audio.explosion();
            fx.flash(s.x, 1.2, s.z, { color: 0xff8833, size: 5, dur: 0.25 });
            fx.burst(s.x, 0.6, s.z, { count: 18, color: 0xff7722, color2: 0xffcc44, speed: 6, up: 5, life: 0.6, size: 20 });
            fx.ring(s.x, s.z, { color: 0xff8833, toR: 2.8, dur: 0.35 });
            fx.addShake(0.3);
            if (dist2d(s.x, s.z, pl.x, pl.z) < 2.5 + pl.radius) pl.takeDamage(22, s.x, s.z, 9);
          }
        }
        if (a.t > 2.4) this._endAction();
        break;
      }

      // ================= HOLLOW KING =================
      case 'teleslash': {
        if (crossed(0.01)) {
          g.audio.teleport();
          fx.burst(this.x, 1.2, this.z, { count: 16, color: 0x9955ff, color2: 0x5522aa, speed: 3, up: 3, life: 0.5, size: 18 });
        }
        // fade out
        if (a.t < 0.3) this.bb.mat.opacity = 1 - a.t / 0.3;
        if (crossed(0.55)) {
          const ang = rand(Math.PI * 2);
          let nx = pl.x + Math.cos(ang) * 2.4, nz = pl.z + Math.sin(ang) * 2.4;
          const d = dist2d(nx, nz, this.home.x, this.home.z);
          if (d > this.arenaR - 2) {
            nx = this.home.x + ((nx - this.home.x) / d) * (this.arenaR - 2);
            nz = this.home.z + ((nz - this.home.z) / d) * (this.arenaR - 2);
          }
          this.x = nx; this.z = nz;
          this.facing = Math.atan2(pl.z - this.z, pl.x - this.x);
          a.data.angle = this.facing;
          g.audio.teleport();
          fx.burst(this.x, 1.2, this.z, { count: 16, color: 0x9955ff, speed: 3, up: 3, life: 0.5, size: 18 });
          fx.telegraphCircle(this.x + Math.cos(this.facing) * 1.8, this.z + Math.sin(this.facing) * 1.8, 2.6, 0.5, { color: 0xaa66ff });
        }
        if (a.t > 0.55) this.bb.mat.opacity = Math.min(1, (a.t - 0.55) / 0.2);
        if (crossed(1.05)) {
          g.audio.swing(true);
          fx.slashArc(this.x, this.z, a.data.angle, 3.6, 2.4, { color: 0xbb77ff });
          const d = dist2d(this.x, this.z, pl.x, pl.z);
          if (d < 3.6 + pl.radius) {
            const ang2 = Math.atan2(pl.z - this.z, pl.x - this.x);
            let da = Math.abs(((ang2 - a.data.angle) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI);
            if (da < 1.5) pl.takeDamage(24, this.x, this.z, 10);
          }
          this.bb.squashX = 0.8; this.bb.squashY = 1.25;
        }
        if (a.t > 1.35) { this.bb.mat.opacity = 1; this._endAction(); }
        break;
      }
      case 'fan': {
        if (crossed(0.01)) {
          this.facing = toPlayer;
          g.audio.telegraph();
          fx.burst(this.x, 1.6, this.z, { count: 10, color: 0x9955ff, speed: 1, up: 1.5, life: 0.6, size: 16 });
        }
        if (crossed(0.65)) {
          g.audio.magic(true);
          const n = 7 + this.phase * 2;
          const aim = Math.atan2(pl.z - this.z, pl.x - this.x);
          for (let i = 0; i < n; i++) {
            const ang = aim + (i / (n - 1) - 0.5) * 1.9;
            g.projectiles.spawn({
              x: this.x + Math.cos(ang), z: this.z + Math.sin(ang), y: 1.3,
              vx: Math.cos(ang) * 9.5, vz: Math.sin(ang) * 9.5,
              dmg: 13, from: 'enemy', type: 'shadow', life: 3.2, radius: 0.4,
            });
          }
        }
        if (a.t > 1) this._endAction();
        break;
      }
      case 'summon': {
        if (crossed(0.01)) {
          g.audio.bossRoar();
          fx.ring(this.x, this.z, { color: 0x9955ff, toR: 6, dur: 0.8 });
        }
        if (crossed(0.8)) {
          for (let i = 0; i < 2; i++) {
            const ang = rand(Math.PI * 2);
            const e = g.enemies.spawnTemp('wisp', this.x + Math.cos(ang) * 4, this.z + Math.sin(ang) * 4);
            e.aggroed = true;
            fx.burst(e.x, 1, e.z, { count: 12, color: 0x9955ff, speed: 3, up: 2, life: 0.5, size: 16 });
          }
          g.audio.teleport();
        }
        if (a.t > 1.2) this._endAction();
        break;
      }
      case 'spiral': {
        if (crossed(0.01)) {
          g.audio.telegraph();
          a.data.next = 0.6;
          a.data.baseAng = rand(Math.PI * 2);
        }
        if (a.t > 0.6 && a.t < 2.8) {
          if (a.t >= a.data.next) {
            a.data.next += 0.11;
            const ang = a.data.baseAng + a.t * 3.4;
            for (const off of [0, Math.PI]) {
              g.projectiles.spawn({
                x: this.x + Math.cos(ang + off), z: this.z + Math.sin(ang + off), y: 1.3,
                vx: Math.cos(ang + off) * 8, vz: Math.sin(ang + off) * 8,
                dmg: 12, from: 'enemy', type: 'shadow', life: 3.5, radius: 0.38,
              });
            }
            if (Math.random() < 0.3) g.audio.magic(false);
          }
        }
        if (a.t > 3) this._endAction();
        break;
      }

      // ================= RUST COLOSSUS =================
      case 'stomp': {
        if (crossed(0.01)) {
          g.audio.telegraph();
          fx.telegraphCircle(this.x, this.z, 5, 0.9, { color: 0xff4433 });
          this.bb.squashX = 0.9; this.bb.squashY = 1.3; // rears up
        }
        if (crossed(0.9)) {
          g.audio.explosion();
          fx.addShake(0.8);
          fx.hitStop(0.05);
          this.bb.squashX = 1.3; this.bb.squashY = 0.7;
          fx.ring(this.x, this.z, { color: 0xffaa66, fromR: 0.5, toR: 14, dur: 14 / 11 });
          fx.ring(this.x, this.z, { color: 0xff5533, fromR: 0.3, toR: 14, dur: 14 / 11 * 0.85 });
          this.hazards.push({ x: this.x, z: this.z, r: 0.5, speed: 11, maxR: 14, dmg: 28, hit: false });
          fx.burst(this.x, 0.4, this.z, { count: 24, color: 0xaa9988, color2: 0x776655, speed: 7, up: 4, life: 0.7, size: 20, gravity: -9 });
        }
        if (a.t > 1.4) this._endAction();
        break;
      }
      case 'rockets': {
        if (crossed(0.01)) {
          a.data.spots = [];
          g.audio.telegraph();
          const n = 4 + this.phase;
          for (let i = 0; i < n; i++) {
            setTimeout(() => {
              if (!this.active) return;
              const sx = clamp(pl.x + rand(-3, 3), this.home.x - this.arenaR + 2, this.home.x + this.arenaR - 2);
              const sz = clamp(pl.z + rand(-3, 3), this.home.z - this.arenaR + 2, this.home.z + this.arenaR - 2);
              a.data.spots.push({ x: sx, z: sz, t: a.t + 1.0, done: false });
              fx.telegraphCircle(sx, sz, 2.7, 1.0, { color: 0xff4433 });
              // rocket trail up from boss
              fx.burst(this.x, this.def.size * 0.9, this.z, { count: 5, color: 0xffe066, color2: 0xff8822, speed: 2, up: 8, life: 0.5, size: 15, gravity: 3 });
            }, i * 240);
          }
        }
        for (const s of a.data.spots || []) {
          if (!s.done && a.t >= s.t) {
            s.done = true;
            g.audio.explosion();
            fx.flash(s.x, 1.2, s.z, { color: 0xffaa44, size: 5.5, dur: 0.25 });
            fx.burst(s.x, 0.6, s.z, { count: 20, color: 0xff8822, color2: 0xffe066, speed: 6, up: 5, life: 0.6, size: 20 });
            fx.ring(s.x, s.z, { color: 0xff8833, toR: 3, dur: 0.35 });
            fx.addShake(0.35);
            if (dist2d(s.x, s.z, pl.x, pl.z) < 2.7 + pl.radius) pl.takeDamage(24, s.x, s.z, 10);
          }
        }
        if (a.t > 3.2) this._endAction();
        break;
      }
      case 'laser': {
        if (crossed(0.01)) {
          a.data.angle = toPlayer;
          this.facing = toPlayer;
          g.audio.telegraph();
          fx.telegraphRect(this.x, this.z, a.data.angle, 20, 1.8, 0.85);
          if (this.phase === 2) {
            a.data.angle2 = toPlayer + 0.6;
            fx.telegraphRect(this.x, this.z, a.data.angle2, 20, 1.8, 0.95);
          }
        }
        const fireLaser = (ang) => {
          g.audio.laser();
          fx.laserBeam(this.x, this.z, ang, 20, 0.5, { color: 0xff4433, width: 1.1 });
          fx.addShake(0.5);
          // point-to-segment distance check
          const dx = pl.x - this.x, dz = pl.z - this.z;
          const proj = dx * Math.cos(ang) + dz * Math.sin(ang);
          if (proj > 0 && proj < 20) {
            const perp = Math.abs(-dx * Math.sin(ang) + dz * Math.cos(ang));
            if (perp < 1.1 + pl.radius) pl.takeDamage(30, this.x, this.z, 12);
          }
        };
        if (crossed(0.85)) fireLaser(a.data.angle);
        if (a.data.angle2 !== undefined && crossed(0.95)) fireLaser(a.data.angle2);
        if (a.t > 1.5) this._endAction();
        break;
      }
      default:
        this._endAction();
    }
  }
}

export class BossManager {
  constructor(game) {
    this.g = game;
    this.bosses = DEFS.map((d, i) => new Boss(game, d, i));
    this.current = null;       // active fight
    this.introT = -1;
    this.sigils = 0;
  }

  get finalGateOpen() { return this.sigils >= 2; }

  update(dt) {
    const g = this.g;
    const pl = g.player;

    // intro sequence timing
    if (this.introT >= 0) {
      this.introT += dt;
      if (this.introT > 2.3) {
        this.introT = -1;
        g.introLock = false;
        if (this.current) this.current.active = true;
      }
    }

    for (const b of this.bosses) {
      b.update(dt);

      // trigger fight when player steps into arena
      if (!b.defeated && !b.active && this.current !== b && pl.alive && !g.introLock) {
        const d = dist2d(pl.x, pl.z, b.home.x, b.home.z);
        if (d < b.arenaR - 3.5) {
          if (b.def.id === 'colossus' && !this.finalGateOpen) continue; // gated
          this._startFight(b);
        }
      }
    }

    // fight end conditions handled via callbacks; keep barrier state in sync
    if (this.current && !this.current.active && this.introT < 0) {
      // fight over (boss died) — cleanup happens in onBossDefeated
    }
  }

  _startFight(b) {
    const g = this.g;
    this.current = b;
    g.introLock = true;
    this.introT = 0;
    g.world.arenas[b.arenaIdx]._containsPlayer = true;
    g.world.setArenaSealed(b.arenaIdx, true);
    g.audio.bossRoar();
    g.audio.setMusic('boss');
    g.effects.addShake(0.5);
    g.ui.showBossBar(b.def.name);
    g.ui.banner(b.def.name, b.def.sub, 2.4);
    g.cameraFocus = { x: b.x, z: b.z, until: performance.now() + 2000 };
    b.bb.squashY = 1.3;
    g.effects.ring(b.x, b.z, { color: b.def.color, toR: 10, dur: 1.2 });
  }

  // called from game when boss dies
  handleDefeat(b) {
    const g = this.g;
    this.current = null;
    g.world.arenas[b.arenaIdx]._containsPlayer = false;
    g.world.setArenaSealed(b.arenaIdx, false);
    g.ui.hideBossBar();
    g.audio.setMusic('explore');
    g.projectiles.clearEnemyProjectiles();
    if (b.def.id !== 'colossus') {
      this.sigils++;
      g.ui.updateSigils(this.sigils);
      const sigilEmoji = b.def.id === 'wyrm' ? '🔥' : '💀';
      setTimeout(() => {
        g.ui.banner('GREAT FOE FELLED', `${sigilEmoji} sigil claimed — ${2 - this.sigils} more seal${2 - this.sigils === 1 ? '' : 's'} on the western engine`, 3.2);
        g.audio.bigPickup();
      }, 1400);
      if (this.finalGateOpen) {
        setTimeout(() => {
          g.audio.gateOpen();
          g.ui.message('Far to the west, something ancient stirs...');
        }, 5000);
      }
    } else {
      setTimeout(() => g.onVictory(), 1800);
    }
  }

  // player died — reset current fight
  handlePlayerDeath() {
    if (this.current) {
      const b = this.current;
      this.g.world.arenas[b.arenaIdx]._containsPlayer = false;
      this.g.world.setArenaSealed(b.arenaIdx, false);
      b.reset();
      this.current = null;
      this.g.ui.hideBossBar();
    }
    this.g.audio.setMusic('explore');
  }
}
