const $ = (id) => document.getElementById(id);

const WEAPON_EMOJI = { sword: '🗡️', bow: '🏹', staff: '🪄' };

export class UI {
  constructor(game) {
    this.g = game;
    this.msgTimer = null;
    this.bannerTimer = null;
    this.loreOpen = false;
  }

  show() { $('hud').classList.remove('hidden'); }

  // ---------- bars ----------
  update() {
    const p = this.g.player;
    $('hp-bar').style.width = `${(p.hp / p.maxHp) * 100}%`;
    $('stamina-bar').style.width = `${(p.st / p.maxSt) * 100}%`;
    document.querySelector('.bar-wrap').style.width = `${p.maxHp * 3}px`;
    document.querySelector('.bar-wrap.stamina').style.width = `${p.maxSt * 2.4}px`;

    let estus = '';
    for (let i = 0; i < p.estusMax; i++) {
      estus += `<span class="${i < p.estus ? '' : 'empty'}">🧪</span>`;
    }
    $('estus-row').innerHTML = estus;
  }

  refreshWeapons() {
    const p = this.g.player;
    const all = ['sword', 'bow', 'staff'];
    $('weapon-bar').innerHTML = all.map((w, i) => {
      const owned = p.weapons.includes(w);
      const active = owned && p.weapons[p.weaponIdx] === w;
      return `<div class="wslot ${active ? 'active' : ''} ${owned ? '' : 'locked'}">
        <span class="num">${i + 1}</span>${owned ? WEAPON_EMOJI[w] : '❔'}</div>`;
    }).join('');
  }

  updateSigils(n) {
    $('sigils').textContent = ['', '🔥', '🔥💀'][n] || '';
  }

  setClock(emoji) { $('clock-icon').textContent = emoji; }

  // ---------- boss ----------
  showBossBar(name) {
    $('boss-name').textContent = name;
    $('boss-bar').style.width = '100%';
    $('boss-bar-wrap').classList.remove('hidden');
  }
  updateBoss(frac) { $('boss-bar').style.width = `${Math.max(0, frac) * 100}%`; }
  hideBossBar() { $('boss-bar-wrap').classList.add('hidden'); }

  // ---------- interact ----------
  showInteract(label) {
    $('interact-text').textContent = label;
    $('interact-prompt').classList.remove('hidden');
  }
  hideInteract() { $('interact-prompt').classList.add('hidden'); }

  // ---------- messages ----------
  message(text, dur = 3200) {
    const el = $('center-msg');
    el.textContent = text;
    el.classList.remove('hidden');
    el.style.opacity = 1;
    clearTimeout(this.msgTimer);
    this.msgTimer = setTimeout(() => { el.style.opacity = 0; }, dur);
  }

  banner(text, sub = '', dur = 2600, death = false) {
    const b = $('banner');
    $('banner-text').textContent = text;
    $('banner-text').className = death ? 'death' : '';
    $('banner-sub').textContent = sub;
    b.classList.remove('hidden');
    requestAnimationFrame(() => b.classList.add('show'));
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => {
      b.classList.remove('show');
      setTimeout(() => b.classList.add('hidden'), 800);
    }, dur);
  }

  showLore(text) {
    $('lore-text').textContent = text;
    $('lore-box').classList.remove('hidden');
    this.loreOpen = true;
  }
  hideLore() {
    $('lore-box').classList.add('hidden');
    this.loreOpen = false;
  }

  damageFlash() {
    const el = $('damage-flash');
    el.classList.add('on');
    setTimeout(() => el.classList.remove('on'), 120);
  }

  fade(on) { $('fade-overlay').classList.toggle('on', on); }
}
