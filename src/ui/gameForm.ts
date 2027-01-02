import type { GameOptions } from '../app/settings';
import { isSeriesOn } from '../match/contest';
import type { Match } from '../match/contest';
import { AISetting } from './aiSetting';
import { BoardSetting } from './boardSetting';
import type { Question } from './confirmDialog';
import { createElement, query } from './dom';
import { HintSetting } from './hintSetting';
import type { HintOptions } from './hintSetting';
import { ModeSetting } from './modeSetting';
import { SeriesSetting } from './seriesSetting';
import { hasScores } from './standings';
import { TimerSetting } from './timerSetting';

export interface GameFormHandlers {
  onChange(change: Partial<GameOptions>): void;
  /** Someone wants to change something that could seem unfair. `onConfirm` goes ahead. */
  onAsk(question: Question, onConfirm: () => void): void;
  onStart(): void;
  onEndSeries(): void;
  onClearScore(): void;
}

/**
 * Everything there is to choose about the next games, and the buttons to start them. It is the
 * same for one device and for rooms, so that people find their way around both.
 */
export class GameForm {
  readonly options = createElement('<div class="game-options"></div>');
  /** What counts for the score, which goes with the players. */
  readonly scoring: HTMLElement;
  readonly startRow = createElement(`
    <div class="start-row">
      <button type="button" class="primary-btn start-btn"></button>
    </div>
  `);
  /** Each menu adds its own way out. */
  readonly actions = createElement(`
    <div class="form-actions">
      <button type="button" class="text-btn clear-btn">Clear Score</button>
      <button type="button" class="text-btn end-btn">End Series</button>
    </div>
  `);
  private readonly mode: ModeSetting;
  private readonly board: BoardSetting;
  private readonly ai: AISetting;
  private readonly timer: TimerSetting;
  private readonly hints: HintSetting;
  private readonly series: SeriesSetting;
  private match: Match | null = null;
  private readonly startButton = query<HTMLButtonElement>(this.startRow, '.start-btn');
  private readonly clearButton = query(this.actions, '.clear-btn');
  private readonly endButton = query(this.actions, '.end-btn');

  constructor(aiCounts: readonly number[], handlers: GameFormHandlers) {
    const onChange = (change: Partial<GameOptions>) => handlers.onChange(change);
    this.mode = new ModeSetting(onChange);
    this.board = new BoardSetting(onChange);
    this.ai = new AISetting(aiCounts, onChange);
    this.timer = new TimerSetting(onChange);
    this.hints = new HintSetting((hints) => this.changeHints(hints, handlers));
    this.series = new SeriesSetting(onChange);
    this.scoring = this.series.scoring;
    this.options.append(
      this.mode.element,
      this.board.element,
      this.ai.element,
      this.timer.element,
      this.hints.element,
    );
    this.startButton.before(this.series.gameCount, this.series.surprise);
    this.startButton.addEventListener('click', () => handlers.onStart());
    this.clearButton.addEventListener('click', () => handlers.onClearScore());
    this.endButton.addEventListener('click', () => handlers.onEndSeries());
  }

  /** In the middle of a series, this would change what the games so far were played with. */
  private changeHints(hints: HintOptions, { onAsk, onChange }: GameFormHandlers) {
    const change = () => onChange(hints);
    if (this.match && isSeriesOn(this.match)) onAsk(askAboutHints(this.match, hints), change);
    else change();
  }

  /** `canManage` is whether whoever uses this device decides, rather than someone else in a room. */
  update(match: Match, { maxAI, canManage, canStart }: { maxAI: number; canManage: boolean; canStart: boolean }) {
    this.match = match;
    this.mode.update(match);
    this.board.update(match);
    this.ai.update(match, maxAI);
    this.timer.update(match);
    this.hints.update(match);
    this.series.update(match);

    this.options.hidden = this.scoring.hidden = this.startRow.hidden = !canManage;
    this.clearButton.hidden = !canManage || !hasScores(match);
    // The length of a series is settled once it has begun.
    const isGoingOn = isSeriesOn(match);
    this.series.gameCount.hidden = isGoingOn;
    this.series.surprise.hidden = !isGoingOn && match.gameCount === 1;
    this.endButton.hidden = !canManage || !isGoingOn;
    this.startButton.disabled = !canStart;
    this.startButton.textContent = canStart ? describeStart(match) : 'Waiting for Players…';
  }
}

function describeStart(match: Match): string {
  const { series, gameCount } = match;
  if (isSeriesOn(match)) return `Start Game ${series!.played + 1} of ${series!.length}`;
  return gameCount > 1 ? 'Start Series' : 'Start Game';
}

function askAboutHints({ series }: Match, { hintLimit, hintsFor }: HintOptions): Question {
  const { played, length } = series!;
  const games = length - played === 1 ? 'the last game' : `the ${length - played} games left`;
  const hints =
    hintLimit === 0
      ? `Nobody gets hints in ${games}.`
      : `${hintsFor === 'all' ? 'Everyone gets' : 'Only players who are behind get'} ${hintLimit} hints per game in ${games}.`;
  return {
    title: hintLimit === 0 ? 'Turn hints off mid-series?' : 'Change hints mid-series?',
    text: `${hints} The score so far stays.`,
    action: hintLimit === 0 ? 'Turn Off' : 'Change Hints',
  };
}
