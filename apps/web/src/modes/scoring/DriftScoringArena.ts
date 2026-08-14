import { SCORING } from '../../config';
import type { CarEvent, CarState } from '../../core';
import { EMPTY_HUD, type GameMode, type HUDModel, type ModeContext, type ResultsModel } from '../GameMode';

/**
 * DriftScoringArena — the launch mode. Chain drifts for the highest score in a
 * fixed {@link SCORING.runMs} session, so every run gets the same budget and the
 * global board compares skill rather than how long someone sat there.
 *
 * Flow of a chain:
 *   • While the car is drifting, raw points accrue (scaled by slip × speed) and
 *     a combo MULTIPLIER climbs the longer the chain is held.
 *   • Straightening briefly keeps the chain alive for a grace window (the combo
 *     timer bar drains); re-entering a drift refills it and the chain continues.
 *   • When the grace window expires, the chain BANKS: score += pending × mult,
 *     then the multiplier resets.
 *   • Crashing or scraping a wall BREAKS the chain — pending points are lost and
 *     the multiplier resets, but everything already banked is kept.
 *   • Switchbacks, 360 spins and wall near-misses drop bonus points into the
 *     live chain (and a little juice).
 *
 * It reads only `CarState` + `CarEvent` and emits HUD/Results models + juice
 * cues — it never touches the camera, DOM or physics. That's the contract.
 */
export class DriftScoringArena implements GameMode {
  readonly id = 'scoring';
  readonly displayName = 'Drift Arena';

  private ctx!: ModeContext;

  // run state
  private score = 0;
  private best = 0;
  private multiplier = 1;
  private pending = 0; // raw, unbanked points in the live chain
  private chainActive = false;
  private chainDriftSec = 0;
  private graceMs = 0;
  private nearMissCdMs = 0;

  // session clock
  private startNow = 0;
  private elapsedMs = 0;
  private finished = false;
  /** Last whole second announced during the closing countdown (dedupes cues). */
  private lastTickSec = -1;

  // cached HUD values (getHUD takes no args, so update() computes these)
  private hudDrifting = false;
  private hudComboTimer01 = 0;
  /** Live wall-proximity 0..1, cached for the points rate and the HUD. */
  private proximity01 = 0;
  /** Peak proximity held during the current chain (drives the chain's tag). */
  private chainPeakProx = 0;

  onEnter(ctx: ModeContext): void {
    this.ctx = ctx;
    this.best = this.loadBest();
    this.reset();
  }

  onExit(): void {
    this.bankBest();
  }

  update(dt: number, car: Readonly<CarState>, ctx: ModeContext): void {
    if (this.finished) return;

    // the clock starts with the mode, not with the first move: the whole point
    // is that every session is the same length
    if (this.startNow === 0) this.startNow = ctx.now;
    this.elapsedMs = ctx.now - this.startNow;

    if (this.elapsedMs >= SCORING.runMs) {
      this.finishSession();
      return;
    }
    this.tickCountdown();

    if (this.nearMissCdMs > 0) this.nearMissCdMs -= dt * 1000;
    this.hudDrifting = car.isDrifting;

    this.proximity01 = ctx.proximity01;

    if (car.isDrifting) {
      // a chain provoked with the handbrake starts a step up — rewards flicking
      // the car in rather than leaning on throttle alone
      if (!this.chainActive) {
        this.chainDriftSec =
          ctx.sinceHandbrakeMs <= SCORING.flickWindowMs ? SCORING.multiplierStepSec : 0;
        this.chainPeakProx = 0;
      }
      this.chainActive = true;
      this.chainPeakProx = Math.max(this.chainPeakProx, this.proximity01);
      // riding a wall banks faster AND climbs the combo faster
      this.chainDriftSec += dt * (1 + this.proximity01 * SCORING.proximityStepBoost);
      this.graceMs = SCORING.graceWindowMs; // refill grace
      this.pending += this.pointsRate(car) * dt;
      this.multiplier = Math.min(
        SCORING.maxMultiplier,
        1 + Math.floor(this.chainDriftSec / SCORING.multiplierStepSec),
      );
      this.hudComboTimer01 = 1;
    } else if (this.chainActive) {
      this.graceMs -= dt * 1000;
      this.hudComboTimer01 = Math.max(0, this.graceMs / SCORING.graceWindowMs);
      if (this.graceMs <= 0) this.bank();
    } else {
      this.hudComboTimer01 = 0;
    }
  }

  onCarEvent(event: CarEvent): void {
    switch (event.type) {
      case 'switchback':
        if (this.chainActive) {
          this.pending += SCORING.switchbackBonus;
          this.ctx.emitJuice({ kind: 'scorePopup', amount: SCORING.switchbackBonus, label: 'SWITCHBACK', tone: 'bonus' });
        }
        break;
      case 'spin':
        if (this.chainActive) {
          this.pending += SCORING.spinBonus;
          this.ctx.emitJuice({ kind: 'scorePopup', amount: SCORING.spinBonus, label: '360°', tone: 'bonus' });
        }
        break;
      case 'nearMiss':
        if (this.chainActive && this.nearMissCdMs <= 0) {
          this.nearMissCdMs = SCORING.nearMissCooldownMs;
          this.pending += SCORING.nearMissBonus;
          this.ctx.emitJuice({ kind: 'scorePopup', amount: SCORING.nearMissBonus, label: 'NEAR MISS', tone: 'bonus' });
        }
        break;
      case 'crash':
      case 'wallContact':
        this.breakChain();
        break;
      default:
        break;
    }
  }

  getHUD(): HUDModel {
    if (!this.ctx) return EMPTY_HUD;
    const pendingScore = Math.round(this.pending * this.multiplier);
    const remainMs = this.remainingMs();
    const widgets: HUDModel['widgets'] = [
      { kind: 'score', label: 'SCORE', value: this.score },
      { kind: 'timer', label: 'TIME', ms: remainMs },
      { kind: 'multiplier', value: this.multiplier, timer01: this.hudComboTimer01 },
      {
        kind: 'stat',
        label: 'DRIFT',
        value: this.chainActive ? `+${formatNum(pendingScore)}` : '—',
        emphasis: this.hudDrifting,
      },
      { kind: 'stat', label: 'BEST', value: formatNum(this.best) },
    ];
    if (remainMs <= SCORING.finalCountdownSec * 1000) {
      // clamped at 1: the buzzer frame would otherwise read "0 SECONDS"
      widgets.push({ kind: 'banner', text: `${Math.max(1, Math.ceil(remainMs / 1000))} SECONDS`, tone: 'bad' });
    }
    return { widgets };
  }

  getResults(): ResultsModel {
    const isNewBest = this.score >= this.best && this.score > 0;
    const elapsedSec = Math.min(this.elapsedMs, SCORING.runMs) / 1000;
    return {
      title: 'Drift Session',
      score: this.score,
      isNewBest,
      completed: this.finished,
      stats: [
        { label: 'Score', value: formatNum(this.score), highlight: true },
        { label: 'Best', value: formatNum(this.best) },
        { label: 'Session', value: `${Math.round(SCORING.runMs / 1000)}s` },
        { label: 'Rate', value: `${formatNum(elapsedSec > 0 ? this.score / elapsedSec : 0)}/s` },
      ],
    };
  }

  isComplete(): boolean {
    return this.finished;
  }

  // ── internals ─────────────────────────────────────────────────────────────────
  /** Time left in the session (ms), floored at 0. */
  private remainingMs(): number {
    return Math.max(0, SCORING.runMs - this.elapsedMs);
  }

  /**
   * Clock ran out. The live chain is BANKED first — a session that ended
   * mid-slide would otherwise silently bin the run's best drift, which is
   * exactly the moment the player is most invested in.
   */
  private finishSession(): void {
    this.elapsedMs = SCORING.runMs;
    if (this.chainActive) this.bank();
    this.finished = true;
    this.bankBest();
    this.ctx.emitJuice({ kind: 'scorePopup', amount: 0, label: 'TIME', tone: 'big' });
    this.ctx.emitJuice({ kind: 'slowmo', scale: 0.5, ms: 420 });
  }

  /** One cue per second through the closing countdown. */
  private tickCountdown(): void {
    const remainSec = Math.ceil(this.remainingMs() / 1000);
    if (remainSec > SCORING.finalCountdownSec || remainSec === this.lastTickSec) return;
    this.lastTickSec = remainSec;
    this.ctx.emitJuice({ kind: 'scorePopup', amount: 0, label: `${remainSec}`, tone: 'bad' });
  }

  /** Raw points/second from the current slide (slip × speed × wall proximity). */
  private pointsRate(car: Readonly<CarState>): number {
    const slipF = clamp(Math.abs(car.slipAngle) / SCORING.slipRef, 0, SCORING.maxFactor);
    const speedF = clamp(car.speed / SCORING.speedRef, 0, SCORING.maxFactor);
    const proxF = 1 + this.proximity01 * SCORING.proximityRateBoost;
    return SCORING.basePointsPerSec * slipF * speedF * proxF;
  }

  /** Grace expired with the chain intact → commit the chain to the score. */
  private bank(): void {
    const amount = Math.round(this.pending * this.multiplier);
    if (amount > 0) {
      this.score += amount;
      const big = amount >= SCORING.bigBankThreshold;
      const label = this.chainPeakProx > 0.55 ? 'WALL RIDE' : 'BANKED';
      this.ctx.emitJuice({ kind: 'scorePopup', amount, label, tone: big ? 'big' : 'normal' });
      if (big) {
        this.ctx.emitJuice({ kind: 'slowmo', scale: SCORING.slowmoScale, ms: SCORING.slowmoMs });
        this.ctx.emitJuice({ kind: 'shake', intensity: 0.012 });
      }
      this.bankBest();
    }
    this.endChain();
  }

  /** Crash/scrape → lose the live chain (banked total is untouched). */
  private breakChain(): void {
    if (this.chainActive && this.pending > 0) {
      this.ctx.emitJuice({ kind: 'scorePopup', amount: 0, label: 'CHAIN LOST', tone: 'bad' });
    }
    this.endChain();
  }

  private endChain(): void {
    this.pending = 0;
    this.multiplier = 1;
    this.chainActive = false;
    this.chainDriftSec = 0;
    this.chainPeakProx = 0;
    this.graceMs = 0;
    this.hudComboTimer01 = 0;
  }

  private reset(): void {
    this.score = 0;
    this.startNow = 0; // re-stamped from ctx.now on the next update
    this.elapsedMs = 0;
    this.finished = false;
    this.lastTickSec = -1;
    this.endChain();
  }

  private bankBest(): void {
    if (this.score > this.best) {
      this.best = this.score;
      this.saveBest(this.best);
    }
  }

  private loadBest(): number {
    try {
      return Number(localStorage.getItem(SCORING.bestStorageKey)) || 0;
    } catch {
      return 0;
    }
  }

  private saveBest(value: number): void {
    try {
      localStorage.setItem(SCORING.bestStorageKey, String(value));
    } catch {
      /* storage unavailable — best stays in-memory for the session */
    }
  }
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}
function formatNum(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}
