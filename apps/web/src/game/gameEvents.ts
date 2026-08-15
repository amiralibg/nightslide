import type { CarController, CarEvent } from '../core';
import type { PhysicsConfig, PhysicsPresetName } from '../config';
import type { GhostTrack } from '../modes';

/**
 * Event names on the global game bus (`game.events`). This is the seam between
 * the Phaser game and the DOM shell / dev tools: the shell never reaches into
 * the scene, it just listens here.
 */
export const GAME_EVENTS = {
  /** Fired once when the GameScene is up; payload: {@link GameReadyPayload}. */
  ready: 'nightslide:ready',
  /** Per-frame HUD model from the active mode; payload: HUDModel. */
  hud: 'nightslide:hud',
  /** Per-frame car telemetry for the persistent driving instruments (speedo /
   *  drift gauge), independent of the active mode; payload: {@link TelemetryPayload}. */
  telemetry: 'nightslide:telemetry',
  /** A high-level car event; payload: CarEvent. */
  carEvent: 'nightslide:carEvent',
  /** Debug panel toggle requested; no payload. */
  toggleDebug: 'nightslide:toggleDebug',
  /** game → shell: the player hit pause in-run; no payload. */
  pause: 'nightslide:pause',
  /** game → shell: open full-map overlay; payload: MapPayload. */
  openMap: 'nightslide:openMap',
  /** game → shell: run finished; payload: ResultsModel. */
  results: 'nightslide:results',
  /** mode → scene/shell: a presentation cue; payload: JuiceCue. */
  juice: 'nightslide:juice',

  // ── shell → game commands ──────────────────────────────────────────────────
  /** Start/replay a mode; payload: { modeId }. */
  cmdStart: 'nightslide:cmd:start',
  /** Resume a paused run. */
  cmdResume: 'nightslide:cmd:resume',
  /** Restart the current mode from scratch. */
  cmdRestart: 'nightslide:cmd:restart',
  /** End the run now and surface results. */
  cmdEndRun: 'nightslide:cmd:endRun',
  /** Drop back to the menu/attract background (no results). */
  cmdToMenu: 'nightslide:cmd:toMenu',
  /** Live-load an arena for the attract/menu background; payload: { arenaId }. */
  cmdSelectArena: 'nightslide:cmd:selectArena',
  /** On-screen touch controls → game: continuous drive intent; payload: Partial<DriveActions>. */
  cmdTouchDrive: 'nightslide:cmd:touchDrive',
  /** On-screen touch controls → game: a discrete action (e.g. pause); payload: DiscreteAction. */
  cmdTouchAction: 'nightslide:cmd:touchAction',
  /** shell → game: play a UI sfx; payload: UiSoundName. */
  uiSound: 'nightslide:ui:sound',
  /** shell → game: the player's preferences changed; payload: {@link SettingsCommand}. */
  cmdSettings: 'nightslide:cmd:settings',
  /**
   * shell → game: the player asked for the map from a menu; no payload. The
   * scene answers with {@link GAME_EVENTS.openMap}. The shell can't build that
   * payload itself — only the scene knows where the car is and what it's driven.
   */
  cmdOpenMap: 'nightslide:cmd:openMap',
} as const;

/**
 * Payload for {@link GAME_EVENTS.cmdSettings} — the slice of the player's
 * preferences the GAME acts on. Deliberately its own shape rather than the
 * shell's `Settings` type: `progress/` is a shell-tier module, and the game must
 * not import it. Defaults (1 / 1 / true / true) reproduce the original feel.
 */
export interface SettingsCommand {
  /** Multiplier over the device's default camera zoom (lower = see more). */
  cameraZoom: number;
  /** Screen-shake scale; 0 disables shake entirely. */
  shake: number;
  /** Master sound. */
  sound: boolean;
  /** Whether Time Trial should spawn a ghost car to race. */
  ghosts: boolean;
}

/** UI sound effects the shell can request (synthesised by the AudioManager). */
export type UiSoundName = 'hover' | 'confirm' | 'back' | 'whoosh';

/** Payload for {@link GAME_EVENTS.cmdStart}. */
export interface StartCommand {
  modeId: string;
  /** Optional car model id to switch to before the run. */
  carId?: string;
  /** Optional arena/map id to load before the run. */
  arenaId?: string;
  /** A rival's recorded line for the mode to race against (the shell fetches it). */
  rivalGhost?: { track: GhostTrack; name: string } | null;
}

/** Payload for {@link GAME_EVENTS.openMap}. */
export interface MapPayload {
  arenaId: string;
  car: { x: number; y: number; heading: number };
  /**
   * The lines the player has laid this run: one flat [x, y, x, y, …] per slide,
   * in world coordinates, already decimated for map scale. The overlay doubles
   * as a "where have I been painting" view; empty on a clean run.
   */
  trail: number[][];
}

/** Per-frame driving telemetry for the persistent HUD instruments. Emitted by the
 *  scene from the car state every frame so the speedometer/drift gauge work in any
 *  mode without touching the mode/HUD contract. */
export interface TelemetryPayload {
  /** Speed as a fraction of the current car's top speed (0..1). */
  speed01: number;
  /** Display speed (faux km/h), already rounded. */
  speedKmh: number;
  /** Rear-axle slip saturation (0..1) — how hard the car is sliding. */
  slip01: number;
  /** Whether the car is currently in a scored drift. */
  drifting: boolean;
  /** Closeness to the nearest wall/prop (0..1) — drives the proximity readout. */
  proximity01: number;
}

/** Handed to the shell / dev panel when the game is ready to wire up. */
export interface GameReadyPayload {
  /** The live, mutable physics config (dev panel edits this in place). */
  config: PhysicsConfig;
  /** The car controller (for telemetry readouts). */
  car: CarController;
  /** Copy a named preset into the live config object (keeps the reference). */
  applyPreset: (name: PhysicsPresetName) => void;
}

// Re-export the model types the shell consumes, so it imports from one place.
export type { HUDModel, HUDWidget, ResultsModel, JuiceCue, GhostTrack } from '../modes';
export type { DriveActions, DiscreteAction } from '../core';
export type { CarEvent };
