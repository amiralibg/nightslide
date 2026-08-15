/**
 * Skill-milestone unlocks. Cars and maps are gated by things you DO, not by a
 * credit grind — each unlock is a small achievement, so opening one feels
 * earned. Pure data + a label formatter; `src/progress` owns the checking.
 *
 * BALANCE NOTE — score thresholds are sized against a single {@link SCORING.runMs}
 * session (120s), not the old endless run. Reference arithmetic from
 * `config/scoring.ts`: peak raw rate is `basePointsPerSec × maxFactor²` ≈ 235/s,
 * a good player sustains roughly 60–70% of that, and the multiplier caps at ×10
 * after 14.4s of chain drift. So one well-held ~20s chain banks ≈ 30k, and a
 * strong 120s session lands 3–4 of them ≈ 100–120k.
 *
 * These are PROVISIONAL: they follow from the numbers above, not from measured
 * play. Re-check them against real 120s sessions and adjust here.
 */
export type Milestone =
  | { kind: 'score'; amount: number } // bank ≥ amount in a single run
  | { kind: 'combo'; x: number } // reach a ×x drift combo
  | { kind: 'timetrial' } // finish any Time Trial
  | { kind: 'runs'; count: number }; // complete N runs total

export function milestoneLabel(m: Milestone): string {
  switch (m.kind) {
    case 'score':
      return `Bank ${m.amount.toLocaleString('en-US')} in one run`;
    case 'combo':
      return `Hit a ×${m.x} combo`;
    case 'timetrial':
      return 'Finish a Time Trial';
    case 'runs':
      return `Complete ${m.count} runs`;
  }
}
