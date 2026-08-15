import gsap from 'gsap';
import type { MapPayload, UiSoundName } from '../game';

/**
 * Nav — the slice of ShellApp the screens are allowed to call. Screens describe
 * intent ("enter mode select", "select this mode"); ShellApp does the work and
 * the transitions. Keeps screen modules dumb and declarative.
 */
export interface Nav {
  ui(name: UiSoundName): void;
  enterModeSelect(): void;
  backToLanding(): void;
  openTutorial(): void;
  selectCar(carId: string): void;
  selectArena(arenaId: string): void;
  selectMode(modeId: string): void;
  /** Launch today's daily challenge (fixed combo, unlock gates ignored). */
  startDaily(): void;
  openLeaderboard(): void;
  /** Open the settings shelf (from the landing screen or the pause panel). */
  openSettings(): void;
  /** Leave settings, back to wherever they were opened from. */
  closeSettings(): void;
  /** Ask the game to open the full map overlay. Goes via the scene, which is the
   *  only thing that knows where the car is and what it has driven. */
  requestMap(): void;
  /** Render the map overlay from the scene's payload. Not for screens to call —
   *  use {@link requestMap}, or the overlay comes up without a car on it. */
  openMap(data: MapPayload): void;
  /** Close the full map overlay. */
  closeMap(): void;
  /** A preference changed — push it to the game and the touch controls now. */
  settingsChanged(): void;
  resume(): void;
  restart(): void;
  endRun(): void;
  toMenu(): void;
}

export interface ButtonOptions {
  primary?: boolean;
  disabled?: boolean;
  sub?: string;
  onClick?: () => void;
}

/** A styled, sounded button with hover/press micro-interactions. */
export function makeButton(nav: Nav, label: string, opts: ButtonOptions = {}): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.className = `ui-btn${opts.primary ? ' ui-btn--primary' : ''}`;
  btn.type = 'button';
  btn.innerHTML = `<span class="ui-btn__label">${label}</span>${opts.sub ? `<span class="ui-btn__sub">${opts.sub}</span>` : ''}`;

  if (opts.disabled) {
    btn.disabled = true;
    btn.classList.add('ui-btn--disabled');
    return btn;
  }

  btn.dataset.cursor = 'hover';
  btn.addEventListener('pointerenter', () => {
    nav.ui('hover');
    gsap.to(btn, { scale: 1.03, duration: 0.18, ease: 'power2.out' });
  });
  btn.addEventListener('pointerleave', () => gsap.to(btn, { scale: 1, duration: 0.25, ease: 'power2.out' }));
  btn.addEventListener('pointerdown', () => gsap.to(btn, { scale: 0.97, duration: 0.08 }));
  btn.addEventListener('pointerup', () => gsap.to(btn, { scale: 1.03, duration: 0.12 }));
  btn.addEventListener('click', () => {
    nav.ui('confirm');
    opts.onClick?.();
  });
  return btn;
}

/** Build an element from an HTML string. */
export function frag(html: string): HTMLElement {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild as HTMLElement;
}

/**
 * Signature credit — the catchphrase to reuse across Amirali apps.
 * Quiet footnote, name links out to X (Twitter).
 */
export const DEVELOPER_CREDIT = {
  phrase: 'Built by',
  name: 'amiralibgi',
  url: 'https://x.com/_amiralibgi',
  avatar: '/amirali.jpg',
} as const;

/** Quiet linked credit line for the landing footnote. */
export function makeDeveloperCredit(): HTMLElement {
  const div = document.createElement('div');
  div.className = 'landing__credit';
  div.dir = 'ltr';
  div.innerHTML = `<span>${DEVELOPER_CREDIT.phrase}</span><a href="${DEVELOPER_CREDIT.url}" target="_blank" rel="noreferrer" class="landing__credit-link" data-cursor="hover"><img src="${DEVELOPER_CREDIT.avatar}" alt="" loading="lazy" class="landing__credit-avatar" /><span>${DEVELOPER_CREDIT.name}</span></a>`;
  return div;
}
