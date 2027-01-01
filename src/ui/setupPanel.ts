import { AI_COUNTS, BOARD_SIZES, PLAYER_COUNTS } from '../app/settings';
import type { GameSettings } from '../app/settings';
import { createElement, query } from './dom';

interface SetupPanelHandlers {
  onStart(settings: GameSettings): void;
  /** Called on every change, so preferences can be previewed immediately. */
  onChange(settings: GameSettings): void;
}

type NumberSetting = 'boardSize' | 'playerCount' | 'aiCount';
type ToggleSetting = 'amoledMode' | 'tapToConfirm' | 'soundEnabled';

/** The pre-game menu. */
export class SetupPanel {
  readonly element: HTMLElement;
  private readonly settings: GameSettings;
  private readonly choices: { setting: NumberSetting; value: number; button: HTMLButtonElement }[] =
    [];

  constructor(
    initial: GameSettings,
    private readonly handlers: SetupPanelHandlers,
  ) {
    this.settings = { ...initial };
    this.element = createElement(`
      <div class="setup-panel">
        <div class="setup-content">
          <h1>Chain Reaction 3D</h1>
          <p class="subtitle">A sleek 3D board game</p>
          <div class="choices"></div>
          <div class="toggles"></div>
          <button type="button" class="primary-btn start-btn">Start Game</button>
        </div>
      </div>
    `);

    query(this.element, '.choices').append(
      this.createChoice('Board Size', 'boardSize', BOARD_SIZES, (size) => `${size}×${size}`),
      this.createChoice('Total Players', 'playerCount', PLAYER_COUNTS),
      this.createChoice('AI Players', 'aiCount', AI_COUNTS),
    );
    query(this.element, '.toggles').append(
      this.createToggle('AMOLED Black Mode', 'amoledMode'),
      this.createToggle('Tap to Confirm (Accessibility)', 'tapToConfirm'),
      this.createToggle('Sound Effects', 'soundEnabled'),
    );
    query(this.element, '.start-btn').addEventListener('click', () =>
      this.handlers.onStart({ ...this.settings }),
    );
    this.renderChoices();
  }

  private createChoice(
    label: string,
    setting: NumberSetting,
    values: number[],
    format: (value: number) => string = String,
  ): HTMLElement {
    const group = createElement(`
      <div class="setting-group" role="group" aria-label="${label}">
        <div class="setting-label">${label}</div>
        <div class="button-group"></div>
      </div>
    `);
    for (const value of values) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = format(value);
      button.addEventListener('click', () => {
        this.settings[setting] = value;
        this.settings.aiCount = Math.min(this.settings.aiCount, this.settings.playerCount);
        this.renderChoices();
        this.handlers.onChange({ ...this.settings });
      });
      this.choices.push({ setting, value, button });
      query(group, '.button-group').append(button);
    }
    return group;
  }

  private createToggle(label: string, setting: ToggleSetting): HTMLElement {
    const row = createElement(`
      <label class="toggle">
        <span>${label}</span>
        <input type="checkbox" role="switch" />
      </label>
    `);
    const input = query<HTMLInputElement>(row, 'input');
    input.checked = this.settings[setting];
    input.addEventListener('change', () => {
      this.settings[setting] = input.checked;
      this.handlers.onChange({ ...this.settings });
    });
    return row;
  }

  private renderChoices() {
    for (const { setting, value, button } of this.choices) {
      const selected = this.settings[setting] === value;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-pressed', String(selected));
      button.disabled = setting === 'aiCount' && value > this.settings.playerCount;
    }
  }
}
