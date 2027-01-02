import { THEMES, THEME_IDS } from '../theme';
import type { ThemeId } from '../theme';
import { createElement, query } from './dom';
import { PreferenceToggles } from './preferenceToggles';
import type { PreferenceHandlers } from './preferenceToggles';

interface SettingsDialogHandlers extends PreferenceHandlers {
  onTheme(id: ThemeId): void;
}

/**
 * How the game looks, sounds and responds on this device. It opens from every menu and during
 * games. Picking anything applies it at once, and leaves the dialog open to compare.
 */
export class SettingsDialog {
  readonly element = createElement(`
    <dialog class="settings-dialog" aria-labelledby="settings-title">
      <div class="settings-content">
        <div class="menu-header">
          <h2 id="settings-title">Settings</h2>
          <button type="button" class="link-btn close-btn">Done</button>
        </div>
        <div class="setting-label">Dark Themes</div>
        <div class="theme-list dark-themes"></div>
        <div class="setting-label">Light Themes</div>
        <div class="theme-list light-themes"></div>
        <div class="toggles"></div>
      </div>
    </dialog>
  `) as HTMLDialogElement;
  private readonly buttons = new Map<ThemeId, HTMLElement>();
  readonly preferences: PreferenceToggles;

  constructor(handlers: SettingsDialogHandlers) {
    this.preferences = new PreferenceToggles(handlers);
    query(this.element, '.toggles').append(...this.preferences.elements);
    for (const id of THEME_IDS) {
      const button = createThemeButton(id);
      button.addEventListener('click', () => handlers.onTheme(id));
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

  setTheme(selected: ThemeId) {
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
