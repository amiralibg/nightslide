# NIGHTSLIDE — Build Plan (next up)

> Five approved features, in priority order. Each entry lists the seam in the
> codebase it plugs into, so any of them can be picked up cold.

## 1. Tap-to-open full map (bird's-eye overlay)

Zoom-out on touch helped, but phone players still can't see enough of the map
to plan where to go. A tap-to-open full-map overlay solves it completely.

- The map picker already renders top-down SVG from arena data —
  `arenaSvg()` in `src/shell/screens.ts` (bounds + props + track ribbon +
  spawn). Reuse/extract it at full size.
- In-run entry point: a small map button near the pause pill
  (`src/shell/TouchControls.ts` owns that area on mobile); keyboard shortcut
  via a new `DiscreteAction` in `src/core/input/actions.ts`.
- Overlay pauses the run (reuse the pause flow in `ShellApp`) and shows the
  car's current position — the scene can emit it on the bus
  (`src/game/gameEvents.ts`), shell never reaches into the scene.
- Nice-to-have: draw live tire marks into the overlay so it doubles as a
  "lines I've painted" view.

## 2. Practice objectives in the Playground

Light goals that bridge the tutorial → real modes: "hold a 3s drift",
"figure-eight", "hit 60° angle", "link two switchbacks". Checkmarks + a small
completion toast; keep it pressure-free (no fail state).

- Lives inside the existing `Playground` mode (`src/modes/playground/`) — it
  already tracks drift time/chains; objectives read the same state + `CarEvent`s
  (`switchback` covers figure-eight style flips).
- Surface progress through existing HUD widgets (`banner` / `stat`) — no shell
  changes unless a new widget kind is wanted.
- Objective list as data in `src/config/` (like everything else tunable).
- Optional: persist "objective done" per-profile (`src/progress/`) and show a
  completed set on the Playground tile.

## 3. Settings screen

Player-tunable feel: camera zoom, camera shake intensity, control layout
(left/right-handed touch), sound. Directly extends the "hard to see" fix —
`baseZoomTouch` is currently a fixed value.

- New persisted block in the profile (`src/progress/index.ts`), same pattern as
  `tutorialSeen`.
- Consumers: `CameraDirector` (zoom + shake scales from `CAMERA` config),
  `TouchControls` (mirror layout), `AudioManager` (mute already exists).
- Screen: another shelf screen in `src/shell/screens.ts`, opened from landing +
  pause menu. The shell can publish settings on the bus; scene reads them at
  `cmdStart` / live.
- Keep defaults = current behaviour; settings are overrides only.

## 4. Haptics on mobile

`navigator.vibrate` cues: short tick on drift start, thud scaled by impact on
crash/wall contact, maybe a soft pulse on bank. Cheap, big feel win.

- The cues already exist as `CarEvent`s (`driftStart`, `crash`, `wallContact`)
  on the game bus — a tiny shell-side listener is the whole feature
  (`ShellApp.wireBus`), no core changes.
- Guard: touch devices + `document.visibilityState`, respect an off switch in
  Settings (#3). iOS Safari doesn't support vibrate — feature-detect and no-op.

## 5. Ghost car in Time Trial

Replay the player's best run as a translucent ghost — the retention hook for
Time Trial.

- Record: sample car pose (x, y, heading, t) at a fixed interval during any
  finished Time Trial run; store the best per (map, course) in localStorage —
  same pattern as `DriftScoringArena.loadBest/saveBest`.
- Playback: Time Trial mode spawns a ghost sprite via `ModeContext.scene`
  (modes already spawn their own objects, e.g. gates) and advances it along
  the samples in `update()`.
- Keep the ghost read-only and non-colliding; add a toggle (Settings, #3).
- Watch the storage size: decimate samples (~10–15 Hz is plenty for a ghost).
