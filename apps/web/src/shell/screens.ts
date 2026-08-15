import gsap from 'gsap';
import { containsBadWord } from '@nightslide/profanity';
import {
  ARENA_LIST,
  CARS,
  PHYSICS_PRESETS,
  arenaById,
  carById,
  flagEnabled,
  milestoneLabel,
  type ArenaConfig,
  type CarModel,
} from '../config';
import type { ResultsModel } from '../game';
import { fetchDailyBoard, type DailyChallenge } from '../net/daily';
import { fetchBoard, formatValue, type SubmitResult } from '../net/leaderboard';
import { progress, type UnlockReport } from '../progress';
import { askName } from './Modal';
import { frag, makeButton, makeDeveloperCredit, type Nav } from './ui';

/**
 * Screen builders for the shell. Each returns a root element with its buttons
 * already wired to the Nav. ShellApp mounts them and runs the reveal.
 *
 * Design language: RACE CONTROL — flat near-black panels, 1px hairlines, one
 * amber accent, sharp corners, no gradients, no glow. Selection is shown by an
 * amber rule + full opacity; everything unselected sits back. Each picker
 * section (car / map) is a rail of quiet tiles plus ONE detail strip that
 * describes the selected — or tapped-locked — item, so the grid never crowds.
 */

export const MODES = [
  { id: 'playground', title: 'Playground', tag: 'Empty lot. No score, no obstacles — just practice.' },
  { id: 'scoring', title: 'Drift Session', tag: 'Chain drifts for the high score.' },
  { id: 'timetrial', title: 'Time Trial', tag: 'Race the clock through the gates.' },
  { id: 'gymkhana', title: 'Gymkhana', tag: 'Style through the trick course.' },
  { id: 'survival', title: 'Survival', tag: 'Hold the combo. Don’t die.' },
] as const;

export function modeTitle(id: string): string {
  return MODES.find((m) => m.id === id)?.title ?? id;
}

/** True for maps that have at least one rankable (board-posting) mode — the
 *  leaderboard screen only tabs maps that can actually appear on a board. */
function hasRankableMode(arena: ArenaConfig): boolean {
  return arena.modes.some((m) => m !== 'playground');
}

// ── landing ───────────────────────────────────────────────────────────────────
export function buildLanding(nav: Nav): HTMLElement {
  const s = progress.stats;
  const el = frag(`
    <section class="screen screen--landing">
      <div class="landing__inner">
        <div class="landing__kicker reveal">Midnight street drift</div>
        <h1 class="landing__title"><span class="reveal-char">NIGHT</span><span class="reveal-char accent">SLIDE</span></h1>
        <p class="landing__tag reveal">Chain the slide. Bank the combo. Take the board.</p>
        <div class="landing__cta reveal"></div>
      </div>
      <div class="landing__foot reveal">
        <div class="landing__stats">
          <span>Best ${s.bestScore.toLocaleString('en-US')}</span>
          <span class="landing__dot">/</span>
          <span>${s.runs} runs</span>
          <span class="landing__dot">/</span>
          <span>Keyboard · Gamepad · Touch</span>
        </div>
      </div>
    </section>
  `);
  el.querySelector('.landing__cta')!.append(
    makeButton(nav, 'START ENGINE', { primary: true, onClick: () => nav.enterModeSelect() }),
    makeButton(nav, 'HOW TO DRIVE', { onClick: () => nav.openTutorial() }),
    makeButton(nav, 'LEADERBOARDS', { onClick: () => nav.openLeaderboard() }),
    makeButton(nav, 'SETTINGS', { onClick: () => nav.openSettings() }),
  );
  el.querySelector('.landing__foot')!.append(makeDeveloperCredit());
  return el;
}

// ── mode select ─────────────────────────────────────────────────────────────────
export function buildModeSelect(
  nav: Nav,
  selectedCar: string,
  selectedArena: string,
  daily: DailyChallenge | null = null,
): HTMLElement {
  const el = frag(`
    <section class="screen screen--modes">
      <div class="shelf">
        <header class="shelf__head reveal">
          <button class="icon-btn" data-cursor="hover" aria-label="Back">←</button>
          <h2 class="modes__title">Build your run</h2>
          <button class="pilot" data-cursor="hover" title="Leaderboard name"></button>
        </header>

        <div class="daily-slot reveal"></div>

        <div class="sec reveal">
          <div class="sec__head"><span class="sec__no">01</span><span class="sec__name">Car</span><span class="sec__rule"></span></div>
          <div class="rail rail--cars"></div>
          <div class="detail detail--car"></div>
        </div>

        <div class="sec reveal">
          <div class="sec__head"><span class="sec__no">02</span><span class="sec__name">Map</span><span class="sec__rule"></span></div>
          <div class="rail rail--maps"></div>
          <div class="detail detail--map"></div>
        </div>

        <div class="sec reveal">
          <div class="sec__head"><span class="sec__no">03</span><span class="sec__name">Mode</span><span class="sec__rule"></span></div>
          <div class="mrows"></div>
        </div>

        <footer class="shelf__foot reveal">
          <button class="link-btn" data-cursor="hover">Leaderboards <span class="link-btn__arrow">→</span></button>
        </footer>
      </div>
    </section>
  `);
  el.querySelector('.icon-btn')!.addEventListener('click', () => {
    nav.ui('back');
    nav.backToLanding();
  });
  el.querySelector('.link-btn')!.addEventListener('click', () => nav.openLeaderboard());

  const pilot = el.querySelector('.pilot') as HTMLButtonElement;
  const renderPilot = () => {
    const name = progress.playerName;
    pilot.innerHTML = `<span class="pilot__label">${name ? 'Driver' : 'Set name'}</span><span class="pilot__name">${name ? escapeHtml(name) : '—'}</span>`;
  };
  pilot.addEventListener('click', () => {
    void askName(progress.playerName).then((name) => {
      if (name !== null) {
        progress.setPlayerName(name);
        nav.ui('confirm');
        renderPilot();
      }
    });
  });
  renderPilot();

  const carRail = el.querySelector('.rail--cars') as HTMLElement;
  const mapRail = el.querySelector('.rail--maps') as HTMLElement;
  const carDetail = el.querySelector('.detail--car') as HTMLElement;
  const mapDetail = el.querySelector('.detail--map') as HTMLElement;
  const mrows = el.querySelector('.mrows') as HTMLElement;
  let chosenCar = selectedCar;
  let chosenArena = selectedArena;

  // ── cars: quiet tiles + one detail strip ─────────────────────────────────
  const markTiles = (rail: HTMLElement, id: string) =>
    rail.querySelectorAll('.tile').forEach((t) => t.classList.toggle('tile--on', (t as HTMLElement).dataset.id === id));

  const renderCarDetail = (car: CarModel) => {
    const unlocked = progress.isCarUnlocked(car.id);
    if (!unlocked && car.unlock) {
      carDetail.innerHTML = `
        <span class="detail__name">${car.name}</span>
        <span class="detail__lock">Locked — ${milestoneLabel(car.unlock)}</span>
        <span class="detail__meter"><i style="transform:scaleX(${progress.milestoneProgress(car.unlock).toFixed(3)})"></i></span>`;
      return;
    }
    const s = carSpecs(car);
    const bar = (label: string, v: number) =>
      `<span class="spec"><em>${label}</em><span class="spec__bar"><i style="transform:scaleX(${v.toFixed(2)})"></i></span></span>`;
    carDetail.innerHTML = `
      <span class="detail__name">${car.name}</span>
      <span class="detail__blurb">${car.blurb}</span>
      <span class="detail__specs">${bar('Speed', s.spd)}${bar('Angle', s.ang)}${bar('Control', s.ctl)}</span>`;
  };

  const renderCars = () => {
    carRail.innerHTML = '';
    for (const car of CARS) {
      const unlocked = progress.isCarUnlocked(car.id);
      const tile = frag(`
        <button class="tile${car.id === chosenCar ? ' tile--on' : ''}${unlocked ? '' : ' tile--locked'}" data-cursor="hover" data-id="${car.id}">
          ${carArt(car)}
          <span class="tile__name">${car.name}</span>
          ${unlocked ? '' : '<span class="tile__lock">Locked</span>'}
        </button>`);
      tile.addEventListener('click', () => {
        renderCarDetail(car);
        if (!unlocked) {
          nav.ui('back');
          bump(tile);
          return;
        }
        nav.ui('hover');
        chosenCar = car.id;
        nav.selectCar(car.id);
        markTiles(carRail, car.id);
      });
      carRail.appendChild(tile);
    }
  };

  // ── maps: minimap tiles + one detail strip ───────────────────────────────
  const renderMapDetail = (arena: ArenaConfig) => {
    const released = flagEnabled(arena.flag);
    const unlocked = progress.isArenaUnlocked(arena.id);
    if (!released) {
      mapDetail.innerHTML = `
        <span class="detail__name">${arena.name}</span>
        <span class="detail__lock">Coming in a future update.</span>`;
      return;
    }
    if (!unlocked && arena.unlock) {
      mapDetail.innerHTML = `
        <span class="detail__name">${arena.name}</span>
        <span class="detail__lock">Locked — ${milestoneLabel(arena.unlock)}</span>
        <span class="detail__meter"><i style="transform:scaleX(${progress.milestoneProgress(arena.unlock).toFixed(3)})"></i></span>`;
      return;
    }
    mapDetail.innerHTML = `
      <span class="detail__name">${arena.name}</span>
      <span class="detail__blurb">${arena.blurb}</span>`;
  };

  const renderMaps = () => {
    mapRail.innerHTML = '';
    for (const arena of ARENA_LIST) {
      const released = flagEnabled(arena.flag);
      const unlocked = progress.isArenaUnlocked(arena.id);
      const tile = frag(`
        <button class="tile tile--map${arena.id === chosenArena ? ' tile--on' : ''}${unlocked ? '' : ' tile--locked'}" data-cursor="hover" data-id="${arena.id}">
          ${arenaSvg(arena)}
          <span class="tile__name">${arena.name}</span>
          ${released ? (unlocked ? '' : '<span class="tile__lock">Locked</span>') : '<span class="tile__lock tile__lock--soon">Soon</span>'}
        </button>`);
      tile.addEventListener('click', () => {
        renderMapDetail(arena);
        if (!unlocked) {
          nav.ui('back');
          bump(tile);
          return;
        }
        nav.ui('hover');
        chosenArena = arena.id;
        nav.selectArena(arena.id);
        markTiles(mapRail, arena.id);
        renderModeRows();
      });
      mapRail.appendChild(tile);
    }
  };

  // ── modes: flat rows for the selected map ────────────────────────────────
  const renderModeRows = () => {
    mrows.innerHTML = '';
    const offered = arenaById(chosenArena).modes;
    offered.forEach((id, i) => {
      const meta = MODES.find((m) => m.id === id);
      if (!meta) return;
      const isPlayground = meta.id === 'playground';
      const pg = isPlayground ? progress.getPlaygroundProgress() : null;
      const tagText = pg ? `${meta.tag} [${pg.done}/${pg.total} cleared]` : meta.tag;
      const row = frag(`
        <button class="mrow" data-cursor="hover">
          <span class="mrow__no">0${i + 1}</span>
          <span class="mrow__title">${meta.title}</span>
          <span class="mrow__tag">${tagText}</span>
          <span class="mrow__go">→</span>
        </button>`);
      row.addEventListener('pointerenter', () => nav.ui('hover'));
      row.addEventListener('click', () => {
        nav.ui('confirm');
        nav.selectMode(meta.id);
      });
      mrows.appendChild(row);
    });
  };

  // ── daily challenge: one fixed combo for everyone, unlocks ignored ────────
  // Sits above the build-your-run shelf because it's a shortcut past it: the
  // car and map are already decided, you just drive. Hidden entirely when the
  // API is unreachable (fetchDaily returned null).
  const renderDaily = () => {
    const slot = el.querySelector('.daily-slot') as HTMLElement;
    if (!daily) {
      slot.remove();
      return;
    }
    const arena = arenaById(daily.map);
    const car = carById(daily.car);
    const meta = MODES.find((m) => m.id === daily.mode);
    const locked = !progress.isCarUnlocked(car.id) || !progress.isArenaUnlocked(arena.id);
    slot.innerHTML = `
      <button class="daily" data-cursor="hover">
        <span class="daily__tag">Daily</span>
        <span class="daily__combo">
          <b>${escapeHtml(meta?.title ?? daily.mode)}</b>
          <span class="daily__sep">·</span>${escapeHtml(arena.name)}
          <span class="daily__sep">·</span>${escapeHtml(car.name)}
        </span>
        ${locked ? '<span class="daily__free">unlocked for today</span>' : ''}
        <span class="daily__go">→</span>
      </button>`;
    const btn = slot.querySelector('.daily') as HTMLButtonElement;
    btn.addEventListener('pointerenter', () => nav.ui('hover'));
    btn.addEventListener('click', () => {
      nav.ui('confirm');
      nav.startDaily();
    });
  };

  renderDaily();
  renderCars();
  renderMaps();
  renderModeRows();
  renderCarDetail(carById(chosenCar));
  renderMapDetail(arenaById(chosenArena));
  return el;
}

/** A quick "denied" shake on a locked tile. */
function bump(el: HTMLElement): void {
  gsap.fromTo(el, { x: -4 }, { x: 0, duration: 0.4, ease: 'elastic.out(1.6, 0.4)' });
}

/** Top-down minimap built straight from the arena data (bounds + props + spawn). */
function arenaSvg(arena: ArenaConfig): string {
  const pad = 3;
  const vw = 76;
  const vh = (arena.height / arena.width) * vw;
  const sx = (vw - pad * 2) / arena.width;
  const sy = (vh - pad * 2) / arena.height;
  const propColor = (kind: string) => (kind === 'pillar' ? '#34d1c4' : kind === 'wall' ? '#3a444e' : '#ffa033');
  const props = arena.props
    .map((p) => {
      const x = pad + p.x * sx;
      const y = pad + p.y * sy;
      const w = Math.max(1, p.w * sx);
      const h = Math.max(1, p.h * sy);
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" fill="${propColor(p.kind)}" opacity="0.85"/>`;
    })
    .join('');
  const spawnX = pad + arena.spawn.x * sx;
  const spawnY = pad + arena.spawn.y * sy;
  let track = '';
  let bg = '#0b0f14';
  if (arena.track) {
    bg = '#141d0e';
    const pts = arena.track.centerline.map((p) => `${(pad + p.x * sx).toFixed(1)},${(pad + p.y * sy).toFixed(1)}`).join(' ');
    const tw = Math.max(3, arena.track.width * sx * 0.8);
    track = `<polygon points="${pts}" fill="none" stroke="#8b929c" stroke-width="${tw.toFixed(1)}" stroke-linejoin="round" />`;
  }
  return `<svg class="tile__art tile__art--map" viewBox="0 0 ${vw} ${vh.toFixed(1)}" aria-hidden="true">
    <rect x="0.5" y="0.5" width="${vw - 1}" height="${(vh - 1).toFixed(1)}" fill="${bg}" stroke="#2a333c"/>
    ${track}
    ${props}
    <circle cx="${spawnX.toFixed(1)}" cy="${spawnY.toFixed(1)}" r="2" fill="#eef3f6"/>
  </svg>`;
}

/** Derived 0..1 feel ratings for the detail spec bars — purely cosmetic, read
 *  off the same handling numbers the sim uses so the bars never lie. */
function carSpecs(car: CarModel): { spd: number; ang: number; ctl: number } {
  const base = PHYSICS_PRESETS.drift;
  const h = { ...base, ...car.handling };
  const clamp01 = (v: number) => Math.max(0.08, Math.min(1, v));
  return {
    spd: clamp01((h.topSpeed - 460) / (650 - 460)),
    ang: clamp01(0.55 * ((940 - h.rearGripMax) / 240) + 0.45 * ((h.throttleSteerHold - 0.35) / 0.3)),
    ctl: clamp01((h.driftAssist - 0.6) / 0.25),
  };
}

/** Tile artwork: the vector sprite (nose +x) if the model ships one, else the
 *  procedural SVG silhouette. */
function carArt(car: CarModel): string {
  if (car.spriteAsset) {
    return `<img class="tile__art" src="${car.spriteAsset}" alt="" />`;
  }
  const body = hex(car.body);
  const accent = hex(car.accent);
  const glass = hex(car.glass);
  return `<svg class="tile__art" viewBox="0 0 84 48" aria-hidden="true">
    <rect x="14" y="3" width="18" height="6" fill="#0a0a10"/>
    <rect x="14" y="39" width="18" height="6" fill="#0a0a10"/>
    <rect x="52" y="3" width="18" height="6" fill="#0a0a10"/>
    <rect x="52" y="39" width="18" height="6" fill="#0a0a10"/>
    <rect x="6" y="8" width="72" height="32" rx="14" fill="${body}"/>
    <rect x="26" y="14" width="30" height="20" rx="6" fill="${glass}"/>
    <rect x="8" y="22" width="68" height="1.6" fill="${accent}" opacity="0.85"/>
    <rect x="72" y="14" width="3" height="6" fill="#fdfbff"/>
    <rect x="72" y="28" width="3" height="6" fill="#fdfbff"/>
  </svg>`;
}

function hex(n: number): string {
  return `#${n.toString(16).padStart(6, '0')}`;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ── leaderboards ────────────────────────────────────────────────────────────────
export function buildLeaderboard(nav: Nav, initialArena: string, initialMode: string): HTMLElement {
  const el = frag(`
    <section class="screen screen--boards">
      <div class="shelf">
        <header class="shelf__head reveal">
          <button class="icon-btn" data-cursor="hover" aria-label="Back">←</button>
          <h2 class="modes__title">Leaderboards</h2>
          <span class="shelf__spacer"></span>
        </header>
        <div class="boards__tabs reveal">
          <div class="boards__row boards__row--maps"></div>
          <div class="boards__row boards__row--modes"></div>
        </div>
        <div class="boards__table reveal"></div>
      </div>
    </section>
  `);
  el.querySelector('.icon-btn')!.addEventListener('click', () => {
    nav.ui('back');
    nav.enterModeSelect();
  });

  const mapRow = el.querySelector('.boards__row--maps') as HTMLElement;
  const modeRow = el.querySelector('.boards__row--modes') as HTMLElement;
  const table = el.querySelector('.boards__table') as HTMLElement;

  const releasedArenas = ARENA_LIST.filter((a) => flagEnabled(a.flag) && hasRankableMode(a));
  let map = releasedArenas.some((a) => a.id === initialArena) ? initialArena : releasedArenas[0]!.id;
  let mode = initialMode;
  let epoch = 0;
  /** The DAILY tab is a pseudo-map: one board, combo fixed by the server. */
  let showDaily = false;
  let dailyCombo: DailyChallenge | null = null;

  const ensureModeValid = () => {
    const offered = arenaById(map).modes;
    if (!offered.includes(mode)) mode = offered[0]!;
  };

  const renderTabs = () => {
    mapRow.innerHTML = '';
    const dailyTab = frag(`<button class="tab tab--daily${showDaily ? ' tab--on' : ''}" data-cursor="hover">Daily</button>`);
    dailyTab.addEventListener('click', () => {
      nav.ui('hover');
      showDaily = true;
      renderTabs();
      void renderBoard();
    });
    mapRow.appendChild(dailyTab);
    for (const a of releasedArenas) {
      const b = frag(`<button class="tab${!showDaily && a.id === map ? ' tab--on' : ''}" data-cursor="hover">${a.name}</button>`);
      b.addEventListener('click', () => {
        nav.ui('hover');
        showDaily = false;
        map = a.id;
        ensureModeValid();
        renderTabs();
        void renderBoard();
      });
      mapRow.appendChild(b);
    }
    modeRow.innerHTML = '';
    if (showDaily) {
      // the daily's combo is fixed by the server — show it, don't offer tabs
      modeRow.innerHTML = dailyCombo
        ? `<span class="boards__fixed">${modeTitle(dailyCombo.mode)} · ${escapeHtml(arenaById(dailyCombo.map).name)} · ${escapeHtml(carById(dailyCombo.car).name)} · resets 00:00 UTC</span>`
        : `<span class="boards__fixed">Today's challenge</span>`;
      return;
    }
    for (const id of arenaById(map).modes) {
      const b = frag(`<button class="tab tab--mode${id === mode ? ' tab--on' : ''}" data-cursor="hover">${modeTitle(id)}</button>`);
      b.addEventListener('click', () => {
        nav.ui('hover');
        mode = id;
        renderTabs();
        void renderBoard();
      });
      modeRow.appendChild(b);
    }
  };

  const renderBoard = async () => {
    const my = ++epoch;
    table.innerHTML = `<div class="boards__empty">Loading…</div>`;
    const daily = showDaily ? await fetchDailyBoard(progress.playerName || undefined) : null;
    const res = showDaily ? daily : await fetchBoard(map, mode, progress.playerName || undefined);
    if (my !== epoch) return; // a newer tab click superseded this fetch
    if (!res) {
      table.innerHTML = `<div class="boards__empty">Leaderboards are offline right now.<br/>Your runs still count locally.</div>`;
      return;
    }
    // the daily board reports which combo it belongs to — label the tabs with it
    if (daily) {
      dailyCombo = daily.challenge;
      renderTabs();
    }
    // values format by the mode being ranked, which the daily carries itself
    const valueMode = daily ? daily.challenge.mode : mode;
    if (res.board.length === 0) {
      table.innerHTML = `<div class="boards__empty">No times set yet.<br/>Be the first name on the board.</div>`;
      return;
    }
    const me = progress.playerName;
    const rows = res.board
      .map((r) => {
        const mine = me && r.name === me;
        const carName = r.car ? carById(r.car).name : '—';
        return `<div class="brow${mine ? ' brow--me' : ''}${r.rank <= 3 ? ` brow--p${r.rank}` : ''}">
          <span class="brow__rank">${r.rank}</span>
          <span class="brow__name">${escapeHtml(r.name)}</span>
          <span class="brow__car">${carName}</span>
          <span class="brow__value">${formatValue(valueMode, r.value)}</span>
        </div>`;
      })
      .join('');
    const meRow =
      res.me && !res.board.some((r) => me && r.name === me)
        ? `<div class="brow brow--me brow--gap">
            <span class="brow__rank">${res.me.rank}</span>
            <span class="brow__name">${escapeHtml(me)}</span>
            <span class="brow__car"></span>
            <span class="brow__value">${formatValue(valueMode, res.me.value)}</span>
          </div>`
        : '';
    table.innerHTML = rows + meRow;
  };

  ensureModeValid();
  renderTabs();
  void renderBoard();
  return el;
}

// ── settings ────────────────────────────────────────────────────────────────────
/**
 * Settings shelf. Every control writes straight through to the profile and then
 * tells the Nav, so a change applies live — including mid-run, since this screen
 * is reachable from the pause panel. Defaults reproduce the original behaviour,
 * so "Restore defaults" is always a safe way out.
 */
export function buildSettings(nav: Nav): HTMLElement {
  const el = frag(`
    <section class="screen screen--settings">
      <div class="shelf">
        <header class="shelf__head reveal">
          <button class="icon-btn" data-cursor="hover" aria-label="Back">←</button>
          <h2 class="modes__title">Settings</h2>
          <span class="shelf__spacer"></span>
        </header>

        <div class="sec reveal">
          <div class="sec__head"><span class="sec__no">01</span><span class="sec__name">Camera</span><span class="sec__rule"></span></div>
          <div class="opts opts--camera"></div>
        </div>

        <div class="sec reveal">
          <div class="sec__head"><span class="sec__no">02</span><span class="sec__name">Feedback</span><span class="sec__rule"></span></div>
          <div class="opts opts--feedback"></div>
        </div>

        <div class="sec reveal">
          <div class="sec__head"><span class="sec__no">03</span><span class="sec__name">Driving</span><span class="sec__rule"></span></div>
          <div class="opts opts--driving"></div>
        </div>

        <footer class="shelf__foot reveal">
          <button class="link-btn link-btn--quiet" data-cursor="hover">Restore defaults</button>
        </footer>
      </div>
    </section>
  `);
  el.querySelector('.icon-btn')!.addEventListener('click', () => {
    nav.ui('back');
    nav.closeSettings();
  });

  const camera = el.querySelector('.opts--camera') as HTMLElement;
  const feedback = el.querySelector('.opts--feedback') as HTMLElement;
  const driving = el.querySelector('.opts--driving') as HTMLElement;

  const render = () => {
    const s = progress.settings;
    camera.replaceChildren(
      slider(nav, 'Zoom', 'How much of the map fits on screen.', s.cameraZoom, 0.6, 1.6, 0.05, pct, (v) =>
        progress.setSetting('cameraZoom', v),
      ),
      slider(nav, 'Screen shake', 'Drift shimmer and impact kick. 0 turns it off.', s.shake, 0, 1.5, 0.1, pct, (v) =>
        progress.setSetting('shake', v),
      ),
    );
    feedback.replaceChildren(
      toggle(nav, 'Sound', 'Engine, tires and UI.', s.sound, (v) => progress.setSetting('sound', v)),
      toggle(nav, 'Rumble', 'Vibration on impacts, where the device supports it.', s.haptics, (v) =>
        progress.setSetting('haptics', v),
      ),
    );
    const rows = [
      toggle(nav, 'Ghost car', 'Race the leader’s line (or your own best) in Time Trial.', s.ghosts, (v) =>
        progress.setSetting('ghosts', v),
      ),
    ];
    // only worth offering where the on-screen controls actually exist
    if (isTouchDevice()) {
      rows.push(
        toggle(nav, 'Left-handed layout', 'Steering on the right, throttle on the left.', s.mirrorTouch, (v) =>
          progress.setSetting('mirrorTouch', v),
        ),
      );
    }
    driving.replaceChildren(...rows);
  };

  el.querySelector('.link-btn')!.addEventListener('click', () => {
    nav.ui('back');
    progress.resetSettings();
    nav.settingsChanged();
    render();
  });

  render();
  return el;
}

function pct(v: number): string {
  return `${Math.round(v * 100)}%`;
}

function isTouchDevice(): boolean {
  return 'ontouchstart' in window || navigator.maxTouchPoints > 0;
}

/** One labelled on/off row. */
function toggle(nav: Nav, label: string, hint: string, value: boolean, set: (v: boolean) => void): HTMLElement {
  const row = frag(`
    <div class="opt">
      <span class="opt__text"><b>${label}</b><em>${hint}</em></span>
      <button class="sw${value ? ' sw--on' : ''}" role="switch" aria-checked="${value}" data-cursor="hover">
        <span class="sw__knob"></span>
      </button>
    </div>`);
  const btn = row.querySelector('.sw') as HTMLButtonElement;
  let on = value;
  btn.addEventListener('click', () => {
    on = !on;
    btn.classList.toggle('sw--on', on);
    btn.setAttribute('aria-checked', String(on));
    nav.ui('confirm');
    set(on);
    nav.settingsChanged();
  });
  return row;
}

/** One labelled slider row with a live readout. */
function slider(
  nav: Nav,
  label: string,
  hint: string,
  value: number,
  min: number,
  max: number,
  step: number,
  format: (v: number) => string,
  set: (v: number) => void,
): HTMLElement {
  const row = frag(`
    <div class="opt">
      <span class="opt__text"><b>${label}</b><em>${hint}</em></span>
      <span class="opt__slider">
        <input type="range" min="${min}" max="${max}" step="${step}" value="${value}" aria-label="${label}" data-cursor="hover" />
        <span class="opt__value">${format(value)}</span>
      </span>
    </div>`);
  const input = row.querySelector('input') as HTMLInputElement;
  const out = row.querySelector('.opt__value') as HTMLElement;
  // `input` applies live (you feel the zoom change behind the menu); the sound
  // is left to `change` so dragging doesn't machine-gun the UI blip
  input.addEventListener('input', () => {
    const v = Number(input.value);
    out.textContent = format(v);
    set(v);
    nav.settingsChanged();
  });
  input.addEventListener('change', () => nav.ui('confirm'));
  return row;
}

// ── pause ─────────────────────────────────────────────────────────────────────
export function buildPause(nav: Nav): HTMLElement {
  const el = frag(`
    <section class="screen screen--pause">
      <div class="panel">
        <h2 class="panel__title reveal">Paused</h2>
        <div class="panel__actions reveal"></div>
      </div>
    </section>
  `);
  const actions = el.querySelector('.panel__actions')!;
  actions.append(
    makeButton(nav, 'Resume', { primary: true, onClick: () => nav.resume() }),
    makeButton(nav, 'View Map', { onClick: () => nav.requestMap() }),
    makeButton(nav, 'Restart', { onClick: () => nav.restart() }),
    makeButton(nav, 'Settings', { onClick: () => nav.openSettings() }),
    makeButton(nav, 'End run', { onClick: () => nav.endRun() }),
  );
  return el;
}

// ── map overlay ─────────────────────────────────────────────────────────────────
export function renderFullMapSvg(
  arena: ArenaConfig,
  car?: { x: number; y: number; heading: number },
  trail?: number[][],
): string {
  const pad = 16;
  const vw = 640;
  const vh = (arena.height / arena.width) * vw;
  const sx = (vw - pad * 2) / arena.width;
  const sy = (vh - pad * 2) / arena.height;
  const propColor = (kind: string) => (kind === 'pillar' ? '#34d1c4' : kind === 'wall' ? '#3a444e' : '#ffa033');

  const props = arena.props
    .map((p) => {
      const x = pad + p.x * sx;
      const y = pad + p.y * sy;
      const w = Math.max(2, p.w * sx);
      const h = Math.max(2, p.h * sy);
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" fill="${propColor(p.kind)}" stroke="rgba(0,0,0,0.6)" stroke-width="1" opacity="0.9"/>`;
    })
    .join('');

  const spawnX = pad + arena.spawn.x * sx;
  const spawnY = pad + arena.spawn.y * sy;
  const spawnAngle = ((arena.spawn.heading * 180) / Math.PI).toFixed(1);

  let track = '';
  let bg = '#080b0f';
  if (arena.track) {
    bg = '#0f1710';
    const pts = arena.track.centerline.map((p) => `${(pad + p.x * sx).toFixed(1)},${(pad + p.y * sy).toFixed(1)}`).join(' ');
    const tw = Math.max(8, arena.track.width * sx * 0.85);
    track = `<polygon points="${pts}" fill="none" stroke="#5a6772" stroke-width="${tw.toFixed(1)}" stroke-linejoin="round" opacity="0.7" />
             <polygon points="${pts}" fill="none" stroke="#eef3f6" stroke-width="1.5" stroke-dasharray="8,6" stroke-linejoin="round" opacity="0.4" />`;
  }

  // the lines laid this run — drawn under the car marker, twice: a soft wide
  // pass for the rubber and a bright thin one so a single pass still reads
  const rubber = (trail ?? [])
    .map((seg) => {
      const pts: string[] = [];
      for (let i = 0; i < seg.length; i += 2) {
        pts.push(`${(pad + seg[i]! * sx).toFixed(1)},${(pad + seg[i + 1]! * sy).toFixed(1)}`);
      }
      const d = pts.join(' ');
      return `<polyline points="${d}" fill="none" stroke="#ffa033" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" opacity="0.14"/>
              <polyline points="${d}" fill="none" stroke="#ffcf5c" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" opacity="0.55"/>`;
    })
    .join('');

  let carMarker = '';
  if (car) {
    const cx = pad + car.x * sx;
    const cy = pad + car.y * sy;
    const deg = ((car.heading * 180) / Math.PI).toFixed(1);
    carMarker = `
      <g transform="translate(${cx.toFixed(1)}, ${cy.toFixed(1)}) rotate(${deg})">
        <circle cx="0" cy="0" r="16" fill="#ffa033" opacity="0.2">
          <animate attributeName="r" values="10;22;10" dur="2s" repeatCount="indefinite" />
          <animate attributeName="opacity" values="0.35;0.05;0.35" dur="2s" repeatCount="indefinite" />
        </circle>
        <path d="M 13 0 L -9 -8 L -5 0 L -9 8 Z" fill="#ffcf5c" stroke="#05070a" stroke-width="1.5" />
        <circle cx="0" cy="0" r="3" fill="#ffffff" />
      </g>
    `;
  }

  return `<svg class="map-modal__svg" viewBox="0 0 ${vw} ${vh.toFixed(1)}" aria-hidden="true">
    <defs>
      <pattern id="map-grid" width="40" height="40" patternUnits="userSpaceOnUse">
        <path d="M 40 0 L 0 0 0 40" fill="none" stroke="rgba(151,164,176,0.07)" stroke-width="1"/>
      </pattern>
    </defs>
    <rect x="0.5" y="0.5" width="${vw - 1}" height="${(vh - 1).toFixed(1)}" fill="${bg}" stroke="#2a333c" stroke-width="1.5"/>
    <rect x="0.5" y="0.5" width="${vw - 1}" height="${(vh - 1).toFixed(1)}" fill="url(#map-grid)"/>
    ${track}
    ${rubber}
    ${props}
    <g transform="translate(${spawnX.toFixed(1)}, ${spawnY.toFixed(1)}) rotate(${spawnAngle})">
      <circle cx="0" cy="0" r="7" fill="none" stroke="#34d1c4" stroke-width="1.5" stroke-dasharray="3,2" />
      <path d="M 8 0 L -5 -5 L -2 0 L -5 5 Z" fill="#34d1c4" opacity="0.85" />
    </g>
    ${carMarker}
  </svg>`;
}

export function buildMapOverlay(
  nav: Nav,
  arenaId: string,
  carPose?: { x: number; y: number; heading: number },
  trail?: number[][],
  /** Opened from the pause panel — closing goes back there, not into the run. */
  fromPause = false,
): HTMLElement {
  const arena = arenaById(arenaId);
  const hasTrail = (trail?.length ?? 0) > 0;
  const back = fromPause ? 'Back' : 'Resume';
  const el = frag(`
    <section class="screen screen--map">
      <div class="map-modal panel reveal">
        <div class="map-modal__header">
          <div class="map-modal__info">
            <span class="map-modal__tag">TACTICAL OVERLAY</span>
            <h2 class="map-modal__title">${escapeHtml(arena.name)}</h2>
            <span class="map-modal__dim">${arena.width}m × ${arena.height}m</span>
          </div>
          <div class="map-modal__legend">
            <span class="legend-item"><i class="legend-dot legend-dot--player"></i> YOU</span>
            <span class="legend-item"><i class="legend-dot legend-dot--spawn"></i> SPAWN</span>
            <span class="legend-item"><i class="legend-dot legend-dot--pillar"></i> PILLAR</span>
            <span class="legend-item"><i class="legend-dot legend-dot--wall"></i> WALL / BARRIER</span>
            ${hasTrail ? '<span class="legend-item"><i class="legend-dot legend-dot--line"></i> YOUR LINES</span>' : ''}
          </div>
        </div>
        <div class="map-modal__viewport">
          ${renderFullMapSvg(arena, carPose, trail)}
        </div>
        <div class="map-modal__footer">
          <span class="map-modal__hint">Press <kbd>ESC</kbd> or <kbd>TAB</kbd> / <kbd>N</kbd> to ${back.toLowerCase()}</span>
          <div class="map-modal__actions"></div>
        </div>
      </div>
    </section>
  `);

  const actions = el.querySelector('.map-modal__actions')!;
  actions.appendChild(
    makeButton(nav, back, { primary: true, onClick: () => nav.closeMap() }),
  );

  el.addEventListener('click', (e) => {
    if (e.target === el) {
      nav.closeMap();
    }
  });

  return el;
}

// ── results ─────────────────────────────────────────────────────────────────────
export interface ResultsCtx {
  unlocks: UnlockReport;
  /** Whether this run produced a rankable value for the global board. */
  rankable: boolean;
  /** True when the run was a daily attempt — it ranks on the daily board. */
  daily?: boolean;
  /** Submit the run under the profile name; `'taken'` = name claimed by
   *  another device, null = offline. */
  submit: () => Promise<SubmitResult | 'taken' | null>;
}

export function buildResults(nav: Nav, model: ResultsModel, ctx: ResultsCtx): HTMLElement {
  const stats = model.stats
    .map((s) => `<div class="result-stat${s.highlight ? ' result-stat--hi' : ''}"><span>${s.label}</span><b>${s.value}</b></div>`)
    .join('');
  const unlockToasts = [
    ...ctx.unlocks.newCars.map((c) => `<div class="results__unlock reveal">New car unlocked — <b>${c.name}</b></div>`),
    ...ctx.unlocks.newArenas.map((a) => `<div class="results__unlock reveal">New map unlocked — <b>${a.name}</b></div>`),
  ].join('');
  const el = frag(`
    <section class="screen screen--results">
      <div class="panel">
        ${model.isNewBest ? '<div class="results__badge reveal">New best</div>' : ''}
        <h2 class="panel__title reveal">${model.title}</h2>
        <div class="results__score reveal">${model.headline ?? (model.score ?? 0).toLocaleString('en-US')}</div>
        <div class="results__stats reveal">${stats}</div>
        ${unlockToasts}
        ${ctx.rankable ? '<div class="results__rank reveal"></div>' : ''}
        <div class="panel__actions reveal"></div>
      </div>
    </section>
  `);
  el.querySelector('.panel__actions')!.append(
    makeButton(nav, 'Retry', { primary: true, onClick: () => nav.restart() }),
    makeButton(nav, 'Menu', { onClick: () => nav.toMenu() }),
  );
  if (ctx.rankable) wireRank(el.querySelector('.results__rank') as HTMLElement, nav, ctx);
  return el;
}

/** The global-rank strip on the results panel: submits when a name is set,
 *  offers a one-field name form when it isn't, degrades quietly when offline. */
function wireRank(box: HTMLElement, nav: Nav, ctx: ResultsCtx): void {
  const post = () => {
    box.textContent = 'Posting to the board…';
    void ctx.submit().then((res) => {
      if (res === 'taken') {
        // someone else owns this name — pick another and repost right here
        showNameForm(`“${escapeHtml(progress.playerName)}” is taken — try another`);
        return;
      }
      const board = ctx.daily ? "today's daily" : 'global';
      box.innerHTML = res
        ? `<span class="results__rank-badge">#${res.rank}</span> ${board} — ${escapeHtml(progress.playerName)}`
        : `<span class="results__rank-off">Board offline — run saved locally</span>`;
    });
  };

  const showNameForm = (hint?: string) => {
    box.innerHTML = `
      ${hint ? `<div class="rank-form__hint">${hint}</div>` : ''}
      <form class="rank-form">
        <input class="rank-form__input" maxlength="16" placeholder="Name for the board" aria-label="Leaderboard name" />
        <button class="rank-form__go" type="submit" data-cursor="hover">POST</button>
      </form>`;
    const input = box.querySelector('input')!;
    box.querySelector('form')!.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = input.value.trim();
      if (name.length < 2 || containsBadWord(name)) {
        showNameForm(name.length < 2 ? 'At least 2 characters.' : 'That name is not allowed.');
        return;
      }
      progress.setPlayerName(name);
      nav.ui('confirm');
      post();
    });
    input.focus();
  };

  if (progress.playerName) post();
  else showNameForm();
}
