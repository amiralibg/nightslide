import gsap from 'gsap';
import type { JuiceCue } from '../game';

type PopupCue = Extract<JuiceCue, { kind: 'scorePopup' }>;

/**
 * ScorePopups — floating "+1,234 / BANKED / NEAR MISS" pops driven by the active
 * mode's juice cues. Pure presentation; it just listens and animates with GSAP.
 *
 * Two rules keep it stable when a long chain dumps several cues in the same
 * frame (BANKED + SWITCHBACK + 360 + NEAR MISS):
 *
 *  1. **Slot layout and pop motion live on different elements.** The outer node
 *     owns only its slot offset in the stack; the inner node owns the
 *     entrance/hold/exit. Retiring a pop re-slots the survivors without ever
 *     touching the transform their own timeline is animating — the old flexbox
 *     column reflowed on every removal, which is what made pops teleport.
 *  2. **Every pop is absolutely positioned and capped.** Nothing is in normal
 *     flow, so a removal costs no layout, and at most {@link MAX_POPS} are alive
 *     at once (the oldest is retired early to make room).
 *
 * Presentation scales with the MAGNITUDE of the number, not just its tone, so a
 * +200 and a +80,000 don't read identically.
 */

/** Live pops beyond this retire early, oldest first. */
const MAX_POPS = 5;
/** Vertical pitch between stacked pops (px). */
const SLOT_H = 38;
/** Amount that reads as "full magnitude" for scaling purposes. */
const MAG_REF = 100_000;

interface Pop {
  el: HTMLElement;
  timeline: gsap.core.Timeline;
  slotTween?: gsap.core.Tween;
}

export class ScorePopups {
  private readonly layer: HTMLDivElement;
  /** Newest first — index 0 sits at the anchor, later entries stack away from it. */
  private readonly live: Pop[] = [];
  private relayoutQueued = false;

  constructor(root: HTMLElement) {
    this.layer = document.createElement('div');
    this.layer.className = 'score-pops';
    root.appendChild(this.layer);
  }

  show(cue: PopupCue): void {
    const tone = cue.tone ?? 'normal';
    const amount = Math.max(0, cue.amount);
    // 0..1 magnitude on a log curve — the interesting range is 100 → 100k
    const mag = amount > 0 ? clamp01(Math.log10(1 + amount) / Math.log10(1 + MAG_REF)) : 0;
    const big = tone === 'big';

    // the heaviest banks get a slam treatment so they punch above the stack
    const slam = big || mag > 0.75;
    const el = document.createElement('div');
    el.className = `score-pop score-pop--${tone}${slam ? ' score-pop--slam' : ''}`;
    const inner = document.createElement('div');
    inner.className = 'score-pop__inner';
    const amtText = amount > 0 ? `+${amount.toLocaleString('en-US')}` : '';
    inner.innerHTML = cue.label
      ? `<span class="score-pop__label">${cue.label}</span>${amtText ? `<span class="score-pop__amt">${amtText}</span>` : ''}`
      : `<span class="score-pop__amt">${amtText}</span>`;
    el.appendChild(inner);

    // magnitude drives how much room the pop takes and how long it lingers
    const scale = 1 + mag * 0.35 + (big ? 0.12 : 0);
    const hold = 0.42 + mag * 0.5 + (big ? 0.22 : 0);
    const drift = 34 + mag * 34 + (big ? 16 : 0);
    inner.style.setProperty('--pop-scale', scale.toFixed(3));

    this.layer.appendChild(el);

    const timeline = gsap.timeline({ onComplete: () => this.retire(el) });
    timeline
      .fromTo(
        inner,
        { y: 12, opacity: 0, scale: scale * (big ? 0.62 : 0.82) },
        { y: 0, opacity: 1, scale, duration: big ? 0.28 : 0.2, ease: 'back.out(2.4)' },
      )
      .to(inner, { y: -drift, opacity: 0, duration: 0.55, ease: 'power2.in' }, `+=${hold}`);

    this.live.unshift({ el, timeline });
    while (this.live.length > MAX_POPS) this.retireOldest();
    this.relayout();
  }

  /** Drop every live pop instantly (run start / restart). */
  clear(): void {
    for (const pop of this.live) {
      pop.timeline.kill();
      pop.slotTween?.kill();
      pop.el.remove();
    }
    this.live.length = 0;
  }

  // ── internals ───────────────────────────────────────────────────────────────
  /** Fade the oldest pop out early to make room under the cap. */
  private retireOldest(): void {
    const pop = this.live[this.live.length - 1];
    if (!pop) return;
    pop.timeline.kill();
    gsap.to(pop.el, { opacity: 0, duration: 0.14, ease: 'power1.in', onComplete: () => this.retire(pop.el) });
    this.live.pop();
    // it is out of the stack immediately so survivors re-slot without waiting
    this.relayout();
  }

  private retire(el: HTMLElement): void {
    const i = this.live.findIndex((p) => p.el === el);
    if (i >= 0) {
      this.live[i].slotTween?.kill();
      this.live.splice(i, 1);
      this.relayout();
    }
    el.remove();
  }

  /**
   * Slide each live pop to its slot. Runs on the OUTER node only, so it never
   * collides with the entrance/exit timeline animating the inner node.
   *
   * Coalesced to once per frame: a chain fires several cues in a single turn,
   * and re-tweening per cue restarted the ease three times and snapped the
   * survivors. `power2.inOut` matters too — an `out` ease front-loads the
   * movement, which reads as a jump when a pop shifts several slots at once.
   */
  private relayout(): void {
    if (this.relayoutQueued) return;
    this.relayoutQueued = true;
    requestAnimationFrame(() => {
      this.relayoutQueued = false;
      // desktop stacks upward from a bottom anchor; touch stacks down from the top
      const dir = document.body.classList.contains('touch-active') ? 1 : -1;
      this.live.forEach((pop, i) => {
        const y = dir * i * SLOT_H;
        const from = (gsap.getProperty(pop.el, 'y') as number) ?? 0;
        const dist = Math.abs(y - from);
        if (dist < 0.5) return;
        pop.slotTween?.kill();
        pop.slotTween = gsap.to(pop.el, {
          y,
          duration: clamp(0.2 + (dist / SLOT_H) * 0.05, 0.2, 0.42),
          ease: 'power2.inOut',
          overwrite: 'auto',
        });
      });
    });
  }
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}
