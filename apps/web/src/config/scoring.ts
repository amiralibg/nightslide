/**
 * ScoringConfig — every number the Drift Scoring Arena uses. Like physics, the
 * scoring rules are data so balance is reproducible and tunable in one place.
 *
 * Drift detection itself lives in PhysicsConfig (driftSlipThreshold /
 * driftSpeedThreshold) — the scoring mode reads `CarState.isDrifting`.
 */
export interface ScoringConfig {
  /** Base score per second at reference slip × speed (before the multiplier). */
  basePointsPerSec: number;
  /** Slip angle (rad) that counts as a "full" slip factor. */
  slipRef: number;
  /** Speed (px/s) that counts as a "full" speed factor. */
  speedRef: number;
  /** Slip/speed factors are clamped here (allow a little overdrive past 1). */
  maxFactor: number;

  /** Cumulative active-drift seconds needed to climb one multiplier step. */
  multiplierStepSec: number;
  /** Multiplier ceiling. */
  maxMultiplier: number;
  /** Straighten grace (ms) before an unbroken chain banks. */
  graceWindowMs: number;

  // bonuses (raw points added into the current chain)
  switchbackBonus: number;
  spinBonus: number;
  nearMissBonus: number;

  // proximity ("wall riding")
  /**
   * Gap (px) at which proximity starts to count. Wider than the near-miss band:
   * this is the continuous ramp that rewards threading a slide along a wall,
   * where `nearMissBand` is the punctual "that was close" window.
   */
  proximityBand: number;
  /** Extra fraction of the points rate at full proximity (0.6 = +60%). */
  proximityRateBoost: number;
  /**
   * Fraction of a multiplier step earned per second at full proximity. Riding a
   * wall climbs the combo faster than an open-arena slide of the same length.
   */
  proximityStepBoost: number;

  /**
   * A chain started within this long (ms) of a handbrake pull counts as a
   * FLICK entry and opens one multiplier step ahead. The handbrake was bound
   * but unrewarded; this makes provoking the slide a technique worth learning.
   */
  flickWindowMs: number;

  // near-miss detection
  /** Gap window (px, beyond the car radius) that counts as a near miss. */
  nearMissBand: number;
  /** Minimum speed (px/s) for a near miss to register. */
  nearMissSpeed: number;
  /** Debounce between near-miss awards (ms). */
  nearMissCooldownMs: number;

  // juice
  /** Banked amount that triggers the slow-mo / big-pop juice. */
  bigBankThreshold: number;
  slowmoScale: number;
  slowmoMs: number;

  // session
  /**
   * Length of a Drift Arena session (ms). The mode used to be endless and ended
   * only when the player quit from the pause menu, which made the global board
   * rank TIME INVESTED rather than skill. A fixed session gives every run the
   * same budget, so scores are comparable and a run is repeatable.
   */
  runMs: number;
  /** Seconds of run time that count as the closing countdown (banner + ticks). */
  finalCountdownSec: number;

  /** localStorage key for the session/persistent best. */
  bestStorageKey: string;
}

export const SCORING: ScoringConfig = {
  basePointsPerSec: 120,
  slipRef: 0.7,
  speedRef: 420,
  maxFactor: 1.4,

  multiplierStepSec: 1.6,
  maxMultiplier: 10,
  graceWindowMs: 900,

  switchbackBonus: 250,
  spinBonus: 600,
  nearMissBonus: 180,

  proximityBand: 120,
  proximityRateBoost: 0.6,
  proximityStepBoost: 0.35,
  flickWindowMs: 400,

  nearMissBand: 34,
  nearMissSpeed: 160,
  nearMissCooldownMs: 320,

  bigBankThreshold: 3000,
  slowmoScale: 0.45,
  slowmoMs: 320,

  runMs: 120_000,
  finalCountdownSec: 10,

  bestStorageKey: 'nightslide:best',
};
