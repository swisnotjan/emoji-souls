// Keyboard + mouse state. Edge-triggered "pressed" flags are consumed once per frame.
export class Input {
  constructor(dom) {
    this.keys = {};
    this.pressed = {};
    this.mouse = { x: 0, y: 0, lmb: false, rmb: false, lmbPressed: false, rmbPressed: false };
    this.wheelDelta = 0;

    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys[e.code] = true;
      this.pressed[e.code] = true;
      if (['Space', 'Tab'].includes(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => { this.keys[e.code] = false; });
    window.addEventListener('blur', () => { this.keys = {}; this.mouse.lmb = this.mouse.rmb = false; });

    dom.addEventListener('mousemove', (e) => {
      this.mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
      this.mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;
    });
    dom.addEventListener('mousedown', (e) => {
      if (e.button === 0) { this.mouse.lmb = true; this.mouse.lmbPressed = true; }
      if (e.button === 2) { this.mouse.rmb = true; this.mouse.rmbPressed = true; }
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouse.lmb = false;
      if (e.button === 2) this.mouse.rmb = false;
    });
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    dom.addEventListener('wheel', (e) => { this.wheelDelta += Math.sign(e.deltaY); }, { passive: true });
  }

  get moveVec() {
    let x = 0, z = 0;
    if (this.keys['KeyW'] || this.keys['ArrowUp']) z -= 1;
    if (this.keys['KeyS'] || this.keys['ArrowDown']) z += 1;
    if (this.keys['KeyA'] || this.keys['ArrowLeft']) x -= 1;
    if (this.keys['KeyD'] || this.keys['ArrowRight']) x += 1;
    const len = Math.hypot(x, z);
    return len > 0 ? { x: x / len, z: z / len } : { x: 0, z: 0 };
  }

  wasPressed(code) { return !!this.pressed[code]; }

  endFrame() {
    this.pressed = {};
    this.mouse.lmbPressed = false;
    this.mouse.rmbPressed = false;
    this.wheelDelta = 0;
  }
}
