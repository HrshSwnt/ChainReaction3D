import { THEMES, THEME_IDS } from '../theme';
import type { ThemeId } from '../theme';
import { createElement, query } from './dom';
import { createToggle } from './toggle';

/**
 * Lists the themes, and offers a plain grid. Picking anything applies it at once, and leaves
 * the list open to compare.
 */
export class ThemePicker {
  readonly element = createElement(`
    <dialog class="theme-picker" aria-labelledby="theme-title">
      <div class="theme-content">
        <div class="menu-header">
          <h2 id="theme-title">Theme</h2>
          <button type="button" class="link-btn close-btn">Done</button>
        </div>
        <div class="setting-label">Dark</div>
        <div class="theme-list dark-themes"></div>
        <div class="setting-label">Light</div>
        <div class="theme-list light-themes"></div>
      </div>
    </dialog>
  `) as HTMLDialogElement;
  private readonly buttons = new Map<ThemeId, HTMLElement>();

  private readonly flat: ReturnType<typeof createToggle>;

  constructor(onPick: (id: ThemeId) => void, onFlat: (isFlat: boolean) => void) {
    this.flat = createToggle('2D Grid', onFlat);
    query(this.element, '.theme-content').append(this.flat.element);
    for (const id of THEME_IDS) {
      const button = createThemeButton(id);
      button.addEventListener('click', () => onPick(id));
      this.buttons.set(id, button);
      query(this.element, THEMES[id].isLight ? '.light-themes' : '.dark-themes').append(button);
    }
    query(this.element, '.close-btn').addEventListener('click', () => this.element.close());
    this.element.addEventListener('click', (event) => {
      if (event.target === this.element) this.element.close();
    });
  }

  open() {
    this.element.showModal();
  }

  setFlat(isFlat: boolean) {
    this.flat.input.checked = isFlat;
  }

  setSelected(selected: ThemeId) {
    for (const [id, button] of this.buttons) {
      button.setAttribute('aria-pressed', String(id === selected));
    }
  }
}

/** Shown in the theme's own colours. */
function createThemeButton(id: ThemeId): HTMLElement {
  const { name, background, text, border, players } = THEMES[id];
  const dots = players.map((color) => `<span style="background: ${color}"></span>`).join('');
  return createElement(`
    <button type="button" class="theme-btn"
      style="background: ${background}; color: ${text}; border-color: ${border}">
      ${name}<span class="theme-dots" aria-hidden="true">${dots}</span>
    </button>
  `);
}
