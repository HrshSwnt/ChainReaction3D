import type { GameSettings } from '../app/settings';
import { THEMES, THEME_IDS } from '../theme';
import type { ThemeId } from '../theme';
import { createElement, query } from './dom';
import { createToggle } from './toggle';

/** What people like for themselves, whatever they play and wherever. */
export type Preferences = Pick<GameSettings, 'tapToConfirm' | 'soundEnabled'>;

interface SettingsDialogHandlers {
  onTheme(id: ThemeId): void;
  onFlat(isFlat: boolean): void;
  onPreferences(change: Partial<Preferences>): void;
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
  private readonly flat: ReturnType<typeof createToggle>;
  private readonly sound: ReturnType<typeof createToggle>;
  private readonly tapToConfirm: ReturnType<typeof createToggle>;

  constructor(handlers: SettingsDialogHandlers) {
    this.flat = createToggle('2D Grid', handlers.onFlat);
    this.sound = createToggle('Sound Effects', (soundEnabled) =>
      handlers.onPreferences({ soundEnabled }),
    );
    this.tapToConfirm = createToggle('Tap to Confirm', (tapToConfirm) =>
      handlers.onPreferences({ tapToConfirm }),
    );
    query(this.element, '.toggles').append(
      this.flat.element,
      this.sound.element,
      this.tapToConfirm.element,
    );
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

  setFlat(isFlat: boolean) {
    this.flat.input.checked = isFlat;
  }

  setPreferences({ tapToConfirm, soundEnabled }: Preferences) {
    this.tapToConfirm.input.checked = tapToConfirm;
    this.sound.input.checked = soundEnabled;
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
