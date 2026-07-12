import * as THREE from 'three';
import { EmojiBillboard, dist2d, rand } from './utils.js';

const ITEMS = [
  { emoji: '🏹', x: 20, z: 3, kind: 'weapon', data: 'bow', label: "Hunter's Bow", desc: 'Ranged. Hold your ground, loose true.' },
  { emoji: '🪄', x: -42, z: -6, kind: 'weapon', data: 'staff', label: 'Wand of the Verdant Star', desc: 'Light bolt seeks. Heavy calls the storm.' },
  { emoji: '🧪', x: 10, z: -50, kind: 'estus', label: 'Cracked Flask Shard', desc: '+1 healing charge' },
  { emoji: '🧪', x: 46, z: 26, kind: 'estus', label: 'Cracked Flask Shard', desc: '+1 healing charge' },
  { emoji: '💗', x: -28, z: 34, kind: 'hp', label: 'Amulet of the Meadow', desc: '+25 max health' },
  { emoji: '🍃', x: 34, z: -18, kind: 'stamina', label: 'Charm of the Swift Wind', desc: '+25 max stamina' },
  { emoji: '⚔️', x: -58, z: 18, kind: 'dmg', label: 'Ancient Whetstone', desc: 'All damage +25%' },
];

const LORE = [
  { x: -3, z: 10, text: '“Rest at flame, brave soul. The meadow remembers those who tend its fires.”' },
  { x: 4, z: -44, text: '“The kings of old built high, and fell higher. Their names are hollow now — one of them still sits below.”' },
  { x: 38, z: 14, text: '“The water keeps what the fire forgot. Wade gently, and mind what stirs the reeds.”' },
  { x: -36, z: 2, text: '“Wisps are memories that refuse to sleep. Cut them down kindly; it is a mercy.”' },
  { x: 46, z: 40, text: '“Beyond this ring sleeps the Wyrm. Its flame once warmed a kingdom. Now it only hungers.”' },
  { x: -48, z: 40, text: '“Two seals bind the old engine of the west — one of flame, one of bone. Break them, and it wakes.”' },
  { x: 0, z: -30, text: '“Try heavy attack... but roll first,” scrawled in a hurried hand. Below it: “didn\'t roll. RIP.”' },
];

export class ItemManager {
  constructor(game) {
    this.g = game;
    this.items = [];
    this.orbs = [];

    for (const it of ITEMS) {
      const bb = new EmojiBillboard(it.emoji, 1.0);
      bb.group.position.set(it.x, 0, it.z);
      bb.shadow.material.opacity = 0.18;
      game.scene.add(bb.group);
      // gold glow ring
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.5, 0.62, 28),
        new THREE.MeshBasicMaterial({ color: 0xffd75e, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(it.x, 0.06, it.z);
      game.scene.add(ring);
      this.items.push({ ...it, bb, ring, taken: false });
    }

    this.loreStones = [];
    for (const l of LORE) {
      const bb = new EmojiBillboard('🪦', 1.0);
      bb.group.position.set(l.x, 0, l.z);
      game.scene.add(bb.group);
      // faint glow marks readable stones
      const glow = new THREE.Mesh(
        new THREE.CircleGeometry(0.8, 24),
        new THREE.MeshBasicMaterial({ color: 0x88bbff, transparent: true, opacity: 0.14, depthWrite: false, blending: THREE.AdditiveBlending })
      );
      glow.rotation.x = -Math.PI / 2;
      glow.position.set(l.x, 0.05, l.z);
      game.scene.add(glow);
      this.loreStones.push({ ...l, bb, glow });
    }
  }

  spawnOrb(x, z) {
    const bb = new EmojiBillboard('✨', 0.6);
    bb.group.position.set(x, 0, z);
    bb.shadow.visible = false;
    this.g.scene.add(bb.group);
    this.orbs.push({ x, z, bb, age: 0 });
  }

  // nearest interactable within range: {type, ref, label}
  nearestInteractable(px, pz) {
    let best = null, bd = 2.4;
    for (const it of this.items) {
      if (it.taken) continue;
      const d = dist2d(px, pz, it.x, it.z);
      if (d < bd) { bd = d; best = { type: 'item', ref: it, label: `Take ${it.label}` }; }
    }
    for (const l of this.loreStones) {
      const d = dist2d(px, pz, l.x, l.z);
      if (d < bd) { bd = d; best = { type: 'lore', ref: l, label: 'Read inscription' }; }
    }
    for (const bf of this.g.world.bonfires) {
      const d = dist2d(px, pz, bf.x, bf.z);
      if (d < bd + 0.4) { bd = d; best = { type: 'bonfire', ref: bf, label: `Rest — ${bf.name}` }; }
    }
    return best;
  }

  interact(target) {
    const g = this.g;
    if (target.type === 'item') {
      const it = target.ref;
      it.taken = true;
      g.scene.remove(it.bb.group);
      g.scene.remove(it.ring);
      it.bb.dispose();
      g.effects.burst(it.x, 1, it.z, { count: 20, color: 0xffd75e, color2: 0xffefb0, speed: 3, up: 4, life: 0.8, size: 18, gravity: -2, drag: 1 });
      g.effects.ring(it.x, it.z, { color: 0xffd75e, toR: 2.5, dur: 0.6 });
      const p = g.player;
      switch (it.kind) {
        case 'weapon': p.unlockWeapon(it.data); g.audio.bigPickup(); break;
        case 'estus': p.estusMax++; p.estus = p.estusMax; g.audio.bigPickup(); break;
        case 'hp': p.maxHp += 25; p.hp += 25; g.audio.bigPickup(); break;
        case 'stamina': p.maxSt += 25; p.st += 25; g.audio.bigPickup(); break;
        case 'dmg': p.dmgMult += 0.25; g.audio.bigPickup(); break;
      }
      g.ui.message(`${it.emoji} ${it.label} — ${it.desc}`);
      g.ui.refreshWeapons();
    } else if (target.type === 'lore') {
      g.audio.uiTick();
      g.ui.showLore(target.ref.text);
    } else if (target.type === 'bonfire') {
      g.restAtBonfire(target.ref);
    }
  }

  update(dt) {
    const t = this.g.world.time;
    for (const it of this.items) {
      if (it.taken) continue;
      it.bb.bob = Math.sin(t * 2.2 + it.x) * 0.12 + 0.15;
      it.ring.scale.setScalar(1 + Math.sin(t * 3 + it.x) * 0.12);
      it.ring.material.opacity = 0.4 + Math.sin(t * 3 + it.x) * 0.15;
      it.bb.update(dt, this.g.camera);
    }
    for (const l of this.loreStones) {
      l.glow.material.opacity = 0.1 + Math.sin(t * 2 + l.x) * 0.05;
      l.bb.update(dt, this.g.camera);
    }
    // heal orbs drift to player when close
    const p = this.g.player;
    for (let i = this.orbs.length - 1; i >= 0; i--) {
      const o = this.orbs[i];
      o.age += dt;
      o.bb.bob = Math.sin(t * 4 + o.x) * 0.1 + 0.2;
      const d = dist2d(o.x, o.z, p.x, p.z);
      if (d < 3.5) {
        o.x += ((p.x - o.x) / d) * 8 * dt;
        o.z += ((p.z - o.z) / d) * 8 * dt;
        o.bb.group.position.set(o.x, 0, o.z);
      }
      if (d < 0.7 && p.alive) {
        p.hp = Math.min(p.maxHp, p.hp + 12);
        this.g.audio.pickup();
        this.g.effects.burst(o.x, 0.8, o.z, { count: 8, color: 0xffe08a, speed: 2, up: 2, life: 0.5, size: 14 });
        this.g.scene.remove(o.bb.group);
        o.bb.dispose();
        this.orbs.splice(i, 1);
        continue;
      }
      if (o.age > 25) {
        this.g.scene.remove(o.bb.group);
        o.bb.dispose();
        this.orbs.splice(i, 1);
        continue;
      }
      o.bb.update(dt, this.g.camera);
    }
  }
}
