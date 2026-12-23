/** Keyboard and mouse state. Mouse look uses pointer lock, or dragging when lock is not available. */
export class Input {
  private readonly down = new Set<string>();
  private readonly pressed = new Set<string>();
  /** Mouse movement since the last `endFrame`, in pixels. */
  lookX = 0;
  lookY = 0;
  wheel = 0;
  locked = false;
  /** Whether the right mouse button is held. */
  rightButton = false;
  private dragging = false;
  /** Called when the canvas is clicked while the pointer is free. */
  onEngage?: () => void;

  constructor(private readonly element: HTMLElement) {
    window.addEventListener("keydown", (e) => {
      if (e.repeat) return;
      if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "PageUp", "PageDown", "Tab"].includes(e.code)) e.preventDefault();
      this.down.add(e.code);
      this.pressed.add(e.code);
    });
    window.addEventListener("keyup", (e) => this.down.delete(e.code));
    window.addEventListener("blur", () => this.down.clear());
    element.addEventListener("mousedown", (e) => {
      if (e.button === 2) this.rightButton = true;
      if (!this.locked) {
        this.dragging = true;
        if (e.button === 0) {
          this.onEngage?.();
          void this.lock();
        }
      }
    });
    window.addEventListener("mouseup", (e) => {
      if (e.button === 2) this.rightButton = false;
      this.dragging = false;
    });
    window.addEventListener("mousemove", (e) => {
      if (this.locked || this.dragging) {
        this.lookX += e.movementX;
        this.lookY += e.movementY;
      }
    });
    element.addEventListener("wheel", (e) => {
      this.wheel += Math.sign(e.deltaY);
      e.preventDefault();
    }, { passive: false });
    element.addEventListener("contextmenu", (e) => e.preventDefault());
    document.addEventListener("pointerlockchange", () => {
      this.locked = document.pointerLockElement === this.element;
      if (!this.locked) this.dragging = false;
    });
  }

  async lock(): Promise<void> {
    try {
      await this.element.requestPointerLock();
    } catch {
      // No pointer lock (embedded view, denied): dragging still turns the camera.
    }
  }

  held(...codes: string[]): boolean {
    return codes.some((c) => this.down.has(c));
  }

  /** True once for each key press. */
  hit(...codes: string[]): boolean {
    return codes.some((c) => this.pressed.has(c));
  }

  /** For tests and scripted input. */
  setKey(code: string, on: boolean): void {
    if (on) {
      if (!this.down.has(code)) this.pressed.add(code);
      this.down.add(code);
    } else this.down.delete(code);
  }

  endFrame(): void {
    this.pressed.clear();
    this.lookX = 0;
    this.lookY = 0;
    this.wheel = 0;
  }
}
