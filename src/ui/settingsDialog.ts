import { ENGINE_IDS } from '../engines/engine';
import type { EngineId } from '../engines/engine';
import { THEMES, THEME_GROUPS } from '../theme';
import type { ThemeId } from '../theme';
import { createElement, query } from './dom';
import { helpMark } from './helpMark';
import { PreferenceToggles } from './preferenceToggles';
import type { PreferenceHandlers } from './preferenceToggles';

interface SettingsDialogHandlers extends PreferenceHandlers {
  onTheme(id: ThemeId): void;
  onEngine(id: EngineId): void;
}

const ENGINE_NAMES: Record<EngineId, string> = {
  typescript: 'TypeScript',
  cpp: 'WASM (C++)',
  rust: 'WASM (Rust)',
};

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
        <div class="select-row engine-setting">
          <span>Engine${helpMark('engine', 'Engine')}</span>
          <select aria-label="Engine"></select>
        </div>
        <p class="engine-problem" role="status"></p>
      </div>
    </dialog>
  `) as HTMLDialogElement;
  private readonly buttons = new Map<ThemeId, HTMLElement>();
  readonly preferences: PreferenceToggles;
  private readonly engine = query<HTMLSelectElement>(this.element, '.engine-setting select');
  private readonly engineProblem = query(this.element, '.engine-problem');

  /** `voteNotice` stands in for the title during a vote. */
  constructor(handlers: SettingsDialogHandlers, voteNotice: HTMLElement) {
    query(this.element, 'h2').before(voteNotice);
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
    this.engine.append(...ENGINE_IDS.map((id) => new Option(ENGINE_NAMES[id], id)));
    this.engine.addEventListener('change', () => handlers.onEngine(this.engine.value as EngineId));
    query(this.element, '.close-btn').addEventListener('click', () => this.element.close());
    this.element.addEventListener('click', (event) => {
      if (event.target === this.element) this.element.close();
    });
  }

  get isOpen(): boolean {
    return this.element.open;
  }

  close() {
    this.element.close();
  }

  open() {
    this.engineProblem.textContent = '';
    this.element.showModal();
  }

  /** Shows what is in use, and why if that is not what was chosen. */
  setEngine(id: EngineId, problem = '') {
    this.engine.value = id;
    this.engineProblem.textContent = problem;
    // The smallest screens have no room left for it.
    if (problem) this.engineProblem.scrollIntoView({ block: 'nearest' });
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
