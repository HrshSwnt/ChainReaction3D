import { THEMES, THEME_GROUPS } from '../theme';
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
        <div class="toggles"></div>
      </div>
    </dialog>
  `) as HTMLDialogElement;
  private readonly buttons = new Map<ThemeId, HTMLElement>();
  readonly preferences: PreferenceToggles;

  constructor(handlers: SettingsDialogHandlers) {
    this.preferences = new PreferenceToggles(handlers);
    query(this.element, '.toggles').append(...this.preferences.elements);
    for (const { name, ids } of THEME_GROUPS) {
      const list = createElement(`<div class="theme-list" role="group" aria-label="${name}"></div>`);
      for (const id of ids) {
        const button = createThemeButton(id);
        button.addEventListener('click', () => handlers.onTheme(id));
        this.buttons.set(id, button);
        list.append(button);
      }
      const label = createElement(`<div class="setting-label">${name}</div>`);
      query(this.element, '.toggles').before(label, list);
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

/** Shown in the theme's own colours and font. */
function createThemeButton(id: ThemeId): HTMLElement {
  const { name, style, background, text, border, players } = THEMES[id];
  const dots = players.map((color) => `<span style="background: ${color}"></span>`).join('');
  return createElement(`
    <button type="button" class="theme-btn ${style}-font"
      style="background: ${background}; color: ${text}; border-color: ${border}">
      ${name}<span class="theme-dots" aria-hidden="true">${dots}</span>
    </button>
  `);
}
