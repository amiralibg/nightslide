import type Phaser from 'phaser';
import gsap from 'gsap';
import { DEFAULT_ARENA, DEFAULT_CAR } from '../config';
import {
  GAME_EVENTS,
  type CarEvent,
  type GhostTrack,
  type HUDModel,
  type JuiceCue,
  type MapPayload,
  type ResultsModel,
  type SettingsCommand,
  type TelemetryPayload,
  type UiSoundName,
} from '../game';
import { fetchDaily, submitDaily, type DailyChallenge } from '../net/daily';
import { fetchGhost, postEvent, rankableValue, submitScore } from '../net/leaderboard';
import { progress } from '../progress';
import { Cursor } from './Cursor';
import { Haptics } from './Haptics';
import { Hud } from './Hud';
import { playIntro } from './Intro';
import { ScorePopups } from './ScorePopups';
import {
  buildLanding,
  buildLeaderboard,
  buildMapOverlay,
  buildModeSelect,
  buildPause,
  buildResults,
  buildSettings,
} from './screens';
import { TouchControls } from './TouchControls';
import { buildTutorial } from './Tutorial';
import type { Nav } from './ui';

type ScreenState =
  | 'intro'
  | 'landing'
  | 'modeselect'
  | 'boards'
  | 'tutorial'
  | 'settings'
  | 'playing'
  | 'paused'
  | 'map'
  | 'results';

/**
 * ShellApp — the premium DOM layer and the only thing that talks to the game
 * bus. It owns the screen state machine, the GSAP transitions, the HUD, the
 * score pops and the custom cursor, and implements the {@link Nav} the screens
 * call. Game ⇄ shell is entirely event-driven: the shell sends commands and
 * renders whatever the game emits; it never reaches into the scene.
 */
export class ShellApp implements Nav {
  private readonly screenLayer: HTMLDivElement;
  private readonly hud: Hud;
  private readonly popups: ScorePopups;
  private readonly hint: HTMLElement;
  private readonly touch: TouchControls | null;
  private readonly haptics = new Haptics();
  private current: HTMLElement | null = null;
  private state: ScreenState = 'intro';
  private selectedCar = DEFAULT_CAR;
  private selectedArena: string = DEFAULT_ARENA;
  private currentMode = 'scoring';
  private hintTimer: number | undefined;
  /** Highest combo multiplier seen this run (feeds milestone unlocks). */
  private maxComboX = 1;
  /** The mode a first-run tutorial is gating (started once it's dismissed). */
  private pendingMode: string | null = null;
  /** Board leader's line for the selected map, prefetched for Time Trial. */
  private rivalGhost: { track: GhostTrack; name: string } | null = null;
  /** Today's challenge (null = offline, or not fetched yet). */
  private daily: DailyChallenge | null = null;
  /** True while the active run is a daily attempt — it ranks on its own board. */
  private dailyRun = false;
  /** Where the settings screen was opened from, so ← goes back there. */
  private settingsFrom: 'landing' | 'paused' = 'landing';
  /** Where the map overlay was opened from, so closing it returns there. */
  private mapFrom: 'playing' | 'paused' = 'playing';

  constructor(
    root: HTMLElement,
    private readonly bus: Phaser.Events.EventEmitter,
  ) {
    // mood overlay + custom cursor
    const overlay = document.createElement('div');
    overlay.className = 'fx-overlay';
    document.body.appendChild(overlay);
    new Cursor();

    // HUD + score pops live above the canvas, below the screen layer
    this.hud = new Hud(root);
    this.popups = new ScorePopups(root);

    // the screen layer holds the menus (above the HUD)
    this.screenLayer = document.createElement('div');
    this.screenLayer.className = 'screen-layer';
    root.appendChild(this.screenLayer);

    this.hint = document.createElement('div');
    this.hint.className = 'hint hint--hidden';
    this.hint.innerHTML = `
      <div><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> drive · <kbd>SPACE</kbd> handbrake</div>
      <div><kbd>ESC</kbd> pause · <kbd>T</kbd> reset · <kbd>M</kbd> mute</div>`;
    root.appendChild(this.hint);

    // on-screen controls — only on touch devices
    this.touch = TouchControls.isTouch() ? new TouchControls(root, this.bus) : null;

    window.addEventListener('keydown', (e) => {
      if (this.state === 'map' && (e.code === 'Escape' || e.code === 'Tab' || e.code === 'KeyN')) {
        e.preventDefault();
        this.closeMap();
      }
    });

    this.wireBus();
    // apply saved preferences right away; also re-sent on ready and per run,
    // because the scene may boot either side of this constructor
    this.settingsChanged();
    void this.boot();
  }

  // ── boot / bus ──────────────────────────────────────────────────────────────
  private async boot(): Promise<void> {
    await playIntro(this.screenLayer, () => this.ui('whoosh'));
    this.state = 'landing';
    await this.swap(buildLanding(this));
  }

  private wireBus(): void {
    this.bus.on(GAME_EVENTS.ready, () => this.settingsChanged());
    this.bus.on(GAME_EVENTS.hud, (m: HUDModel) => {
      if (this.state === 'playing' || this.state === 'paused') {
        this.hud.render(m);
        for (const w of m.widgets) {
          if (w.kind === 'multiplier' && w.value > this.maxComboX) this.maxComboX = w.value;
        }
      }
    });
    // rumble rides on the events the game already emits — impacts and the
    // moment a drift catches — and only while a run is actually live
    this.bus.on(GAME_EVENTS.carEvent, (e: CarEvent) => {
      if (this.state === 'playing') this.haptics.onCarEvent(e);
    });
    this.bus.on(GAME_EVENTS.telemetry, (t: TelemetryPayload) => {
      if (this.state === 'playing' || this.state === 'paused') this.hud.renderTelemetry(t);
    });
    this.bus.on(GAME_EVENTS.juice, (cue: JuiceCue) => {
      if (cue.kind === 'scorePopup' && this.state === 'playing') this.popups.show(cue);
    });
    this.bus.on(GAME_EVENTS.pause, () => {
      if (this.state === 'playing') this.showPause();
    });
    this.bus.on(GAME_EVENTS.openMap, (data: MapPayload) => {
      if (this.state === 'playing' || this.state === 'paused') this.openMap(data);
    });
    this.bus.on(GAME_EVENTS.results, (model: ResultsModel) => this.showResults(model));
  }

  // ── Nav (called by screens) ───────────────────────────────────────────────────
  ui(name: UiSoundName): void {
    this.bus.emit(GAME_EVENTS.uiSound, name);
  }

  enterModeSelect(): void {
    this.ui('whoosh');
    this.state = 'modeselect';
    void this.refreshRivalGhost();
    void this.swap(buildModeSelect(this, this.selectedCar, this.selectedArena, this.daily));
    // if the daily hasn't landed yet, re-render once it does
    if (!this.daily) {
      void fetchDaily().then((d) => {
        this.daily = d;
        if (d && this.state === 'modeselect') {
          void this.swap(buildModeSelect(this, this.selectedCar, this.selectedArena, d));
        }
      });
    }
  }

  /**
   * Launch today's challenge: the combo is fixed by the server and the player's
   * unlock state is deliberately ignored, so a locked car is drivable for the
   * day. The run ranks on the daily board instead of the all-time one.
   */
  startDaily(): void {
    if (!this.daily) return;
    this.dailyRun = true;
    this.selectedCar = this.daily.car;
    this.selectedArena = this.daily.map;
    this.bus.emit(GAME_EVENTS.cmdSelectArena, { arenaId: this.daily.map });
    this.startRun(this.daily.mode);
  }

  backToLanding(): void {
    this.state = 'landing';
    void this.swap(buildLanding(this));
  }

  selectCar(carId: string): void {
    this.selectedCar = carId;
  }

  selectArena(arenaId: string): void {
    this.selectedArena = arenaId;
    this.rivalGhost = null; // a different map means a different rival
    void this.refreshRivalGhost();
    // live-preview the map behind the menus (scene only swaps while in attract)
    this.bus.emit(GAME_EVENTS.cmdSelectArena, { arenaId });
  }

  openLeaderboard(): void {
    this.ui('whoosh');
    this.state = 'boards';
    void this.swap(buildLeaderboard(this, this.selectedArena, this.currentMode));
  }

  /** Settings are reachable from the landing screen and from a paused run. */
  openSettings(): void {
    this.ui('whoosh');
    this.settingsFrom = this.state === 'paused' ? 'paused' : 'landing';
    this.state = 'settings';
    void this.swap(buildSettings(this));
  }

  closeSettings(): void {
    if (this.settingsFrom === 'paused') {
      this.showPause(); // back to the pause panel — the run is still live
      return;
    }
    this.backToLanding();
  }

  /**
   * Ask the scene for the map. The shell has no idea where the car is or what
   * it has driven, so it must not build the overlay itself — it asks, and the
   * scene answers on {@link GAME_EVENTS.openMap}.
   */
  requestMap(): void {
    if (this.state !== 'playing' && this.state !== 'paused') return;
    this.bus.emit(GAME_EVENTS.cmdOpenMap);
  }

  /** Full bird's-eye map overlay, built from the scene's payload. */
  openMap(data: MapPayload): void {
    this.ui('whoosh');
    // remember where this was opened from: closing must not drop a player who
    // deliberately paused straight back into the run
    this.mapFrom = this.state === 'paused' ? 'paused' : 'playing';
    this.state = 'map';
    this.haptics.stop();
    this.showHint(false);
    void this.swap(buildMapOverlay(this, data.arenaId, data.car, data.trail, this.mapFrom === 'paused'));
  }

  closeMap(): void {
    if (this.mapFrom === 'paused') {
      this.showPause();
      return;
    }
    this.resume();
  }

  /**
   * Push the current preferences everywhere they're consumed. Sent on change,
   * on boot and before every run, so the scene never has to remember them (and
   * a settings change made mid-run applies immediately).
   */
  settingsChanged(): void {
    const s = progress.settings;
    this.touch?.setMirrored(s.mirrorTouch);
    this.haptics.setEnabled(s.haptics);
    this.bus.emit(GAME_EVENTS.cmdSettings, {
      cameraZoom: s.cameraZoom,
      shake: s.shake,
      sound: s.sound,
      ghosts: s.ghosts,
    } satisfies SettingsCommand);
  }

  openTutorial(): void {
    this.ui('whoosh');
    progress.setTutorialSeen();
    this.state = 'tutorial';
    void this.swap(buildTutorial(this, { back: () => this.backToLanding() }));
  }

  selectMode(modeId: string): void {
    this.dailyRun = false; // a hand-built run ranks on the all-time board
    // first run on this device: brief the player on their controls first
    if (!progress.tutorialSeen) {
      progress.setTutorialSeen();
      this.pendingMode = modeId;
      this.state = 'tutorial';
      void this.swap(
        buildTutorial(this, {
          back: () => {
            this.pendingMode = null;
            this.enterModeSelect();
          },
          start: () => {
            const m = this.pendingMode!;
            this.pendingMode = null;
            this.startRun(m);
          },
        }),
      );
      return;
    }
    this.startRun(modeId);
  }

  /** Actually launch a run: announce it, tell the scene, clear the screens. */
  private startRun(modeId: string): void {
    this.ui('whoosh');
    this.state = 'playing';
    this.currentMode = modeId;
    this.maxComboX = 1;
    // clear carried-over animation state, or the fresh 0 rolls DOWN from the
    // last run's total and stale pops hang over the new run
    this.hud.reset();
    this.popups.clear();
    postEvent('run_start', { map: this.selectedArena, mode: modeId, car: this.selectedCar });
    this.settingsChanged(); // the scene reads ctx.ghosts on mode enter
    this.bus.emit(GAME_EVENTS.cmdStart, {
      modeId,
      carId: this.selectedCar,
      arenaId: this.selectedArena,
      rivalGhost: this.rivalGhost,
    });
    void this.swap(null);
    this.hud.setVisible(true);
    this.showHint(true);
  }

  /**
   * Pull the board leader's recorded line for the selected map so a Time Trial
   * can race it. Prefetched while the player is still on the mode screen, so
   * the run never waits on the network; a null result (offline, or nobody has
   * set one) just means the mode falls back to your own PB ghost.
   */
  private async refreshRivalGhost(): Promise<void> {
    const arena = this.selectedArena;
    const res = await fetchGhost(arena, 'timetrial');
    // the player may have moved on while this was in flight
    if (arena !== this.selectedArena) return;
    this.rivalGhost = res ? { track: res.ghost, name: res.name } : null;
  }

  resume(): void {
    this.state = 'playing';
    this.bus.emit(GAME_EVENTS.cmdResume);
    void this.swap(null);
    this.showHint(true);
  }

  restart(): void {
    this.state = 'playing';
    this.maxComboX = 1;
    this.hud.reset();
    this.popups.clear();
    this.bus.emit(GAME_EVENTS.cmdRestart);
    void this.swap(null);
    this.hud.setVisible(true);
    this.showHint(true);
  }

  endRun(): void {
    // the scene replies with GAME_EVENTS.results → showResults()
    this.bus.emit(GAME_EVENTS.cmdEndRun);
  }

  toMenu(): void {
    this.ui('back');
    this.bus.emit(GAME_EVENTS.cmdToMenu);
    this.hud.setVisible(false);
    this.showHint(false);
    this.state = 'modeselect';
    // pass the daily through — omitting it would drop today's card from the
    // screen on the way back from a run, until the player navigated away again
    void this.swap(buildModeSelect(this, this.selectedCar, this.selectedArena, this.daily));
  }

  // ── pause / results (driven by the game) ──────────────────────────────────────
  private showPause(): void {
    this.state = 'paused';
    this.haptics.stop(); // don't leave a buzz running under a menu
    this.showHint(false);
    void this.swap(buildPause(this));
  }

  private showResults(model: ResultsModel): void {
    this.state = 'results';
    this.haptics.stop();
    this.hud.setVisible(false);
    this.showHint(false);
    const unlocks = progress.applyResult(model, { modeId: this.currentMode, maxComboX: this.maxComboX });
    const value = rankableValue(this.currentMode, model);
    postEvent('run_end', { map: this.selectedArena, mode: this.currentMode, car: this.selectedCar, value: value ?? undefined });
    void this.swap(
      buildResults(this, model, {
        unlocks,
        rankable: value != null,
        // a daily attempt ranks on the daily board only — it must not overwrite
        // the player's all-time entry for the same map+mode
        daily: this.dailyRun,
        submit: () =>
          value == null
            ? Promise.resolve(null)
            : this.dailyRun
              ? submitDaily({
                  name: progress.playerName,
                  key: progress.playerKey,
                  car: this.selectedCar,
                  value,
                })
              : submitScore({
                  name: progress.playerName,
                  key: progress.playerKey,
                  map: this.selectedArena,
                  mode: this.currentMode,
                  car: this.selectedCar,
                  value,
                  // present only on a new personal best — that's the line worth
                  // storing for others to race
                  ghost: model.ghost,
                }),
      }),
    );
  }

  // ── transitions ───────────────────────────────────────────────────────────────
  private async swap(next: HTMLElement | null): Promise<void> {
    const prev = this.current;
    this.current = next;
    if (prev) {
      await gsap.to(prev, { opacity: 0, duration: 0.28, ease: 'power2.in' }).then();
      prev.remove();
    }
    if (next) {
      this.screenLayer.appendChild(next);
      gsap.fromTo(next, { opacity: 0 }, { opacity: 1, duration: 0.3, ease: 'power2.out' });
      const reveals = next.querySelectorAll('.reveal, .reveal-char');
      if (reveals.length) {
        gsap.from(reveals, { opacity: 0, y: 22, duration: 0.6, stagger: 0.06, ease: 'power3.out', delay: 0.08 });
      }
    }
  }

  /** Show the controls hint, then auto-fade it so it doesn't sit over the HUD
   *  instruments for the whole run (it's a learning aid, not a permanent readout). */
  private showHint(show: boolean): void {
    // touch controls live exactly as long as a run is active
    this.touch?.setVisible(show);
    if (this.hintTimer !== undefined) {
      clearTimeout(this.hintTimer);
      this.hintTimer = undefined;
    }
    this.hint.classList.toggle('hint--hidden', !show);
    if (show) {
      this.hintTimer = window.setTimeout(() => {
        this.hint.classList.add('hint--hidden');
        this.hintTimer = undefined;
      }, 5000);
    }
  }
}
