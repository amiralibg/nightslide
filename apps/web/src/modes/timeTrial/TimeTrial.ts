import Phaser from 'phaser';
import { COLORS, timeTrialCourse, type TimeTrialConfig } from '../../config';
import type { CarEvent, CarState } from '../../core';
import { EMPTY_HUD, type GameMode, type HUDModel, type ModeContext, type ResultsModel } from '../GameMode';
import {
  GhostPlayer,
  GhostRecorder,
  deserializeGhost,
  loadGhost,
  saveGhost,
  serializeGhost,
  type GhostData,
} from './Ghost';

/**
 * TimeTrial — drive through the gates in order, fastest time wins. The course is
 * resolved PER ARENA from `ctx.arenaId` (each map authors its own line); the
 * circuit course is lap-based (checkpoints around the loop, run N laps). It spawns
 * its own gate objects, reads CarState to detect crossings, and reports its own
 * HUD/results — still one self-contained file, no core/scene changes.
 */
export class TimeTrial implements GameMode {
  readonly id = 'timetrial';
  readonly displayName = 'Time Trial';

  private ctx!: ModeContext;
  private course!: TimeTrialConfig;
  private readonly gateObjs: Phaser.GameObjects.Arc[] = [];

  private started = false;
  private finished = false;
  private startNow = 0;
  private elapsedMs = 0;
  private nextGate = 0;
  private lap = 0;
  private best = 0;

  // ghost — the line that set the current best, replayed alongside this run
  private recorder = new GhostRecorder();
  private ghost: GhostPlayer | null = null;
  private ghostData: GhostData | null = null;
  /** This run's gate crossing times (ms), for the live ghost delta. */
  private mySplits: number[] = [];
  /** Who the ghost belongs to — a rival's name, or 'PB' for your own line. */
  private ghostLabel = 'PB';
  /** This run's recording, kept for upload when it's a new best. */
  private pendingGhost: GhostData | null = null;

  onEnter(ctx: ModeContext): void {
    this.ctx = ctx;
    this.course = timeTrialCourse(ctx.arenaId);
    this.best = this.loadBest();
    this.started = false;
    this.finished = false;
    this.elapsedMs = 0;
    this.nextGate = 0;
    this.lap = 0;
    this.spawnGates();
    this.recolorGates();

    // Prefer the leaderboard leader's line — chasing the world #1 is the point.
    // Fall back to your own best when offline or nobody has set one.
    this.mySplits = [];
    this.pendingGhost = null;
    this.recorder = new GhostRecorder();
    // recording continues regardless — it's what gets uploaded on a new best —
    // but a player who turned ghosts off gets nothing to race and no delta stat
    const rival = ctx.ghosts ? deserializeGhost(ctx.rivalGhost?.track) : null;
    this.ghostData = ctx.ghosts ? (rival ?? loadGhost(this.ghostKey())) : null;
    this.ghostLabel = rival ? (ctx.rivalGhost?.name ?? 'RIVAL') : 'PB';
    this.ghost = this.ghostData ? new GhostPlayer(ctx, this.ghostData) : null;
  }

  onExit(): void {
    for (const g of this.gateObjs) g.destroy();
    this.gateObjs.length = 0;
    this.ghost?.destroy();
    this.ghost = null;
  }

  // the lap clock comes off `ctx.now`, so this mode never needs the frame dt
  update(_dt: number, car: Readonly<CarState>, ctx: ModeContext): void {
    if (this.finished) return;

    if (!this.started) {
      if (car.speed > this.course.startSpeed) {
        this.started = true;
        this.startNow = ctx.now;
      } else {
        return; // clock waits for the first move
      }
    }

    this.elapsedMs = ctx.now - this.startNow;

    // ghost and recorder share the run clock, so both line up with the gates
    this.recorder.record(this.elapsedMs, car);
    this.ghost?.seek(this.elapsedMs);

    const gate = this.course.gates[this.nextGate];
    if (gate && Math.hypot(car.x - gate.x, car.y - gate.y) < this.course.gateRadius) {
      this.nextGate++;
      this.mySplits.push(this.elapsedMs);
      this.recorder.mark(this.elapsedMs);
      this.recolorGates();
      if (this.nextGate >= this.course.gates.length) {
        const laps = this.course.laps ?? 1;
        this.lap++;
        if (this.lap >= laps) {
          this.finish();
        } else {
          this.nextGate = 0;
          this.recolorGates();
          ctx.emitJuice({ kind: 'scorePopup', amount: 0, label: `LAP ${this.lap + 1}/${laps}`, tone: 'big' });
        }
      } else {
        ctx.emitJuice({ kind: 'scorePopup', amount: 0, label: 'GATE', tone: 'bonus' });
      }
    }
  }

  onCarEvent(_event: CarEvent): void {
    // Time Trial doesn't penalise contact — purely a clock against gates.
  }

  getHUD(): HUDModel {
    if (!this.ctx) return EMPTY_HUD;
    const len = this.course.gates.length;
    const laps = this.course.laps ?? 1;
    const widgets: HUDModel['widgets'] = [{ kind: 'timer', label: 'TIME', ms: this.elapsedMs }];
    if (laps > 1) {
      widgets.push({ kind: 'stat', label: 'LAP', value: `${Math.min(this.lap + 1, laps)}/${laps}`, emphasis: this.started && !this.finished });
    }
    widgets.push(
      { kind: 'stat', label: 'GATE', value: `${Math.min(this.nextGate + 1, len)}/${len}`, emphasis: laps <= 1 && this.started && !this.finished },
      { kind: 'stat', label: 'BEST', value: this.best > 0 ? formatTime(this.best) : '—' },
    );
    if (this.ghostData) {
      const delta = this.ghostDelta();
      widgets.push({ kind: 'stat', label: this.ghostLabel.toUpperCase().slice(0, 10), value: delta, emphasis: delta.startsWith('-') });
    }
    return { widgets };
  }

  getResults(): ResultsModel {
    const isNewBest = this.finished && (this.best === 0 || this.elapsedMs <= this.best);
    const laps = this.course.laps ?? 1;
    return {
      title: 'Time Trial',
      headline: formatTime(this.finished ? this.elapsedMs : 0),
      isNewBest,
      completed: this.finished,
      timeMs: this.finished ? this.elapsedMs : undefined,
      ghost: this.pendingGhost ? serializeGhost(this.pendingGhost) : undefined,
      stats: [
        { label: 'Time', value: formatTime(this.elapsedMs), highlight: true },
        { label: 'Best', value: this.best > 0 ? formatTime(this.best) : '—' },
        laps > 1
          ? { label: 'Laps', value: `${this.lap}/${laps}` }
          : { label: 'Gates', value: `${this.nextGate}/${this.course.gates.length}` },
      ],
    };
  }

  isComplete(): boolean {
    return this.finished;
  }

  // ── internals ─────────────────────────────────────────────────────────────────
  private finish(): void {
    this.finished = true;
    const beatBest = this.best === 0 || this.elapsedMs < this.best;
    if (beatBest) {
      this.best = this.elapsedMs;
      this.saveBest(this.best);
      // the ghost tracks the BEST line, so it's replaced only on a new best —
      // stored locally AND handed to the shell to upload with the score
      const g = this.recorder.finish(this.ctx.carVisual.id, this.elapsedMs);
      if (g) {
        saveGhost(this.ghostKey(), g);
        this.pendingGhost = g;
      }
    }
    this.ctx.emitJuice({ kind: 'scorePopup', amount: 0, label: 'FINISH', tone: 'big' });
    this.ctx.emitJuice({ kind: 'slowmo', scale: 0.5, ms: 360 });
  }

  /** Ghost storage key — one per course, alongside that course's best time. */
  private ghostKey(): string {
    return `${this.course.bestStorageKey}:ghost`;
  }

  /**
   * Gap to the ghost at the last shared gate, signed (− = ahead). Comparing at
   * the same point on track is the only comparison that means anything; raw
   * elapsed-vs-total would just count up.
   */
  private ghostDelta(): string {
    const splits = this.ghostData?.splits;
    if (!splits?.length || !this.started || !this.mySplits.length) return '—';
    const i = Math.min(this.mySplits.length, splits.length) - 1;
    if (i < 0) return '—';
    const d = (this.mySplits[i] - splits[i]) / 1000;
    return `${d >= 0 ? '+' : ''}${d.toFixed(2)}`;
  }

  private spawnGates(): void {
    this.course.gates.forEach((g) => {
      const ring = this.ctx.scene.add.circle(g.x, g.y, this.course.gateRadius).setStrokeStyle(4, COLORS.violet, 0.6).setDepth(5);
      ring.setFillStyle(COLORS.violet, 0.04);
      this.gateObjs.push(ring);
    });
  }

  /** Colour the next gate hot, passed gates dim-green, future gates faint. */
  private recolorGates(): void {
    this.gateObjs.forEach((ring, i) => {
      if (i < this.nextGate) ring.setStrokeStyle(3, COLORS.green, 0.35);
      else if (i === this.nextGate) ring.setStrokeStyle(5, COLORS.cyan, 0.95);
      else ring.setStrokeStyle(3, COLORS.violet, 0.4);
    });
  }

  private loadBest(): number {
    try {
      return Number(localStorage.getItem(this.course.bestStorageKey)) || 0;
    } catch {
      return 0;
    }
  }

  private saveBest(value: number): void {
    try {
      localStorage.setItem(this.course.bestStorageKey, String(value));
    } catch {
      /* storage unavailable — best stays in-memory */
    }
  }
}

function formatTime(ms: number): string {
  return `${(ms / 1000).toFixed(2)}s`;
}
