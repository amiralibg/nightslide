/**
 * Cursor — a precise crosshair dot that tracks the pointer 1:1 (no easing lag),
 * plus corner brackets that snap out around it over interactive elements
 * (anything marked `data-cursor="hover"`). Flat, sharp, race-timing style —
 * no rings, no glow, no float. Disabled on touch devices.
 */
export class Cursor {
  private readonly dot: HTMLDivElement;
  private readonly box: HTMLDivElement;

  constructor() {
    const enabled = window.matchMedia('(pointer: fine)').matches;
    this.dot = el('cursor-dot');
    this.box = el('cursor-box');
    document.body.append(this.dot, this.box);
    if (!enabled) return;

    document.body.classList.add('has-custom-cursor');
    window.addEventListener(
      'pointermove',
      (e) => {
        // 1:1 tracking — precision beats swagger for a pointer
        const t = `translate(${e.clientX}px, ${e.clientY}px)`;
        this.dot.style.transform = t;
        this.box.style.transform = t;
      },
      { passive: true },
    );
    window.addEventListener(
      'pointerover',
      (e) => {
        if ((e.target as HTMLElement)?.closest('[data-cursor="hover"]')) this.box.classList.add('cursor-box--hover');
      },
      { passive: true },
    );
    window.addEventListener(
      'pointerout',
      (e) => {
        if ((e.target as HTMLElement)?.closest('[data-cursor="hover"]')) this.box.classList.remove('cursor-box--hover');
      },
      { passive: true },
    );
    window.addEventListener('pointerdown', () => this.box.classList.add('cursor-box--down'), { passive: true });
    window.addEventListener('pointerup', () => this.box.classList.remove('cursor-box--down'), { passive: true });
  }
}

function el(cls: string): HTMLDivElement {
  const d = document.createElement('div');
  d.className = cls;
  return d;
}
