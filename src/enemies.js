import { EmojiBillboard, dist2d, angleLerp, damp, rand, clamp } from './utils.js';

// windup = telegraph duration; each type reads clearly before it strikes
const TYPES = {
  rat: {
    emoji: '🐀', hp: 26, speed: 5.4, radius: 0.42, size: 1.15, dmg: 9,
    aggro: 11, attackRange: 1.6, windup: 0.55, recover: 0.95, kind: 'lunge', lungeSpeed: 13,
  },
  scorpion: {
    emoji: '🦂', hp: 34, speed: 4.6, radius: 0.46, size: 1.25, dmg: 13,
    aggro: 12, attackRange: 1.8, windup: 0.5, recover: 0.8, kind: 'poke',
  },
  wisp: {
    emoji: '👻', hp: 24, speed: 3.6, radius: 0.45, size: 1.3, dmg: 11,
    aggro: 14, attackRange: 10, keepDist: 6.5, windup: 0.7, recover: 1.1, kind: 'bolt', boltSpeed: 11,
  },
  boar: {
    emoji: '🐗', hp: 130, speed: 3.0, radius: 0.62, size: 1.8, dmg: 24,
    aggro: 13, attackRange: 8, windup: 0.8, recover: 1.4, kind: 'charge', chargeSpeed: 15,
  },
  golem: {
    emoji: '🗿', hp: 190, speed: 2.1, radius: 0.7, size: 2.0, dmg: 30,
    aggro: 11, attackRange: 2.8, windup: 0.95, recover: 1.5, kind: 'slam', slamR: 3.4,
  },
  ogre: {
    emoji: '🧌', hp: 150, speed: 2.7, radius: 0.65, size: 1.9, dmg: 26,
    aggro: 12, attackRange: 2.6, windup: 0.85, recover: 1.2, kind: 'swing', arc: 2.6, swingR: 3.0,
  },
};

// spawn layout: [type, x, z]
const PLACEMENTS = [
  ['rat', 8, -8], ['rat', 10, -6], ['rat', 9, -10],
  ['rat', 16, 14], ['rat', 18, 16], ['rat', 15, 17], ['rat', 19, 13],
  ['rat', -4, -22], ['rat', -6, -24], ['rat', -2, -25],
  ['scorpion', 32, 32], ['scorpion', 35, 30], ['scorpion', 33, 35],
  ['scorpion', 45, 24], ['scorpion', 47, 27],
  ['wisp', -38, 6], ['wisp', -44, -8], ['wisp', -52, 12], ['wisp', -34, -16],
  ['wisp', -8, -46], ['wisp', 9, -50], ['wisp', 0, -57],
  ['boar', -14, 22], ['boar', 22, -14], ['boar', 38, 40],
  ['golem', -12, -40], ['golem', 12, -41], ['golem', -40, 32],
  ['ogre', -30, 20], ['ogre', -52, -4], ['ogre', -46, 40],
];

class Enemy {
  constructor(game, type, x, z) {
    this.g = game;
    this.type = type;
    this.def = TYPES[type];
    this.home = { x, z };
    this.x = x; this.z = z;
    this.vx = 0; this.vz = 0;
    this.facing = rand(Math.PI * 2);
    this.radius = this.def.radius;
    this.hp = this.def.hp;
    this.maxHp = this.def.hp;
    this.alive = true;
    this.state = 'idle';
    this.stateT = 0;
    this.aggroed = false;
    this.attackData = null;
    this.wanderT = rand(2);
    this.wanderDir = rand(Math.PI * 2);

    this.bb = new EmojiBillboard(this.def.emoji, this.def.size);
    this.bb.group.position.set(x, 0, z);
    game.scene.add(this.bb.group);
  }

  takeDamage(dmg, sx, sz, kb = 5, heavy = false) {
    if (!this.alive) return;
    this.hp -= dmg;
    this.aggroed = true;
    const d = Math.max(0.001, dist2d(this.x, this.z, sx, sz));
    const kbScale = clamp(2.2 - this.def.radius * 2, 0.5, 2);
    this.vx += ((this.x - sx) / d) * kb * kbScale;
    this.vz += ((this.z - sz) / d) * kb * kbScale;
    this.bb.flash(1);
    this.bb.squashX = 1.35; this.bb.squashY = 0.68;
    this.g.effects.damageNumber(this.x, 1.8, this.z, String(Math.round(dmg)), heavy ? '#ffb347' : '#ffd75e', heavy ? 1.25 : 1);
    this.g.effects.burst(this.x, 1, this.z, {
      count: heavy ? 12 : 6, color: 0xffffff, color2: 0xffcc66, speed: heavy ? 5 : 3, life: 0.4, size: 14,
    });
    // small enemies get briefly staggered
    if (this.def.hp < 60 && this.state !== 'dead') { this.state = 'stagger'; this.stateT = 0; }
    if (this.hp <= 0) this._die();
  }

  _die() {
    this.alive = false;
    this.state = 'dead';
    this.stateT = 0;
    this.g.effects.burst(this.x, 1, this.z, {
      count: 22, color: 0xfff6d0, color2: 0xd9a94a, speed: 4, up: 4, life: 0.9, size: 18, gravity: -2, drag: 1.5,
    });
    this.g.effects.ring(this.x, this.z, { color: 0xf5deA0, toR: 1.8, dur: 0.5 });
    this.g.audio.hit(true);
    this.g.onEnemyKilled(this);
  }

  respawn() {
    this.x = this.home.x; this.z = this.home.z;
    this.vx = this.vz = 0;
    this.hp = this.maxHp;
    this.alive = true;
    this.state = 'idle';
    this.aggroed = false;
    this.bb.mat.opacity = 1;
    this.bb.spin = 0;
    this.bb.group.visible = true;
  }

  update(dt) {
    const g = this.g;
    const pl = g.player;
    const def = this.def;

    if (this.state === 'dead') {
      this.stateT += dt;
      this.bb.spin = damp(this.bb.spin, Math.PI / 2, 6, dt);
      this.bb.mat.opacity = Math.max(0, 1 - this.stateT * 1.6);
      if (this.stateT > 0.8) this.bb.group.visible = false;
      this.bb.update(dt, g.camera);
      return;
    }

    this.stateT += dt;
    const distP = dist2d(this.x, this.z, pl.x, pl.z);

    // aggro logic
    if (!this.aggroed && distP < def.aggro && pl.alive) this.aggroed = true;
    if (this.aggroed && (distP > 30 || !pl.alive)) {
      this.aggroed = false;
      this.state = 'idle';
      this.hp = Math.min(this.maxHp, this.hp + 20);
    }

    const toPlayer = Math.atan2(pl.z - this.z, pl.x - this.x);
    let targetVx = 0, targetVz = 0;

    switch (this.state) {
      case 'idle': {
        // gentle wander near home
        this.wanderT -= dt;
        if (this.wanderT <= 0) {
          this.wanderT = rand(1.5, 4);
          this.wanderDir = Math.atan2(this.home.z - this.z, this.home.x - this.x) + rand(-1.6, 1.6);
        }
        if (dist2d(this.x, this.z, this.home.x, this.home.z) > 1 && Math.random() < 0.7) {
          targetVx = Math.cos(this.wanderDir) * def.speed * 0.25;
          targetVz = Math.sin(this.wanderDir) * def.speed * 0.25;
        }
        if (this.aggroed) { this.state = 'chase'; this.stateT = 0; }
        break;
      }
      case 'chase': {
        if (!this.aggroed) { this.state = 'idle'; break; }
        this.facing = angleLerp(this.facing, toPlayer, 1 - Math.exp(-8 * dt));
        const keep = def.keepDist || 0;
        if (keep > 0 && distP < keep) {
          targetVx = -Math.cos(toPlayer) * def.speed;
          targetVz = -Math.sin(toPlayer) * def.speed;
        } else if (distP > def.attackRange * 0.85) {
          targetVx = Math.cos(toPlayer) * def.speed;
          targetVz = Math.sin(toPlayer) * def.speed;
        }
        // start attack
        const inRange = def.kind === 'bolt' ? distP < def.attackRange && distP > 3
          : def.kind === 'charge' ? distP < def.attackRange && distP > 3
          : distP < def.attackRange;
        if (inRange && pl.alive) {
          this.state = 'telegraph';
          this.stateT = 0;
          this.facing = toPlayer;
          this.bb.squashX = 1.25; this.bb.squashY = 0.78;
          g.audio.telegraph();
          this.attackData = { angle: toPlayer, tx: pl.x, tz: pl.z };
          if (def.kind === 'slam') {
            g.effects.telegraphCircle(this.x, this.z, def.slamR, def.windup);
          } else if (def.kind === 'charge') {
            g.effects.telegraphRect(this.x, this.z, toPlayer, distP + 5, 1.6, def.windup);
          } else if (def.kind === 'swing') {
            g.effects.telegraphCircle(this.x + Math.cos(toPlayer) * 1.4, this.z + Math.sin(toPlayer) * 1.4, def.swingR * 0.75, def.windup);
          }
        }
        break;
      }
      case 'telegraph': {
        // wobble = wind-up read
        this.bb.bob = Math.sin(this.stateT * 30) * 0.06;
        if (this.stateT >= def.windup) {
          this.state = 'attack';
          this.stateT = 0;
          this._fireAttack();
        }
        break;
      }
      case 'attack': {
        const dur = this._attackDuration();
        if (def.kind === 'lunge' || def.kind === 'charge') {
          const sp = def.kind === 'lunge' ? def.lungeSpeed : def.chargeSpeed;
          targetVx = Math.cos(this.attackData.angle) * sp;
          targetVz = Math.sin(this.attackData.angle) * sp;
          // contact damage during dash
          if (distP < this.radius + pl.radius + 0.3 && !this.attackData.didHit) {
            this.attackData.didHit = true;
            pl.takeDamage(def.dmg, this.x, this.z, def.kind === 'charge' ? 12 : 6);
          }
          if (def.kind === 'charge') {
            g.effects.burst(this.x, 0.3, this.z, { count: 2, color: 0xbBa075, speed: 1.5, up: 1, life: 0.4, size: 14, gravity: -3 });
          }
        }
        if (this.stateT >= dur) { this.state = 'recover'; this.stateT = 0; }
        break;
      }
      case 'recover': {
        if (this.stateT >= def.recover) { this.state = this.aggroed ? 'chase' : 'idle'; this.stateT = 0; }
        break;
      }
      case 'stagger': {
        if (this.stateT >= 0.32) { this.state = this.aggroed ? 'chase' : 'idle'; this.stateT = 0; }
        break;
      }
    }

    // separation from other enemies
    for (const e of g.enemies.list) {
      if (e === this || !e.alive) continue;
      const d = dist2d(this.x, this.z, e.x, e.z);
      const min = this.radius + e.radius + 0.15;
      if (d < min && d > 0.001) {
        const push = (min - d) * 2.5;
        this.vx += ((this.x - e.x) / d) * push;
        this.vz += ((this.z - e.z) / d) * push;
      }
    }

    // integrate with inertia
    const isDash = this.state === 'attack' && (def.kind === 'lunge' || def.kind === 'charge');
    const accel = isDash ? 30 : 8;
    this.vx = damp(this.vx, targetVx, accel * 0.4, dt);
    this.vz = damp(this.vz, targetVz, accel * 0.4, dt);
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    // temp minions (boss summons) are treated as "inside" so the seal keeps them in, not out
    const solved = g.world.resolveCollision(this.x, this.z, this.radius, this.temp === true);
    this.x = solved.x; this.z = solved.z;

    // visuals
    const moving = Math.hypot(this.vx, this.vz) > 0.8;
    if (this.state !== 'telegraph') {
      this.bb.bob = moving ? Math.abs(Math.sin(g.world.time * 10 + this.home.x)) * 0.1 : Math.sin(g.world.time * 2 + this.home.x) * 0.03;
    }
    if (moving) this.facing = angleLerp(this.facing, Math.atan2(this.vz, this.vx), 1 - Math.exp(-6 * dt));
    this.bb.flipX = Math.cos(this.facing) < 0;
    this.bb.group.position.set(this.x, 0, this.z);

    // wisps float & glow at night
    if (this.type === 'wisp') {
      this.bb.baseY = this.def.size * 0.62 + 0.4 + Math.sin(g.world.time * 2.5 + this.home.x) * 0.15;
      this.bb.shadow.material.opacity = 0.12;
    }

    this.bb.update(dt, g.camera);
  }

  _attackDuration() {
    const def = this.def;
    if (def.kind === 'lunge') return 0.32;
    if (def.kind === 'charge') return 0.85;
    return 0.25;
  }

  _fireAttack() {
    const g = this.g;
    const pl = g.player;
    const def = this.def;
    const a = this.attackData;
    this.bb.squashX = 0.8; this.bb.squashY = 1.25;

    switch (def.kind) {
      case 'poke': {
        g.audio.swing(false);
        const d = dist2d(this.x, this.z, pl.x, pl.z);
        if (d < def.attackRange + 0.5) pl.takeDamage(def.dmg, this.x, this.z, 5);
        g.effects.slashArc(this.x, this.z, a.angle, def.attackRange, 1.2, { color: 0xff8866 });
        break;
      }
      case 'lunge': case 'charge': {
        g.audio.swing(def.kind === 'charge');
        a.didHit = false;
        break;
      }
      case 'bolt': {
        g.audio.fireball();
        g.projectiles.spawn({
          x: this.x, z: this.z, y: 1.3,
          vx: Math.cos(a.angle) * def.boltSpeed, vz: Math.sin(a.angle) * def.boltSpeed,
          dmg: def.dmg, from: 'enemy', type: 'shadow', life: 2.5,
        });
        break;
      }
      case 'slam': {
        g.audio.explosion();
        g.effects.addShake(0.5);
        g.effects.ring(this.x, this.z, { color: 0xd9b06a, toR: def.slamR + 0.5, dur: 0.4 });
        g.effects.burst(this.x, 0.3, this.z, { count: 18, color: 0xbBa075, color2: 0x7a6a4a, speed: 6, up: 3, life: 0.6, size: 18, gravity: -8 });
        if (dist2d(this.x, this.z, pl.x, pl.z) < def.slamR + pl.radius) {
          pl.takeDamage(def.dmg, this.x, this.z, 10);
        }
        break;
      }
      case 'swing': {
        g.audio.swing(true);
        g.effects.slashArc(this.x, this.z, a.angle, def.swingR, def.arc, { color: 0xff9955 });
        const d = dist2d(this.x, this.z, pl.x, pl.z);
        if (d < def.swingR + pl.radius) {
          const ang = Math.atan2(pl.z - this.z, pl.x - this.x);
          let da = Math.abs(((ang - a.angle) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI);
          if (da < def.arc / 2 + 0.3) pl.takeDamage(def.dmg, this.x, this.z, 9);
        }
        break;
      }
    }
  }
}

export class EnemyManager {
  constructor(game) {
    this.g = game;
    this.list = PLACEMENTS.map(([t, x, z]) => new Enemy(game, t, x, z));
  }

  update(dt) {
    const pl = this.g.player;
    for (const e of this.list) {
      // skip far-away idle enemies (perf)
      if (!e.aggroed && e.alive && dist2d(e.x, e.z, pl.x, pl.z) > 55) continue;
      e.update(dt);
    }
  }

  spawnTemp(type, x, z) {
    const e = new Enemy(this.g, type, x, z);
    e.temp = true;
    this.list.push(e);
    return e;
  }

  removeTemps() {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const e = this.list[i];
      if (e.temp) {
        this.g.scene.remove(e.bb.group);
        e.bb.dispose();
        this.list.splice(i, 1);
      }
    }
  }

  respawnAll() {
    this.removeTemps();
    for (const e of this.list) e.respawn();
  }

  get aliveAggroed() {
    return this.list.some((e) => e.alive && e.aggroed);
  }
}
