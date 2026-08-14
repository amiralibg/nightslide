/**
 * Playground practice objectives — light, pressure-free skill targets that bridge
 * the driver briefing tutorial to the real competitive modes.
 *
 * Each objective carries the NUMBER it is checked against, not just prose: the
 * mode reads `threshold` and the HUD label is derived from the same value, so a
 * tuning change here can't leave the text promising 2.5s while the code waits
 * for 3. `kind` says which running measurement the threshold applies to.
 */

/** Which measurement an objective's {@link PlaygroundObjective.threshold} tests. */
export type PlaygroundObjectiveKind =
  /** Length (ms) of one unbroken slide. */
  | 'driftMs'
  /** Peak slip angle (deg) reached while sliding. */
  | 'angleDeg'
  /** Speed (km/h) anywhere on the lot. */
  | 'speedKmh'
  /** Direction flips linked without dropping the slide. */
  | 'switchbacks';

export interface PlaygroundObjective {
  id: string;
  title: string;
  desc: string;
  kind: PlaygroundObjectiveKind;
  /** The value that must be reached (units per {@link kind}). */
  threshold: number;
}

export const PLAYGROUND_OBJECTIVES: PlaygroundObjective[] = [
  { id: 'first_slide', title: 'First Slide', desc: 'Break traction and initiate a drift', kind: 'driftMs', threshold: 0 },
  { id: 'hold_2s', title: 'Hold the Line', desc: 'Maintain a continuous slide', kind: 'driftMs', threshold: 2500 },
  { id: 'hold_5s', title: 'Drift Master', desc: 'Hold a single continuous drift', kind: 'driftMs', threshold: 5000 },
  { id: 'deep_angle', title: 'Deep Angle', desc: 'Reach a deep slip angle while sliding', kind: 'angleDeg', threshold: 55 },
  { id: 'switchback', title: 'Switchback', desc: 'Flip drift direction in one transition', kind: 'switchbacks', threshold: 1 },
  { id: 'speed_120', title: 'Top Velocity', desc: 'Wind it out on the open lot', kind: 'speedKmh', threshold: 120 },
  { id: 'chain_3', title: 'Chained Rhythm', desc: 'Link switchbacks without breaking drift', kind: 'switchbacks', threshold: 3 },
];

/** Short "what to do" label for the HUD, derived from the threshold itself. */
export function objectiveTarget(o: PlaygroundObjective): string {
  switch (o.kind) {
    case 'driftMs':
      return o.threshold <= 0 ? 'Any drift' : `${(o.threshold / 1000).toFixed(1)}s drift`;
    case 'angleDeg':
      return `${o.threshold}° angle`;
    case 'speedKmh':
      return `${o.threshold} km/h`;
    case 'switchbacks':
      return o.threshold === 1 ? '1 switchback' : `${o.threshold} links`;
  }
}
