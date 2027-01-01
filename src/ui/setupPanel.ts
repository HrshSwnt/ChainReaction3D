import { AI_COUNTS, PLAYER_COUNTS } from '../app/settings';
import type { GameSettings } from '../app/settings';
import { MAX_NAME_LENGTH } from '../game/names';
import { playerColor } from '../theme';
import { BoardSetting } from './boardSetting';
import { ChoiceGroup } from './choiceGroup';
import { createElement, query } from './dom';
import { ModeSetting } from './modeSetting';
import { TimerSetting } from './timerSetting';
import { createToggle } from './toggle';

interface SetupPanelHandlers {
  onStart(settings: GameSettings): void;
  onPlayOnline(settings: GameSettings): void;
  onHelp(): void;
  onOpenThemes(): void;
  onFlat(isFlat: boolean): void;
  /** Called on every change, so preferences can be previewed immediately. */
  onChange(settings: GameSettings): void;
}

type NumberSetting = 'playerCount' | 'aiCount';
type ToggleSetting = 'tapToConfirm' | 'soundEnabled';

/** The pre-game menu. */
export class SetupPanel {
  readonly element: HTMLElement;
  private readonly settings: GameSettings;
  private readonly playerCount = this.createChoice('Total Players', 'playerCount', PLAYER_COUNTS);
  private readonly aiCount = this.createChoice('AI Players', 'aiCount', AI_COUNTS);
  private readonly themeSetting = createElement(`
    <div class="toggle theme-setting">
      <span>Theme</span>
      <button type="button"></button>
    </div>
  `);
  private readonly themeButton = query(this.themeSetting, 'button');
  private readonly flat = createToggle('2D Grid', (isFlat) => this.handlers.onFlat(isFlat));
  private readonly nameRows: { row: HTMLElement; suffix: HTMLElement }[];

  constructor(
    initial: GameSettings,
    private readonly handlers: SetupPanelHandlers,
  ) {
    this.settings = { ...initial, playerNames: [...initial.playerNames] };
    this.element = createElement(`
      <div class="menu-panel">
        <div class="menu-content setup-content">
          <div class="menu-header">
            <h1>Chain Reaction 3D</h1>
            <button type="button" class="link-btn help-btn">Help</button>
          </div>
          <div class="choices"></div>
          <div class="setting-group names" role="group" aria-label="Names">
            <div class="setting-label">Names</div>
            <div class="name-list"></div>
          </div>
          <div class="toggles"></div>
          <div class="menu-actions">
            <button type="button" class="primary-btn start-btn">Start Game</button>
            <button type="button" class="secondary-btn online-btn">Play Online</button>
          </div>
        </div>
      </div>
    `);

    const mode = new ModeSetting((options) => this.changeOptions(options));
    mode.update(initial);
    query(this.element, '.menu-header').after(mode.element);
    const board = new BoardSetting((options) => this.changeOptions(options));
    board.update(initial);
    query(this.element, '.choices').append(
      board.element,
      this.playerCount.element,
      this.aiCount.element,
    );
    this.nameRows = initial.playerNames.map((name, seat) => this.createNameRow(name, seat));
    query(this.element, '.name-list').append(...this.nameRows.map(({ row }) => row));
    const timer = new TimerSetting((options) => this.changeOptions(options));
    timer.update(initial);
    query(this.element, '.toggles').append(
      timer.element,
      this.themeSetting,
      this.flat.element,
      this.createToggle('Tap to Confirm', 'tapToConfirm', 'Accessibility'),
      this.createToggle('Sound Effects', 'soundEnabled'),
    );
    query(this.element, '.start-btn').addEventListener('click', () =>
      this.handlers.onStart(this.copySettings()),
    );
    query(this.element, '.online-btn').addEventListener('click', () =>
      this.handlers.onPlayOnline(this.copySettings()),
    );
    query(this.element, '.help-btn').addEventListener('click', handlers.onHelp);
    this.themeButton.addEventListener('click', handlers.onOpenThemes);
    this.render();
  }

  setThemeName(name: string) {
    this.themeButton.textContent = `🎨 ${name}`;
    this.themeButton.ariaLabel = `Theme: ${name}`;
  }

  setFlat(isFlat: boolean) {
    this.flat.input.checked = isFlat;
  }

  private changeOptions(options: Partial<GameSettings>) {
    Object.assign(this.settings, options);
    this.handlers.onChange(this.copySettings());
  }

  private createChoice(
    label: string,
    setting: NumberSetting,
    values: readonly number[],
  ): ChoiceGroup {
    const onSelect = (value: number) => {
      this.settings[setting] = value;
      this.settings.aiCount = Math.min(this.settings.aiCount, this.settings.playerCount);
      this.render();
      this.handlers.onChange(this.copySettings());
    };
    return new ChoiceGroup(label, values, onSelect);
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
    row.style.setProperty('--player-color', playerColor(seat));
    const input = query<HTMLInputElement>(row, 'input');
    input.value = generated;
    input.placeholder = generated;
    input.addEventListener('focus', () => input.select());
    input.addEventListener('input', () => {
      this.settings.playerNames[seat] = input.value.trim() || generated;
    });
    return { row, suffix: query(row, '.name-suffix') };
  }

  private createToggle(label: string, setting: ToggleSetting, note?: string): HTMLElement {
    const onChange = (on: boolean) => {
      this.settings[setting] = on;
      this.handlers.onChange(this.copySettings());
    };
    const { element, input } = createToggle(label, onChange, note);
    input.checked = this.settings[setting];
    return element;
  }

  private copySettings(): GameSettings {
    return { ...this.settings, playerNames: [...this.settings.playerNames] };
  }

  private render() {
    const { playerCount, aiCount } = this.settings;
    this.playerCount.update(playerCount);
    this.aiCount.update(aiCount, (count) => count <= playerCount);
    this.nameRows.forEach(({ row, suffix }, seat) => {
      row.hidden = seat >= playerCount;
      suffix.hidden = seat < playerCount - aiCount;
    });
  }
}
