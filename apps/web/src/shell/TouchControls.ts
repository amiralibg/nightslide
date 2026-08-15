import type Phaser from 'phaser';
import { GAME_EVENTS, type DriveActions } from '../game';

/**
 * On-screen touch controls for mobile. Steering is TWO BIG HOLD BUTTONS
 * (◀ / ▶) — the same digital input as keyboard A/D, which the physics already
 * smooths through `steerRate`, so it ramps naturally instead of snapping. A
 * drag-slider was tried first and was hard to keep centred mid-drift; buttons
 * give the thumb a fixed home. Right side: GAS pinned under the thumb, DRIFT
 * (handbrake) above it, REV tucked left.
 *
 * Pure DOM. It talks to the game only over the bus (cmdTouchDrive /
 * cmdTouchAction) — it never reaches into the scene. Shown only on touch
 * devices and only during a live run.
 */
export class TouchControls {
  private readonly root: HTMLDivElement;
  private readonly drive: Partial<DriveActions> = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  private steerL = false;
  private steerR = false;

  constructor(parent: HTMLElement, private readonly bus: Phaser.Events.EventEmitter) {
    this.root = document.createElement('div');
    this.root.className = 'touch-controls touch-controls--hidden';
    this.root.innerHTML = `
      <div class="tc-steer">
        <button class="tc-key tc-key--l" aria-label="Steer left">◀</button>
        <button class="tc-key tc-key--r" aria-label="Steer right">▶</button>
      </div>
      <div class="tc-top-bar">
        <button class="tc-btn tc-map" aria-label="Map">MAP</button>
        <button class="tc-btn tc-pause" aria-label="Pause">II</button>
      </div>
      <div class="tc-cluster">
        <button class="tc-key tc-key--hand" aria-label="Handbrake">DRIFT</button>
        <button class="tc-key tc-key--rev" aria-label="Brake / reverse">REV</button>
        <button class="tc-key tc-key--gas" aria-label="Throttle">GAS</button>
      </div>`;
    parent.appendChild(this.root);

    this.wireSteerKey(this.root.querySelector('.tc-key--l') as HTMLElement, 'L');
    this.wireSteerKey(this.root.querySelector('.tc-key--r') as HTMLElement, 'R');
    this.wireHold(this.root.querySelector('.tc-key--gas') as HTMLElement, 'throttle', 1);
    this.wireHold(this.root.querySelector('.tc-key--rev') as HTMLElement, 'brake', 1);
    this.wireHold(this.root.querySelector('.tc-key--hand') as HTMLElement, 'handbrake', true);
    (this.root.querySelector('.tc-map') as HTMLElement).addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.bus.emit(GAME_EVENTS.cmdTouchAction, 'map');
    });
    (this.root.querySelector('.tc-pause') as HTMLElement).addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.bus.emit(GAME_EVENTS.cmdTouchAction, 'pause');
    });
  }

  /** Show only when this is a touch device. */
  static isTouch(): boolean {
    return 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  }

  /**
   * Mirror the layout (steering to the right, throttle cluster to the left).
   * Purely a CSS swap — the buttons keep their meaning, so nothing about the
   * input mapping changes.
   */
  setMirrored(mirror: boolean): void {
    this.root.classList.toggle('touch-controls--mirror', mirror);
  }

  setVisible(show: boolean): void {
    this.root.classList.toggle('touch-controls--hidden', !show);
    // lets the HUD reflow its bottom corners up, out of the thumbs' way
    document.body.classList.toggle('touch-active', show);
    if (!show) this.reset(); // drop any held input when leaving the run
  }

  private reset(): void {
    this.drive.throttle = 0;
    this.drive.brake = 0;
    this.drive.steer = 0;
    this.drive.handbrake = false;
    this.steerL = false;
    this.steerR = false;
    this.root.querySelectorAll('.tc-key--on').forEach((b) => b.classList.remove('tc-key--on'));
    this.emit();
  }

  private emit(): void {
    this.bus.emit(GAME_EVENTS.cmdTouchDrive, { ...this.drive });
  }

  /** Hold-to-steer. Both held = straight (like A+D on keyboard). */
  private wireSteerKey(btn: HTMLElement, side: 'L' | 'R'): void {
    const set = (on: boolean) => {
      if (side === 'L') this.steerL = on;
      else this.steerR = on;
      btn.classList.toggle('tc-key--on', on);
      this.drive.steer = (this.steerR ? 1 : 0) - (this.steerL ? 1 : 0);
      this.emit();
    };
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      set(true);
    });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave'] as const) {
      btn.addEventListener(ev, () => set(false));
    }
  }

  /** A button that sets `key` while held. */
  private wireHold<K extends keyof DriveActions>(btn: HTMLElement, key: K, on: DriveActions[K]): void {
    const press = (e: PointerEvent) => {
      e.preventDefault();
      this.drive[key] = on;
      btn.classList.add('tc-key--on');
      this.emit();
    };
    const release = () => {
      this.drive[key] = (typeof on === 'number' ? 0 : false) as DriveActions[K];
      btn.classList.remove('tc-key--on');
      this.emit();
    };
    btn.addEventListener('pointerdown', press);
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('pointerleave', release);
  }
}
