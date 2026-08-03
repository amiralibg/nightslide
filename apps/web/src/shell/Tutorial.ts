import { MODES } from './screens';
import { TouchControls } from './TouchControls';
import { frag, makeButton, type Nav } from './ui';

/**
 * Driver briefing — the one-time tutorial. Device-specific by construction: it
 * renders the control scheme of whatever the player is actually holding
 * (touch buttons, keyboard, and a gamepad section when one is connected), then
 * explains how drifting and scoring work. Shown automatically before a
 * player's very first run, and re-openable from the landing screen.
 */

export interface TutorialCtx {
  /** Where to return when the briefing is dismissed. */
  back: () => void;
  /** Present when the briefing gates a run — the CTA starts that run. */
  start?: () => void;
}

interface ControlRow {
  keys: string[];
  /** Rendered as on-screen button labels instead of key caps (touch). */
  buttons?: boolean;
  action: string;
}

function gamepadConnected(): boolean {
  try {
    return [...(navigator.getGamepads?.() ?? [])].some((p) => p !== null);
  } catch {
    return false;
  }
}

function controlRows(): { badge: string; rows: ControlRow[]; pad: ControlRow[] | null } {
  if (TouchControls.isTouch()) {
    return {
      badge: 'Touch controls',
      rows: [
        { keys: ['◀', '▶'], buttons: true, action: 'Steer — left thumb' },
        { keys: ['GAS'], buttons: true, action: 'Throttle — hold it, right thumb' },
        { keys: ['DRIFT'], buttons: true, action: 'Handbrake — tap while turning to break the rear loose' },
        { keys: ['REV'], buttons: true, action: 'Brake / reverse' },
        { keys: ['II'], buttons: true, action: 'Pause — top of the screen' },
      ],
      pad: null,
    };
  }
  const rows: ControlRow[] = [
    { keys: ['W', '↑'], action: 'Throttle' },
    { keys: ['S', '↓'], action: 'Brake / reverse' },
    { keys: ['A', 'D', '←', '→'], action: 'Steer' },
    { keys: ['SPACE'], action: 'Handbrake — tap while turning to break the rear loose' },
    { keys: ['ESC'], action: 'Pause' },
    { keys: ['T'], action: 'Reset the car to spawn' },
    { keys: ['R'], action: 'Restart the run' },
    { keys: ['M'], action: 'Mute' },
  ];
  const pad: ControlRow[] | null = gamepadConnected()
    ? [
        { keys: ['RT'], action: 'Throttle' },
        { keys: ['LT'], action: 'Brake / reverse' },
        { keys: ['LEFT STICK'], action: 'Steer' },
        { keys: ['A'], action: 'Handbrake' },
        { keys: ['START'], action: 'Pause' },
      ]
    : null;
  return { badge: pad ? 'Keyboard · gamepad connected' : 'Keyboard', rows, pad };
}

function renderRows(rows: ControlRow[]): string {
  return rows
    .map((r) => {
      const chips = r.keys
        .map((k) => `<span class="tut-kbd${r.buttons ? ' tut-kbd--btn' : ''}">${k}</span>`)
        .join('');
      return `<div class="tut-row"><span class="tut-row__keys">${chips}</span><span class="tut-row__action">${r.action}</span></div>`;
    })
    .join('');
}

export function buildTutorial(nav: Nav, ctx: TutorialCtx): HTMLElement {
  const { badge, rows, pad } = controlRows();

  const steps = [
    ['Build speed', 'Hold the throttle — drifts need momentum.'],
    ['Break it loose', 'Steer, then tap the handbrake. The rear snaps out and the slide starts.'],
    ['Ride the slide', 'Keep the throttle in and steer toward where you want to go — the car holds the angle. Lift off and it straightens.'],
  ]
    .map(
      ([t, d], i) => `
      <div class="tut-step">
        <span class="tut-step__no">0${i + 1}</span>
        <span class="tut-step__body"><b>${t}</b> — ${d}</span>
      </div>`,
    )
    .join('');

  const scoring = [
    ['Drift to earn', 'While sliding, points rack up and the combo multiplier climbs.'],
    ['It banks itself', 'When the slide ends, the chain banks after a short grace window.'],
    ['Walls break chains', 'Hit anything and the live chain is lost — banked score is safe.'],
    ['Style pays', 'Near misses, switchbacks and 360°s drop bonuses into the chain.'],
  ]
    .map(
      ([t, d]) => `
      <div class="tut-row tut-row--wide">
        <span class="tut-row__title">${t}</span>
        <span class="tut-row__action">${d}</span>
      </div>`,
    )
    .join('');

  const modes = MODES.map(
    (m, i) => `
    <div class="tut-row tut-row--wide">
      <span class="tut-row__title"><span class="tut-row__no">0${i + 1}</span>${m.title}</span>
      <span class="tut-row__action">${m.tag}</span>
    </div>`,
  ).join('');

  const el = frag(`
    <section class="screen screen--tutorial">
      <div class="shelf">
        <header class="shelf__head reveal">
          <button class="icon-btn" data-cursor="hover" aria-label="Back">←</button>
          <h2 class="modes__title">Driver briefing</h2>
          <span class="shelf__spacer"></span>
        </header>

        <div class="sec reveal">
          <div class="sec__head">
            <span class="sec__no">01</span><span class="sec__name">Your controls</span>
            <span class="tut-badge">${badge}</span><span class="sec__rule"></span>
          </div>
          <div class="tut-rows">${renderRows(rows)}</div>
          ${pad ? `<div class="tut-sub">Gamepad</div><div class="tut-rows">${renderRows(pad)}</div>` : ''}
        </div>

        <div class="sec reveal">
          <div class="sec__head"><span class="sec__no">02</span><span class="sec__name">How to drift</span><span class="sec__rule"></span></div>
          <div class="tut-steps">${steps}</div>
        </div>

        <div class="sec reveal">
          <div class="sec__head"><span class="sec__no">03</span><span class="sec__name">Scoring</span><span class="sec__rule"></span></div>
          <div class="tut-rows">${scoring}</div>
        </div>

        <div class="sec reveal">
          <div class="sec__head"><span class="sec__no">04</span><span class="sec__name">The modes</span><span class="sec__rule"></span></div>
          <div class="tut-rows">${modes}</div>
        </div>

        <footer class="shelf__foot tut__foot reveal"></footer>
      </div>
    </section>
  `);

  el.querySelector('.icon-btn')!.addEventListener('click', () => {
    nav.ui('back');
    ctx.back();
  });
  el.querySelector('.tut__foot')!.append(
    makeButton(nav, ctx.start ? 'LET’S DRIVE' : 'GOT IT', {
      primary: true,
      onClick: () => (ctx.start ? ctx.start() : ctx.back()),
    }),
  );
  return el;
}
