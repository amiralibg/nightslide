/**
 * Skill-milestone unlocks. Cars and maps are gated by things you DO, not by a
 * credit grind — each unlock is a small achievement, so opening one feels
 * earned. Pure data + a label formatter; `src/progress` owns the checking.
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
