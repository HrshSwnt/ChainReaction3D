import type { GameOptions } from '../app/settings';
import type { EngineId } from '../engines/engine';
import { isSeriesOn } from '../match/contest';
import type { Match } from '../match/contest';
import { AISetting } from './aiSetting';
import { BoardSetting } from './boardSetting';
import type { Question } from './confirmDialog';
import { createElement, query } from './dom';
import { HintSetting } from './hintSetting';
import type { HintOptions } from './hintSetting';
import { icon } from './icons/icons';
import { ModeSetting } from './modeSetting';
import { OrderDialog } from './orderDialog';
import { SeriesSetting } from './seriesSetting';
import { hasScores } from './standings';
import { TimerSetting } from './timerSetting';
import { createToggle } from './toggle';

export interface GameFormHandlers {
  onChange(change: Partial<GameOptions>): void;
  /** Someone wants to change something that could seem unfair. `onConfirm` goes ahead. */
  onAsk(question: Question, onConfirm: () => void): void;
  /** The seats that everyone has now, in a new order. */
  onOrder(seats: number[]): void;
  onStart(): void;
  /** Has everyone vote after all, once the host had decided against it. */
  onNewVote?(): void;
  onEndSeries(): void;
  onClearScore(): void;
}

interface FormState {
  maxAI: number;
  /** Whether whoever uses this device decides, rather than someone else in a room. */
  canManage: boolean;
  canStart: boolean;
  /** Whether the next game comes after a vote. */
  startsVote?: boolean;
}

/**
 * Everything there is to choose about the next games, and the buttons to start them. It is the
 * same for one device and for rooms, so that people find their way around both.
 */
export class GameForm {
  readonly options = createElement('<div class="game-options"></div>');
  /** The order of turns and what counts for the score, which both go with the players. */
  readonly playerOptions = createElement(`
    <span class="label-choice">
      <button type="button" class="order-btn" aria-label="Turn order" title="Turn order">${icon('order')}</button>
    </span>
  `);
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
      <button type="button" class="text-btn new-vote-btn">New Vote</button>
    </div>
  `);
  private readonly mode: ModeSetting;
  private readonly board: BoardSetting;
  private readonly ai: AISetting;
  private readonly timer: TimerSetting;
  private readonly hints: HintSetting;
  private readonly series: SeriesSetting;
  private readonly votes: ReturnType<typeof createToggle>;
  private readonly order: OrderDialog;
  private match: Match | null = null;
  private readonly startButton = query<HTMLButtonElement>(this.startRow, '.start-btn');
  private readonly clearButton = query(this.actions, '.clear-btn');
  private readonly endButton = query(this.actions, '.end-btn');
  private readonly newVoteButton = query(this.actions, '.new-vote-btn');

  /** `hasVoting` is for rooms. On one device, people can simply talk. */
  constructor(
    aiCounts: readonly number[],
    handlers: GameFormHandlers,
    private readonly hasVoting = false,
  ) {
    const onChange = (change: Partial<GameOptions>) => handlers.onChange(change);
    this.mode = new ModeSetting(onChange);
    this.board = new BoardSetting(onChange);
    this.ai = new AISetting(aiCounts, onChange);
    this.timer = new TimerSetting(onChange);
    this.hints = new HintSetting((hints) => this.changeHints(hints, handlers));
    this.series = new SeriesSetting(onChange);
    this.votes = createToggle('Vote on games', (hasVotes) => onChange({ hasVotes }), 'votes');
    this.order = new OrderDialog((seats) => handlers.onOrder(seats));
    this.playerOptions.append(this.series.scoring);
    query(this.playerOptions, '.order-btn').addEventListener('click', () => this.order.open());
    this.options.append(
      this.mode.element,
      this.board.element,
      this.ai.element,
      this.timer.element,
      this.hints.element,
      this.votes.element,
      this.order.element,
      this.mode.dialog.element,
    );
    this.startButton.before(this.series.gameCount, this.series.surprise);
    this.startButton.addEventListener('click', () => handlers.onStart());
    this.clearButton.addEventListener('click', () => handlers.onClearScore());
    this.endButton.addEventListener('click', () => handlers.onEndSeries());
    this.newVoteButton.addEventListener('click', () => handlers.onNewVote?.());
  }

  /** In the middle of a series, this would change what the games so far were played with. */
  private changeHints(hints: HintOptions, { onAsk, onChange }: GameFormHandlers) {
    const change = () => onChange(hints);
    if (this.match && isSeriesOn(this.match)) onAsk(askAboutHints(this.match, hints), change);
    else change();
  }

  setEngine(id: EngineId) {
    this.ai.setEngine(id);
  }

  closeDialogs() {
    this.order.close();
    this.mode.dialog.close();
  }

  update(match: Match, { maxAI, canManage, canStart, startsVote = false }: FormState) {
    this.match = match;
    this.mode.update(match);
    this.board.update(match);
    this.ai.update(match, maxAI);
    this.timer.update(match);
    this.hints.update(match);
    this.series.update(match);

    const hasVotes = this.hasVoting && match.hasVotes;
    this.votes.element.hidden = !this.hasVoting;
    this.votes.input.checked = hasVotes;
    // While people vote, there is nothing to choose.
    const isVoting = match.vote !== null;
    const canChoose = canManage && !isVoting;
    this.options.hidden = this.playerOptions.hidden = this.startRow.hidden = !canChoose;
    if (!canChoose) this.closeDialogs();
    this.order.update(listSeats(match), match.first);
    this.clearButton.hidden = !canManage || !hasScores(match);
    this.newVoteButton.hidden = !canChoose || !hasVotes || startsVote || !canStart;
    // The length of a series is settled once it has begun.
    const isGoingOn = isSeriesOn(match);
    this.series.gameCount.hidden = isGoingOn;
    this.series.surprise.hidden = hasVotes || (!isGoingOn && match.gameCount === 1);
    this.endButton.hidden = !canManage || !isGoingOn;
    this.startButton.disabled = !canStart;
    if (!canStart) this.startButton.textContent = 'Waiting for Players…';
    else this.startButton.textContent = startsVote ? 'Start Vote' : describeStart(match);
  }
}

/** Everyone in the next game, by seat. */
function listSeats({ scores }: Match) {
  return scores
    .filter(({ seat }) => seat !== null)
    .sort((a, b) => a.seat! - b.seat!)
    .map(({ name, isAI }) => ({ name, note: isAI ? 'AI' : '' }));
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
