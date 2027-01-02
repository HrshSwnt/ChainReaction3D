import { getSeated } from '../app/local';
import type { LocalView } from '../app/local';
import { AI_COUNTS, PLAYER_COUNTS } from '../app/settings';
import type { GameSettings } from '../app/settings';
import type { EngineId } from '../engines/engine';
import { MAX_NAME_LENGTH } from '../game/names';
import { playerColor } from '../theme';
import { ChoiceGroup } from './choiceGroup';
import { createElement, query } from './dom';
import { GameForm } from './gameForm';
import type { GameFormHandlers } from './gameForm';
import { icon } from './icons/icons';
import { setUnfolded } from './motion';
import { findScore, showScore } from './standings';
import { TitleArt } from './titleArt';

interface SetupPanelHandlers extends Omit<GameFormHandlers, 'onChange'> {
  onChange(change: Partial<GameSettings>): void;
  onPlayOnline(): void;
  onHelp(): void;
  /** Opens the list of lessons. */
  onLessons(): void;
  onSettings(): void;
}

/** The main menu, for games on one device. */
export class SetupPanel {
  readonly element = createElement(`
    <div class="menu-panel">
      <div class="menu-content titled">
        <div class="title-row">
          <button type="button" class="link-btn help-btn" aria-label="Help">
            ${icon('help')} <span class="btn-label">Help</span>
          </button>
          <button type="button" class="link-btn settings-btn" aria-label="Settings">
            ${icon('settings')} <span class="btn-label">Settings</span>
          </button>
        </div>
        <div class="menu-box with-form">
          <div class="menu-columns">
            <div class="players-column"></div>
          </div>
        </div>
      </div>
    </div>
  `);
  private readonly learnButton = createElement(`
    <button type="button" class="secondary-btn learn-btn" aria-label="Learn to Play">
      ${icon('learn')} <span class="btn-label">Learn to Play</span>
    </button>
  `);
  private readonly form: GameForm;
  private readonly playerCount: ChoiceGroup;
  private readonly nameRows: NameRow[];
  private names: readonly string[] = [];
  /** Who has each seat, as indexes in `names`. */
  private seated: readonly number[] = [];

  /** `generatedNames` has a random name for every seat, which also stands in for a blank field. */
  constructor(private readonly generatedNames: readonly string[], handlers: SetupPanelHandlers) {
    this.form = new GameForm(AI_COUNTS, handlers);
    this.playerCount = new ChoiceGroup(
      'Players',
      PLAYER_COUNTS,
      (playerCount) => handlers.onChange({ playerCount }),
      String,
      'players',
    );
    query(this.playerCount.element, '.setting-label').append(this.form.playerOptions);

    this.nameRows = generatedNames.map((_, seat) =>
      createNameRow(seat, (typed) => {
        const player = this.seated[seat];
        const name = typed || generatedNames[player];
        handlers.onChange({ playerNames: this.names.map((old, i) => (i === player ? name : old)) });
      }),
    );
    const nameList = createElement('<div class="name-list" role="group" aria-label="Names"></div>');
    nameList.append(...this.nameRows.map(({ row }) => row));
    query(this.element, '.players-column').append(this.playerCount.element, nameList);

    const onlineButton = createElement(
      '<button type="button" class="secondary-btn online-btn">Play Online</button>',
    );
    onlineButton.addEventListener('click', handlers.onPlayOnline);
    this.learnButton.addEventListener('click', handlers.onLessons);
    this.form.actions.append(this.learnButton, onlineButton);
    query(this.element, '.menu-columns').append(this.form.options);
    query(this.element, '.title-row').prepend(new TitleArt().element);
    query(this.element, '.menu-box').append(this.form.startRow, this.form.actions);
    query(this.element, '.help-btn').addEventListener('click', handlers.onHelp);
    query(this.element, '.settings-btn').addEventListener('click', handlers.onSettings);
  }

  /** Draws the eye of new players to the tutorial. */
  setLearnGlowing(isGlowing: boolean) {
    this.learnButton.classList.toggle('glowing', isGlowing);
  }

  setEngine(id: EngineId) {
    this.form.setEngine(id);
  }

  closeDialogs() {
    this.form.closeDialogs();
  }

  update({ settings, match }: LocalView) {
    const { playerCount, aiCount, playerNames } = settings;
    this.names = playerNames;
    this.seated = getSeated(settings);
    this.form.update(match, { maxAI: playerCount, canManage: true, canStart: true });
    this.playerCount.update(playerCount);
    this.nameRows.forEach(({ row, input, suffix }, seat) => {
      const player = this.seated[seat];
      setUnfolded(row, player !== undefined);
      if (player === undefined) return;
      suffix.hidden = player < playerCount - aiCount;
      input.placeholder = this.generatedNames[player];
      // Not while it is being typed, because a blank field has a name as well.
      if (document.activeElement !== input) input.value = playerNames[player];
      showScore(row, match, findScore(match, seat));
    });
  }
}

interface NameRow {
  row: HTMLElement;
  input: HTMLInputElement;
  suffix: HTMLElement;
}

/** `onChange` gets an empty text for a blank field. */
function createNameRow(seat: number, onChange: (name: string) => void): NameRow {
  const row = createElement(`
    <label class="name-row">
      <span class="player-dot"></span>
      <input type="text" maxlength="${MAX_NAME_LENGTH}" autocomplete="off" spellcheck="false"
        aria-label="Player ${seat + 1} name" />
      <span class="name-suffix">(AI)</span>
      <span class="player-badges"></span>
      <span class="player-score"></span>
    </label>
  `);
  row.style.setProperty('--player-color', playerColor(seat));
  const input = query<HTMLInputElement>(row, 'input');
  input.addEventListener('focus', () => input.select());
  input.addEventListener('input', () => onChange(input.value.trim()));
  return { row, input, suffix: query(row, '.name-suffix') };
}
