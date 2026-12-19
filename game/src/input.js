// Emberwing controls: keyboard and mouse feed one named-action table.
// Arrows / A,D bank and pitch, W/S work the throttle, SPACE drops a crate,
// C swaps chase and cockpit, R restarts, M mutes, ESC returns to the board.
// Holding the mouse and dragging steers like a stick.

export class Controls {
  constructor(canvas, hooks) {
    this.keys = new Set();
    this.pressed = new Set();
    this.mouse = { down: false, x: 0, y: 0, dx: 0, dy: 0 };
    this.hooks = hooks;
    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.keys.add(e.code);
      hooks.onAnyInput();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.mouse.down = false; });
    canvas.addEventListener('pointerdown', (e) => {
      this.mouse.down = true; this.mouse.x = e.clientX; this.mouse.y = e.clientY;
      this.mouse.dx = 0; this.mouse.dy = 0;
      hooks.onAnyInput();
      hooks.onClick(e.clientX, e.clientY);
    });
    window.addEventListener('pointermove', (e) => {
      if (!this.mouse.down) { hooks.onHover(e.clientX, e.clientY); return; }
      this.mouse.dx = (e.clientX - this.mouse.x) / 130;
      this.mouse.dy = (e.clientY - this.mouse.y) / 130;
    });
    window.addEventListener('pointerup', () => {
      this.mouse.down = false; this.mouse.dx = 0; this.mouse.dy = 0;
    });
    // Touch: left/right halves bank, upper/lower pitch, two fingers drop.
    canvas.addEventListener('touchstart', (e) => {
      hooks.onAnyInput();
      if (e.touches.length === 2) this.pressed.add('Space');
      const t = e.touches[0];
      hooks.onClick(t.clientX, t.clientY);
    }, { passive: true });
  }

  // Read once per frame; pressed actions are consumed by the caller.
  read() {
    const k = this.keys;
    let pitch = 0, roll = 0, throttleDelta = 0;
    if (k.has('ArrowUp')) pitch -= 1;        // push: nose down, like a stick
    if (k.has('ArrowDown')) pitch += 1;      // pull: nose up
    if (k.has('ArrowLeft') || k.has('KeyA')) roll -= 1;
    if (k.has('ArrowRight') || k.has('KeyD')) roll += 1;
    if (k.has('KeyW') || k.has('ShiftLeft') || k.has('ShiftRight')) throttleDelta += 0.55;
    if (k.has('KeyS') || k.has('ControlLeft')) throttleDelta -= 0.55;
    if (this.mouse.down) {
      roll += Math.max(-1, Math.min(1, this.mouse.dx));
      pitch += Math.max(-1, Math.min(1, this.mouse.dy));
    }
    return {
      pitch: Math.max(-1, Math.min(1, pitch)),
      roll: Math.max(-1, Math.min(1, roll)),
      throttleDelta,
      brake: k.has('KeyB') || k.has('Space') && false,
      drop: this.pressed.has('Space'),
      cockpit: this.pressed.has('KeyC'),
      restart: this.pressed.has('KeyR'),
      mute: this.pressed.has('KeyM'),
      escape: this.pressed.has('Escape'),
      enter: this.pressed.has('Enter'),
      pick: this.pressed.has('Digit1') ? 0 : this.pressed.has('Digit2') ? 1
        : this.pressed.has('Digit3') ? 2 : -1,
    };
  }

  endFrame() { this.pressed.clear(); }
}
