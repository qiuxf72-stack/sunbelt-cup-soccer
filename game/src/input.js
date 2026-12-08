// 键盘与鼠标统一输入管理器

export class MatchInput {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.passQueued = false;
    this.throughQueued = false;
    this.switchQueued = false;
    this.formationQueued = null;
    this.mouseActive = false;
    this.mouseX = 640;
    this.mouseY = 360;
    this.mouseRightDown = false;
    this.mouseLeftDown = false;

    this._onKeyDown = (e) => {
      const code = e.code;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
        e.preventDefault();
      }
      if (!this.keys.has(code)) {
        if (code === 'KeyJ') this.passQueued = true;
        if (code === 'KeyK') this.throughQueued = true;
        if (code === 'KeyQ') this.switchQueued = true;
        if (code === 'Digit1') this.formationQueued = 'counter';
        if (code === 'Digit2') this.formationQueued = 'balanced';
        if (code === 'Digit3') this.formationQueued = 'press';
      }
      this.keys.add(code);
    };

    this._onKeyUp = (e) => {
      this.keys.delete(e.code);
    };

    this._onMouseMove = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      this.mouseX = ((e.clientX - rect.left) / rect.width) * this.canvas.width;
      this.mouseY = ((e.clientY - rect.top) / rect.height) * this.canvas.height;
      this.mouseActive = true;
    };

    this._onMouseDown = (e) => {
      this._onMouseMove(e);
      if (e.button === 0) {
        this.mouseLeftDown = true;
        this.passQueued = true;
      } else if (e.button === 2) {
        this.mouseRightDown = true;
        this.throughQueued = true;
      }
    };

    this._onMouseUp = (e) => {
      if (e.button === 0) this.mouseLeftDown = false;
      if (e.button === 2) this.mouseRightDown = false;
    };

    this._onContextMenu = (e) => e.preventDefault();

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    canvas.addEventListener('mousemove', this._onMouseMove);
    canvas.addEventListener('mousedown', this._onMouseDown);
    window.addEventListener('mouseup', this._onMouseUp);
    canvas.addEventListener('contextmenu', this._onContextMenu);
  }

  getMoveVector() {
    let x = 0;
    let y = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) y -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) y += 1;
    const mag = Math.hypot(x, y);
    return mag > 0 ? { x: x / mag, y: y / mag } : { x: 0, y: 0 };
  }

  getAimDirection(player) {
    const move = this.getMoveVector();
    if (Math.hypot(move.x, move.y) > 0.1) return move;
    if (this.mouseActive) {
      const dx = this.mouseX - player.x;
      const dy = this.mouseY - player.y;
      const d = Math.hypot(dx, dy);
      if (d > 10) return { x: dx / d, y: dy / d };
    }
    return { x: Math.cos(player.facing), y: Math.sin(player.facing) };
  }

  isSprinting() {
    return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
  }

  isShootHeld() {
    return this.keys.has('Space');
  }

  isPressing() {
    return this.keys.has('KeyE');
  }

  consumePass() {
    const v = this.passQueued;
    this.passQueued = false;
    return v;
  }

  consumeThrough() {
    const v = this.throughQueued;
    this.throughQueued = false;
    return v;
  }

  consumeSwitch() {
    const v = this.switchQueued;
    this.switchQueued = false;
    return v;
  }

  consumeFormation() {
    const v = this.formationQueued;
    this.formationQueued = null;
    return v;
  }
}
