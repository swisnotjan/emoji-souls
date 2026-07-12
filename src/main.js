import * as THREE from 'three';
import { World, POI } from './world.js';
import { Effects } from './effects.js';
import { Projectiles } from './projectiles.js';
import { AudioEngine } from './audio.js';
import { Input } from './input.js';
import { Player } from './player.js';
import { EnemyManager } from './enemies.js';
import { BossManager } from './bosses.js';
import { ItemManager } from './items.js';
import { UI } from './ui.js';
import { clamp, damp, dist2d } from './utils.js';

class Game {
  constructor() {
    this.state = 'menu';
    this.introLock = false;
    this.cameraFocus = null;
    this.respawnPoint = { x: POI.spawn.x, z: POI.spawn.z };
    this.gateMsgCd = 0;

    // renderer
    const container = document.getElementById('game-container');
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.localClippingEnabled = true;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.5, 500);
    this.camOffset = new THREE.Vector3(0, 24, 13);
    this.camera.position.copy(this.camOffset);
    this.camera.lookAt(0, 0, 0);
    this.camPos = new THREE.Vector3();
    this.camTarget = new THREE.Vector3(0, 0, 6);

    // systems
    this.audio = new AudioEngine();
    this.input = new Input(this.renderer.domElement);
    this.effects = new Effects(this.scene);
    this.world = new World(this.scene, this.renderer);
    this.projectiles = new Projectiles(this);
    this.ui = new UI(this);
    this.player = new Player(this);
    this.enemies = new EnemyManager(this);
    this.bosses = new BossManager(this);
    this.items = new ItemManager(this);

    // final arena gated until 2 sigils
    this.world.setArenaGated(2, true);

    // aim raycast
    this.raycaster = new THREE.Raycaster();
    this.groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.aimPoint = new THREE.Vector3(0, 0, 0);

    this.ui.refreshWeapons();
    this.ui.update();

    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    document.getElementById('btn-start').addEventListener('click', () => this.startGame());

    this.clock = new THREE.Clock();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  startGame() {
    this.audio.start();
    this.audio.setMusic('explore');
    this.audio.bigPickup();
    document.getElementById('menu').classList.add('fading');
    setTimeout(() => document.getElementById('menu').classList.add('hidden'), 1300);
    this.ui.show();
    this.state = 'play';
    setTimeout(() => this.ui.banner('THE MEADOW OF FADING LIGHT', 'rest at bonfires — seek the three who guard the seals'), 900);
  }

  // every damageable non-player target (enemies + active bosses)
  allTargets() {
    const out = [];
    for (const e of this.enemies.list) if (e.alive) out.push(e);
    for (const b of this.bosses.bosses) if (b.alive && b.active) out.push(b);
    return out;
  }

  // ---------- callbacks ----------
  onEnemyKilled(e) {
    if (Math.random() < 0.22) this.items.spawnOrb(e.x, e.z);
  }

  onBushCut(x, z) {
    if (Math.random() < 0.15) this.items.spawnOrb(x, z);
  }

  onBossDefeated(b) {
    this.bosses.handleDefeat(b);
    if (this.bosses.finalGateOpen) this.world.setArenaGated(2, false);
  }

  onPlayerDeath() {
    this.state = 'dead';
    this.bosses.handlePlayerDeath();
    this.ui.banner('YOU FELL', 'the bonfire calls you back', 2600, true);
    setTimeout(() => {
      this.ui.fade(true);
      setTimeout(() => {
        this.player.respawn(this.respawnPoint.x, this.respawnPoint.z);
        this.enemies.respawnAll();
        this.projectiles.clearEnemyProjectiles();
        this.state = 'play';
        this.ui.fade(false);
      }, 900);
    }, 2200);
  }

  restAtBonfire(bf) {
    this.audio.bonfireRest();
    this.ui.fade(true);
    this.respawnPoint = { x: bf.x + 1.6, z: bf.z + 1.6 };
    setTimeout(() => {
      const p = this.player;
      p.hp = p.maxHp;
      p.st = p.maxSt;
      p.estus = p.estusMax;
      this.enemies.respawnAll();
      this.projectiles.clearEnemyProjectiles();
      this.ui.fade(false);
      this.ui.banner('BONFIRE KINDLED', bf.name, 2200);
      this.effects.ring(bf.x, bf.z, { color: 0xff9040, toR: 5, dur: 1 });
    }, 900);
  }

  onVictory() {
    this.state = 'victory';
    this.audio.setMusic('explore');
    this.ui.banner('THE OLD ENGINE RESTS', 'demo complete — the meadow is quiet again. thank you for playing', 12000);
    setTimeout(() => { this.state = 'play'; }, 4000);
  }

  // ---------- interact ----------
  handleInteract() {
    if (this.ui.loreOpen) {
      if (this.input.wasPressed('KeyE')) this.ui.hideLore();
      this.ui.hideInteract();
      return;
    }
    if (!this.player.alive || this.player.busy || this.introLock) { this.ui.hideInteract(); return; }
    const target = this.items.nearestInteractable(this.player.x, this.player.z);
    if (target) {
      this.ui.showInteract(target.label);
      if (this.input.wasPressed('KeyE')) this.items.interact(target);
    } else {
      this.ui.hideInteract();
    }
  }

  // ---------- main loop ----------
  frame() {
    const realDt = clamp(this.clock.getDelta(), 0, 0.05);
    const ts = this.effects.consumeTimeScale(realDt);
    const dt = realDt * ts;

    if (this.state === 'menu') {
      this.world.update(realDt * 0.3, this.effects, null);
      this.effects.update(realDt);
      this.renderer.render(this.scene, this.camera);
      return;
    }

    // aim point from mouse
    this.raycaster.setFromCamera({ x: this.input.mouse.x, y: this.input.mouse.y }, this.camera);
    this.raycaster.ray.intersectPlane(this.groundPlane, this.aimPoint);

    // weapon switching
    const p = this.player;
    if (this.input.wasPressed('Digit1')) p.switchWeapon(p.weapons.indexOf('sword'));
    if (this.input.wasPressed('Digit2')) p.switchWeapon(p.weapons.indexOf('bow'));
    if (this.input.wasPressed('Digit3')) p.switchWeapon(p.weapons.indexOf('staff'));
    if (this.input.wheelDelta !== 0 && p.weapons.length > 1 && !p.busy) {
      const next = (p.weaponIdx + Math.sign(this.input.wheelDelta) + p.weapons.length) % p.weapons.length;
      p.switchWeapon(next);
    }

    // update systems
    const inputForPlayer = this.introLock || this.ui.loreOpen ? DUMMY_INPUT : this.input;
    if (this.state !== 'dead' || p.state === 'dead') p.update(dt, inputForPlayer);
    this.enemies.update(dt);
    this.bosses.update(dt);
    this.projectiles.update(dt);
    this.items.update(dt);

    const sky = this.world.update(dt, this.effects, p);
    this.ui.setClock(sky.sunElev > 0.25 ? '☀️' : sky.sunElev > -0.05 ? '🌇' : '🌙');

    // grass reacts to nearby characters
    const grassChars = [{ x: p.x, z: p.z }];
    for (const e of this.enemies.list) {
      if (grassChars.length >= 6) break;
      if (e.alive && dist2d(e.x, e.z, p.x, p.z) < 25) grassChars.push({ x: e.x, z: e.z });
    }
    for (const b of this.bosses.bosses) {
      if (grassChars.length >= 6) break;
      if (b.alive && b.active) grassChars.push({ x: b.x, z: b.z });
    }
    this.world.setGrassCharacters(grassChars);

    // gated arena hint
    this.gateMsgCd -= dt;
    if (!this.bosses.finalGateOpen && this.gateMsgCd <= 0) {
      const a = POI.arenas[2];
      if (dist2d(p.x, p.z, a.x, a.z) < a.r + 3) {
        this.gateMsgCd = 8;
        this.ui.message('An unseen seal repels you. It hums with flame and bone — two sigils required.');
        this.audio.uiTick();
      }
    }

    this.handleInteract();

    // ---------- camera ----------
    let focusX = p.x, focusZ = p.z;
    let zoom = 1;
    if (this.cameraFocus && performance.now() < this.cameraFocus.until) {
      const b = this.bosses.current;
      focusX = b ? b.x : this.cameraFocus.x;
      focusZ = b ? b.z : this.cameraFocus.z;
      zoom = 0.72;
    } else {
      this.cameraFocus = null;
      // slight look-ahead toward cursor
      focusX += (this.aimPoint.x - p.x) * 0.12;
      focusZ += (this.aimPoint.z - p.z) * 0.12;
      if (this.bosses.current) zoom = 1.08; // pull back a touch in boss fights
    }
    this.camTarget.x = damp(this.camTarget.x, focusX, 6, realDt);
    this.camTarget.z = damp(this.camTarget.z, focusZ, 6, realDt);
    const desired = new THREE.Vector3(
      this.camTarget.x + this.camOffset.x * zoom,
      this.camOffset.y * zoom,
      this.camTarget.z + this.camOffset.z * zoom
    );
    this.camera.position.lerp(desired, 1 - Math.exp(-5 * realDt));

    // screen shake
    const sh = this.effects.shake;
    if (sh > 0) {
      const s = sh * sh * 0.5;
      this.camera.position.x += (Math.random() - 0.5) * s;
      this.camera.position.y += (Math.random() - 0.5) * s * 0.6;
      this.camera.position.z += (Math.random() - 0.5) * s;
    }
    this.camera.lookAt(this.camTarget.x, 0.5, this.camTarget.z);

    this.effects.update(dt);
    this.ui.update();
    this.input.endFrame();
    this.renderer.render(this.scene, this.camera);
  }
}

const DUMMY_INPUT = {
  keys: {},
  mouse: { x: 0, y: 0, lmb: false, rmb: false, lmbPressed: false, rmbPressed: false },
  moveVec: { x: 0, z: 0 },
  wheelDelta: 0,
  wasPressed: () => false,
};

window.game = new Game();
