import gsap from 'gsap';
import type { HUDModel, HUDWidget, TelemetryPayload } from '../game';

/**
 * Hud — renders whatever the ACTIVE MODE describes via its HUDModel, PLUS a
 * persistent driving-instrument cluster (speedometer + drift gauge) fed by
 * per-frame telemetry that's independent of the mode. It knows nothing about
 * scoring, time trials, etc.; it just routes each widget to a screen ZONE by its
 * `kind`:
 *   - score / timer / stat → bottom-left instrument panel (the primary readout)
 *   - multiplier           → top-right combo chip
 *   - gauge                → top-right gauge slot (e.g. Survival energy)
 *   - banner               → top-center pill
 *
 * To stay at 60fps it rebuilds the DOM skeleton only when the widget *structure*
 * changes, then writes fresh values into cached nodes each frame. GSAP adds the
 * polish (score roll, multiplier punch). The speedometer is plain CSS/SVG driven
 * by a stroke-dasharray, so it's cheap to update every frame.
 */
export class Hud {
  private readonly root: HTMLDivElement;
  private readonly bannerEl: HTMLDivElement;
  private readonly primaryEl: HTMLDivElement; // bottom-left instrument cluster
  private readonly cornerEl: HTMLDivElement; // top-right combo / gauges

  // speedometer
  private readonly speedoEl: HTMLDivElement;
  private readonly speedoFill: SVGPathElement;
  private readonly speedoNum: HTMLElement;

  private signature = '';
  private valueNodes: Array<HTMLElement | null> = [];
  private extraNodes: Array<HTMLElement | null> = []; // e.g. combo timer fills

  // animation state. The roll/punch tweens are RETAINED so a new one can kill
  // its predecessor — two live tweens writing the same node (a bank landing
  // mid-roll, which is exactly what a long chain does) made the number fight
  // itself and count backwards.
  private readonly scoreObj = { val: 0 };
  private scoreTarget = -1;
  private rollTween?: gsap.core.Tween;
  private rollPunch?: gsap.core.Tween;
  private multPunch?: gsap.core.Tween;
  private slamTimer?: number;
  private lastMult = 1;
  private lastSpeedKmh = -1;

  constructor(root: HTMLElement) {
    const hud = document.createElement('div');
    hud.className = 'hud hud--hidden';
    hud.innerHTML = `
      <div class="hud__brand">NIGHT<b>SLIDE</b></div>
      <div class="hud__banner"></div>
      <div class="hud__corner"></div>
      <div class="hud__primary"></div>
      <div class="hud__speedo">
        <svg class="speedo__svg" viewBox="0 0 120 80" aria-hidden="true">
          <path class="speedo__track" d="M12 66 A48 48 0 0 1 108 66" pathLength="100" />
          <path class="speedo__fill" d="M12 66 A48 48 0 0 1 108 66" pathLength="100" />
        </svg>
        <div class="speedo__readout">
          <span class="speedo__num">0</span>
          <span class="speedo__unit">km/h</span>
        </div>
        <div class="speedo__drift">DRIFT</div>
      </div>
    `;
    root.appendChild(hud);
    this.root = hud;
    this.bannerEl = hud.querySelector('.hud__banner') as HTMLDivElement;
    this.primaryEl = hud.querySelector('.hud__primary') as HTMLDivElement;
    this.cornerEl = hud.querySelector('.hud__corner') as HTMLDivElement;
    this.speedoEl = hud.querySelector('.hud__speedo') as HTMLDivElement;
    this.speedoFill = hud.querySelector('.speedo__fill') as unknown as SVGPathElement;
    this.speedoNum = hud.querySelector('.speedo__num') as HTMLElement;
  }

  /** Show/hide the whole HUD (in-run only). */
  setVisible(visible: boolean): void {
    this.root.classList.toggle('hud--hidden', !visible);
  }

  render(model: HUDModel): void {
    const widgets = model.widgets;
    const sig = widgets.map((w) => w.kind + ('label' in w ? `:${w.label}` : '')).join('|');
    if (sig !== this.signature) {
      this.rebuild(widgets);
      this.signature = sig;
    }
    this.update(widgets);
  }

  /** Update the persistent speedometer + drift gauge (every frame, any mode). */
  renderTelemetry(t: TelemetryPayload): void {
    this.speedoFill.style.strokeDasharray = `${clamp01(t.speed01) * 100} 100`;
    if (t.speedKmh !== this.lastSpeedKmh) {
      this.speedoNum.textContent = String(t.speedKmh);
      this.lastSpeedKmh = t.speedKmh;
    }
    this.speedoEl.classList.toggle('hud__speedo--drift', t.drifting);
    this.speedoEl.style.setProperty('--slip', clamp01(t.slip01).toFixed(2));
    // wall proximity reads as heat on the instrument: scoring pays more the
    // closer the slide runs to something solid
    this.speedoEl.style.setProperty('--prox', clamp01(t.proximity01).toFixed(2));
    this.speedoEl.classList.toggle('hud__speedo--close', t.drifting && t.proximity01 > 0.55);
  }

  /** Build the DOM skeleton + cache the value/extra nodes per widget index. */
  private rebuild(widgets: HUDWidget[]): void {
    this.primaryEl.innerHTML = '';
    this.cornerEl.innerHTML = '';
    this.bannerEl.textContent = '';
    this.bannerEl.className = 'hud__banner';
    this.valueNodes = [];
    this.extraNodes = [];
    // The score node is memoised against `scoreTarget`, so a rebuild would leave
    // the fresh (empty) node blank until the total next CHANGED — which is
    // exactly what happened when a mode adds a widget mid-run (e.g. the closing
    // countdown banner). Drop the memo so the next update repaints it.
    this.scoreTarget = -1;
    this.rollTween?.kill();

    for (const w of widgets) {
      switch (w.kind) {
        case 'banner':
          this.valueNodes.push(this.bannerEl);
          this.extraNodes.push(null);
          break;

        case 'multiplier': {
          const chip = document.createElement('div');
          chip.className = 'hud-combo';
          const label = el('div', 'hud-combo__label', 'Combo');
          const value = el('div', 'hud-combo__value');
          const bar = document.createElement('div');
          bar.className = 'hud-combo__bar';
          const fill = el('div', 'hud-combo__fill');
          bar.appendChild(fill);
          chip.append(label, value, bar);
          this.cornerEl.appendChild(chip);
          this.valueNodes.push(value);
          this.extraNodes.push(fill);
          break;
        }

        case 'gauge': {
          const wrap = document.createElement('div');
          wrap.className = 'hud-gauge-wrap';
          const label = el('div', 'hud-stat__label', w.label);
          const bar = document.createElement('div');
          bar.className = 'hud-gauge';
          const fill = el('div', 'hud-gauge__fill');
          bar.appendChild(fill);
          wrap.append(label, bar);
          this.cornerEl.appendChild(wrap);
          this.valueNodes.push(fill);
          this.extraNodes.push(null);
          break;
        }

        default: {
          // score / timer / stat → the bottom-left instrument cluster
          const stat = document.createElement('div');
          stat.className = w.kind === 'score' ? 'hud-stat hud-stat--primary' : 'hud-stat';
          const label = el('div', 'hud-stat__label', labelFor(w));
          const value = el('div', 'hud-stat__value');
          stat.append(label, value);
          this.primaryEl.appendChild(stat);
          this.valueNodes.push(value);
          this.extraNodes.push(null);
        }
      }
    }
  }

  /** Write fresh values into the cached nodes (cheap, runs every frame). */
  private update(widgets: HUDWidget[]): void {
    widgets.forEach((w, i) => {
      const node = this.valueNodes[i];
      if (!node) return;
      switch (w.kind) {
        case 'score':
          this.rollScore(node, w.value);
          break;
        case 'multiplier': {
          node.textContent = Number.isInteger(w.value) ? `×${w.value}` : `×${w.value.toFixed(1)}`;
          this.punchMult(node, w.value);
          const fill = this.extraNodes[i];
          if (fill) fill.style.transform = `scaleX(${clamp01(w.timer01)})`;
          break;
        }
        case 'stat': {
          node.textContent = w.value;
          node.parentElement?.classList.toggle('hud-stat--emphasis', !!w.emphasis);
          break;
        }
        case 'timer':
          node.textContent = formatTime(w.ms);
          break;
        case 'gauge':
          node.style.transform = `scaleX(${clamp01(w.value01)})`;
          node.classList.toggle('hud-gauge__fill--bad', w.tone === 'bad');
          break;
        case 'banner':
          node.textContent = w.text;
          node.className = `hud__banner hud__banner--${w.tone ?? 'neutral'}`;
          break;
      }
    });
  }

  /**
   * Roll the score toward its new value. Fires only when the total actually
   * changes (banks are chunky), and the roll length scales with the SIZE of the
   * bank — a +200 and a +80,000 shouldn't take the same 0.5s.
   *
   * Any in-flight roll is killed first and the new one starts from what's
   * currently on screen, so a bank landing mid-roll reads as one continuous
   * count-up instead of two tweens fighting over the same node.
   */
  private rollScore(node: HTMLElement, target: number): void {
    if (target === this.scoreTarget) return;
    const delta = Math.abs(target - this.scoreObj.val);
    this.scoreTarget = target;

    this.rollTween?.kill();
    this.rollTween = gsap.to(this.scoreObj, {
      val: target,
      duration: clamp(0.35 + Math.log10(1 + delta) * 0.16, 0.35, 1.1),
      ease: 'power3.out',
      onUpdate: () => {
        node.textContent = formatNum(this.scoreObj.val);
      },
    });

    // heft scales with the bank too, and the biggest ones slam the plate
    const heft = clamp(delta / SLAM_DELTA, 0, 1);
    this.rollPunch?.kill();
    this.rollPunch = gsap.fromTo(
      node,
      { scale: 1 + 0.1 + heft * 0.22 },
      { scale: 1, duration: 0.35 + heft * 0.25, ease: 'back.out(2.4)' },
    );

    const stat = node.parentElement;
    if (stat && delta >= SLAM_DELTA) {
      if (this.slamTimer !== undefined) clearTimeout(this.slamTimer);
      stat.classList.remove('hud-stat--slam');
      void stat.offsetWidth; // restart the animation on a back-to-back slam
      stat.classList.add('hud-stat--slam');
      this.slamTimer = window.setTimeout(() => {
        stat.classList.remove('hud-stat--slam');
        this.slamTimer = undefined;
      }, 620);
    }
  }

  /** Punch the multiplier each time it climbs a step; sweep it when it cashes
   *  out (a chain banking drops the multiplier back to 1). */
  private punchMult(node: HTMLElement, value: number): void {
    const chip = node.parentElement;
    if (value > this.lastMult) {
      this.multPunch?.kill();
      this.multPunch = gsap.fromTo(node, { scale: 1.5 }, { scale: 1, duration: 0.4, ease: 'back.out(3)' });
      chip?.classList.remove('hud-combo--cashout');
      chip?.classList.add('hud-combo--step');
    } else if (value < this.lastMult) {
      // cashed out: flash the chip, don't punch (the score plate has the focus)
      chip?.classList.remove('hud-combo--step');
      chip?.classList.add('hud-combo--cashout');
      window.setTimeout(() => chip?.classList.remove('hud-combo--cashout'), 420);
    }
    this.lastMult = value;
  }

  /**
   * Drop all animation state. Called when a run starts or restarts — otherwise
   * `scoreTarget`/`scoreObj` carry over and the fresh 0 rolls DOWN from the
   * previous run's total.
   */
  reset(): void {
    this.rollTween?.kill();
    this.rollPunch?.kill();
    this.multPunch?.kill();
    this.rollTween = this.rollPunch = this.multPunch = undefined;
    if (this.slamTimer !== undefined) {
      clearTimeout(this.slamTimer);
      this.slamTimer = undefined;
    }
    this.scoreObj.val = 0;
    this.scoreTarget = -1;
    this.lastMult = 1;
    this.lastSpeedKmh = -1;
    this.root.querySelectorAll('.hud-stat--slam').forEach((n) => n.classList.remove('hud-stat--slam'));
    this.root
      .querySelectorAll('.hud-combo--step, .hud-combo--cashout')
      .forEach((n) => n.classList.remove('hud-combo--step', 'hud-combo--cashout'));
  }
}

/** Bank size that earns the full slam treatment (matches SCORING.bigBankThreshold). */
const SLAM_DELTA = 3000;

/** Small DOM helper: element with class + optional text. */
function el(tag: string, className: string, text?: string): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function labelFor(w: HUDWidget): string {
  switch (w.kind) {
    case 'score':
      return w.label;
    case 'multiplier':
      return 'COMBO';
    case 'stat':
      return w.label;
    case 'timer':
      return w.label;
    default:
      return '';
  }
}

function formatNum(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}
function formatTime(ms: number): string {
  const s = ms / 1000;
  return `${s.toFixed(2)}s`;
}
function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}
