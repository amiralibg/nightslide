import gsap from 'gsap';
import { containsBadWord } from '@nightslide/profanity';
import { frag } from './ui';

/**
 * Modal — the shell's one dialog primitive, in the flat RACE CONTROL language.
 * Promise-based: `openModal` resolves with the input value on confirm, `null`
 * on cancel/escape/backdrop. Focus lands in the field, Enter confirms, the
 * validate hook gates the confirm button live.
 */
export interface ModalOptions {
  title: string;
  /** Small helper line under the title. */
  hint?: string;
  /** Text-field configuration (the only content type we need so far). */
  field: { placeholder: string; value?: string; maxLength?: number };
  confirmLabel?: string;
  /** Return an error string to block confirm, or null when valid. */
  validate?: (value: string) => string | null;
}

export function openModal(opts: ModalOptions): Promise<string | null> {
  return new Promise((resolve) => {
    const el = frag(`
      <div class="modal-veil">
        <div class="modal" role="dialog" aria-modal="true" aria-label="${opts.title}">
          <div class="modal__title">${opts.title}</div>
          ${opts.hint ? `<div class="modal__hint">${opts.hint}</div>` : ''}
          <input class="modal__input" type="text"
                 placeholder="${opts.field.placeholder}"
                 maxlength="${opts.field.maxLength ?? 16}" />
          <div class="modal__error"></div>
          <div class="modal__actions">
            <button class="modal__btn modal__btn--cancel" data-cursor="hover">Cancel</button>
            <button class="modal__btn modal__btn--ok" data-cursor="hover">${opts.confirmLabel ?? 'Save'}</button>
          </div>
        </div>
      </div>
    `);
    const input = el.querySelector('.modal__input') as HTMLInputElement;
    const error = el.querySelector('.modal__error') as HTMLElement;
    const ok = el.querySelector('.modal__btn--ok') as HTMLButtonElement;

    const close = (value: string | null) => {
      window.removeEventListener('keydown', onKey, true);
      gsap.to(el, {
        opacity: 0,
        duration: 0.16,
        ease: 'power2.in',
        onComplete: () => {
          el.remove();
          resolve(value);
        },
      });
    };

    const tryConfirm = () => {
      const value = input.value.trim();
      const err = opts.validate?.(value) ?? null;
      if (err) {
        error.textContent = err;
        gsap.fromTo(el.querySelector('.modal'), { x: -4 }, { x: 0, duration: 0.35, ease: 'elastic.out(1.6, 0.4)' });
        return;
      }
      close(value);
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close(null);
      } else if (e.key === 'Enter') {
        e.stopPropagation();
        tryConfirm();
      }
    };

    input.addEventListener('input', () => (error.textContent = ''));
    ok.addEventListener('click', tryConfirm);
    (el.querySelector('.modal__btn--cancel') as HTMLElement).addEventListener('click', () => close(null));
    el.addEventListener('pointerdown', (e) => {
      if (e.target === el) close(null); // backdrop click
    });
    window.addEventListener('keydown', onKey, true);

    document.body.appendChild(el);
    input.value = opts.field.value ?? '';
    gsap.fromTo(el, { opacity: 0 }, { opacity: 1, duration: 0.18, ease: 'power2.out' });
    gsap.fromTo(el.querySelector('.modal'), { y: 14 }, { y: 0, duration: 0.22, ease: 'power3.out' });
    input.focus();
    input.select();
  });
}

/** The name-entry dialog (shared by the driver pill and anywhere else). */
export function askName(current: string): Promise<string | null> {
  return openModal({
    title: 'Driver name',
    hint: 'Shown on the global leaderboards. First device to post a name owns it.',
    field: { placeholder: 'e.g. MIDNIGHT-86', value: current, maxLength: 16 },
    confirmLabel: 'Save',
    validate: (v) => {
      if (v.length < 2) return 'At least 2 characters.';
      return containsBadWord(v) ? 'That name is not allowed.' : null;
    },
  });
}
