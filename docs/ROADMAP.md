# NIGHTSLIDE — Build Plan

> The five features this document used to plan are built. What follows is what
> shipped (with the seam each one lives on, so it can be picked up cold) and
> what's genuinely next.

## Shipped

### 1. Tap-to-open full map (bird's-eye overlay)

`N` / `Tab` / the touch map button pauses the run and opens a full-size tactical
overlay. The scene emits `GAME_EVENTS.openMap` with a `MapPayload` — arena id,
car pose, and the lines laid this run — and the shell renders it through
`renderFullMapSvg()` in `src/shell/screens.ts`. The shell never reaches into the
scene.

The "lines I've painted" view is `src/game/DrivenLine.ts`: a decimated,
budget-capped record of the car's centre path, sampled on exactly the condition
that stamps tire marks. It is *not* read off `TireMarks` — those stamps fade
within seconds and are invisible at map scale.

### 2. Practice objectives in the Playground

Seven pressure-free goals (`src/config/playground.ts`), checked in `Playground`
and persisted per profile (`playgroundDone`). Each objective carries the number
it is tested against, not just prose, and `objectiveTarget()` derives the HUD
label from that same number — so a tuning change can't leave the text promising
2.5s while the code waits for 3. Progress shows on the Playground tile, in a HUD
`GOALS` stat, and on the results screen.

### 3. Settings screen

Camera zoom, screen shake, sound, rumble, ghost car, and (touch only) a
left-handed layout. Stored in the profile as a sanitised `settings` block —
profile v2 → v3, where every default reproduces the pre-settings behaviour.
Reachable from the landing screen and from a paused run; changes apply live via
`GAME_EVENTS.cmdSettings`, which the scene turns into camera preferences, mute,
and `ctx.ghosts`. `shake: 0` is a real off switch, including for mode juice cues.

### 4. Haptics on mobile

`src/shell/Haptics.ts` — a shell-side listener on the `CarEvent` stream. Pulses
on crash (scaled by impact), wall contact and drift start, throttled so a chain
of events can't stack into one long buzz. Drives `navigator.vibrate` and a
gamepad's `vibrationActuator` independently; both feature-detected, everything
degrades to a no-op. Silenced whenever a menu is up.

### 5. Ghost car in Time Trial

`src/modes/timeTrial/Ghost.ts`. Poses are recorded on a fixed 80ms grid and
packed to Int16 + base64, so a lap is a few KB — small enough for localStorage
*and* for a leaderboard row. Playback is a translucent, non-colliding sprite the
mode spawns itself.

Two things to know about the recorder. It takes the **run clock**, not a frame
`dt`: the splits are stamped from that clock, and a ghost recorded off a
slow-mo-scaled `dt` would replay out of step with its own splits. And because
playback reads a sample's timestamp off its **index**, a frame longer than the
step owes the grid several samples — they're interpolated, never skipped.
Skipping is what would slide every later pose earlier and desync the rest of the
lap.

The ghost you race is the board leader's line when there is one (prefetched by
the shell while you're still on the mode screen), falling back to your own PB.

## Also shipped, beyond the original five

- **Daily challenge** — one server-picked map + mode + car for everyone, rolling
  at 00:00 UTC, on its own board (`server/routes/daily.js`, `src/net/daily.ts`).
  It deliberately ignores your unlock state: driving a car you haven't earned for
  a day is the best advert for earning it.
- **Drift Arena is a fixed 120s session** with a closing countdown. It used to be
  endless and end only when you quit, which made the global board rank time
  invested rather than skill.
- **Wall proximity and handbrake flicks score.** Threading a slide along a wall
  raises both the points rate and how fast the combo climbs; a chain provoked
  with the handbrake opens one multiplier step ahead. The handbrake was bound but
  unrewarded before this.
- **Docklands and Airfield released.** Both were audited gate by gate — several
  gates had been authored on prop coordinates and sat *inside* a collider, so
  those courses could never be completed.

## Next up

### 1. Validate the unlock curve against real sessions

The score thresholds in `src/config/unlocks.ts` are marked PROVISIONAL, and
honestly so: they were derived arithmetically from the scoring constants against
the new 120s session, not measured. The `events` endpoint already records
`run_start` / `run_end` with map, mode, car and value — enough to plot the actual
distribution per map+mode in the admin panel and re-cut the thresholds against
percentiles instead of a back-of-envelope peak rate.

### 2. A test harness

There is none. The subtle logic that has accumulated — the ghost's fixed-rate
grid, `DrivenLine`'s decimation and budget, profile migration v1 → v2 → v3, the
settings sanitiser, `rankableValue` — is all pure and trivially testable, and all
of it is the kind of thing that breaks quietly. Vitest, `apps/web` only; the
server's route logic can follow.

### 3. Ghosts beyond Time Trial

The recording, transport, storage and upload path are mode-agnostic; only Time
Trial uses them. A Gymkhana ghost is nearly free. Drift Arena is the interesting
one — racing a *scoring* run means showing the score as it accrued, not just the
line, so the HUD needs a second opinion of "where the leader was at this second".

### 4. Proximity at contact

`ctx.proximity01` drops to 0 the instant the gap closes to nothing, so a slide
that kisses a barrier loses its wall-ride bonus at exactly the moment it looks
most committed. That's defensible (scraping shouldn't pay), but it's a cliff, and
it was a consequence of the implementation rather than a decision. Worth playing
both ways and deciding on purpose.

### 5. Bundle size

`phaser.js` is 1.37MB / 358KB gzipped and is the whole loading experience on a
phone. Nothing is code-split. The shell (`src/shell/`) boots independently of the
scene already, so the landing screen could paint before Phaser is fetched.
