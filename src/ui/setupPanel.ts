import { AI_COUNTS, BOARD_SIZES, PLAYER_COUNTS } from '../app/settings';
import type { GameSettings } from '../app/settings';
import { MAX_NAME_LENGTH } from '../game/names';
import { PLAYER_COLORS } from '../theme';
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
  private readonly nameRows: { row: HTMLElement; suffix: HTMLElement }[];

  constructor(
    initial: GameSettings,
    private readonly handlers: SetupPanelHandlers,
  ) {
    this.settings = { ...initial, playerNames: [...initial.playerNames] };
    this.element = createElement(`
      <div class="setup-panel">
        <div class="setup-content">
          <h1>Chain Reaction 3D</h1>
          <p class="subtitle">A sleek 3D board game</p>
          <div class="choices"></div>
          <div class="setting-group names" role="group" aria-label="Names">
            <div class="setting-label">Names</div>
            <div class="name-list"></div>
          </div>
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
    this.nameRows = initial.playerNames.map((name, seat) => this.createNameRow(name, seat));
    query(this.element, '.name-list').append(...this.nameRows.map(({ row }) => row));
    query(this.element, '.toggles').append(
      this.createToggle('AMOLED Black Mode', 'amoledMode'),
      this.createToggle('Tap to Confirm (Accessibility)', 'tapToConfirm'),
      this.createToggle('Sound Effects', 'soundEnabled'),
    );
    query(this.element, '.start-btn').addEventListener('click', () =>
      this.handlers.onStart({ ...this.settings }),
    );
    this.render();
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
        this.render();
        this.handlers.onChange({ ...this.settings });
      });
      this.choices.push({ setting, value, button });
      query(group, '.button-group').append(button);
    }
    return group;
  }

  /** `generated` is the seat's random name, which also stands in for a blank field. */
  private createNameRow(generated: string, seat: number) {
    const row = createElement(`
      <label class="name-row">
        <span class="player-dot"></span>
        <input type="text" maxlength="${MAX_NAME_LENGTH}" autocomplete="off" spellcheck="false"
          aria-label="Player ${seat + 1} name" />
        <span class="name-suffix">(AI)</span>
      </label>
    `);
    row.style.setProperty('--player-color', PLAYER_COLORS[seat].hex);
    const input = query<HTMLInputElement>(row, 'input');
    input.value = generated;
    input.placeholder = generated;
    input.addEventListener('focus', () => input.select());
    input.addEventListener('input', () => {
      this.settings.playerNames[seat] = input.value.trim() || generated;
    });
    return { row, suffix: query(row, '.name-suffix') };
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

  private render() {
    for (const { setting, value, button } of this.choices) {
      const selected = this.settings[setting] === value;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-pressed', String(selected));
      button.disabled = setting === 'aiCount' && value > this.settings.playerCount;
    }
    const { playerCount, aiCount } = this.settings;
    this.nameRows.forEach(({ row, suffix }, seat) => {
      row.hidden = seat >= playerCount;
      suffix.hidden = seat < playerCount - aiCount;
    });
  }
}
