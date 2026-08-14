import { PLAYGROUND_OBJECTIVES, objectiveTarget, speedKmh, type PlaygroundObjective } from '../../config';
import type { CarEvent, CarState } from '../../core';
import { progress } from '../../progress';
import { EMPTY_HUD, type GameMode, type HUDModel, type ModeContext, type ResultsModel } from '../GameMode';

/**
 * Playground — pure practice. No score, no timer, no fail state: just the car
 * on an open lot with live drift telemetry and structured practice objectives
 * (hold a 3s drift, deep angle, switchbacks…) so the player can build skill
 * before taking on the obstacle courses. Never completes on its own; the run
 * ends from the pause menu.
 */
export class Playground implements GameMode {
  readonly id = 'playground';
  readonly displayName = 'Playground';

  private ctx!: ModeContext;
  private runMs = 0;
  private driftMs = 0; // total time spent sliding
  private longestDriftMs = 0;
  private currentDriftMs = 0;
  private currentSwitchbacks = 0;
  private maxAngleDeg = 0;
  private topSpeed = 0;

  private drifting = false;
  private slipDeg = 0;

  private recentCompletion: { title: string; timerMs: number } | null = null;

  onEnter(ctx: ModeContext): void {
    this.ctx = ctx;
    this.runMs = 0;
    this.driftMs = 0;
    this.longestDriftMs = 0;
    this.currentDriftMs = 0;
    this.currentSwitchbacks = 0;
    this.maxAngleDeg = 0;
    this.topSpeed = 0;
    this.drifting = false;
    this.slipDeg = 0;
    this.recentCompletion = null;
  }

  onExit(): void {
    // nothing to tear down
  }

  update(dt: number, car: Readonly<CarState>, ctx: ModeContext): void {
    this.ctx = ctx;
    this.runMs += dt * 1000;
    this.drifting = car.isDrifting;
    this.slipDeg = Math.abs(car.slipAngleDeg);

    if (car.isDrifting) {
      this.currentDriftMs += dt * 1000;
      this.driftMs += dt * 1000;
      if (this.currentDriftMs > this.longestDriftMs) {
        this.longestDriftMs = this.currentDriftMs;
      }
      if (this.slipDeg > this.maxAngleDeg) {
        this.maxAngleDeg = this.slipDeg;
      }
      this.checkReached('driftMs', this.currentDriftMs);
      this.checkReached('angleDeg', this.slipDeg);
    } else {
      this.currentDriftMs = 0;
      this.currentSwitchbacks = 0;
    }

    if (car.speed > this.topSpeed) this.topSpeed = car.speed;
    this.checkReached('speedKmh', speedKmh(car.speed));

    if (this.recentCompletion) {
      this.recentCompletion.timerMs -= dt * 1000;
      if (this.recentCompletion.timerMs <= 0) {
        this.recentCompletion = null;
      }
    }
  }

  onCarEvent(event: CarEvent): void {
    if (event.type === 'switchback') {
      // a flip only LINKS if the slide never dropped; an isolated one still
      // counts as the single-switchback goal
      if (this.drifting) this.currentSwitchbacks += 1;
      this.checkReached('switchbacks', Math.max(1, this.currentSwitchbacks));
    } else if (event.type === 'driftEnd') {
      if (event.durationMs > this.longestDriftMs) {
        this.longestDriftMs = event.durationMs;
      }
      this.currentDriftMs = 0;
      this.currentSwitchbacks = 0;
    }
  }

  /**
   * Clear every not-yet-done objective of `kind` whose threshold `value` has
   * reached. Driven entirely by the config list, so adding a goal is a one-line
   * data change — the mode only has to feed each measurement in once.
   */
  private checkReached(kind: PlaygroundObjective['kind'], value: number): void {
    for (const o of PLAYGROUND_OBJECTIVES) {
      if (o.kind !== kind || value < o.threshold) continue;
      if (!progress.markPlaygroundObjectiveDone(o.id)) continue;
      this.announce(o);
    }
  }

  private announce(obj: PlaygroundObjective): void {
    this.recentCompletion = { title: obj.title, timerMs: 3500 };
    this.ctx?.emitJuice({
      kind: 'scorePopup',
      amount: 500,
      label: `GOAL: ${obj.title.toUpperCase()}`,
      tone: 'bonus',
    });
    this.ctx?.emitJuice({ kind: 'shake', intensity: 0.25 });
  }

  private getNextObjective(): PlaygroundObjective | undefined {
    return PLAYGROUND_OBJECTIVES.find((o) => !progress.isPlaygroundObjectiveDone(o.id));
  }

  getHUD(): HUDModel {
    if (this.runMs === 0) return EMPTY_HUD;

    const { done, total } = progress.getPlaygroundProgress();
    const nextObj = this.getNextObjective();

    let bannerText = 'PLAYGROUND';
    let bannerTone: 'good' | 'bad' | 'neutral' = 'neutral';

    if (this.recentCompletion) {
      bannerText = `GOAL CLEAR: ${this.recentCompletion.title.toUpperCase()}`;
      bannerTone = 'good';
    } else if (this.drifting) {
      bannerText = 'DRIFTING';
      bannerTone = 'good';
    } else if (nextObj) {
      bannerText = `GOAL: ${nextObj.title.toUpperCase()} (${objectiveTarget(nextObj)})`;
    } else if (done === total) {
      bannerText = 'ALL GOALS COMPLETE';
      bannerTone = 'good';
    }

    return {
      widgets: [
        { kind: 'banner', text: bannerText, tone: bannerTone },
        { kind: 'stat', label: 'GOALS', value: `${done}/${total}`, emphasis: done === total },
        { kind: 'stat', label: 'ANGLE', value: `${Math.round(this.slipDeg)}°`, emphasis: this.drifting },
        { kind: 'stat', label: 'SLIDING', value: formatClock(this.driftMs) },
        { kind: 'stat', label: 'BEST CHAIN', value: formatClock(this.longestDriftMs) },
      ],
    };
  }

  getResults(): ResultsModel {
    const { done, total } = progress.getPlaygroundProgress();
    return {
      title: 'Playground Practice',
      headline: `${done}/${total} Goals`,
      stats: [
        { label: 'Goals completed', value: `${done} / ${total}`, highlight: true },
        { label: 'Time sliding', value: formatClock(this.driftMs) },
        { label: 'Longest chain', value: formatClock(this.longestDriftMs) },
        { label: 'Max drift angle', value: `${Math.round(this.maxAngleDeg)}°` },
        { label: 'Top speed', value: `${Math.round(speedKmh(this.topSpeed))} km/h` },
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

