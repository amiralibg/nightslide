/**
 * DrivenLine — a coarse record of where the player has actually laid rubber
 * this run, kept so the tactical map overlay can show the lines they've painted.
 *
 * It deliberately does NOT read {@link TireMarks}: those stamps fade within a
 * couple of seconds (they're a visual effect, not a record), and at map scale a
 * per-wheel streak is invisible anyway. This keeps the car's centre path
 * instead, decimated hard — a handful of points per slide is all a 640px-wide
 * SVG can resolve, and it's cheap enough to run every frame of a whole session.
 *
 * Slides are stored as separate segments so the overlay draws each one as its
 * own stroke, rather than one polyline that teleports across the arena between
 * them.
 */
export class DrivenLine {
  /** Finished slides, each a flat [x, y, x, y, …] in world coordinates. */
  private readonly segments: number[][] = [];
  /** The slide in progress, or null between slides. */
  private open: number[] | null = null;
  private points = 0;

  /** Min world distance between kept points — anything finer is sub-pixel on the map. */
  private static readonly MIN_STEP = 34;
  /** Total point budget; the oldest slide is dropped once it's exceeded. */
  private static readonly MAX_POINTS = 700;

  /**
   * Feed the car's position and whether it's currently laying rubber. Call once
   * per frame with the same condition that drives the tire marks, so the overlay
   * and the ground agree about what counts as a line.
   */
  sample(x: number, y: number, laying: boolean): void {
    if (!laying) {
      this.close();
      return;
    }
    if (!this.open) {
      this.open = [x, y];
      this.segments.push(this.open);
      this.points++;
      return;
    }
    const n = this.open.length;
    if (Math.hypot(x - this.open[n - 2]!, y - this.open[n - 1]!) < DrivenLine.MIN_STEP) return;
    this.open.push(x, y);
    this.points++;
    this.trim();
  }

  /** End the current slide (drift dropped, or the run paused). */
  close(): void {
    // a one-point segment is a dot, not a line — drop it
    if (this.open && this.open.length < 4) {
      this.segments.pop();
      this.points -= this.open.length / 2;
    }
    this.open = null;
  }

  /** Every slide worth drawing, oldest first. Safe to hand straight to the shell. */
  snapshot(): number[][] {
    return this.segments.filter((s) => s.length >= 4).map((s) => [...s]);
  }

  clear(): void {
    this.segments.length = 0;
    this.open = null;
    this.points = 0;
  }

  /** Drop whole slides off the front until back inside budget. */
  private trim(): void {
    while (this.points > DrivenLine.MAX_POINTS && this.segments.length > 1) {
      const dropped = this.segments.shift()!;
      this.points -= dropped.length / 2;
    }
  }
}
