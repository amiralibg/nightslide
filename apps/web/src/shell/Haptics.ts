import type { CarEvent } from '../game';

/**
 * Haptics — physical feedback for the events the game already announces. It
 * listens to nothing itself: {@link ShellApp} hands it each CarEvent off the
 * bus, so no core or scene change was needed to add rumble.
 *
 * Two independent outputs, both optional:
 *  - `navigator.vibrate` (Android Chrome; iOS Safari has no API and simply
 *    doesn't exist, so every call here is feature-detected),
 *  - `gamepad.vibrationActuator` for a connected pad. The pad is looked up per
 *    pulse rather than cached, because a controller can be plugged in, unplugged
 *    or go to sleep at any moment and a stale reference just fails silently.
 *
 * Everything degrades to a no-op. Nothing here can throw into the game loop.
 */
export class Haptics {
  private enabled = true;
  /** Rumble is bursty by nature — don't let a chain of events stack up. */
  private nextAllowedAt = 0;

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.stop();
  }

  /**
   * Translate a car event into a pulse. Only impacts and the moment a drift
   * catches are worth feeling; scoring events are the HUD's job, and rumbling
   * on every near miss would turn the whole run into one long buzz.
   */
  onCarEvent(e: CarEvent): void {
    switch (e.type) {
      case 'crash':
        // hard hit: scale with how hard, capped so a big one doesn't overrun
        this.pulse(Math.min(1, 0.45 + e.impactSpeed / 900), 130);
        break;
      case 'wallContact':
        this.pulse(0.28, 55);
        break;
      case 'driftStart':
        this.pulse(0.2, 40);
        break;
      default:
        break;
    }
  }

  /** Stop anything currently playing (leaving a run, or turning haptics off). */
  stop(): void {
    try {
      navigator.vibrate?.(0);
      for (const pad of navigator.getGamepads?.() ?? []) {
        void pad?.vibrationActuator?.reset?.();
      }
    } catch {
      /* no haptics on this device — nothing to stop */
    }
  }

  /** One pulse at `strength` (0..1) for `ms`, on whatever hardware answers. */
  private pulse(strength: number, ms: number): void {
    if (!this.enabled) return;
    const now = performance.now();
    if (now < this.nextAllowedAt) return;
    this.nextAllowedAt = now + ms + 40;
    try {
      // phone: duration only, so fold strength into how long it buzzes
      navigator.vibrate?.(Math.round(ms * (0.5 + 0.5 * strength)));
      for (const pad of navigator.getGamepads?.() ?? []) {
        void pad?.vibrationActuator?.playEffect?.('dual-rumble', {
          duration: ms,
          strongMagnitude: strength,
          weakMagnitude: strength * 0.6,
        });
      }
    } catch {
      /* unsupported or blocked (no user gesture yet) — silently skip */
    }
  }
}
