import type Phaser from 'phaser';
import { COLORS, carTextureKey } from '../../config';
import type { CarState } from '../../core';
import type { GhostTrack, ModeContext } from '../GameMode';

/**
 * Ghost recording + playback for Time Trial — race the line that set your best.
 *
 * A run is stored as a flat, fixed-rate pose track: because samples sit on a
 * regular {@link STEP_MS} grid, each one only needs x / y / heading and the
 * timestamp is implied by its index. Those three values pack into Int16s
 * (arena coordinates fit comfortably; heading is quantised radians), which is
 * what keeps a lap down to a few KB in localStorage instead of tens of KB of
 * JSON — and small enough to travel with a leaderboard row later.
 *
 * Playback is read-only and non-colliding: the ghost is a tinted, translucent
 * copy of the car texture that the mode spawns like it spawns gates. Nothing in
 * `core/` or the scene knows it exists.
 */

/** Sample interval (ms). ~12Hz is plenty to reconstruct a smooth racing line. */
const STEP_MS = 80;
/** Radians → Int16. π × 10000 ≈ 31416, just inside the Int16 range. */
const ANGLE_SCALE = 10_000;
/** Values per sample: x, y, heading. */
const STRIDE = 3;
/** Refuse anything longer than this (ms) — a stuck recorder shouldn't eat storage. */
const MAX_MS = 10 * 60 * 1000;

export interface GhostData {
  /** Car the lap was driven in (so the ghost looks like the run it came from). */
  carId: string;
  /** Total lap time the track represents. */
  timeMs: number;
  /** Flat [x, y, heading×ANGLE_SCALE] triples on a STEP_MS grid. */
  poses: Int16Array;
  /**
   * Run time (ms) at each gate crossing. A live delta is only meaningful
   * between the SAME point on track, so the HUD compares splits, not raw
   * elapsed time.
   */
  splits: number[];
}

/** Records the car's pose on a fixed grid while a run is live. */
export class GhostRecorder {
  private readonly values: number[] = [];
  private readonly splits: number[] = [];

  /** Note a gate crossing at `ms` into the run. */
  mark(ms: number): void {
    this.splits.push(Math.round(ms));
  }

  /**
   * Sample the car at `runMs` into the run.
   *
   * Takes the run clock rather than a per-frame `dt` on purpose. The splits are
   * stamped from that same clock, so a ghost recorded off any other timebase (a
   * slow-mo-scaled `dt`, say) would replay out of step with its own splits; and
   * playback reads a sample's timestamp off its INDEX, so the grid has to stay
   * absolute.
   *
   * A frame longer than {@link STEP_MS} — a phone hitch, or a slow-mo cue — owes
   * the grid several samples. They're filled by interpolating from the previous
   * pose to this one rather than repeating either end: the sim still advanced
   * during that frame, so the car really was somewhere in between, and a repeat
   * would make the ghost jump early and then sit still. Skipping the fill
   * instead is the one thing that must not happen — every later pose would slide
   * earlier and the ghost would drift out of sync for the rest of the lap.
   */
  record(runMs: number, car: Readonly<CarState>): void {
    // sample 0 sits at t=0; capped so one monstrous frame (a backgrounded tab)
    // can't balloon the buffer
    const due = Math.min(Math.floor(Math.max(0, runMs) / STEP_MS) + 1, MAX_MS / STEP_MS);
    const have = this.values.length / STRIDE;
    if (have >= due) return;

    const x = car.x;
    const y = car.y;
    const heading = wrapPi(car.heading);
    // the pose the gap is bridged FROM (nothing to bridge on the first sample)
    const n = this.values.length;
    const fromX = have > 0 ? this.values[n - STRIDE]! : x;
    const fromY = have > 0 ? this.values[n - STRIDE + 1]! : y;
    const fromA = have > 0 ? this.values[n - STRIDE + 2]! / ANGLE_SCALE : heading;

    for (let i = have; i < due; i++) {
      // i === due - 1 gives f === 1, i.e. the live pose lands exactly on the grid
      const f = (i - have + 1) / (due - have);
      this.values.push(
        Math.round(lerp(fromX, x, f)),
        Math.round(lerp(fromY, y, f)),
        // re-wrapped: lerpAngle can step outside ±π, which would overflow Int16
        Math.round(wrapPi(lerpAngle(fromA, heading, f)) * ANGLE_SCALE),
      );
    }
  }

  /** Freeze the recording. Returns null if too short to be a useful ghost. */
  finish(carId: string, timeMs: number): GhostData | null {
    if (this.values.length < STRIDE * 4) return null;
    return { carId, timeMs, poses: Int16Array.from(this.values), splits: [...this.splits] };
  }
}

/** Drives a translucent car sprite along a recorded track. */
export class GhostPlayer {
  private readonly sprite: Phaser.GameObjects.Image;

  constructor(
    ctx: ModeContext,
    private readonly data: GhostData,
  ) {
    const { id, length, width } = ctx.carVisual;
    // fall back to the car in use if the ghost's car no longer has a texture
    const key = carTextureKey(data.carId);
    const texture = ctx.scene.textures.exists(key) ? key : carTextureKey(id);
    this.sprite = ctx.scene.add
      .image(0, 0, texture)
      .setDisplaySize(length, width)
      .setAlpha(0.38)
      .setTint(COLORS.cyan)
      .setDepth(9); // just under the player car (10)
    this.seek(0);
  }

  /** Place the ghost at `ms` into its lap. */
  seek(ms: number): void {
    const p = this.data.poses;
    const count = p.length / STRIDE;
    const t = Math.max(0, ms) / STEP_MS;
    const i = Math.min(Math.floor(t), count - 1);
    const j = Math.min(i + 1, count - 1);
    const f = i === j ? 0 : t - i;

    const x = lerp(p[i * STRIDE], p[j * STRIDE], f);
    const y = lerp(p[i * STRIDE + 1], p[j * STRIDE + 1], f);
    const a = lerpAngle(p[i * STRIDE + 2] / ANGLE_SCALE, p[j * STRIDE + 2] / ANGLE_SCALE, f);

    this.sprite.setPosition(x, y);
    this.sprite.setRotation(a);
    // fade out once the ghost has finished its lap — it's done, you're not
    this.sprite.setAlpha(ms > this.data.timeMs ? 0.14 : 0.38);
  }

  destroy(): void {
    this.sprite.destroy();
  }
}

// ── persistence ───────────────────────────────────────────────────────────────
interface StoredGhost {
  v: 1;
  carId: string;
  timeMs: number;
  splits: number[];
  /** base64 of the Int16 pose buffer. */
  data: string;
}

export function saveGhost(key: string, g: GhostData): void {
  try {
    const stored: StoredGhost = {
      v: 1,
      carId: g.carId,
      timeMs: g.timeMs,
      splits: g.splits,
      data: toBase64(g.poses),
    };
    localStorage.setItem(key, JSON.stringify(stored));
  } catch {
    /* storage full or unavailable — the ghost is a bonus, never a hard failure */
  }
}

export function loadGhost(key: string): GhostData | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const s = JSON.parse(raw) as Partial<StoredGhost>;
    if (s.v !== 1 || typeof s.data !== 'string' || typeof s.timeMs !== 'number') return null;
    const poses = fromBase64(s.data);
    if (poses.length < STRIDE * 4 || poses.length % STRIDE !== 0) return null;
    return {
      carId: typeof s.carId === 'string' ? s.carId : '',
      timeMs: s.timeMs,
      poses,
      splits: Array.isArray(s.splits) ? s.splits.filter((n) => typeof n === 'number') : [],
    };
  } catch {
    return null;
  }
}

// ── transport ─────────────────────────────────────────────────────────────────
/** Pack a recording for the wire (leaderboard upload). */
export function serializeGhost(g: GhostData): GhostTrack {
  return { carId: g.carId, timeMs: g.timeMs, splits: g.splits, data: toBase64(g.poses) };
}

/** Unpack a ghost that came off the wire. Null if it's malformed. */
export function deserializeGhost(t: GhostTrack | null | undefined): GhostData | null {
  if (!t || typeof t.data !== 'string' || typeof t.timeMs !== 'number') return null;
  try {
    const poses = fromBase64(t.data);
    if (poses.length < STRIDE * 4 || poses.length % STRIDE !== 0) return null;
    return {
      carId: typeof t.carId === 'string' ? t.carId : '',
      timeMs: t.timeMs,
      poses,
      splits: Array.isArray(t.splits) ? t.splits.filter((n) => typeof n === 'number') : [],
    };
  } catch {
    return null;
  }
}

function toBase64(a: Int16Array): string {
  const bytes = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  let bin = '';
  // chunked so a long lap can't blow the argument limit
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

function fromBase64(s: string): Int16Array {
  const bin = atob(s);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Int16Array(bytes.buffer, 0, bytes.length >> 1);
}

// ── math ──────────────────────────────────────────────────────────────────────
function lerp(a: number, b: number, f: number): number {
  return a + (b - a) * f;
}

/** Interpolate along the SHORT way round, so a ghost never spins through π. */
function lerpAngle(a: number, b: number, f: number): number {
  return a + wrapPi(b - a) * f;
}

function wrapPi(a: number): number {
  const t = (a + Math.PI) % (Math.PI * 2);
  return (t < 0 ? t + Math.PI * 2 : t) - Math.PI;
}
