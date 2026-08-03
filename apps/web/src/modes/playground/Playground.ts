import type { CarEvent, CarState } from '../../core';
import { EMPTY_HUD, type GameMode, type HUDModel, type ModeContext, type ResultsModel } from '../GameMode';

/**
 * Playground — pure practice. No score, no timer, no fail state: just the car
 * on an open lot with live drift telemetry (angle, time sliding, longest
 * chain) so the player can learn the slide before taking on the obstacle maps.
 * Never completes on its own; the run ends from the pause menu.
 */
export class Playground implements GameMode {
  readonly id = 'playground';
  readonly displayName = 'Playground';

  private runMs = 0;
  private driftMs = 0; // total time spent sliding
  private longestDriftMs = 0;
  private topSpeed = 0;

  private drifting = false;
  private slipDeg = 0;

  onEnter(_ctx: ModeContext): void {
    this.runMs = 0;
    this.driftMs = 0;
    this.longestDriftMs = 0;
    this.topSpeed = 0;
    this.drifting = false;
    this.slipDeg = 0;
  }

  onExit(): void {
    // nothing to tear down
  }

  update(dt: number, car: Readonly<CarState>): void {
    this.runMs += dt * 1000;
    this.drifting = car.isDrifting;
    this.slipDeg = Math.abs(car.slipAngleDeg);
    if (car.isDrifting) this.driftMs += dt * 1000;
    if (car.speed > this.topSpeed) this.topSpeed = car.speed;
  }

  onCarEvent(event: CarEvent): void {
    if (event.type === 'driftEnd' && event.durationMs > this.longestDriftMs) {
      this.longestDriftMs = event.durationMs;
    }
  }

  getHUD(): HUDModel {
    if (this.runMs === 0) return EMPTY_HUD;
    return {
      widgets: [
        { kind: 'banner', text: this.drifting ? 'DRIFTING' : 'PLAYGROUND', tone: this.drifting ? 'good' : 'neutral' },
        { kind: 'stat', label: 'ANGLE', value: `${Math.round(this.slipDeg)}°`, emphasis: this.drifting },
        { kind: 'stat', label: 'SLIDING', value: formatClock(this.driftMs) },
        { kind: 'stat', label: 'BEST CHAIN', value: formatClock(this.longestDriftMs) },
      ],
    };
  }

  getResults(): ResultsModel {
    return {
      title: 'Playground',
      headline: formatClock(this.driftMs),
      stats: [
        { label: 'Time sliding', value: formatClock(this.driftMs), highlight: true },
        { label: 'Longest chain', value: formatClock(this.longestDriftMs) },
        // px/s → km/h, same faux scale as the speedometer
        { label: 'Top speed', value: `${Math.round(this.topSpeed * 0.33)} km/h` },
        { label: 'Session length', value: formatClock(this.runMs) },
      ],
    };
  }

  isComplete(): boolean {
    return false; // free practice; ends via pause → end run
  }
}

function formatClock(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
