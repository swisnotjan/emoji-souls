import * as THREE from 'three';
import { EmojiBillboard, emojiTexture, clamp, lerp, damp, angleLerp, dist2d, rand } from './utils.js';

const WEAPONS = {
  sword: {
    emoji: '🗡️',
    light: { windup: 0.10, active: 0.12, recover: 0.20, dmg: 16, stam: 15, range: 2.4, arc: 2.3, kb: 5 },
    heavy: { windup: 0.42, active: 0.16, recover: 0.38, dmg: 40, stam: 30, range: 2.8, arc: 2.7, kb: 12, lunge: 4.5 },
  },
  bow: {
    emoji: '🏹',
    light: { windup: 0.16, active: 0.05, recover: 0.26, dmg: 13, stam: 12, speed: 26 },
    heavy: { windup: 0.60, active: 0.05, recover: 0.30, dmg: 34, stam: 24, speed: 36, pierce: true },
  },
  staff: {
    emoji: '🪄',
    light: { windup: 0.20, active: 0.05, recover: 0.30, dmg: 15, stam: 14, speed: 17 },
    heavy: { windup: 0.52, active: 0.05, recover: 0.48, dmg: 30, stam: 28, aoeR: 3.4, maxRange: 13 },
  },
};

export class Player {
  constructor(game) {
    this.g = game;
    this.x = 0; this.z = 6;
    this.vx = 0; this.vz = 0;
    this.facing = 0;
    this.radius = 0.45;

    this.maxHp = 100; this.hp = 100;
    this.maxSt = 100; this.st = 100;
    this.estusMax = 3; this.estus = 3;
    this.dmgMult = 1;

    this.weapons = ['sword'];
    this.weaponIdx = 0;

    this.state = 'idle';       // idle | attack | roll | heal | dead
    this.stateT = 0;
    this.attackSpec = null;
    this.attackHeavy = false;
    this.attackDidHit = false;
    this.hitSet = new Set();
    this.rollDir = { x: 0, z: 1 };
    this.iframes = 0;
    this.stDelay = 0;          // stamina regen delay
    this.stepT = 0;
    this.rippleT = 0;
    this.hurtCd = 0;

    // visuals
    this.bb = new EmojiBillboard('🥷', 1.7);
    game.scene.add(this.bb.group);

    this.weaponMat = new THREE.MeshBasicMaterial({
      map: emojiTexture(WEAPONS.sword.emoji), transparent: true, alphaTest: 0.08,
      depthWrite: false, side: THREE.DoubleSide,
    });
    this.weaponMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.95), this.weaponMat);
    this.weaponMesh.renderOrder = 6;
    game.scene.add(this.weaponMesh);

    // water clipping
    // hides everything below knee height while wading
    this.clipPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.55);
  }

  get weapon() { return this.weapons[this.weaponIdx]; }
  get spec() { return WEAPONS[this.weapon]; }
  get alive() { return this.state !== 'dead'; }
  get busy() { return this.state === 'attack' || this.state === 'roll' || this.state === 'heal'; }

  unlockWeapon(name) {
    if (!this.weapons.includes(name)) {
      this.weapons.push(name);
      this.weaponIdx = this.weapons.length - 1;
      this._syncWeaponVisual();
      this.g.ui.refreshWeapons();
    }
  }

  switchWeapon(idx) {
    if (idx >= 0 && idx < this.weapons.length && idx !== this.weaponIdx && !this.busy) {
      this.weaponIdx = idx;
      this._syncWeaponVisual();
      this.g.audio.uiTick();
      this.bb.squashY = 1.15;
    }
  }

  _syncWeaponVisual() {
    this.weaponMat.map = emojiTexture(this.spec.emoji);
    this.weaponMat.needsUpdate = true;
  }

  // ============ damage in ============
  takeDamage(dmg, sx, sz, kb = 6) {
    if (!this.alive || this.iframes > 0 || this.hurtCd > 0) return false;
    this.hp = Math.max(0, this.hp - dmg);
    this.hurtCd = 0.35;
    const d = Math.max(0.001, dist2d(this.x, this.z, sx, sz));
    this.vx += ((this.x - sx) / d) * kb;
    this.vz += ((this.z - sz) / d) * kb;
    this.bb.flash(1);
    this.bb.squashX = 1.3; this.bb.squashY = 0.7;
    this.g.audio.playerHurt();
    this.g.effects.addShake(0.45);
    this.g.effects.hitStop(0.05);
    this.g.ui.damageFlash();
    this.g.effects.burst(this.x, 1, this.z, { count: 8, color: 0xd83a3a, color2: 0x881818, speed: 3.5, life: 0.5, size: 16 });
    if (this.state === 'heal') { this.state = 'idle'; this.stateT = 0; } // interrupt heal
    if (this.state === 'attack') { this.state = 'idle'; this.attackSpec = null; }
    if (this.hp <= 0) this._die();
    return true;
  }

  _die() {
    this.state = 'dead';
    this.stateT = 0;
    this.g.audio.deathSting();
    this.g.onPlayerDeath();
  }

  respawn(x, z) {
    this.x = x; this.z = z;
    this.vx = this.vz = 0;
    this.hp = this.maxHp;
    this.st = this.maxSt;
    this.estus = this.estusMax;
    this.state = 'idle';
    this.stateT = 0;
    this.iframes = 1;
    this.bb.spin = 0;
    this.bb.mat.opacity = 1;
  }

  // ============ actions ============
  _startAttack(heavy) {
    const spec = heavy ? this.spec.heavy : this.spec.light;
    if (this.st < spec.stam * 0.5) return; // souls-style: allow slightly overdrawn stamina
    this.st = Math.max(0, this.st - spec.stam);
    this.stDelay = 0.75;
    this.state = 'attack';
    this.stateT = 0;
    this.attackSpec = spec;
    this.attackHeavy = heavy;
    this.attackDidHit = false;
    this.hitSet.clear();
    // face the cursor
    const aim = this.g.aimPoint;
    this.facing = Math.atan2(aim.z - this.z, aim.x - this.x);
    // anticipation squash
    this.bb.squashX = heavy ? 1.28 : 1.12;
    this.bb.squashY = heavy ? 0.72 : 0.9;
    if (this.weapon === 'bow') this.g.audio.bowDraw();
  }

  _attackFire() {
    const spec = this.attackSpec;
    const w = this.weapon;
    const fx = Math.cos(this.facing), fz = Math.sin(this.facing);
    this.bb.squashX = 0.85; this.bb.squashY = 1.2;

    if (w === 'sword') {
      this.g.audio.swing(this.attackHeavy);
      if (this.attackHeavy && spec.lunge) { this.vx += fx * spec.lunge; this.vz += fz * spec.lunge; }
      this.g.effects.slashArc(this.x, this.z, this.facing, spec.range, spec.arc, {
        color: this.attackHeavy ? 0xffd280 : 0xfff2c0,
      });
      // sweep hit
      const dmg = spec.dmg * this.dmgMult;
      let hitSomething = false;
      for (const e of this.g.allTargets()) {
        if (this.hitSet.has(e)) continue;
        const d = dist2d(this.x, this.z, e.x, e.z);
        if (d > spec.range + e.radius) continue;
        const ang = Math.atan2(e.z - this.z, e.x - this.x);
        let da = Math.abs(((ang - this.facing) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI);
        if (da > spec.arc / 2 + 0.25) continue;
        this.hitSet.add(e);
        e.takeDamage(dmg, this.x, this.z, spec.kb, this.attackHeavy);
        hitSomething = true;
      }
      // cut bushes
      const bx = this.x + fx * spec.range * 0.6, bz = this.z + fz * spec.range * 0.6;
      if (this.g.world.cutBushes(bx, bz, spec.range * 0.7, this.g.effects) > 0) {
        this.g.audio.bushCut();
        this.g.onBushCut(bx, bz);
      }
      if (hitSomething) {
        this.g.audio.hit(this.attackHeavy);
        this.g.effects.hitStop(this.attackHeavy ? 0.09 : 0.045);
        this.g.effects.addShake(this.attackHeavy ? 0.5 : 0.22);
      }
    } else if (w === 'bow') {
      this.g.audio.arrow();
      this.vx -= fx * 1.6; this.vz -= fz * 1.6; // kickback
      this.g.projectiles.spawn({
        x: this.x + fx * 0.7, z: this.z + fz * 0.7, y: 1.0,
        vx: fx * spec.speed, vz: fz * spec.speed,
        dmg: spec.dmg * this.dmgMult, from: 'player', type: 'arrow',
        pierce: !!spec.pierce, life: 1.6,
      });
      if (this.attackHeavy) this.g.effects.addShake(0.2);
    } else if (w === 'staff') {
      this.g.audio.magic(this.attackHeavy);
      this.vx -= fx * 1.2; this.vz -= fz * 1.2;
      if (this.attackHeavy) {
        // arcane storm at cursor
        const aim = this.g.aimPoint;
        let tx = aim.x, tz = aim.z;
        const d = dist2d(this.x, this.z, tx, tz);
        if (d > spec.maxRange) {
          tx = this.x + ((tx - this.x) / d) * spec.maxRange;
          tz = this.z + ((tz - this.z) / d) * spec.maxRange;
        }
        this._arcaneStorm(tx, tz, spec);
      } else {
        this.g.projectiles.spawn({
          x: this.x + fx * 0.7, z: this.z + fz * 0.7, y: 1.1,
          vx: fx * spec.speed, vz: fz * spec.speed,
          dmg: spec.dmg * this.dmgMult, from: 'player', type: 'magic',
          homing: 5, life: 2.2,
        });
      }
    }
  }

  _arcaneStorm(tx, tz, spec) {
    const fx = this.g.effects;
    fx.flash(tx, 1.5, tz, { color: 0x9adfff, size: 6, dur: 0.3 });
    fx.ring(tx, tz, { color: 0x77bbff, toR: spec.aoeR + 0.6, dur: 0.45 });
    for (let i = 0; i < 5; i++) {
      fx.lightning(
        { x: tx + rand(-1.5, 1.5), y: 7, z: tz + rand(-1.5, 1.5) },
        { x: tx + rand(-spec.aoeR, spec.aoeR) * 0.6, y: 0.2, z: tz + rand(-spec.aoeR, spec.aoeR) * 0.6 },
        { amp: 1.2, dur: 0.22 + i * 0.03 }
      );
    }
    fx.burst(tx, 0.8, tz, { count: 26, color: 0x9adfff, color2: 0x4477ff, speed: 6, up: 5, life: 0.6, size: 20 });
    fx.addShake(0.55);
    fx.hitStop(0.06);
    const dmg = spec.dmg * this.dmgMult;
    let hit = false;
    for (const e of this.g.allTargets()) {
      if (dist2d(tx, tz, e.x, e.z) < spec.aoeR + e.radius) {
        e.takeDamage(dmg, tx, tz, 8, true);
        hit = true;
      }
    }
    if (hit) this.g.audio.hit(true);
  }

  _startRoll(mv) {
    if (this.st < 12) return;
    this.st = Math.max(0, this.st - 24);
    this.stDelay = 0.75;
    this.state = 'roll';
    this.stateT = 0;
    const hasMove = mv.x !== 0 || mv.z !== 0;
    this.rollDir = hasMove ? { ...mv } : { x: Math.cos(this.facing), z: Math.sin(this.facing) };
    this.iframes = 0.34;
    this.g.audio.roll();
    this.g.effects.burst(this.x, 0.3, this.z, { count: 6, color: 0xcbb98a, color2: 0x8a7a55, speed: 2, up: 1, life: 0.4, size: 14, gravity: -2 });
  }

  _startHeal() {
    if (this.estus <= 0 || this.hp >= this.maxHp) return;
    this.state = 'heal';
    this.stateT = 0;
  }

  // ============ per-frame ============
  update(dt, input) {
    const g = this.g;
    this.iframes = Math.max(0, this.iframes - dt);
    this.hurtCd = Math.max(0, this.hurtCd - dt);

    if (this.state === 'dead') {
      this.stateT += dt;
      this.bb.spin = lerp(this.bb.spin, Math.PI / 2, dt * 4);
      this.bb.mat.opacity = Math.max(0.15, 1 - this.stateT * 0.5);
      this._applyPhysics(dt);
      this._updateVisual(dt);
      return;
    }

    const mv = input.moveVec;
    const inWater = g.world.inWater(this.x, this.z);
    const wantRun = input.keys['ShiftLeft'] || input.keys['ShiftRight'];
    const canRun = wantRun && this.st > 1 && (mv.x || mv.z) && !inWater;

    // --- state machine ---
    if (this.state === 'idle') {
      if (input.mouse.lmbPressed) this._startAttack(false);
      else if (input.mouse.rmbPressed) this._startAttack(true);
      else if (input.wasPressed('Space')) this._startRoll(mv);
      else if (input.wasPressed('KeyF')) this._startHeal();
    } else if (this.state === 'attack') {
      this.stateT += dt;
      const s = this.attackSpec;
      if (!this.attackDidHit && this.stateT >= s.windup) {
        this.attackDidHit = true;
        this._attackFire();
      }
      if (this.stateT >= s.windup + s.active + s.recover) {
        this.state = 'idle';
        this.attackSpec = null;
      }
      // roll-cancel in recovery (souls-ish generosity)
      if (this.attackDidHit && this.stateT > s.windup + s.active && input.wasPressed('Space')) {
        this._startRoll(mv);
      }
    } else if (this.state === 'roll') {
      this.stateT += dt;
      if (this.stateT >= 0.42) { this.state = 'idle'; this.bb.spin = 0; }
    } else if (this.state === 'heal') {
      this.stateT += dt;
      if (this.stateT >= 0.9) {
        this.estus--;
        this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.55);
        this.state = 'idle';
        g.audio.heal();
        g.effects.ring(this.x, this.z, { color: 0xffd75e, toR: 2.2, dur: 0.7 });
        g.effects.burst(this.x, 1, this.z, { count: 18, color: 0xffe08a, color2: 0xff9a3a, speed: 2, up: 3, life: 0.8, size: 18, gravity: 2, drag: 1 });
      }
    }

    // --- movement ---
    let speed = 0;
    if (this.state === 'idle') speed = canRun ? 8.2 : 5.0;
    else if (this.state === 'heal') speed = 1.6;
    else if (this.state === 'attack') speed = this.attackHeavy ? 0.4 : 1.4;
    if (inWater) speed *= 0.55;

    if (this.state === 'roll') {
      const rollSpeed = 11.5 * (inWater ? 0.6 : 1) * (1 - this.stateT / 0.55);
      this.vx = this.rollDir.x * rollSpeed;
      this.vz = this.rollDir.z * rollSpeed;
      this.bb.spin += dt * 17;
    } else {
      const accel = 26;
      this.vx = damp(this.vx, mv.x * speed, accel * 0.35, dt);
      this.vz = damp(this.vz, mv.z * speed, accel * 0.35, dt);
    }

    // stamina
    if (canRun && this.state === 'idle') { this.st = Math.max(0, this.st - 14 * dt); this.stDelay = 0.4; }
    this.stDelay -= dt;
    if (this.stDelay <= 0 && this.state !== 'attack' && this.state !== 'roll') {
      this.st = Math.min(this.maxSt, this.st + 38 * dt);
    }

    // facing: toward movement, or cursor while attacking
    if (this.state === 'attack') {
      // locked at attack start
    } else if (mv.x || mv.z) {
      this.facing = angleLerp(this.facing, Math.atan2(mv.z, mv.x), 1 - Math.exp(-14 * dt));
    }

    this._applyPhysics(dt);

    // footsteps & water ripples
    const moving = Math.hypot(this.vx, this.vz) > 1.5;
    if (moving && this.state !== 'roll') {
      this.stepT -= dt;
      if (this.stepT <= 0) {
        this.stepT = canRun ? 0.26 : 0.38;
        g.audio.step(inWater);
        if (!inWater) g.effects.burst(this.x, 0.12, this.z, { count: 1, color: 0xaa9977, speed: 0.8, up: 0.6, life: 0.35, size: 9, gravity: -1 });
      }
      if (inWater) {
        this.rippleT -= dt;
        if (this.rippleT <= 0) {
          this.rippleT = 0.25;
          g.effects.ring(this.x, this.z, { color: 0xbfe8ee, fromR: 0.3, toR: 1.6, dur: 0.8, y: g.world.waterLevel + 0.03, opacity: 0.5, additive: false });
        }
      }
    }

    // water clipping of sprite
    if (inWater) {
      this.bb.mat.clippingPlanes = [this.clipPlane];
      this.bb.baseY = this.bb.size * 0.62 - 0.35;
      this.bb.shadow.visible = false;
    } else {
      this.bb.mat.clippingPlanes = null;
      this.bb.baseY = this.bb.size * 0.62;
      this.bb.shadow.visible = true;
    }

    // bob while moving
    this.bb.bob = moving ? Math.abs(Math.sin(g.world.time * (canRun ? 14 : 9))) * 0.13 : Math.sin(g.world.time * 2.2) * 0.03;

    // heal channel glow
    if (this.state === 'heal') {
      g.effects.burst(this.x + rand(-0.4, 0.4), 0.4, this.z + rand(-0.4, 0.4), { count: 1, color: 0xffd75e, speed: 0.4, up: 1.8, life: 0.6, size: 13, gravity: 1 });
    }

    this._updateVisual(dt);
  }

  _applyPhysics(dt) {
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    const solved = this.g.world.resolveCollision(this.x, this.z, this.radius, true);
    this.x = solved.x; this.z = solved.z;
    // friction on knockback excess
    const cur = Math.hypot(this.vx, this.vz);
    const cap = 14;
    if (cur > cap) { this.vx *= cap / cur; this.vz *= cap / cur; }
  }

  _updateVisual(dt) {
    this.bb.group.position.set(this.x, 0, this.z);
    this.bb.flipX = Math.cos(this.facing) < 0;
    this.bb.update(dt, this.g.camera);

    // weapon sprite orbits toward facing; swings on attack
    let wAngle = this.facing + 0.7;
    let wDist = 0.72;
    let wY = 0.85;
    if (this.state === 'attack' && this.attackSpec) {
      const s = this.attackSpec;
      const total = s.windup + s.active;
      const t = clamp(this.stateT / total, 0, 1);
      if (this.weapon === 'sword') {
        // windup: pull back; active: sweep across
        const sweep = this.stateT < s.windup
          ? lerp(1.4, 1.8, this.stateT / s.windup)
          : lerp(1.8, -1.4, (this.stateT - s.windup) / (s.active + 0.08));
        wAngle = this.facing + sweep;
        wDist = 0.95;
        wY = 1.0;
      } else {
        wAngle = this.facing;
        wDist = 0.9 - t * 0.15;
        wY = 1.0;
      }
    }
    this.weaponMesh.position.set(
      this.x + Math.cos(wAngle) * wDist,
      wY + this.bb.bob,
      this.z + Math.sin(wAngle) * wDist
    );
    this.weaponMesh.quaternion.copy(this.g.camera.quaternion);
    const wr = this.state === 'attack' && this.weapon === 'sword'
      ? (wAngle - this.facing) * -0.9 : Math.sin(this.g.world.time * 2) * 0.06;
    this.weaponMesh.rotateZ(wr);
    this.weaponMesh.visible = this.alive;
  }
}
