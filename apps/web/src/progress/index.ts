import {
  ARENA_LIST,
  CARS,
  PLAYGROUND_OBJECTIVES,
  arenaById,
  carById,
  flagEnabled,
  type ArenaConfig,
  type CarModel,
  type Milestone,
} from '../config';
import type { ResultsModel } from '../modes';

/**
 * Progression — skill-milestone unlocks. No XP, no credits, no grind: a car or
 * map opens the moment you DO the thing on its milestone (bank a score, hit a
 * combo, finish a time trial…), so every unlock is an achievement. A single
 * persisted profile holds the handful of lifetime stats the milestones read,
 * plus the player's leaderboard name. Pure rules + localStorage; `core/` and
 * the modes never touch it.
 */

const STORAGE_KEY = 'nightslide:profile';

export interface ProfileStats {
  /** Completed runs, any mode. */
  runs: number;
  /** Best single-run score (scoring/gymkhana/survival). */
  bestScore: number;
  /** Best drift-combo multiplier ever reached. */
  bestComboX: number;
  /** Time Trials finished (full course/laps). */
  timeTrialsFinished: number;
}

/**
 * Player-tunable preferences. Every default reproduces the behaviour that
 * existed before settings were a thing, so a fresh profile plays identically —
 * these are overrides, never a new baseline.
 */
export interface Settings {
  /** Multiplier over the device's default camera zoom (lower = see more). */
  cameraZoom: number;
  /** Screen-shake scale; 0 turns shake off entirely. */
  shake: number;
  /** Vibration / gamepad rumble, where the device supports it. */
  haptics: boolean;
  /** Show the ghost car in Time Trial. */
  ghosts: boolean;
  /** Master sound. */
  sound: boolean;
  /** Mirror the on-screen touch controls (left-handed layout). */
  mirrorTouch: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  cameraZoom: 1,
  shake: 1,
  haptics: true,
  ghosts: true,
  sound: true,
  mirrorTouch: false,
};

export interface Profile {
  version: 3;
  /** Leaderboard display name ('' until the player sets one). */
  name: string;
  /** Random device key — claims the name on the leaderboard (anti-impersonation). */
  key: string;
  stats: ProfileStats;
  /** Cars bought under the old credit economy — stay unlocked (migration). */
  legacyOwned: string[];
  /** Whether the driver briefing (tutorial) has been shown on this device. */
  tutorialSeen: boolean;
  /** Completed playground practice objectives. */
  playgroundDone: string[];
  settings: Settings;
}

/** What a finished run changed — for the results screen. */
export interface UnlockReport {
  newCars: CarModel[];
  newArenas: ArenaConfig[];
}

function freshProfile(): Profile {
  return {
    version: 3,
    name: '',
    key: crypto.randomUUID(),
    stats: { runs: 0, bestScore: 0, bestComboX: 1, timeTrialsFinished: 0 },
    legacyOwned: [],
    tutorialSeen: false,
    playgroundDone: [],
    settings: { ...DEFAULT_SETTINGS },
  };
}

/** Clamp/whitelist stored settings — a hand-edited localStorage entry must not
 *  be able to put the camera at zoom 0 or shake at 50. */
function sanitizeSettings(s: Partial<Settings>): Settings {
  const num = (v: unknown, lo: number, hi: number, dflt: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : dflt;
  const bool = (v: unknown, dflt: boolean) => (typeof v === 'boolean' ? v : dflt);
  return {
    cameraZoom: num(s.cameraZoom, 0.6, 1.6, DEFAULT_SETTINGS.cameraZoom),
    shake: num(s.shake, 0, 1.5, DEFAULT_SETTINGS.shake),
    haptics: bool(s.haptics, DEFAULT_SETTINGS.haptics),
    ghosts: bool(s.ghosts, DEFAULT_SETTINGS.ghosts),
    sound: bool(s.sound, DEFAULT_SETTINGS.sound),
    mirrorTouch: bool(s.mirrorTouch, DEFAULT_SETTINGS.mirrorTouch),
  };
}

class Progression {
  private profile: Profile = this.load();

  constructor() {
    this.save(); // persist any migration (e.g. a freshly minted device key)
  }

  // ── persistence ────────────────────────────────────────────────────────────
  private load(): Profile {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return freshProfile();
      const p = JSON.parse(raw) as Record<string, unknown>;
      const base = freshProfile();
      // v2 → v3 added `settings`; everything else carries over untouched, and a
      // v2 profile simply picks up the defaults (i.e. no behaviour change)
      if (p.version === 2 || p.version === 3) {
        const stats = (p.stats ?? {}) as Partial<ProfileStats>;
        const saved = (p.settings ?? {}) as Partial<Settings>;
        return {
          ...base, // base.key covers profiles saved before device keys existed
          name: typeof p.name === 'string' ? p.name : '',
          key: typeof p.key === 'string' && p.key ? p.key : base.key,
          stats: { ...base.stats, ...stats },
          legacyOwned: Array.isArray(p.legacyOwned) ? (p.legacyOwned as string[]) : [],
          tutorialSeen: p.tutorialSeen === true,
          playgroundDone: Array.isArray(p.playgroundDone) ? (p.playgroundDone as string[]) : [],
          settings: sanitizeSettings(saved),
        };
      }
      // v1 (XP/credits) → v2: keep run count and bought cars; skill stats start fresh
      const lifetime = (p.lifetime ?? {}) as { runs?: number; bestComboX?: number };
      return {
        ...base,
        stats: { ...base.stats, runs: lifetime.runs ?? 0, bestComboX: lifetime.bestComboX ?? 1 },
        legacyOwned: Array.isArray(p.boughtCars) ? (p.boughtCars as string[]) : [],
      };
    } catch {
      return freshProfile();
    }
  }

  private save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.profile));
    } catch {
      /* storage unavailable — profile stays in-memory */
    }
  }

  /** Wipe progress (for testing / a "reset" option). */
  reset(): void {
    this.profile = freshProfile();
    this.save();
  }

  // ── getters ──────────────────────────────────────────────────────────────────
  get stats(): Readonly<ProfileStats> {
    return this.profile.stats;
  }

  get playerName(): string {
    return this.profile.name;
  }

  /** Random device key that claims the leaderboard name (never displayed). */
  get playerKey(): string {
    return this.profile.key;
  }

  setPlayerName(name: string): void {
    this.profile.name = name.trim().slice(0, 16);
    this.save();
  }

  // ── settings ─────────────────────────────────────────────────────────────────
  /** The player's preferences. Read-only — change one through {@link setSetting}
   *  so it's sanitized and persisted. */
  get settings(): Readonly<Settings> {
    return this.profile.settings;
  }

  /**
   * Change one preference. The whole block is re-sanitized rather than just the
   * incoming key, so a profile that was hand-edited in devtools is repaired the
   * first time anything is touched.
   */
  setSetting<K extends keyof Settings>(key: K, value: Settings[K]): void {
    this.profile.settings = sanitizeSettings({ ...this.profile.settings, [key]: value });
    this.save();
  }

  /** Put every preference back to the shipped default. */
  resetSettings(): void {
    this.profile.settings = { ...DEFAULT_SETTINGS };
    this.save();
  }

  /** Whether the driver briefing has been seen on this device. */
  get tutorialSeen(): boolean {
    return this.profile.tutorialSeen;
  }

  setTutorialSeen(): void {
    this.profile.tutorialSeen = true;
    this.save();
  }

  // ── playground practice objectives ──────────────────────────────────────────
  isPlaygroundObjectiveDone(id: string): boolean {
    return this.profile.playgroundDone.includes(id);
  }

  markPlaygroundObjectiveDone(id: string): boolean {
    if (this.profile.playgroundDone.includes(id)) return false;
    this.profile.playgroundDone.push(id);
    this.save();
    return true;
  }

  get playgroundObjectivesDone(): ReadonlyArray<string> {
    return this.profile.playgroundDone;
  }

  getPlaygroundProgress(): { done: number; total: number } {
    // count against the CURRENT objective list, not the raw stored ids — a
    // retired or renamed objective would otherwise report "8/7"
    return {
      done: PLAYGROUND_OBJECTIVES.filter((o) => this.profile.playgroundDone.includes(o.id)).length,
      total: PLAYGROUND_OBJECTIVES.length,
    };
  }

  // ── milestones ───────────────────────────────────────────────────────────────
  isMilestoneMet(m: Milestone): boolean {
    const s = this.profile.stats;
    switch (m.kind) {
      case 'score':
        return s.bestScore >= m.amount;
      case 'combo':
        return s.bestComboX >= m.x;
      case 'timetrial':
        return s.timeTrialsFinished >= 1;
      case 'runs':
        return s.runs >= m.count;
    }
  }

  /** Progress toward a milestone (0..1), for the locked-chip meter. */
  milestoneProgress(m: Milestone): number {
    const s = this.profile.stats;
    const frac =
      m.kind === 'score'
        ? s.bestScore / m.amount
        : m.kind === 'combo'
          ? s.bestComboX / m.x
          : m.kind === 'runs'
            ? s.runs / m.count
            : s.timeTrialsFinished;
    return Math.max(0, Math.min(1, frac));
  }

  isCarUnlocked(id: string): boolean {
    const car = carById(id);
    return !car.unlock || this.isMilestoneMet(car.unlock) || this.profile.legacyOwned.includes(id);
  }

  isArenaUnlocked(id: string): boolean {
    const arena = arenaById(id);
    return flagEnabled(arena.flag) && (!arena.unlock || this.isMilestoneMet(arena.unlock));
  }

  // ── run results ──────────────────────────────────────────────────────────────
  /** Bank a finished run into the stats and report any fresh unlocks. */
  applyResult(model: ResultsModel, ctx: { modeId: string; maxComboX: number }): UnlockReport {
    const lockedCars = CARS.filter((c) => !this.isCarUnlocked(c.id));
    const lockedArenas = ARENA_LIST.filter((a) => !this.isArenaUnlocked(a.id));

    const s = this.profile.stats;
    s.runs += 1;
    if ((model.score ?? 0) > s.bestScore) s.bestScore = model.score!;
    if (ctx.maxComboX > s.bestComboX) s.bestComboX = ctx.maxComboX;
    if (ctx.modeId === 'timetrial' && model.completed) s.timeTrialsFinished += 1;
    this.save();

    return {
      newCars: lockedCars.filter((c) => this.isCarUnlocked(c.id)),
      newArenas: lockedArenas.filter((a) => this.isArenaUnlocked(a.id)),
    };
  }
}

/** App-wide singleton. */
export const progress = new Progression();
